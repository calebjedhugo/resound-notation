/**
 * MusicXML (score-partwise) -> the shared Resound song format.
 *
 * Page geometry (positions, page and system breaks, fonts) is dropped on
 * purpose: the renderer owns layout. Anything MUSICAL the format cannot say
 * is counted in `report.gaps`, never dropped silently.
 */
import { dotFactor, fractionToBeats } from '../lib/durationSymbols.js';
import { noteMarkOf } from '../lib/noteMarks.js';
import {
  parseXml, child, childrenOf, childText,
} from './xml.js';
import { readPageTexts } from './pageTexts.js';

let pointsPerSpace = 4.96; // of the file being read

const LENGTHS = {
  long: '4/1', breve: '2/1', whole: '1/1', half: '1/2', quarter: '1/4', eighth: '1/8',
  '16th': '1/16', '32nd': '1/32', '64th': '1/64', '128th': '1/128',
  '256th': '1/256', '512th': '1/512', '1024th': '1/1024', '2048th': '1/2048',
};
const ALTERS = { '-2': 'bb', '-1': 'b', 0: '', 1: '#', 2: '##' };
const KEYS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const ARTICULATIONS = {
  accent: 'accent', 'strong-accent': 'marcato', staccato: 'staccato', staccatissimo: 'staccatissimo',
  tenuto: 'tenuto', 'detached-legato': 'portato', 'breath-mark': 'breath', caesura: 'caesura',
  spiccato: 'staccatissimo', stress: 'stress', unstress: 'unstress',
};
const TECHNICAL = {
  'up-bow': 'upBow', 'down-bow': 'downBow', 'snap-pizzicato': 'snapPizzicato',
  harmonic: 'harmonic', 'open-string': 'open', stopped: 'stopped',
  stringsHarmonic: 'harmonic', // SMuFL names of an <other-technical>
};
const ORNAMENTS = {
  'trill-mark': 'trill', mordent: 'mordent', 'inverted-mordent': 'invertedMordent',
  turn: 'turn', 'inverted-turn': 'invertedTurn',
};
const BAR_STYLES = {
  'light-light': 'double', 'light-heavy': 'final', 'heavy-light': 'heavyLight',
  'heavy-heavy': 'heavyHeavy', heavy: 'heavy', dashed: 'dashed', dotted: 'dotted',
  none: 'none', short: 'short', tick: 'tick', regular: 'single',
};
// What the letters of a symbol font show: a SMuFL name and its size, in texts whose
// 2-space type goes with symbols of normal size. A music font is 4 spaces tall there.
const NORMAL = 0.5;
const SMALL = 0.65 * NORMAL; // the sharp or flat beside a trill
const MUSIC_PAREN = 0.55;
const SEGNO = NORMAL / 0.7; // texts draw it smaller than other symbols
const MAESTRO = {
  '#': ['accidentalSharp', NORMAL], b: ['accidentalFlat', NORMAL], n: ['accidentalNatural', NORMAL],
  I: ['accidentalSharp', SMALL], i: ['accidentalFlat', SMALL],
  h: ['noteHalfUp', 1], q: ['noteQuarterUp', 1], e: ['note8thUp', 1], x: ['note16thUp', 1],
  '.': ['metAugmentationDot', 1], '%': ['segno', SEGNO],
  '*': ['keyboardPedalUp', NORMAL],
};
const SYMBOL_FONTS = {
  maestro: MAESTRO,
  'maestro wide': MAESTRO,
  petrucci: MAESTRO,
  jazz: MAESTRO,
  webdings: { 5: ['arrowheadBlackUp', 1], 6: ['arrowheadBlackDown', 1] },
};
// MaestroTimes, a text font, draws its notes at this share of what the music font has at the same size.
const MAESTRO_TIMES = 0.78;
const STAFF_DISTANCE = 80; // tenths between two staves of one part, where the file gives none
// Looks one part may have alone; double and final barlines belong to the whole score.
const OWN_BARLINES = new Set(['none', 'short', 'tick', 'dashed', 'dotted']);
// Page geometry, playback hints and bookkeeping: safe to skip without a gap.
const NOTE_KNOWN = new Set([
  'grace', 'cue', 'chord', 'pitch', 'unpitched', 'rest', 'duration', 'tie', 'instrument', 'voice',
  'type', 'dot', 'accidental', 'time-modification', 'stem', 'notehead', 'staff', 'beam',
  'notations', 'lyric', 'play', 'footnote', 'level',
]);
const MEASURE_SKIPPED = new Set(['sound', 'bookmark', 'link', 'grouping']);
const EPS = 1e-6;
const LEFTOVER = 1 / 64; // beats, a 256th: Finale fills up a bar with rests too short to be written by anyone
const ROUNDING = 1e-3; // beats: how far rounded tuplet durations stray from the written ones
// Finale writes an <offset> as a signed 22-bit number of divisions; a longer one wraps round.
const OFFSET_RANGE = 2 ** 22;

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const num = (v, d = 0) => (v === undefined || v === '' ? d : Number(v));

/** Beats (quarter notes) as a length fraction of a whole note, e.g. 5 -> '5/4'. */
export function beatsToLength(beats) {
  const den = 26880; // 2^8 * 3 * 5 * 7, over a whole note: keeps tuplets exact
  const n = Math.round((beats / 4) * den);
  const g = gcd(n, den) || 1;
  return `${n / g}/${den / g}`;
}

class Report {
  constructor() { this.gaps = new Map(); }

  add(feature, where) {
    const g = this.gaps.get(feature);
    if (g) g.count += 1;
    else this.gaps.set(feature, { feature, count: 1, first: where });
  }

  toJSON() { return [...this.gaps.values()].sort((a, b) => b.count - a.count); }
}

function clefName(el) {
  const sign = childText(el, 'sign');
  const line = num(childText(el, 'line'), 0);
  const oct = num(childText(el, 'clef-octave-change'), 0);
  if (sign === 'percussion' || sign === 'none') return 'percussion';
  const base = {
    G2: 'treble', F4: 'bass', C3: 'alto', C4: 'tenor', C1: 'soprano', C2: 'mezzo', F3: 'baritone', G1: 'french',
  }[`${sign}${line || { G: 2, F: 4, C: 3 }[sign]}`];
  if (!base) return null;
  const suffix = { '-1': '8vb', 1: '8va', '-2': '15mb', 2: '15ma' }[oct];
  return oct && suffix ? `${base}-${suffix}` : base;
}

function pitchOf(el, report, where) {
  const alter = num(childText(el, 'alter'), 0);
  if (ALTERS[alter] === undefined) report.add(`microtone (alter ${alter})`, where);
  return `${childText(el, 'step')}${ALTERS[alter] || ''}${childText(el, 'octave')}`;
}

function flag(obj, key, value) {
  if (obj[key] === undefined) obj[key] = value;
  else if (Array.isArray(obj[key])) obj[key].push(value);
  else obj[key] = [obj[key], value];
}

/** A marcato and a dot: Finale places its one sign for both, but gives a dot of its own no placement. */
function twoSigns(marks) {
  const [marcato, dot] = ['strong-accent', 'staccato'].map((name) => marks.find((a) => a.name === name));
  return Boolean(marcato && dot && marcato.attrs.placement && !dot.attrs.placement);
}

/** Notations that belong to one note or to the whole chord. */
function readNotations(noteEl, target, ctx, report, where) {
  const events = [];
  for (const notations of childrenOf(noteEl, 'notations')) {
    if (notations.attrs['print-object'] === 'no') continue;
    for (const n of notations.children) {
      const { type, number = '1' } = n.attrs;
      switch (n.name) {
        case 'tied':
          break; // read with <tie>, per chord member
        case 'slur':
          if (type === 'continue') break;
          flag(target.entry, 'slurs', {
            id: `s${number}`,
            type,
            ...(n.attrs.orientation || n.attrs.placement
              ? { side: n.attrs.orientation === 'under' || n.attrs.placement === 'below' ? 'below' : 'above' } : {}),
            ...(n.attrs['line-type'] === 'dashed' || n.attrs['line-type'] === 'dotted' ? { dashed: true } : {}),
          });
          break;
        case 'tuplet': events.push(n); break;
        case 'glissando':
        case 'slide':
          flag(target.note, 'gliss', {
            id: `g${number}`, type, line: n.attrs['line-type'] === 'wavy' ? 'wavy' : 'straight', ...(n.text.trim() ? { text: n.text.trim() } : {}),
          });
          break;
        case 'fermata':
          flag(target.entry, 'articulation', 'fermata');
          // Finale says "inverted" for a single voice too, and prints it above.
          if (type !== 'inverted') target.entry.fermataSide = 'above';
          if (n.text.trim() && n.text.trim() !== 'normal') target.entry.fermata = n.text.trim();
          break;
        case 'arpeggiate': target.entry.arpeggio = n.attrs.direction || true; break;
        case 'articulations':
          for (const a of n.children) {
            if (ARTICULATIONS[a.name]) flag(target.entry, 'articulation', ARTICULATIONS[a.name]);
            else report.add(`articulation ${a.name}`, where);
          }
          if (twoSigns(n.children)) target.entry.dotApart = true;
          break;
        case 'technical':
          for (const a of n.children) {
            const mark = TECHNICAL[a.name] || TECHNICAL[a.attrs.smufl];
            if (mark) flag(target.entry, 'articulation', mark);
            else if (a.name === 'fingering' || a.name === 'string') flag(target.note, a.name, a.text.trim());
            else report.add(`technical ${a.name}${a.text.trim() ? ` "${a.text.trim()}"` : ''}`, where);
          }
          break;
        case 'ornaments':
          for (const a of n.children) {
            if (ORNAMENTS[a.name]) flag(target.entry, 'ornament', ORNAMENTS[a.name]);
            else if (a.name === 'tremolo') {
              const strokes = num(a.text.trim(), 3);
              if (a.attrs.type === 'unmeasured') target.entry.tremolo = 'buzz';
              else if (a.attrs.type === 'start' || a.attrs.type === 'stop') target.entry.tremolo = { strokes, type: a.attrs.type };
              else target.entry.tremolo = strokes;
            } else if (a.name === 'wavy-line') {
              if (a.attrs.type !== 'continue') flag(target.entry, 'trillLine', a.attrs.type);
            } else if (a.name === 'accidental-mark') target.entry.ornamentAccidental = a.text.trim();
            else report.add(`ornament ${a.name}`, where);
          }
          break;
        case 'dynamics':
          for (const d of n.children) flag(target.entry, 'dynamics', d.name === 'other-dynamics' ? d.text.trim() : d.name);
          break;
        default: report.add(`notation ${n.name}`, where);
      }
    }
  }
  return events;
}

function readLyrics(noteEl, entry) {
  const lyrics = [];
  for (const l of childrenOf(noteEl, 'lyric')) {
    const verse = Math.max(1, parseInt(l.attrs.number || '1', 10) || 1) - 1;
    const text = childrenOf(l, 'text').map((t) => t.text).join('\u203f');
    const syl = childText(l, 'syllabic');
    if (text) lyrics[verse] = syl === 'begin' || syl === 'middle' ? `${text}-` : text;
  }
  if (lyrics.length) entry.lyric = lyrics.length === 1 ? lyrics[0] : Array.from(lyrics, (x) => x || null);
}

/** [actual, normal], with a rounded ratio such as 2048:1365 put back to 3:2. */
function ratio(el) {
  const a = num(childText(el, 'actual-notes'), 1);
  const b = num(childText(el, 'normal-notes'), 1);
  if (a < 100) return [a, b];
  for (let n = 1; n <= 16; n += 1) {
    const m = Math.round((a / b) * n);
    if (Math.abs(m / n - a / b) < 2e-3) return [m, n];
  }
  return [a, b];
}
const sameRatio = (a, b) => a[0] * b[1] === b[0] * a[1];

/**
 * Nest a voice's timed entries into tuplet wrappers. `<tuplet>` start/stop
 * tags give the groups; entries whose time-modification has no tags are
 * grouped by run and marked `show: false`, which is how Finale hides one.
 */
function nestTuplets(items, report) {
  const root = { notes: [], full: [1, 1] };
  const stack = [root];
  const topOf = () => stack[stack.length - 1];
  const closeImplied = () => { if (topOf().implied) stack.pop(); };
  const open = (own, full, extra, key) => {
    const g = { tuplet: own, notes: [], ...extra };
    topOf().notes.push(g);
    stack.push({ notes: g.notes, full, key, implied: key === undefined });
  };
  for (const it of items) {
    if (it.marker) { topOf().notes.push(it.element); continue; }
    const starts = it.tuplets.filter((t) => t.attrs.type === 'start')
      .sort((a, b) => num(a.attrs.number, 1) - num(b.attrs.number, 1));
    let stops = it.tuplets.filter((t) => t.attrs.type === 'stop');
    // A group that starts and stops on one note while the next note shares
    // its ratio is an exporter slip: the later stop is the real one.
    const next = items.slice(items.indexOf(it) + 1).find((x) => !x.marker);
    if (starts.length && stops.length && next && next.ratio[0] !== next.ratio[1]
      && sameRatio(next.ratio, it.ratio) && !next.tuplets.some((t) => t.attrs.type === 'start')) stops = [];
    if (starts.length || (topOf().implied && !sameRatio(topOf().full, it.ratio))) closeImplied();
    starts.forEach((t, k) => {
      const outer = topOf().full;
      const a = child(t, 'tuplet-actual');
      const b = child(t, 'tuplet-normal');
      let own;
      if (k === starts.length - 1) {
        // The innermost group takes whatever ratio the outer ones leave.
        const x = it.ratio[0] * outer[1];
        const y = it.ratio[1] * outer[0];
        const g = stack.length === 1 && starts.length === 1 ? 1 : gcd(x, y);
        // Finale reduces that ratio (6:4 to 3:2); the number to print is in the tag.
        const printed = a ? num(childText(a, 'tuplet-number'), 0) : 0;
        own = printed > 0 ? [printed, (printed * y) / x] : [x / g, y / g];
      } else if (a && b) own = [num(childText(a, 'tuplet-number'), 1), num(childText(b, 'tuplet-number'), 1)];
      else { own = [1, 1]; report.add('nested tuplet without its own ratio', it.where); }
      open(own, [outer[0] * own[0], outer[1] * own[1]], {
        ...(t.attrs.bracket ? { bracket: t.attrs.bracket === 'yes' } : {}),
        ...(t.attrs['show-number'] && t.attrs['show-number'] !== 'actual' ? { number: t.attrs['show-number'] } : {}),
        ...(t.attrs.placement ? { side: t.attrs.placement } : {}),
      }, t.attrs.number || '1');
    });
    if (!sameRatio(topOf().full, it.ratio) && !it.graceOnly) {
      const outer = topOf().full;
      const x = it.ratio[0] * outer[1];
      const y = it.ratio[1] * outer[0];
      const g = gcd(x, y);
      if (x !== y) open([x / g, y / g], it.ratio, { show: false });
    }
    topOf().notes.push(it.element);
    for (let s = 0; s < stops.length; s += 1) {
      closeImplied();
      if (stack.length > 1) stack.pop();
      else report.add('tuplet stop without a start', it.where);
    }
  }
  while (stack.length > 1) {
    if (!topOf().implied) report.add('tuplet left open at a barline', items[items.length - 1].where);
    stack.pop();
  }
  return root.notes;
}

const hundredth = (v) => Math.round(v * 100) / 100;
/** The size of an element's type in staff spaces, if the file gives one. */
const typeSize = ({ attrs }) => (attrs['font-size'] ? hundredth(Number(attrs['font-size']) / pointsPerSpace) : undefined);
const fontOf = ({ attrs }) => (attrs['font-family'] || '').split(',')[0].trim();

/** One <words> or <symbol> as runs of text and symbols; `beside` are all those of its direction. */
function readRuns(d, beside, report, where) {
  const { attrs } = d;
  const size = typeSize(d);
  const run = (content, scale = 1) => ({
    ...content,
    ...(attrs['font-style'] === 'italic' ? { italic: true } : {}),
    ...(attrs['font-weight'] === 'bold' ? { bold: true } : {}),
    ...(size ? { size: hundredth(size * scale) } : {}),
    ...(attrs.enclosure && attrs.enclosure !== 'none' ? { enclosure: attrs.enclosure } : {}),
  });
  if (d.name === 'symbol') {
    const glyph = d.text.trim();
    // Finale names a note that is a letter of a text font, but not the font, nor its size.
    const words = !size && /^metNote/.test(glyph) && beside.find((w) => fontOf(w) === 'MaestroTimes' && typeSize(w));
    return [words ? { glyph: glyph.replace('metNote', 'note'), size: hundredth(typeSize(words) * MAESTRO_TIMES) } : run({ glyph })];
  }
  const font = fontOf(d);
  const symbols = SYMBOL_FONTS[font.toLowerCase()];
  if (!symbols) return [run({ text: d.text })];
  // Spaces and parentheses stay text; those of a music font are smaller than the size of its type says.
  return (d.text.match(/[\s()]+|[^\s()]/gu) || []).flatMap((c) => {
    if (/[\s()]/.test(c)) return [run({ text: c }, MUSIC_PAREN)];
    if (symbols[c]) return [run({ glyph: symbols[c][0] }, symbols[c][1])];
    report.add(`character "${c}" in the font ${font}`, where);
    return [];
  });
}

/**
 * The sizes of a metronome mark: a text font has its note and number in one
 * type, the music font only the note, and Finale sets the number half as large.
 */
function metronomeSizes(d) {
  const size = typeSize(d);
  if (!size) return {};
  return SYMBOL_FONTS[fontOf(d).toLowerCase()] ? { size: Math.max(2, size / 2), noteSize: size } : { size };
}

/** How a rehearsal letter looks, as far as the file says. */
const letterType = (d) => ({ ...(typeSize(d) ? { size: typeSize(d) } : {}), ...(d.attrs['font-weight'] ? { bold: d.attrs['font-weight'] === 'bold' } : {}) });

/** A letter or a number in a box marks a place in the piece; other boxed words tell a player something. */
const REHEARSAL = /^\s*([A-Z]|\d+)\s*$/;

/** `lead` is the top part, where the rehearsal letters are. */
function readDirection(el, report, where, lead) {
  const out = [];
  const placement = el.attrs.placement;
  const base = { ...(placement ? { placement } : {}), ...(el.attrs.system === 'only-top' || el.attrs.system === 'also-top' ? { system: true } : {}) };
  // Finale repeats a mark of the system over other staves, and says no more of the copy than that it is a tempo mark.
  const directive = el.attrs.directive === 'yes' && !base.system ? { directive: true } : {};
  const sound = child(el, 'sound');
  const playTempo = sound && sound.attrs.tempo ? { playTempo: Number(sound.attrs.tempo) } : {};
  let runs = null;
  const flushText = () => {
    if (runs && runs.length === 1 && !runs[0].enclosure && (runs[0].text || '').trim() === 'n') {
      const { italic = false, bold = false, size } = runs[0];
      out.push({ dynamic: 'n', italic, bold, ...(size ? { size } : {}), ...base }); // niente
    } else if (runs && runs.length === 1 && lead && runs[0].enclosure && REHEARSAL.test(runs[0].text || '')) out.push({ rehearsal: runs[0].text.trim(), ...base, ...(runs[0].size ? { size: runs[0].size, bold: Boolean(runs[0].bold) } : {}) });
    else if (runs && runs.some((r) => r.glyph || r.text.trim())) out.push({ text: runs, ...base, ...directive, ...playTempo });
    runs = null;
  };
  const types = childrenOf(el, 'direction-type');
  const texts = types.flatMap((dt) => childrenOf(dt, 'words'));
  for (const dt of types) {
    for (const d of dt.children) {
      const { type, number = '1' } = d.attrs;
      if (d.name === 'words' || d.name === 'symbol') {
        for (const run of readRuns(d, texts, report, where)) {
          if (/^keyboardPedal(Ped|Up)$/.test(run.glyph)) {
            flushText();
            out.push({ pedal: run.glyph === 'keyboardPedalPed' ? 'start' : 'stop', ...base });
          } else (runs = runs || []).push(run);
        }
        continue;
      }
      flushText();
      switch (d.name) {
        case 'dynamics':
          out.push({ dynamic: d.children.map((x) => (x.name === 'other-dynamics' ? x.text.trim() : x.name)).join(''), ...base });
          break;
        case 'wedge':
          if (type === 'continue') break;
          out.push(type === 'stop'
            ? { hairpin: 'stop', stop: true, id: `w${number}`, ...base }
            : { hairpin: type, start: true, id: `w${number}`, ...(d.attrs.niente === 'yes' ? { niente: true } : {}), ...base });
          break;
        case 'octave-shift':
          if (type === 'continue') break;
          out.push(type === 'stop' ? { ottava: 'stop', id: `o${number}` }
            : { ottava: `${num(d.attrs.size, 8)}${num(d.attrs.size, 8) === 8 ? 'v' : 'm'}${type === 'down' ? 'a' : 'b'}`, id: `o${number}` });
          break;
        case 'metronome': {
          const units = childrenOf(d, 'beat-unit').map((u) => LENGTHS[u.text.trim()]);
          const dots = childrenOf(d, 'beat-unit-dot').length;
          const per = childText(d, 'per-minute');
          if (units.length === 1 && per) out.push({ tempo: { beat: units[0], ...(dots ? { dotted: dots } : {}), bpm: per, ...metronomeSizes(d) }, ...base, ...playTempo });
          else if (units.length === 2) out.push({ tempo: { beat: units[0], equals: units[1], ...metronomeSizes(d) }, ...base });
          else report.add('metronome mark with an unusual form', where);
          break;
        }
        case 'rehearsal': out.push({ rehearsal: d.text.trim(), ...base, ...letterType(d), ...(d.attrs.enclosure ? { enclosure: d.attrs.enclosure } : {}) }); break;
        case 'bracket':
        case 'dashes':
          if (type !== 'continue') {
            out.push({
              line: type,
              id: `${d.name[0]}${number}`,
              dash: d.name === 'dashes' ? 'dashed' : d.attrs['line-type'] || 'solid',
              ...(d.attrs['line-end'] && d.attrs['line-end'] !== 'none' ? { end: d.attrs['line-end'] } : {}),
              ...base,
            });
          }
          break;
        case 'pedal': out.push({ pedal: type, ...base }); break;
        case 'segno': case 'coda': out.push({ navigation: d.name, ...base }); break;
        default: report.add(`direction ${d.name}`, where);
      }
    }
  }
  flushText();
  // `also-top` stands over its own staff as well.
  if (el.attrs.system === 'also-top') out.push(...out.filter((x) => x.text || x.tempo).map(({ system, ...own }) => own));
  return out;
}

/** The room over each staff but the first of its part, in tenths, as a layout element states it. */
const staffDistances = (el) => (el ? childrenOf(el, 'staff-layout') : [])
  .filter((l) => childText(l, 'staff-distance') !== undefined)
  .map((l) => [num(l.attrs.number, 1), num(childText(l, 'staff-distance'))]);

/** The staff a direction stands under: a text may be written for the upper staff of its part, but placed below the lower one. */
function staffUnder(el, staffCount, distances) {
  let staff = num(childText(el, 'staff'), 1);
  if (el.attrs.placement === 'above') return staff;
  const placed = childrenOf(el, 'direction-type').flatMap((t) => t.children)
    .find((d) => (d.name === 'words' || d.name === 'symbol') && d.attrs['default-y'] !== undefined);
  let y = placed ? num(placed.attrs['default-y']) : 0;
  for (; staff < staffCount; staff += 1) {
    const next = 40 + (distances.get(staff + 1) ?? STAFF_DISTANCE);
    if (y >= -next - 40) break;
    y += next;
  }
  return staff;
}

const staffIdOf = (partId, staff) => `${partId}-${staff}`;

/**
 * Finale writes the z of a buzz roll as a symbol of its own: it belongs to the
 * note that starts there on its staff, in its own voice if both have one.
 */
function takeBuzzRolls(m) {
  m.markers = m.markers.filter(({ beat, staff, voice, element: { text } }) => {
    if (!text || text.length !== 1 || text[0].glyph !== 'dynamicZ') return true;
    const starts = (e) => e.staff === staff && Math.abs(e.beat - beat) < EPS && e.notes.some((n) => (n.pitch || n.unpitched) && !n.hidden);
    const own = m.voices.get(voice) || [];
    const entry = [own, ...m.voices.values()].flat().find(starts);
    if (entry) entry.props.tremolo = 'buzz';
    return !entry;
  });
}

/** One part's measures: timed entries and directions per staff, in beats. */
function readPart(partEl, partId, report, grid, distances, lead) {
  let divisions = 1;
  let staffCount = 1;
  let symbol; // the sign at the left of the part's own staves
  let transpose = null;
  let spread = new Map(distances);
  const measures = partEl.children.filter((c) => c.name === 'measure').map((mEl, mi) => {
    const where = `${partId} m${mEl.attrs.number || mi + 1}`;
    const m = {
      voices: new Map(), markers: [], clefs: [], keys: [], times: [], where,
    };
    const g = grid[mi] || (grid[mi] = { number: mEl.attrs.text || mEl.attrs.number }); // `text` is the number to print
    if (mEl.attrs.implicit === 'yes') g.implicit = true;
    let pos = 0;
    let furthest = 0;
    let last = null; // the entry a <chord/> joins
    const graces = new Map(); // voice -> grace notes waiting for their note
    // Graces that no note of their own voice follows close its last note.
    const closeGraces = () => {
      for (const [v, mine] of graces) {
        const own = m.voices.get(v);
        if (own) {
          const end = own[own.length - 1];
          end.gracesAfter = [...(end.gracesAfter || []), ...mine];
          graces.delete(v);
        }
      }
    };
    let sinceNote = []; // directions written after `last`
    for (const el of mEl.children) {
      if (el.name === 'note' || el.name === 'backup' || el.name === 'forward') {
        // Written between two notes of one chord, a mark belongs to its onset.
        if (last && child(el, 'chord')) for (const x of sinceNote) x.beat -= last.dur;
        sinceNote = [];
      }
      if (el.name === 'attributes') {
        if (child(el, 'divisions')) divisions = num(childText(el, 'divisions'), 1);
        if (child(el, 'staves')) staffCount = Math.max(staffCount, num(childText(el, 'staves'), 1));
        const sign = child(el, 'part-symbol');
        if (sign && !symbol) symbol = { type: sign.text.trim(), top: num(sign.attrs['top-staff'], 1), bottom: num(sign.attrs['bottom-staff'], Infinity) };
        for (const a of el.children) {
          const staff = a.attrs.number ? num(a.attrs.number) : null;
          if (a.name === 'clef') {
            const name = clefName(a);
            if (name) m.clefs.push({ beat: pos, staff: staff || 1, clef: name });
            else report.add(`clef ${childText(a, 'sign')}${childText(a, 'line') || ''}`, where);
          } else if (a.name === 'key') {
            const fifths = childText(a, 'fifths');
            if (fifths === undefined) report.add('non-traditional key signature', where);
            else {
              const mode = childText(a, 'mode') || 'none';
              m.keys.push({ beat: pos, staff, signs: Math.abs(num(fifths)), key: KEYS[num(fifths) + 7] || 'C', mode: mode === 'none' ? undefined : mode, hidden: a.attrs['print-object'] === 'no' });
            }
          } else if (a.name === 'time') {
            const beats = childrenOf(a, 'beats').map((b) => b.text.trim());
            const types = childrenOf(a, 'beat-type').map((b) => num(b.text));
            if (!beats.length) report.add('time signature without a count (senza misura)', where);
            else if (types.some((t) => t !== types[0])) report.add('time signature with mixed denominators', where);
            else {
              const total = beats.join('+').split('+').reduce((s, b) => s + num(b), 0);
              m.times.push({
                staff,
                print: a.attrs['print-object'],
                meter: {
                  time: [total, types[0]],
                  ...(beats.join('+').includes('+') ? { timeText: beats.join('+') } : {}),
                  ...(a.attrs.symbol === 'common' || a.attrs.symbol === 'cut' ? { timeSymbol: a.attrs.symbol } : {}),
                },
              });
            }
          } else if (a.name === 'transpose') {
            transpose = {
              diatonic: num(childText(a, 'diatonic')),
              chromatic: num(childText(a, 'chromatic')) + 12 * num(childText(a, 'octave-change')),
            };
          } else if (a.name === 'staff-details') {
            // A staff can lose its lines by their number, or by hiding every one of them.
            const hidden = childrenOf(a, 'line-detail').filter((l) => l.attrs['print-object'] === 'no').length;
            const stated = childText(a, 'staff-lines');
            const lines = hidden && hidden >= num(stated, 5) ? 0 : stated;
            if (lines !== undefined) (m.staffLines = m.staffLines || []).push({ beat: pos, staff: staff || 1, lines: num(lines) });
            const size = childText(a, 'staff-size');
            if (size !== undefined) (m.staffSizes = m.staffSizes || []).push({ beat: pos, staff: staff || 1, size: num(size) / 100 });
          } else if (a.name === 'measure-style') {
            for (const s of a.children) if (s.name === 'multiple-rest') m.multiRest = num(s.text); else report.add(`measure style ${s.name}`, where);
          } else if (!['divisions', 'staves', 'instruments', 'part-symbol'].includes(a.name)) report.add(`attribute ${a.name}`, where);
        }
      } else if (el.name === 'backup') {
        pos -= num(childText(el, 'duration')) / divisions; last = null;
        closeGraces();
      } else if (el.name === 'forward') {
        pos += num(childText(el, 'duration')) / divisions; last = null;
      } else if (el.name === 'print') {
        // A layout holds for its own system; the next one starts from the defaults again.
        const fresh = el.attrs['new-system'] === 'yes' || el.attrs['new-page'] === 'yes';
        spread = new Map([...(fresh ? distances : spread), ...staffDistances(el)]);
      } else if (el.name === 'direction') {
        const beat = pos + num(childText(el, 'offset')) / divisions;
        const staff = staffUnder(el, staffCount, spread);
        const moved = staff !== num(childText(el, 'staff'), 1);
        for (const element of readDirection(el, report, where, lead)) {
          if (moved) element.placement = 'below';
          const mark = {
            beat, staff, element, wrap: OFFSET_RANGE / divisions, voice: childText(el, 'voice'),
          };
          m.markers.push(mark);
          sinceNote.push(mark);
        }
      } else if (el.name === 'barline') {
        const left = el.attrs.location === 'left';
        const style = childText(el, 'bar-style');
        const repeat = child(el, 'repeat');
        if (repeat) {
          if (repeat.attrs.direction === 'forward') g.repeatStart = true;
          else { g.repeatEnd = true; if (repeat.attrs.times) g.times = num(repeat.attrs.times); }
        } else if (OWN_BARLINES.has(BAR_STYLES[style]) && !left) m.barline = BAR_STYLES[style];
        else if (style && !left) g.barline = BAR_STYLES[style] || 'single';
        else if (style && left && BAR_STYLES[style] !== 'single') g.barlineLeft = BAR_STYLES[style];
        const ending = child(el, 'ending');
        if (ending) (g.endings = g.endings || []).push({ number: ending.attrs.number, type: ending.attrs.type, ...(ending.text.trim() ? { text: ending.text.trim() } : {}) });
        for (const s of ['segno', 'coda']) if (child(el, s)) m.markers.push({ beat: pos, staff: 1, element: { navigation: s } });
        if (child(el, 'fermata')) g.fermata = true;
      } else if (el.name === 'harmony') {
        report.add('chord symbol', where);
      } else if (el.name === 'note') {
        for (const c of el.children) if (!NOTE_KNOWN.has(c.name)) report.add(`note ${c.name}`, where);
        const voice = childText(el, 'voice') || '1';
        const staff = num(childText(el, 'staff'), 1);
        const isGrace = Boolean(child(el, 'grace'));
        // A run of grace chords may come out tagged as one chord; the beams still tell them apart.
        const isChord = Boolean(child(el, 'chord')) && !(isGrace && child(el, 'beam'));
        const dur = isGrace ? 0 : num(childText(el, 'duration')) / divisions;
        const restEl = child(el, 'rest');
        const typeName = childText(el, 'type');
        const dots = childrenOf(el, 'dot').length;
        const note = {};
        if (child(el, 'pitch')) note.pitch = pitchOf(child(el, 'pitch'), report, where);
        else if (child(el, 'unpitched')) {
          const u = child(el, 'unpitched');
          note.unpitched = `${childText(u, 'display-step') || 'B'}${childText(u, 'display-octave') || '4'}`;
        } else if (restEl && childText(restEl, 'display-step')) note.restAt = `${childText(restEl, 'display-step')}${childText(restEl, 'display-octave')}`;
        const wholeMeasure = restEl && (restEl.attrs.measure === 'yes' || (!typeName && pos < EPS));
        note.length = wholeMeasure ? beatsToLength(dur) : LENGTHS[typeName];
        if (!note.length) {
          note.length = beatsToLength(dur || 0.5);
          if (!isGrace) report.add('note without a written value', where);
        }
        if (dots && !wholeMeasure) note.dotted = dots === 1 ? true : dots;
        if (wholeMeasure) note.fullMeasure = true;
        const ties = childrenOf(el, 'tie').map((t) => t.attrs.type);
        for (const n of childrenOf(el, 'notations')) for (const t of childrenOf(n, 'tied')) if (!ties.includes(t.attrs.type)) ties.push(t.attrs.type);
        if (ties.includes('start') && ties.includes('stop')) note.tie = 'continue';
        else if (ties.includes('start')) note.tie = 'start';
        else if (ties.includes('stop')) note.tie = 'stop';
        if (ties.includes('let-ring')) note.letRing = true;
        const head = childText(el, 'notehead');
        if (head && head !== 'normal') note.notehead = head;
        const look = child(el, 'notehead') ? child(el, 'notehead').attrs : {};
        if (look.filled) note.filled = look.filled === 'yes';
        if (look.parentheses === 'yes') note.headParens = true;
        const acc = child(el, 'accidental');
        if (acc) {
          if (acc.attrs.parentheses === 'yes') note.accidental = 'parenthesized';
          else if (acc.attrs.cautionary === 'yes' || acc.attrs.editorial === 'yes') note.accidental = 'courtesy';
          else note.accidental = 'show';
        }
        if (el.attrs['print-object'] === 'no' || (restEl && dur <= LEFTOVER)) note.hidden = true;
        const join = isChord && last && last.isGrace === isGrace;
        const entry = join ? last : {
          beat: pos, dur, staff, voice, notes: [], props: {}, isGrace, ratio: [1, 1], tuplets: [], where, beams: [],
        };
        const tuplets = readNotations(el, { entry: entry.props, note }, m, report, where);
        entry.notes.push(note);
        if (!join) {
          const tm = child(el, 'time-modification');
          if (tm) entry.ratio = ratio(tm);
          entry.tuplets = tuplets;
          const stem = childText(el, 'stem');
          if (stem === 'none') entry.props.stem = 'none';
          else if (stem === 'up' || stem === 'down') entry.props.stem = stem;
          if (child(el, 'cue')) entry.props.cue = true;
          entry.beams = childrenOf(el, 'beam').map((b) => [num(b.attrs.number, 1), b.text.trim()]);
          readLyrics(el, entry.props);
          if (isGrace) {
            entry.slash = child(el, 'grace').attrs.slash === 'yes';
            graces.set(voice, [...(graces.get(voice) || []), entry]);
          } else {
            entry.graces = graces.get(voice) || []; graces.delete(voice);
            const list = m.voices.get(voice) || [];
            list.push(entry); m.voices.set(voice, list);
          }
          last = entry;
          pos += dur;
        } else if (staff !== entry.staff) note.staffShift = staff - entry.staff;
      } else if (!MEASURE_SKIPPED.has(el.name)) report.add(`measure ${el.name}`, where);
      if (pos > furthest) furthest = pos;
    }
    closeGraces();
    for (let k = 0; k < graces.size; k += 1) report.add('grace notes in a bar with no notes', where);
    takeBuzzRolls(m);
    m.blank = m.voices.size === 0;
    m.length = furthest;
    g.contentBeats = Math.max(g.contentBeats || 0, furthest);
    return m;
  });
  return {
    measures, staffCount, transpose, symbol: symbol || { type: staffCount > 1 ? 'brace' : 'none', top: 1, bottom: Infinity },
  };
}

const beamMark = (e) => {
  const beam = e.beams.find(([n]) => n === 1);
  return beam && (beam[1] === 'begin' ? 'start' : beam[1] === 'continue' ? 'continue' : 'end');
};

/** The marks of a beamed note: its place in the group, where further beams break, the side of its hook. */
function beamMarks(e) {
  const beam = beamMark(e);
  if (!beam) return {};
  const marks = { beam };
  const isHook = ([, t]) => t.endsWith(' hook');
  const breaks = e.beams.filter((b) => b[0] > 1 && (b[1] === 'begin' || isHook(b))).map(([n]) => n);
  if (breaks.length && beam !== 'start') marks.beamBreak = Math.min(...breaks);
  const hook = e.beams.find(isHook);
  if (hook) [marks.beamHook] = hook[1].split(' ');
  return marks;
}

function entryElement(e) {
  const notes = e.notes.map((n, i) => (i === 0 ? { ...n, ...e.props } : n));
  const first = notes[0];
  Object.assign(first, beamMarks(e));
  const graceList = (list) => list.map((g) => {
    const members = g.notes.map((n) => ({ ...n }));
    const lead = {
      ...members[0], ...g.props, type: g.slash ? 'acciaccatura' : 'appoggiatura',
    };
    if (members.length > 1) lead.chord = members.slice(1);
    return Object.assign(lead, beamMarks(g));
  });
  if (e.graces && e.graces.length) first.grace = graceList(e.graces);
  if (e.gracesAfter) first.graceAfter = graceList(e.gracesAfter);
  return notes.length === 1 ? first : notes;
}

/**
 * The duration is what sounds; the written value is only how it looks. A song
 * times a voice by adding up its lengths, so where that sum leaves the file's
 * positions (a mis-tagged tuplet, a free cadenza) `beats` puts it back. Inside
 * a bar rounding may pass, but every bar ends exactly at its barline: an error
 * carried over it would grow to the end of the piece.
 */
function keepTime(items, barBeats) {
  let clock = 0;
  items.forEach((it, i) => {
    const next = items[i + 1];
    const end = next ? next.beat : barBeats;
    const lead = Array.isArray(it.element) ? it.element[0] : it.element;
    const written = fractionToBeats(lead.length) * dotFactor(lead.dotted) * (it.ratio[1] / it.ratio[0]);
    const exact = Math.abs(clock + written - end) <= (next ? ROUNDING : 1e-9);
    if (!exact) lead.beats = Math.max(0, end - clock);
    clock += exact ? written : lead.beats;
  });
}

/**
 * The meters each bar states. A staff has a new signature where its own meter
 * or the look of it changes, or where the file insists (`print-object="yes"`);
 * other repeats say nothing. The bar's `time` stands for every staff but those
 * in `staffTimes`, which have their own, or none. A part that never names a meter
 * goes with the others.
 */
function readMeters(parts, barCount) {
  const staves = parts.flatMap(({ id, staffCount, measures }) => Array.from({ length: staffCount }, (_, k) => ({ id: staffIdOf(id, k + 1), staff: k + 1, measures })));
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  return Array.from({ length: barCount }, (_, mi) => {
    const news = new Map();
    for (const s of staves) {
      const { times = [] } = s.measures[mi] || {};
      const said = times.filter((t) => t.staff === null || t.staff === s.staff).pop();
      if (said) {
        news.set(s, said.print === 'yes' || !same(said.meter, s.meter) ? said : null);
        s.meter = said.meter;
      } else if (s.meter) news.set(s, null);
    }
    // Hidden only when no part prints it. Finale scores with one big
    // signature per family print it on an empty staff without lines.
    const stated = [...news.values()].filter(Boolean);
    const shown = stated.filter((t) => t.print !== 'no');
    const entry = (t) => (t ? { ...t.meter, ...(shown.some((x) => same(x.meter, t.meter)) ? {} : { timeHidden: true }) } : {});
    const common = entry(shown[0] || stated[0]);
    const own = [...news].map(([s, t]) => [s.id, entry(t)]).filter(([, e]) => common.time && !same(e, common));
    return { ...common, ...(own.length ? { staffTimes: Object.fromEntries(own) } : {}) };
  });
}

const hiddenRest = (beats) => ({ length: beatsToLength(beats), hidden: true });

/** What ends something, or stands at the barline itself, does not open a bar. */
const closing = ({ hairpin, line, ottava, pedal, navigation }) => Boolean(navigation) || [hairpin, line, ottava, pedal].includes('stop');

/**
 * Give both ends of a hairpin an id of their own. They pair up in the order of
 * the file, where offsets cannot move them past each other. A stop whose offset
 * overflowed is written too early, so its beat says where it belongs.
 */
function pairHairpins(partMeasures) {
  const rows = new Map();
  for (const m of partMeasures) {
    const wedges = m.markers.filter((x) => x.element.hairpin && !x.overflow);
    for (const x of m.markers.filter((o) => o.element.hairpin && o.overflow)) {
      const next = wedges.findIndex((o) => o.beat > x.beat);
      wedges.splice(next < 0 ? wedges.length : next, 0, x);
    }
    for (const { staff, element } of wedges) {
      const key = `${staff}|${element.id}`;
      if (!rows.has(key)) rows.set(key, { count: 0, open: [], stopped: false });
      const row = rows.get(key);
      if (element.start) {
        // A hairpin stored twice starts twice and then stops twice.
        if (row.stopped) row.open = [];
        row.count += 1;
        row.open.push(row.count);
      }
      row.stopped = Boolean(element.stop);
      // A stop without a start may belong to the next one, drawn from right to left.
      element.id += `.${element.start ? row.count : row.open.pop() || row.count + 1}`;
    }
  }
}

/**
 * Offsets are cut off at the full length of a short bar. Where a hairpin that
 * starts there has a dynamic inside, that is where it starts, and where the
 * hairpin before it ends.
 */
function placeCutHairpins(marks) {
  for (const start of marks.filter((x) => x.cut && x.element.start)) {
    const beside = marks.filter((x) => x.staff === start.staff && x.element.placement === start.element.placement);
    const stop = beside.find((x) => x.element.stop && x.element.id === start.element.id);
    const [inside] = beside.filter((x) => stop && x.element.dynamic !== undefined && x.at > start.at - EPS && x.at < stop.at - EPS).sort((a, b) => a.at - b.at);
    const { mi } = start;
    if (inside) for (const x of beside) if (x.cut && x.mi === mi) Object.assign(x, { mi: inside.mi, beat: inside.beat, at: inside.at });
  }
}

/**
 * Hand every mark to the bar it falls in. An offset may pass the bar end, and
 * counts the bar at its full length even where the bar holds less.
 */
function settleMarkers(partMeasures, measures, fullBeats) {
  const settled = [];
  let end = 0;
  const starts = measures.map((b) => { end += b.beats; return end - b.beats; });
  const final = partMeasures.length - 1;
  partMeasures.forEach((m, mi) => {
    for (const mark of m.markers) {
      // A position before the bar that fits the bar better one range up is an overflow.
      mark.overflow = mark.beat < -EPS && Math.abs(mark.beat + mark.wrap - measures[mi].beats) < -mark.beat;
      if (mark.overflow) mark.beat += mark.wrap;
    }
  });
  pairHairpins(partMeasures);
  partMeasures.forEach((m, from) => {
    for (const mark of m.markers) {
      let { beat } = mark;
      let mi = from;
      const { beats } = measures[mi];
      while (beat < -EPS && mi > 0) { mi -= 1; beat += measures[mi].beats; }
      // The beats missing from a pickup are its first ones.
      const missing = fullBeats[0] - beats;
      const opens = Math.abs(beat - beats) < EPS && Math.abs(beat - missing) < EPS && !closing(mark.element);
      if (mi === 0 && (beat > beats + EPS || opens) && beat < fullBeats[0] + EPS) beat -= missing;
      while (beat > fullBeats[mi] + EPS && mi < final) {
        beat -= fullBeats[mi];
        mi += 1;
        // Finale counts from the barline here, not from the first note, so the
        // room before that note (more with a new meter) is not time.
        const { time, timeHidden } = measures[mi];
        const lead = time && !timeHidden ? 0.6 : 0.25;
        beat = Math.max(0, beat - lead * Math.max(0, 1 - beat / measures[mi].beats));
      }
      const cut = Boolean(mark.element.hairpin) && beat > measures[mi].beats + EPS && beat > fullBeats[mi] - EPS;
      beat = Math.min(Math.max(0, beat), measures[mi].beats);
      settled.push({ ...mark, cut, mi, beat, at: starts[mi] + beat });
    }
  });
  placeCutHairpins(settled);
  for (const m of partMeasures) m.markers = [];
  for (const mark of settled) partMeasures[mark.mi].markers.push(mark);
}

/** An accidental written as a text of its own at a trill is that of the trill. */
function joinTrillAccidentals(m) {
  const entries = [...m.voices.values()].flat();
  m.markers = m.markers.filter(({ beat, staff, element }) => {
    const [run, more] = Array.isArray(element.text) ? element.text.filter((r) => r.glyph || r.text.trim()) : [];
    const [, name] = (run && !more && /^accidental(Sharp|Flat|Natural)$/.exec(run.glyph)) || [];
    // A trill may have no sign in the file, only its line.
    const trilled = name && entries.find((e) => e.staff === staff && Math.abs(e.beat - beat) < EPS && !e.notes.every((n) => n.hidden)
      && !e.props.ornamentAccidental && ([].concat(e.props.ornament).includes('trill') || [].concat(e.props.trillLine).includes('start')));
    if (trilled) trilled.props.ornamentAccidental = name.toLowerCase();
    return !trilled;
  });
}

const PARENS = { '(': 'left', ')': 'right', noteheadParenthesisLeft: 'left', noteheadParenthesisRight: 'right' };

/** Which parenthesis a text is that consists of nothing else. */
function parenthesisOf({ text }) {
  const [run, more] = Array.isArray(text) ? text.filter((r) => r.glyph || r.text.trim()) : [];
  return run && !more ? PARENS[run.glyph || run.text.trim()] : undefined;
}

/**
 * Finale writes parentheses as two marks. On one beat they enclose the dynamic
 * written between them, else the breath mark, the dynamic or the note there; on
 * two beats all the notes from the first to the last. With nothing to enclose
 * they are one text.
 */
function joinParentheses(part, measures) {
  const marks = part.measures.flatMap((m) => m.markers).sort((a, b) => a.at - b.at);
  const pairs = [];
  const open = new Map();
  for (const mark of marks) {
    const side = parenthesisOf(mark.element);
    if (side === 'right' && open.has(mark.staff)) pairs.push([open.get(mark.staff), mark]);
    if (side) open.delete(mark.staff);
    if (side === 'left') open.set(mark.staff, mark);
  }
  if (!pairs.length) return;
  let at = 0;
  const notes = part.measures.flatMap((m, mi) => {
    at += measures[mi].beats;
    return [...m.voices.values()].flat().filter((e) => e.notes.some((n) => (n.pitch || n.unpitched) && !n.hidden)).map((e) => ({ e, at: at - measures[mi].beats + e.beat }));
  });
  for (const [left, right] of pairs) {
    const here = (x) => Math.abs(x.at - left.at) < EPS;
    const own = notes.filter(({ e }) => e.staff === left.staff).sort((a, b) => a.at - b.at || (b.e.voice === left.voice) - (a.e.voice === left.voice));
    const first = own.find((x) => x.at > left.at - EPS);
    const last = own.filter((x) => x.at < right.at + EPS && x.e.voice === (first || x).e.voice).pop();
    const dynamics = marks.filter((x) => x.staff === left.staff && x.element.dynamic !== undefined && here(x));
    const between = dynamics.find((x) => marks.indexOf(x) > marks.indexOf(left) && marks.indexOf(x) < marks.indexOf(right));
    const breath = own.find((x) => here(x) && [].concat(x.e.props.articulation).some((a) => a === 'breath' || a === 'caesura'));
    const drop = [left, right];
    if (here(right) && (between || (!breath && dynamics.length))) (between || dynamics[0]).element.parens = true;
    else if (here(right) && breath) breath.e.props.signParens = true;
    else if (first && first === last && (here(first) || !here(right))) first.e.notes.forEach((n) => { n.headParens = true; });
    else if (first && last && first.at < last.at) {
      // The first note of a chord is its lowest, where Finale has the sign.
      const [start, end] = [(first.e.graces || [])[0] || first.e, (last.e.gracesAfter || []).slice(-1)[0] || last.e];
      start.notes[0].headParens = 'left';
      end.notes[0].headParens = 'right';
    } else {
      left.element.text = [...left.element.text, { text: ' ' }, ...right.element.text];
      drop.shift();
    }
    part.measures.forEach((m) => { m.markers = m.markers.filter((x) => !drop.includes(x)); });
  }
}

/** A staff without lines from first bar to last and without a visible note, there to make room. */
const isSpacer = (part) => part.staffCount === 1 && ((part.measures[0] || {}).staffLines || []).length > 0
  && part.measures.every((m) => (m.staffLines || []).every((l) => l.lines === 0)
    && [...m.voices.values()].every((list) => list.every((e) => e.notes.every((n) => n.hidden || (!n.pitch && !n.unpitched)))));

/**
 * One player cannot have two hairpins at once. Of a pair on a staff with one
 * voice, the one above belongs to the player over it, if that one plays there
 * without a hairpin, or with one that goes back in the same way: Finale tied it
 * to the staff it was nearer to. So does one that leads from a dynamic of
 * that player to his next, if the staff itself has none.
 */
function returnHairpins(parts, measures) {
  const starts = [];
  measures.reduce((at, m, mi) => { starts[mi] = at; return at + m.beats; }, 0);
  const hairpins = parts.map((part) => {
    const open = new Map();
    const pairs = [];
    part.measures.forEach((m, mi) => m.markers.filter((k) => k.element.hairpin).sort((p, q) => p.beat - q.beat).forEach((mark) => {
      const { id, start } = mark.element;
      const end = { mark, mi, at: starts[mi] + mark.beat };
      if (start) open.set(id, end);
      else if (open.has(id)) { pairs.push({ from: open.get(id), to: end }); open.delete(id); }
    }));
    return pairs;
  });
  const together = (h) => (o) => o !== h && o.from.at < h.to.at - EPS && h.from.at < o.to.at - EPS;
  const playing = (part, { from, to }) => part.measures.slice(from.mi, to.mi + 1).map((m, i) => [...m.voices.values()]
    .filter((list) => list.some((e) => e.notes.some((n) => (n.pitch || n.unpitched) && !n.hidden) && starts[from.mi + i] + e.beat < to.at - EPS && starts[from.mi + i] + e.beat + e.dur > from.at + EPS)).length);
  const dynamics = parts.map((part) => part.measures.flatMap((m, mi) => m.markers
    .filter((k) => k.element.dynamic !== undefined).map((k) => ({ at: starts[mi] + k.beat, above: k.element.placement === 'above' }))));
  const joins = ({ from, to }, i) => {
    const before = (d) => d.at > from.at - 1 - EPS && d.at < from.at + EPS;
    const after = (d) => d.at > to.at - 0.5 && d.at < to.at + 0.5;
    return [before, after].every((there) => dynamics[i - 1].some((d) => !d.above && there(d)) && !dynamics[i].some(there));
  };
  const above = ({ from }) => from.mark.element.placement === 'above';
  /** `second`: its staff gets another one back from the staff below. */
  const strays = (h, i, second) => {
    const [up, part] = [parts[i - 1], parts[i]];
    return above(h) && Boolean(up) && part.staffCount < 2 && up.staffCount < 2
      && (second || joins(h, i) || hairpins[i].some((o) => together(h)(o) && !above(o)))
      && hairpins[i - 1].filter(together(h)).every((o) => strays(o, i - 1, true))
      && playing(part, h).every((n) => n < 2) && playing(up, h).some((n) => n > 0);
  };
  // From the lowest staff up: one that goes back may send on the one that is there.
  for (let i = parts.length - 1; i > 0; i -= 1) {
    for (const h of hairpins[i].filter((o) => strays(o, i))) {
      for (const { mark, mi } of [h.from, h.to]) {
        const [from, to] = [parts[i].measures[mi], parts[i - 1].measures[mi]];
        from.markers = from.markers.filter((k) => k !== mark);
        mark.element = { ...mark.element, id: `${mark.element.id}-${parts[i].id}`, placement: 'below' };
        to.markers.push(mark);
      }
      hairpins[i - 1].push(h);
    }
  }
}

/**
 * A fingered tremolo can come as two short notes under one beam with hollow
 * heads, which leave the rest of the bar empty. Such pairs share the bar
 * equally; a mark at one of their notes goes along with it.
 */
function spreadHollowPairs(m, barBeats) {
  for (const list of m.voices.values()) {
    const share = barBeats / (list.length / 2); // beats to a pair
    const dotted = !Number.isInteger(Math.log2(share));
    const length = Object.values(LENGTHS).find((l) => Math.abs(fractionToBeats(l) * (dotted ? 1.5 : 1) - share) < EPS);
    const short = list.reduce((sum, e) => sum + e.dur, 0) < barBeats - ROUNDING;
    const hollow = list.every((e, i) => e.notes.every((n) => n.filled === false && !n.hidden)
      && beamMark(e) === (i % 2 ? 'end' : 'start') && e.beams.length === list[i - (i % 2)].beams.length);
    if (list.length % 2 || !short || !hollow || !length || share < 2) continue; // eslint-disable-line no-continue
    list.forEach((e, i) => {
      const beat = (i * share) / 2;
      for (const x of m.markers) if (!x.spread && x.staff === e.staff && Math.abs(x.beat - e.beat) < EPS) Object.assign(x, { beat, spread: true });
      e.props.tremolo = { strokes: e.beams.length, type: i % 2 ? 'stop' : 'start' };
      Object.assign(e, { beat, dur: share / 2, ratio: [2, 1], beams: [] });
      for (const n of e.notes) { Object.assign(n, { length, ...(dotted ? { dotted: true } : {}) }); delete n.filled; }
    });
  }
}

/** Put a staff's directions, clefs and keys into its first voice's stream. */
function withMarkers(items, markers) {
  const pending = [...markers].sort((a, b) => a.beat - b.beat);
  const out = [];
  let k = 0;
  for (const it of items) {
    while (k < pending.length && pending[k].beat < it.beat + it.dur - EPS) {
      const offset = pending[k].beat - it.beat;
      out.push({ marker: true, element: { ...pending[k].element, ...(offset > EPS ? { offset } : {}) } });
      k += 1;
    }
    out.push(it);
  }
  for (; k < pending.length; k += 1) out.push({ marker: true, element: { ...pending[k].element, atEnd: true } });
  return out;
}

function readStaffGroups(list, voiceIdsByPart, namesByPart) {
  const groups = [];
  const openGroups = new Map();
  for (const el of list.children) {
    if (el.name === 'part-group') {
      const { number = '1', type } = el.attrs;
      if (type === 'start') {
        openGroups.set(number, {
          type: childText(el, 'group-symbol') || 'none',
          barlines: (childText(el, 'group-barline') || 'yes') !== 'no',
          voiceIds: [],
          ...(childText(el, 'group-name') ? { name: childText(el, 'group-name') } : {}),
        });
      } else if (openGroups.has(number)) {
        const g = openGroups.get(number);
        openGroups.delete(number);
        if (g.voiceIds.length && (g.type !== 'none' || g.barlines)) groups.push(g);
      }
    } else if (el.name === 'score-part') {
      const ids = voiceIdsByPart.get(el.attrs.id) || [];
      for (const g of openGroups.values()) g.voiceIds.push(...ids);
      const info = namesByPart.get(el.attrs.id);
      if (!ids.length) continue; // eslint-disable-line no-continue
      const { type } = info.symbol;
      if (info.staffCount > 1) groups.push({ type, barlines: true, voiceIds: ids, ...(info.name || info.braceName ? { name: info.name || info.braceName } : {}), ...(info.abbreviation ? { abbreviation: info.abbreviation } : {}) });
      else if (type === 'bracket') groups.push({ type, voiceIds: ids });
    }
  }
  return groups;
}

const LINE_TYPES = {
  staff: 'staff', stem: 'stem', 'light barline': 'barline', 'heavy barline': 'heavyBarline', leger: 'ledger', wedge: 'wedge',
};

/** Weights of the lines, in tenths of a staff space in the file and staff spaces in a song. */
function readLineWidths(defaults) {
  const appearance = defaults && child(defaults, 'appearance');
  const widths = {};
  for (const el of appearance ? childrenOf(appearance, 'line-width') : []) {
    const name = LINE_TYPES[el.attrs.type];
    const tenths = Number(el.text);
    if (name && tenths > 0) widths[name] = Math.round(tenths * 100) / 1000;
  }
  return widths;
}

/** Type size of the lyrics, in staff spaces. */
function readLyricSize(defaults) {
  const font = defaults && child(defaults, 'lyric-font');
  const points = font ? num(font.attrs['font-size'], 0) : 0;
  return Math.round((points / pointsPerSpace) * 100) / 100;
}

/**
 * Where a file that numbers every bar wants the numbers: above or below the system.
 * Each part says so for itself in its first bar, and how the whole system has them.
 */
function readMeasureNumbers(parts) {
  const every = parts.flatMap((p) => childrenOf(p, 'measure').slice(0, 1)).flatMap((m) => childrenOf(m, 'print'))
    .flatMap((p) => childrenOf(p, 'measure-numbering')).filter((n) => n.text.trim() === 'measure');
  if (!every.length) return undefined;
  return every.some((n) => /bottom/.test(n.attrs.system)) ? 'below' : 'above';
}

/**
 * @param {string} xml - an uncompressed score-partwise MusicXML document
 * @returns {{ song: Object, report: { gaps: Array<{feature,count,first}> } }}
 */
export function importMusicXml(xml) {
  const root = parseXml(xml);
  const defaults = child(root, 'defaults');
  const scaling = defaults && child(defaults, 'scaling');
  // Text sizes are points in the file and staff spaces in a song.
  pointsPerSpace = scaling ? ((num(childText(scaling, 'millimeters'), 7) * 10) / num(childText(scaling, 'tenths'), 40)) * (72 / 25.4) : 4.96;
  if (root.name !== 'score-partwise') throw new Error(`Expected <score-partwise>, found <${root.name}>.`);
  const report = new Report();
  const grid = [];
  const partList = child(root, 'part-list');
  const info = new Map();
  for (const sp of childrenOf(partList, 'score-part')) {
    const name = child(sp, 'part-name');
    const abbr = child(sp, 'part-abbreviation');
    const clean = (t) => t.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
    // The -display element holds the name as printed, line breaks included.
    const shown = (el, display) => {
      if (!el || el.attrs['print-object'] === 'no') return '';
      const d = display && childrenOf(display, 'display-text').map((t) => t.text).join('');
      return clean(d || el.text);
    };
    info.set(sp.attrs.id, {
      name: shown(name, child(sp, 'part-name-display')),
      abbreviation: shown(abbr, child(sp, 'part-abbreviation-display')),
      // The printed name of a two-staff instrument belongs to its brace.
      braceName: name ? clean(name.text) : '',
    });
  }
  const distances = staffDistances(child(root, 'defaults'));
  const parts = childrenOf(root, 'part').map((p, i) => ({ id: p.attrs.id, ...readPart(p, p.attrs.id, report, grid, distances, i === 0) }));

  // The measure grid: a full bar, or its content where the bar is short or long.
  const meters = readMeters(parts, grid.length);
  let time = null;
  const fullBeats = [];
  const measures = grid.map((g, mi) => {
    if (meters[mi].time) time = meters[mi].time;
    const { contentBeats, ...rest } = { ...g, ...meters[mi] };
    // One look in every part is the bar's own; else only the parts that ask have it.
    const looks = parts.map((p) => p.measures[mi] && p.measures[mi].barline);
    if (looks[0] && looks.every((l) => l === looks[0])) rest.barline = looks[0];
    // Bars print as one rest only where every part asks for it.
    const multiRest = Math.min(...parts.map((p) => (p.measures[mi] && p.measures[mi].multiRest) || 0));
    if (multiRest > 1) rest.multiRest = multiRest;
    const nominal = time ? time[0] * (4 / time[1]) : contentBeats;
    const beats = contentBeats > EPS ? contentBeats : nominal;
    fullBeats.push(Math.max(beats, nominal));
    return { beats, ...rest };
  });
  for (const part of parts) {
    part.measures.forEach((m, mi) => spreadHollowPairs(m, measures[mi].beats));
    settleMarkers(part.measures, measures, fullBeats);
    part.measures.forEach(joinTrillAccidentals);
    joinParentheses(part, measures);
  }
  const shownParts = parts.filter((part) => !isSpacer(part));
  returnHairpins(shownParts, measures);
  const { heading, movements, footnotes, texts } = readPageTexts(root, shownParts, report, (d, beside) => readRuns(d, beside, report, 'page'));
  for (const { part, mi, beat, staff, element } of texts) part.measures[mi].markers.push({ beat, staff, element });
  for (const { mi, title } of movements) measures[mi].title = title;

  const voices = [];
  const voiceIdsByPart = new Map();
  let largeTime = 0; // times the normal size
  let carrier = false; // the next printed staff carries a large meter
  for (const part of parts) {
    const ids = [];
    voiceIdsByPart.set(part.id, ids);
    const first = part.measures[0] || {};
    if (isSpacer(part)) {
      const showsTime = part.measures.some((m) => m.times.some((t) => t.print !== 'no'));
      const size = Math.max(...(first.staffSizes || []).map((z) => z.size));
      if (showsTime && size > 1.2) { largeTime = Math.max(largeTime, size); carrier = true; }
      report.add('empty spacer staff left out', first.where);
      continue;
    }
    const meta = info.get(part.id) || {};
    meta.staffCount = part.staffCount;
    meta.symbol = part.symbol;
    for (let staff = 1; staff <= part.staffCount; staff += 1) {
      // Each MusicXML voice lives on the staff where it has most entries.
      const homes = new Map();
      for (const m of part.measures) {
        for (const [v, list] of m.voices) {
          const c = homes.get(v) || {};
          for (const e of list) c[e.staff] = (c[e.staff] || 0) + 1;
          homes.set(v, c);
        }
      }
      const home = (v) => Number(Object.entries(homes.get(v)).sort((a, b) => b[1] - a[1])[0][0]);
      const names = [...homes.keys()].filter((v) => home(v) === staff).sort((a, b) => Number(a) - Number(b));
      if (!names.length) names.push(null);
      const staffId = staffIdOf(part.id, staff);
      let opening = {};
      let mode = 'major';
      const slotNotes = names.map(() => []);
      part.measures.forEach((m, mi) => {
        const { beats } = measures[mi];
        if (m.barline && m.barline !== measures[mi].barline) (measures[mi].staffBarlines = measures[mi].staffBarlines || {})[staffId] = m.barline;
        // Finale writes tremolos out as a voice of invisible notes for playback.
        for (const v of names) {
          const list = m.voices.get(v);
          if (list && list.every((e) => e.notes.every((n) => n.hidden)) && list.some((e) => e.notes.some((n) => n.pitch))) {
            report.add('hidden playback-only notes left out', m.where);
            m.voices.delete(v);
          }
        }
        const busy = names.filter((v) => v !== null && m.voices.has(v));
        names.forEach((v, slot) => {
          const items = [];
          let at = 0;
          for (const e of (v !== null && m.voices.get(v)) || []) {
            if (e.beat - at > ROUNDING) items.push({ beat: at, dur: e.beat - at, ratio: [1, 1], tuplets: [], where: m.where, element: hiddenRest(e.beat - at) });
            // A chord moves whole; a member may also sit on another staff again.
            // So does a grace note, which may go with its own note or stay behind.
            for (const c of [e, ...(e.graces || []), ...(e.gracesAfter || [])]) {
              for (const n of c.notes) {
                const shift = c.staff - staff + (n.staffShift || 0);
                if (shift) n.staffShift = shift; else delete n.staffShift;
              }
            }
            items.push({ ...e, element: entryElement(e) });
            at = e.beat + e.dur;
          }
          if (beats - at > ROUNDING) {
            const whole = at === 0 && slot === 0 && busy.length === 0;
            // Only a part without any content rests here; what the file hides leaves the staff bare.
            items.push({
              beat: at,
              dur: beats - at,
              ratio: [1, 1],
              tuplets: [],
              where: m.where,
              element: whole ? { length: beatsToLength(beats), fullMeasure: true, ...(m.blank ? {} : { hidden: true }) } : hiddenRest(beats - at),
            });
          }
          keepTime(items, beats);
          // A harmonic or a fingering goes with its own voice, every other direction with the first.
          const markers = m.markers.filter((x) => x.staff === staff && Math.max(0, noteMarkOf(x.element) ? names.indexOf(x.voice) : 0) === slot);
          let stream = withMarkers(items, markers);
          if (slot === 0) {
            const own = (x) => x.staff === staff || x.staff === null;
            const clefs = m.clefs.filter(own);
            // The mode is stated where it changes.
            const keys = m.keys.filter(own).map((k) => {
              const keyMode = k.mode && k.mode !== mode ? k.mode : undefined;
              mode = k.mode || mode;
              return { ...k, keyMode };
            });
            if (mi === 0) {
              opening = {
                clef: (clefs.find((c) => c.beat < EPS) || {}).clef,
                keySignature: (keys.find((k) => k.beat < EPS) || {}).key,
                keyHidden: (keys.find((k) => k.beat < EPS) || {}).hidden,
                keyMode: (keys.find((k) => k.beat < EPS) || {}).keyMode,
                lines: ((m.staffLines || []).find((l) => l.staff === staff && l.beat < EPS) || {}).lines,
                size: ((m.staffSizes || []).find((l) => l.staff === staff && l.beat < EPS) || {}).size,
              };
            }
            const later = (x) => mi > 0 || x.beat > EPS;
            stream = withMarkers(items, [
              ...clefs.filter(later).map((c) => ({ beat: c.beat, element: { clef: c.clef } })),
              ...keys.filter(later).map((k) => ({ beat: k.beat, element: { keySignature: k.key, ...(k.keyMode ? { keyMode: k.keyMode } : {}), ...(k.hidden ? { hidden: true } : {}) } })),
              ...(m.staffLines || []).filter((l) => l.staff === staff && later(l)).map((l) => ({ beat: l.beat, element: { staffLines: l.lines } })),
              ...(m.staffSizes || []).filter((l) => l.staff === staff && later(l)).map((l) => ({ beat: l.beat, element: { staffSize: l.size } })),
              ...markers,
            ]);
          }
          slotNotes[slot].push(...nestTuplets(stream, report));
        });
      });
      names.forEach((v, slot) => {
        const id = slot === 0 ? staffId : `${staffId}-${slot + 1}`;
        ids.push(id);
        voices.push({
          id,
          staff: staffId,
          part: part.id,
          clef: opening.clef || 'treble',
          keySignature: opening.keySignature || 'C',
          ...(opening.keyHidden ? { keyHidden: true } : {}),
          ...(opening.keyMode ? { keyMode: opening.keyMode } : {}),
          ...(slot === 0 && part.staffCount === 1 && meta.name ? { name: meta.name } : {}),
          ...(slot === 0 && part.staffCount === 1 && meta.abbreviation ? { abbreviation: meta.abbreviation } : {}),
          ...(opening.lines !== undefined && opening.lines !== 5 ? { lines: opening.lines } : {}),
          ...(opening.size && opening.size !== 1 ? { size: opening.size } : {}),
          ...(carrier ? { largeTime: true } : {}),
          ...(staff < part.symbol.top || staff > part.symbol.bottom ? { extraStaff: true } : {}),
          ...(part.transpose ? { transpose: part.transpose } : {}),
          notes: slotNotes[slot],
        });
        carrier = false;
      });
    }
  }

  const work = child(root, 'work');
  const ident = child(root, 'identification');
  const creator = (type) => {
    const c = ident && childrenOf(ident, 'creator').find((x) => x.attrs.type === type);
    return c ? c.text.trim() : undefined;
  };
  const misc = ident && child(ident, 'miscellaneous');
  const subtitle = misc && childrenOf(misc, 'miscellaneous-field').find((f) => f.attrs.name === 'subtitle');
  const title = (work && childText(work, 'work-title')) || childText(root, 'movement-title');
  // What the page prints goes before what the file says about itself; of names, if it prints any.
  const named = heading.composer || heading.arranger || heading.lyricist;
  const names = Object.fromEntries(['composer', 'arranger', 'lyricist'].map((type) => [type, creator(type)]).filter(([, name]) => name));
  const lineWidths = readLineWidths(defaults);
  const lyricSize = readLyricSize(defaults);
  const measureNumbers = readMeasureNumbers(childrenOf(root, 'part'));
  const song = {
    ...(title ? { title } : {}),
    ...(!heading.title && subtitle && subtitle.text.trim() ? { subtitle: subtitle.text.trim() } : {}),
    ...(named ? {} : names),
    ...heading,
    ...(measures[0] && measures[0].time ? { timeSignature: measures[0].time } : {}),
    ...(largeTime ? { timeDisplay: 'large', timeSize: largeTime } : {}),
    ...(Object.keys(lineWidths).length ? { lineWidths } : {}),
    ...(lyricSize ? { lyricSize } : {}),
    ...(measureNumbers ? { measureNumbers } : {}),
    measures,
    voices,
    staffGroups: readStaffGroups(partList, voiceIdsByPart, info),
    ...(footnotes.length ? { footnotes } : {}),
  };
  return { song, report: { gaps: report.toJSON() } };
}
