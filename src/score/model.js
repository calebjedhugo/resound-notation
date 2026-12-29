/**
 * Song format -> score model: staves x bars, every entry with its bar, its
 * beat inside the bar, its true duration, and its noteheads as staff
 * positions. Pure data; layout and drawing read only this.
 *
 * Staff positions count half spaces up from the middle line, so 0 is the
 * middle line and 4 the top line.
 */
import { fractionToBeats, dotFactor, dotCount } from '../lib/durationSymbols.js';
import { isMarker } from '../lib/sliceVoiceByMeasure.js';
import { getKeySignature, keySigns } from '../lib/keySignatures.js';
import { inferClef } from '../lib/clefInference.js';
import { computeBeamGroups } from '../lib/beaming.js';
import { CUE } from './metrics.js';
import { TYPE } from './tempoText.js';
import { LAYER, layerOf, runsOf } from './texts.js';

const EPS = 1e-4;
const STEPS = {
  C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6,
};
// Diatonic index (octave * 7 + step) of each clef's middle line.
const CLEF_MIDDLE = {
  treble: 34, french: 36, soprano: 32, mezzo: 30, alto: 28, tenor: 26, baritone: 24, bass: 22, percussion: 34,
};
const OCTAVE_SUFFIX = {
  '8va': 7, '8vb': -7, '15ma': 14, '15mb': -14,
};
const PITCH = /^([A-G])(##|bb|#|b)?\/?(-?\d+)$/;

export function clefParts(clef) {
  const [base, suffix] = (clef || 'treble').split('-');
  if (CLEF_MIDDLE[base] === undefined) throw new Error(`Unknown clef "${clef}".`);
  return { base, suffix, middle: CLEF_MIDDLE[base] + (OCTAVE_SUFFIX[suffix] || 0) };
}

export function parsePitchName(name) {
  const m = PITCH.exec(name);
  if (!m) throw new Error(`Invalid pitch "${name}".`);
  return {
    step: m[1], alter: m[2] || '', octave: Number(m[3]), index: Number(m[3]) * 7 + STEPS[m[1]],
  };
}

const asList = (v) => (v === undefined || v === null ? [] : [].concat(v));

/** Written shape of a length string: head kind, flags, whether it has a stem. */
export function valueOf(length) {
  const whole = fractionToBeats(length) / 4;
  if (whole >= 2) return { head: whole >= 4 ? 'long' : 'breve', flags: 0, stem: false, whole };
  if (whole >= 1) return { head: 'whole', flags: 0, stem: false, whole };
  if (whole >= 0.5) return { head: 'half', flags: 0, stem: true, whole };
  return {
    head: 'black', flags: Math.max(0, Math.round(-Math.log2(whole)) - 2), stem: true, whole,
  };
}

/** The bar grid: `song.measures` when given, else derived from the voices. */
function buildBars(song, voices) {
  if (song.measures) {
    let at = 0;
    return song.measures.map((m, i) => {
      const bar = { ...m, index: i, start: at };
      at += m.beats;
      return bar;
    });
  }
  const lead = voices.find((v) => v.timeSignature) || voices[0];
  const total = Math.max(0, ...voices.map((v) => v.total));
  const changes = lead ? lead.markers.filter((m) => m.el.timeSignature) : [];
  const barlines = lead ? lead.markers.filter((m) => m.el.barline) : [];
  const endings = lead ? lead.markers.filter((m) => m.el.ending) : [];
  const bars = [];
  let time = lead ? lead.timeSignature : null;
  let at = 0;
  let isNew = Boolean(time);
  while (at < total - EPS || bars.length === 0) {
    const change = changes.find((c) => Math.abs(c.at - at) < EPS && c.at > EPS); // eslint-disable-line no-loop-func
    if (change) { time = change.el.timeSignature; isNew = true; }
    let beats = time ? time[0] * (4 / time[1]) : total - at;
    if (bars.length === 0 && song.pickupBeats) beats = song.pickupBeats;
    if (!time) {
      const next = barlines.find((b) => b.at > at + EPS); // eslint-disable-line no-loop-func
      if (next) beats = next.at - at;
    }
    if (!(beats > EPS)) beats = 4;
    const bar = {
      index: bars.length, start: at, beats, ...(isNew ? { time } : {}), ...(bars.length === 0 && song.pickupBeats ? { implicit: true } : {}),
    };
    isNew = false;
    bars.push(bar);
    at += beats;
  }
  for (const b of barlines) {
    const starts = bars.find((x) => Math.abs(x.start - b.at) < EPS);
    const ends = bars.find((x) => Math.abs(x.start + x.beats - b.at) < EPS);
    const kind = b.el.barline;
    if ((kind === 'repeat-start' || kind === 'repeat-both') && starts) starts.repeatStart = true;
    if ((kind === 'repeat-end' || kind === 'repeat-both') && ends) ends.repeatEnd = true;
    if (!kind.startsWith('repeat') && ends) ends.barline = kind;
  }
  for (const e of endings) {
    const { number, type } = e.el.ending;
    const bar = type === 'start' ? bars.find((x) => Math.abs(x.start - e.at) < EPS)
      : bars.find((x) => Math.abs(x.start + x.beats - e.at) < EPS);
    if (bar) (bar.endings = bar.endings || []).push({ number: String(number), type });
  }
  if (bars.length && !bars[bars.length - 1].barline && !bars[bars.length - 1].repeatEnd) bars[bars.length - 1].barline = song.voices ? 'final' : 'single';
  return bars;
}

/** Flatten one voice to timed events, unwrapping tuplets but keeping them. */
function walkVoice(voice) {
  const events = [];
  const markers = [];
  const tuplets = [];
  let at = 0;
  const visit = (list, scale, parents) => {
    for (const el of list) {
      if (!el) continue; // eslint-disable-line no-continue
      if (!Array.isArray(el) && el.tuplet) {
        const [a, n] = el.tuplet;
        const group = { el, entries: [], depth: parents.length, parent: parents[parents.length - 1] };
        tuplets.push(group);
        visit(el.notes, scale * (n / a), [...parents, group]);
      } else if (!Array.isArray(el) && isMarker(el)) {
        markers.push({ el, at: at + (el.offset || 0), order: events.length });
      } else {
        const notes = Array.isArray(el) ? el.filter(Boolean) : [el];
        const lead = notes.find((x) => x.length);
        if (!lead) continue; // eslint-disable-line no-continue
        const dur = lead.beats !== undefined ? lead.beats
          : fractionToBeats(lead.length) * dotFactor(lead.dotted) * scale;
        const ev = {
          el, notes, lead, at, dur, tuplets: parents,
        };
        parents.forEach((p) => p.entries.push(ev));
        events.push(ev);
        at += dur;
      }
    }
  };
  visit(voice.notes || [], 1, []);
  return { events, markers, tuplets, total: at };
}

function normalize(song) {
  if (Array.isArray(song)) return { voices: [{ id: '0', notes: song }] };
  if (!song.voices) {
    const { notes, ...rest } = song;
    return { ...rest, voices: [{ id: '0', notes }] };
  }
  return song;
}

/** Stem direction for heads at these staff positions, by the farthest one. */
export function stemDownFor(positions) {
  const hi = Math.max(...positions);
  const lo = Math.min(...positions);
  return hi + lo >= 0;
}

/** The same for a beam; when its outermost heads balance, the side with more heads decides. */
function beamStemDown(positions) {
  if (Math.max(...positions) + Math.min(...positions) !== 0) return stemDownFor(positions);
  return positions.filter((pos) => pos > 0).length >= positions.filter((pos) => pos < 0).length;
}

/** Does a group stand for one instrument? A brace does, and so does any group within one part. */
function isInstrument(group, voices) {
  if (group.type === 'brace') return true;
  const parts = new Set(voices.filter((v) => group.voiceIds.includes(v.id)).map((v) => v.part));
  return parts.size === 1 && !parts.has(undefined);
}

/**
 * @param {Array|Object} input - a song in the shared format (any level)
 * @returns {Object} the score model
 */
export function buildModel(input) {
  const song = normalize(input);
  const staves = [];
  const byKey = new Map();
  const voices = song.voices.map((v, vi) => {
    const id = v.id !== undefined ? v.id : String(vi);
    const key = v.staff !== undefined && v.staff !== null ? `s:${v.staff}` : `v:${vi}`;
    let staff = byKey.get(key);
    if (!staff) {
      staff = {
        index: staves.length, key: v.staff !== undefined ? v.staff : id, voices: [], clef: v.clef, keySignature: v.keySignature || song.keySignature || 'C', keyHidden: Boolean(v.keyHidden), keyMode: v.keyMode || 'major', lines: v.lines === undefined ? 5 : v.lines, size: v.size || 1, sizeChanges: [], bars: [],
      };
      byKey.set(key, staff);
      staves.push(staff);
    }
    if (!staff.name && v.name) staff.name = v.name;
    if (v.largeTime) staff.largeTime = true;
    if (v.extraStaff) staff.extra = true;
    if (!staff.abbreviation && v.abbreviation) staff.abbreviation = v.abbreviation;
    const voice = {
      id, staff, part: v.part, slot: staff.voices.length, timeSignature: v.timeSignature !== undefined ? v.timeSignature : song.timeSignature || null, notes: v.notes, ...walkVoice(v),
    };
    staff.voices.push(voice);
    return voice;
  });
  for (const s of staves) if (!s.clef) s.clef = inferClef(s.voices[0].notes);

  const bars = buildBars(song, voices);
  let meterBeats = Infinity;
  for (const b of bars) {
    if (b.time) meterBeats = b.time[0] * (4 / b.time[1]);
    b.meterBeats = meterBeats;
  }
  if (song.timeDisplay === 'large') bars.forEach((b) => { b.timeScale = song.timeSize || 2; });
  const groups = (song.staffGroups || []).map((g) => ({ ...g, instrument: isInstrument(g, voices) }));
  const barAt = (at) => {
    let lo = 0;
    let hi = bars.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1; // eslint-disable-line no-bitwise
      if (bars[mid].start <= at + EPS) lo = mid; else hi = mid - 1;
    }
    return lo;
  };

  for (const staff of staves) {
    staff.bars = bars.map((bar) => ({
      bar, staff, entries: [], markers: [], hairpins: [], clefChanges: [],
    }));
  }

  // Markers first: clefs, keys and octave lines decide staff positions.
  for (const staff of staves) {
    const clefs = [];
    const keys = [];
    const ottavas = [];
    for (const voice of staff.voices) {
      let openOttava = null;
      for (const m of voice.markers) {
        const { el } = m;
        // A mark at the very end of the piece, or of a bar, stays in it.
        // A dynamic there comes after the last note, just before the barline.
        const at = el.atEnd && el.dynamic !== undefined ? m.at - 2 * EPS : m.at;
        let bi = barAt(at);
        const closes = el.atEnd || el.stop || el.ottava === 'stop' || el.line === 'stop' || el.barline;
        if (closes && bi > 0 && Math.abs(bars[bi].start - at) < EPS) bi -= 1;
        const rec = {
          el, beat: Math.min(at - bars[bi].start, bars[bi].beats), at, bar: bi, staff, voice,
        };
        if (el.clef) clefs.push({ at: m.at, clef: el.clef });
        else if (el.keySignature) keys.push({ at: m.at, key: el.keySignature, shown: el.hidden ? 'C' : el.keySignature, hidden: Boolean(el.hidden), mode: el.keyMode });
        else if (el.staffLines !== undefined) (staff.lineChanges = staff.lineChanges || []).push({ at: m.at, lines: el.staffLines });
        else if (el.staffSize !== undefined) staff.sizeChanges.push({ at: m.at, size: el.staffSize });
        else if (el.ottava) {
          if (el.ottava === 'stop') { if (openOttava) { openOttava.end = m.at; openOttava = null; } }
          else { openOttava = { type: el.ottava, start: m.at, end: Infinity, rec }; ottavas.push(openOttava); }
          staff.bars[bi].markers.push(rec);
        } else if (!el.timeSignature && !el.barline && !el.ending) staff.bars[bi].markers.push(rec);
      }
    }
    const lookup = (list, field, first) => {
      list.sort((a, b) => a.at - b.at);
      return (at) => {
        let v = first;
        for (const c of list) { if (c.at <= at + EPS) v = c[field]; else break; }
        return v;
      };
    };
    staff.clefs = clefs;
    staff.clefAt = lookup(clefs, 'clef', staff.clef);
    staff.keyAt = lookup(keys, 'key', staff.keySignature);
    // A hidden key rules the accidentals but prints nothing.
    const shownKeyAt = lookup(keys, 'shown', staff.keyHidden ? 'C' : staff.keySignature);
    const keyHiddenAt = lookup(keys, 'hidden', staff.keyHidden);
    keys.forEach((k, i) => { k.mode = k.mode || (i ? keys[i - 1].mode : staff.keyMode); });
    const modeAt = lookup(keys, 'mode', staff.keyMode);
    const linesAt = lookup(staff.lineChanges || [], 'lines', staff.lines);
    const sizeAt = lookup(staff.sizeChanges, 'size', staff.size);
    // A percussion clef reads like a treble clef, counted from the bottom line:
    // E4 is the bottom line of a staff of any size, so the only line of one.
    staff.middleAt = (at) => {
      const { base, middle } = clefParts(staff.clefAt(at));
      const lines = linesAt(at);
      return base === 'percussion' && lines > 0 && lines < 5 ? middle - (lines === 1 ? 4 : 10 - 2 * lines) : middle;
    };
    staff.ottavas = ottavas;
    staff.ottavaAt = (at) => {
      const o = ottavas.find((x) => x.start <= at + EPS && at < x.end - EPS);
      return o ? OCTAVE_SUFFIX[o.type] || 0 : 0;
    };
    let prevKey = staff.keyHidden ? 'C' : staff.keySignature;
    let mode = staff.keyMode; // of the signature printed last
    staff.bars.forEach((sb, i) => {
      // The meter this bar states for the staff; only a staff with lines can show it.
      sb.meter = (bars[i].staffTimes && bars[i].staffTimes[staff.key]) || bars[i];
      if (sb.meter.time && !sb.meter.timeHidden && linesAt(bars[i].start) > 0) sb.timeShown = { ...sb.meter, timeScale: bars[i].timeScale };
      sb.size = sizeAt(bars[i].start);
      sb.clef = staff.clefAt(bars[i].start);
      sb.key = staff.keyAt(bars[i].start);
      sb.keyShown = shownKeyAt(bars[i].start);
      if (sb.keyShown !== prevKey && !keyHiddenAt(bars[i].start)) {
        const next = modeAt(bars[i].start);
        sb.keyChange = { from: prevKey, to: sb.keyShown, signs: keySigns(sb.keyShown, prevKey, { whole: next !== mode, onlyEmpty: song.keyCancel === 'empty' }) };
        bars[i].hasKeyChange = true;
        mode = next;
      }
      prevKey = sb.keyShown;
    });
  }

  // Entries.
  for (const staff of staves) {
    for (const voice of staff.voices) {
      for (const ev of voice.events) {
        const bi = barAt(ev.at);
        const { lead } = ev;
        const pitched = ev.notes.filter((n) => n.pitch || n.unpitched || n.position !== undefined);
        const hidden = ev.notes.every((n) => n.hidden);
        const entry = {
          id: `${staff.index}.${voice.slot}.${ev.at.toFixed(4)}`,
          ev, el: lead, staff, voice, bar: bi, beat: ev.at - bars[bi].start, at: ev.at, dur: ev.dur,
          rest: pitched.length === 0, hidden, fullMeasure: Boolean(lead.fullMeasure), value: lead.fullMeasure ? valueOf('1/1') : valueOf(lead.length),
          dots: dotCount(lead.dotted), cue: Boolean(lead.cue), scale: lead.cue ? CUE : 1, tuplets: ev.tuplets, articulations: [...new Set(asList(lead.articulation))], ornaments: asList(lead.ornament),
          // Found out later. All are named here, as notes of one shape are read much faster.
          notes: undefined, crossStaff: undefined, graces: undefined, forced: undefined, alone: undefined, rank: undefined, likeOthers: undefined, handSide: undefined, stemSide: undefined, crossed: undefined, beam: undefined, pair: undefined, split: undefined, restPos: undefined, trillLine: undefined,
          sys: undefined, x: undefined, dx: undefined, room: undefined, top: undefined, bottom: undefined, heads: undefined, headW: undefined, axis: undefined, signs: undefined, dotPlaces: undefined, dotX: undefined, dotsAt: undefined,
          stemDown: undefined, stemX: undefined, stemTip: undefined, outerTip: undefined, tremoloInk: undefined, rolls: undefined, tieAbove: undefined, tieBelow: undefined, harmonic: undefined, diamond: undefined, marksUp: undefined, marksBetween: undefined, marksNear: undefined, stack: undefined, accented: undefined,
        };
        ev.entry = entry;
        const shifted = (n) => (n.staffShift && staves[staff.index + n.staffShift]) || staff;
        // An octave line counts for its own staff's voices, not for notes that cross over to or from it.
        const octaves = (on, at) => (on === staff ? staff.ottavaAt(at) : 0);
        entry.notes = pitched.map((n) => {
          const target = shifted(n);
          const note = { src: n, staff: target, head: n.notehead || (n.position !== undefined ? 'x' : undefined), tie: n.tie, hidden: Boolean(n.hidden) };
          if (n.position !== undefined) note.pos = n.position - 5;
          else {
            const p = parsePitchName(n.pitch || n.unpitched);
            note.pos = p.index - target.middleAt(ev.at) - (n.pitch ? octaves(target, ev.at) : 0);
            if (n.pitch) Object.assign(note, { step: p.step, alter: p.alter, octave: p.octave, pitch: n.pitch });
          }
          return note;
        }).sort((a, b) => (b.staff.index - a.staff.index) || (a.pos - b.pos));
        entry.crossStaff = entry.notes.some((n) => n.staff !== staff);
        entry.graces = [...asList(lead.grace).map((g) => ({ g })), ...asList(lead.graceAfter).map((g) => ({ g, after: true }))].map(({ g, after }) => ({
          type: g.type || 'appoggiatura',
          after,
          hidden: [g, ...asList(g.chord)].every((n) => n.hidden),
          value: valueOf(g.length || '1/8'),
          cueScale: entry.scale,
          src: g,
          notes: [g, ...asList(g.chord)].filter((n) => n.pitch || n.unpitched).map((n) => {
            const p = parsePitchName(n.pitch || n.unpitched);
            const at = after ? ev.at + ev.dur - 2 * EPS : ev.at;
            const on = shifted(n);
            return {
              src: n, staff: on, head: n.notehead, pos: p.index - on.middleAt(at) - octaves(on, at), step: p.step, alter: p.alter, octave: p.octave, pitch: n.pitch,
            };
          }).sort((a, b) => a.pos - b.pos),
        }));
        beamGraces(entry.graces.filter((g) => !g.after && !g.hidden));
        beamGraces(entry.graces.filter((g) => g.after && !g.hidden));
        if (lead.restAt) entry.restPos = parsePitchName(lead.restAt).index - staff.middleAt(ev.at);
        staff.bars[bi].entries.push(entry);
      }
    }
  }

  staves.forEach((staff) => {
    staff.bars.forEach(shrinkCueMarks);
    restoreLines(staff, bars);
    showClefs(staff, staves, bars, groups);
    stopLines(staff, bars);
    coverOttavas(staff);
  });
  voices.forEach(shareHeads);

  // Voices visible together in a bar push stems apart; alone, stems are free.
  const said = voices.some((v) => v.events.some((ev) => stated(ev.entry)));
  for (const staff of staves) {
    for (const sb of staff.bars) {
      const active = [...new Set(sb.entries.filter((e) => !e.hidden).map((e) => e.voice.slot))].sort();
      sb.polyphonic = active.length > 1;
      const sounding = new Set(sb.entries.filter((e) => !e.hidden && !e.rest).map((e) => e.voice.slot));
      for (const e of sb.entries) {
        if (sb.polyphonic) e.forced = active.indexOf(e.voice.slot) % 2 === 0 ? 'up' : 'down';
        e.alone = sounding.size <= 1;
        e.rank = active.indexOf(e.voice.slot);
      }
      if (sb.polyphonic && said) followStatedStems(sb);
      sb.silent = sb.entries.every((e) => e.rest && (e.fullMeasure || e.hidden) && e.graces.every((g) => g.hidden));
      sb.empty = sb.silent && sb.markers.length === 0;
    }
  }

  for (const voice of voices) { beamVoice(voice, bars); pairTremolos(voice); }
  const pitched = pitchedNotes(staves, bars);
  staves.forEach(markRung);
  for (const staff of staves) resolveAccidentals(staff, pitched);
  voices.forEach(placeVisitors);
  followStemsOnOneLine(staves);
  assignStems(voices);
  followCrossedNotes(staves);

  return {
    song, staves, voices, bars, groups,
  };
}

/**
 * Dynamics and words of cue notes are as small as these: marks at a beat where
 * the staff has nothing but cues, or before the next cue. Rests of the staff's own
 * music do not count, and marks of the tempo or the form never belong to a cue.
 */
function shrinkCueMarks(sb) {
  if (!sb.entries.some((e) => e.cue)) return;
  const shown = sb.entries.filter((e) => !e.hidden && (e.cue || !e.rest)).sort((a, b) => a.beat - b.beat);
  for (const m of sb.markers) {
    const here = shown.filter((e) => e.beat <= m.beat + EPS && e.beat + e.dur > m.beat + EPS);
    const owners = here.length ? here : [shown.find((e) => e.beat > m.beat) || shown[shown.length - 1]];
    if (!owners.every((e) => e && e.cue)) continue; // eslint-disable-line no-continue
    m.scale = CUE;
    const { el } = m;
    if ((el.text !== undefined || el.expression !== undefined) && layerOf(el) < LAYER.tempo) {
      m.el = { ...el, text: runsOf(el).map((r) => ({ ...r, size: (r.size ?? TYPE.usual) * CUE })) };
    }
  }
}

/** The size of a staff on one line of music: it never changes there, and the smaller one leaves every bar its room. */
export const sizeOn = (staff, first, last) => (staff.sizeChanges.length ? Math.min(...staff.bars.slice(first, last + 1).map((b) => b.size)) : staff.size);

/** How many lines a staff has at a beat of the piece. */
export const linesOf = (staff, at) => (staff.lineChanges || []).reduce((n, c) => (c.at <= at + EPS ? c.lines : n), staff.lines);
/** The first and the last onset that each octave line covers; the line itself where it covers nothing. */
function coverOttavas(staff) {
  const onsets = staff.bars.flatMap((sb) => sb.entries).filter((e) => !e.rest && !e.hidden).map((e) => e.at);
  for (const o of staff.ottavas) {
    const covered = onsets.filter((at) => at > o.start - EPS && at < o.end - EPS);
    o.first = covered.length ? Math.min(...covered) : o.start;
    o.last = covered.length ? Math.max(...covered) : Math.max(o.start, o.end - 2 * EPS);
  }
}

/**
 * One line cannot show a pitch: notes off that line, in a clef with pitches,
 * bring the five lines back from the first of them to the end of their bar.
 */
function restoreLines(staff, bars) {
  const changes = staff.lineChanges || [];
  const added = staff.bars.flatMap((sb, i) => {
    const { start } = bars[i];
    if (linesOf(staff, start) !== 1 || clefParts(staff.clefAt(start)).base === 'percussion') return [];
    const at = Math.min(...sb.entries.filter((e) => !e.hidden && e.notes.some((n) => n.staff === staff && n.pitch && n.pos !== 0)).map((e) => e.at));
    if (at === Infinity) return [];
    const next = bars[i + 1];
    return [{ at, lines: 5, forNotes: true }, ...(next && linesOf(staff, next.start) === 1 ? [{ at: next.start, lines: 1 }] : [])];
  });
  if (added.length) staff.lineChanges = [...changes, ...added].sort((a, b) => a.at - b.at);
}

/**
 * A chord reaches onto another staff and doubles a note there of that staff's
 * own voice: one head serves both, and it belongs to that voice.
 */
function shareHeads(voice) {
  for (const { entry: e } of voice.events) {
    const own = e.notes.filter((n) => n.staff === e.staff);
    if (!e.crossStaff || !own.length) continue; // eslint-disable-line no-continue
    const same = (n, m) => m.staff === n.staff && m.pos === n.pos && m.alter === n.alter && !m.hidden && (!n.tie || m.tie === n.tie);
    const doubled = (n) => n.staff.bars[e.bar].entries.some((o) => !o.hidden && Math.abs(o.at - e.at) < EPS && o.value.head === e.value.head && o.dots === e.dots && o.notes.some((m) => same(n, m)));
    e.notes = e.notes.filter((n) => n.staff === e.staff || !doubled(n));
    e.crossStaff = e.notes.length > own.length;
  }
}

/**
 * Where a staff prints its clef. It has none while it has no lines, nor on one
 * line, unless the clef is for percussion or tells the staves of one instrument
 * apart. A clef that differs from the last one shown comes with the lines.
 * `reads` says what a bar brings first on a staff that can show it: a clef
 * (null), or pitches, and then the clef they are read in.
 */
function showClefs(staff, staves, bars, groups) {
  const mates = groups.filter((g) => g.instrument && staff.voices.some((v) => g.voiceIds.includes(v.id)))
    .some((g) => g.voiceIds.some((id) => !staff.voices.some((v) => v.id === id)));
  const bare = (at) => {
    const n = linesOf(staff, at);
    return n === 0 || (n === 1 && !mates && clefParts(staff.clefAt(at)).base !== 'percussion');
  };
  let shown;
  staff.bars.forEach((sb, i) => {
    const { start, beats } = bars[i];
    const inside = [...staff.clefs, ...(staff.lineChanges || [])].map((c) => c.at).filter((at) => at > start + EPS && at < start + beats - EPS);
    sb.clefless = bare(start);
    for (const at of [start, ...new Set(inside)].sort((a, b) => a - b)) {
      const clef = staff.clefAt(at);
      if (bare(at) || clef === shown) continue; // eslint-disable-line no-continue
      const back = i > 0 || at > start ? bare(at - 2 * EPS) : false;
      if (at > start) sb.clefChanges.push({ beat: at - start, clef, back });
      else if (back) sb.clefBack = clef;
      else if (i) sb.clefBefore = clef;
      shown = clef;
    }
    if (!staff.lineChanges && !bare(start)) return;
    // Notes where the file has no lines are drawn on five; on a single line they show no pitch.
    const at = Math.min(...staves.flatMap((s) => s.bars[i].entries).filter((e) => !e.hidden && e.notes.some((n) => n.staff === staff && n.pitch && !n.hidden) && !(linesOf(staff, e.at) === 1 && bare(e.at))).map((e) => e.at));
    const printed = sb.clefBack || sb.clefBefore ? start : Math.min(...sb.clefChanges.map((c) => start + c.beat));
    if (printed < Infinity && printed <= at + EPS) sb.reads = null;
    else if (at < Infinity) sb.reads = staff.clefAt(at);
  });
}

/**
 * A short barline after notes on five lines says that these have ended: they
 * stop after the last note, and the middle line alone runs on. So they do where
 * no barline parts the bar from one on a single line.
 */
function stopLines(staff, bars) {
  staff.bars.forEach((sb, i) => {
    const { start, beats, barline, staffBarlines, repeatEnd } = bars[i];
    const look = (staffBarlines || {})[staff.key] || barline;
    const next = staff.bars[i + 1];
    const ended = look === 'short' || (look === 'none' && next && linesOf(staff, start + beats) === 1);
    sb.linesStop = ended && !repeatEnd && linesOf(staff, start + beats - 2 * EPS) === 5 && !(next && next.clefBefore);
  });
}

/** The stem direction the song gives a note, if any. */
const stated = (e) => (!e.rest && (e.el.stem === 'up' || e.el.stem === 'down') ? e.el.stem : null);
const opposite = (side) => (side === 'up' ? 'down' : 'up');

/**
 * Two voices in one bar of a song that states its stems: the stem says which
 * voice a note is, not the order of the voices. A note without a stem of its
 * own goes by pitch against the notes it sounds with, then takes the side they
 * leave free, then follows its own voice. Rests keep the voice order.
 */
function followStatedStems(sb) {
  const notes = sb.entries.filter((e) => !e.hidden && !e.rest);
  const span = (e, staff) => {
    const at = e.notes.filter((n) => n.staff === staff).map((n) => n.pos);
    return at.length ? [Math.min(...at), Math.max(...at)] : null;
  };
  /** 1 when all of a is above all of b, -1 when below, else 0. */
  const above = (a, b) => {
    const [p, q] = [span(a, a.staff), span(b, a.staff)];
    if (!p || !q) return 0;
    return p[0] > q[1] ? 1 : p[1] < q[0] ? -1 : 0;
  };
  const LATE = 1e-3; // tuplets leave tiny gaps between voices
  const against = (e) => notes.filter((o) => o.voice !== e.voice && o.at < e.at + e.dur - LATE && o.at + o.dur > e.at + LATE);
  const byPitch = (e) => {
    const sides = new Set(against(e).map((o) => above(e, o)));
    return sides.size !== 1 || sides.has(0) ? null : sides.has(1) ? 'up' : 'down';
  };
  const roles = notes.map((e) => {
    if (stated(e) || byPitch(e)) return stated(e) || byPitch(e);
    const others = against(e);
    const taken = new Set(others.map(stated).filter(Boolean));
    if (taken.size === 1) return opposite([...taken][0]);
    const own = notes.filter((o) => o.voice === e.voice && stated(o));
    const near = own.filter((o) => o.at < e.at).pop() || own[0];
    return near && !others.length ? stated(near) : e.forced;
  });
  // Stems that all point one way tell no voices apart: pitch, then voice order.
  const split = notes.map((e, i) => !stated(e) || against(e).some((o) => roles[notes.indexOf(o)] !== roles[i]));
  notes.forEach((e, i) => {
    e.forced = split[i] ? roles[i] : byPitch(e) || e.forced;
    e.stemSide = !split[i];
    const beside = stated(e) ? [] : against(e).map(stated).filter(Boolean);
    e.likeOthers = beside.length > 0 && beside.every((side) => side === e.forced); // no stem tells it from the notes it sounds with
    // A third voice has no side of its own: its marks go as in a single voice.
    if (e.rank > 1 && stated(e)) { e.alone = true; e.stemSide = true; }
  });
  // Where the voices cross, each tie still curves away from the other head.
  for (const e of notes) {
    e.crossed = notes.some((o) => o.voice !== e.voice && Math.abs(o.at - e.at) < LATE && o.forced !== e.forced && above(e, o) === (e.forced === 'up' ? -1 : 1));
  }
}

/** Grace notes beam in the groups the song marks; without marks, all together. */
function beamGraces(list) {
  const marked = list.some((g) => g.src.beam);
  let group = [];
  const close = () => { const beam = group; if (beam.length > 1) beam.forEach((g) => { g.beam = beam; }); group = []; };
  for (const g of list) {
    const joins = g.value.flags > 0 && (!marked || g.src.beam);
    if (!joins || g.src.beam === 'start') close();
    if (joins) group.push(g);
    if (g.src.beam === 'end') close();
  }
  close();
}

/** Beam groups: the song's own `beam` marks, or the meter's default. */
function beamVoice(voice, bars) {
  const entries = voice.events.map((e) => e.entry);
  voice.beams = [];
  const add = (list) => {
    if (list.length < 2) return;
    const beam = { entries: list, voice };
    list.forEach((e) => { e.beam = beam; });
    voice.beams.push(beam);
  };
  if (entries.some((e) => e.el.beam)) {
    let open = null;
    for (const e of entries) {
      const b = e.el.beam;
      if (b === 'start') { if (open) add(open); open = [e]; }
      else if (open && (b === 'continue' || b === 'end')) {
        open.push(e);
        if (b === 'end') { add(open); open = null; }
      } else if (open && !e.rest) { add(open); open = null; }
    }
    if (open) add(open);
    return;
  }
  let time = voice.timeSignature;
  bars.forEach((bar, bi) => {
    time = voice.staff.bars[bi].meter.time || time;
    if (!time) return;
    const inBar = voice.staff.bars[bi].entries.filter((e) => e.voice === voice);
    const plain = inBar.filter((e) => !e.tuplets.length);
    if (plain.length === inBar.length && plain.every((e) => e.value.flags <= 3)) {
      // Whole notes and longer count as rests here; `position` notes need a pitch.
      const groups = computeBeamGroups(plain.map((e) => (e.value.stem ? { ...e.ev.lead, pitch: e.rest ? undefined : 'C5' } : { ...e.ev.lead, length: '1/1' })), time, {});
      groups.forEach((g) => add(g.map((i) => plain[i])));
    } else {
      // Beside tuplets, or shorter than a 32nd: beam within each beat.
      const beat = time[1] >= 8 && time[0] % 3 === 0 ? 12 / time[1] : 4 / time[1];
      let run = [];
      for (const e of inBar) {
        const joins = !e.tuplets.length && !e.rest && e.value.flags > 0;
        if (run.length && (!joins || Math.floor(e.beat / beat + EPS) !== Math.floor(run[0].beat / beat + EPS))) { add(run); run = []; }
        if (joins) run.push(e);
      }
      add(run);
    }
    // Tuplets beam within themselves.
    for (const t of new Set(inBar.flatMap((e) => e.tuplets.filter((x) => x.depth === e.tuplets.length - 1)))) {
      let run = [];
      for (const ev of t.entries) {
        if (ev.entry.value.flags > 0 && !ev.entry.rest) run.push(ev.entry); else { add(run); run = []; }
      }
      add(run);
    }
  });
}

/**
 * Two notes in tremolo share their strokes like the notes of a beam, so they
 * are one: `e.pair` on both of them, `floats` where there are no stems to join.
 */
function pairTremolos(voice) {
  const entries = voice.events.map((ev) => ev.entry);
  const half = (e, type) => e && !e.rest && !e.hidden && e.el.tremolo && e.el.tremolo.type === type;
  const leaveBeam = (e) => {
    if (!e.beam) return;
    const { beam } = e;
    e.beam = undefined;
    beam.entries = beam.entries.filter((o) => o !== e);
    if (beam.entries.length > 1) return;
    beam.entries.forEach((o) => { o.beam = undefined; });
    voice.beams.splice(voice.beams.indexOf(beam), 1);
  };
  entries.forEach((from, i) => {
    const to = entries[i + 1];
    if (!half(from, 'start') || !half(to, 'stop')) return;
    const floats = [from, to].some((e) => !e.value.stem || e.el.stem === 'none');
    from.pair = { from, to, strokes: from.el.tremolo.strokes, joined: !floats && from.value.head === 'half', floats };
    to.pair = from.pair;
    if (from.beam && from.beam === to.beam && !floats) return;
    [from, to].forEach(leaveBeam);
    const beam = { entries: [from, to], voice, floats };
    voice.beams.push(beam);
    from.beam = beam;
    to.beam = beam;
  });
}

/** The shown notes with a pitch, bar by bar and by the staff they are printed on, whichever voice plays them. */
function pitchedNotes(staves, bars) {
  return bars.map((_, bi) => {
    const on = new Map(staves.map((s) => [s, []]));
    for (const s of staves) {
      for (const e of s.bars[bi].entries) for (const n of e.notes) if (n.pitch && !n.hidden) on.get(n.staff).push({ beat: e.beat, voice: e.voice, n });
    }
    return on;
  });
}

/**
 * Where a note left to ring runs into the same written note among those that start
 * as it ends (`next`, its own voice first), with no other sign: it reads as tied
 * to it. Of two voices on a staff each keeps to its own notes.
 */
export function rungInto(e, n, next) {
  const own = !e.alone && next.some((o) => o.voice === e.voice);
  for (const o of next) {
    const toNote = (!own || o.voice === e.voice) && o.notes.find((q) => n.pitch && q.staff === n.staff && q.pos === n.pos && q.step === n.step && (q.pitch === n.pitch || !q.accidental));
    if (toNote) return { to: o, toNote };
  }
  return { to: null };
}

/** Marks the notes that such a tie leads to at the same pitch, but not in a new key: they need no accidental. */
function markRung(staff) {
  const entries = staff.bars.flatMap((sb) => sb.entries).filter((e) => !e.hidden && !e.rest);
  for (const e of entries) for (const n of e.notes) {
    if (!n.src.letRing) continue; // eslint-disable-line no-continue
    const next = entries.filter((o) => Math.abs(o.at - e.at - e.dur) < EPS).sort((a, b) => (b.voice === e.voice) - (a.voice === e.voice));
    const { to, toNote } = rungInto(e, n, next);
    if (to && toNote.pitch === n.pitch && !(to.bar !== e.bar && staff.bars[to.bar].keyChange)) toNote.rung = true;
  }
}

/**
 * Which notes print an accidental: those whose alteration is not the only one
 * in force on their line. A line starts each bar with that of the key; struck
 * notes put their own in its place. A tied-in note prints none, but leaves its
 * own in force beside the others, so that the next struck note says which holds.
 * A note counts on the staff where it is printed, whichever voice plays it.
 * Each voice on that staff also shows an accidental of its own once, even if
 * another voice has just shown the same one.
 */
function resolveAccidentals(staff, pitched) {
  const NAMES = {
    '': 'natural', '#': 'sharp', b: 'flat', '##': 'doubleSharp', bb: 'doubleFlat',
  };
  const tiedIn = (n) => (n.tie === 'stop' || n.tie === 'continue' || n.rung) && !n.src.accidental;
  staff.bars.forEach((sb, bi) => {
    const key = getKeySignature(sb.key);
    const inKey = (step) => (key.accidentals.includes(step) ? (key.type === 'sharp' ? '#' : 'b') : '');
    const seen = [];
    for (const e of sb.entries) {
      for (const g of e.graces) for (const n of g.notes) if (n.pitch && !g.hidden) seen.push({ beat: e.beat - (g.after ? -e.dur + EPS : EPS), grace: g, voice: e.voice, n });
    }
    seen.push(...pitched[bi].get(staff));
    seen.sort((a, b) => a.beat - b.beat);
    const chords = [];
    for (const s of seen) {
      const last = chords[chords.length - 1];
      if (last && last[0].grace === s.grace && s.beat - last[0].beat < EPS / 2) last.push(s); else chords.push([s]);
    }
    const memory = new Map(); // line by line, the staff's own and one for each voice on it
    const placesOf = ({ voice, n }) => ['staff', voice.id].map((of) => `${of} ${n.step}${n.octave}`);
    const inForce = (line, n) => memory.get(line) || [inKey(n.step)];
    for (const chord of chords) {
      const next = [];
      for (const s of chord) {
        const { n } = s;
        const level = chord.filter((o) => o.n.step === n.step && o.n.octave === n.octave);
        const forms = level.map((o) => o.n.alter);
        const known = placesOf(s);
        const clear = known.every((line) => [...inForce(line, n), ...forms].every((alter) => alter === n.alter));
        const shown = level.some((o) => o.n.alter === n.alter && o.n.accidental);
        if (n.src.accidental || !(clear || shown || tiedIn(n))) {
          n.accidental = NAMES[n.alter];
          n.accidentalParens = n.src.accidental === 'parenthesized';
        }
        const struck = level.some((o) => !tiedIn(o.n));
        for (const line of known) next.push([line, struck ? forms : [...inForce(line, n), ...forms]]);
      }
      next.forEach(([line, forms]) => memory.set(line, forms));
    }
  });
}

/** A dynamic below a note that sits on the next staff down belongs under that staff. */
function followCrossedNotes(staves) {
  for (const staff of staves) {
    for (const sb of staff.bars) {
      sb.markers = sb.markers.filter((m) => {
        if (m.el.dynamic === undefined || m.el.placement === 'above') return true;
        const e = sb.entries.find((x) => x.voice === m.voice && !x.hidden && Math.abs(x.at - m.at) < EPS);
        if (!e || !e.notes.length || !e.notes.every((n) => n.staff.index > staff.index)) return true;
        const target = e.notes[0].staff;
        m.staff = target;
        target.bars[m.bar].markers.push(m);
        return false;
      });
    }
  }
}

/**
 * A note, or a whole beam, printed on another staff keeps to its own hand's
 * side there: stems up from the staff above, down from the one below. A voice
 * of that staff sounding with it turns its stems the other way. Only the stems
 * take sides: marks and ties go as in a single voice.
 */
function placeVisitors(voice) {
  const LATE = 1e-3; // tuplets leave tiny gaps between voices
  const single = voice.events.filter((ev) => !ev.entry.beam).map((ev) => [ev.entry]);
  for (const group of [...voice.beams.map((b) => b.entries), ...single]) {
    const notes = group.filter((e) => !e.rest);
    const [host, another] = new Set(notes.flatMap((e) => e.notes.map((n) => n.staff)));
    if (!host || another || host === notes[0].staff) continue; // eslint-disable-line no-continue
    const side = notes[0].staff.index < host.index ? 'up' : 'down';
    const meets = (o) => notes.some((e) => o.at < e.at + e.dur - LATE && o.at + o.dur > e.at + LATE);
    notes.forEach((e) => { e.handSide = side; });
    host.bars[notes[0].bar].entries.filter((o) => o.alone && !o.rest && !o.hidden && meets(o)).forEach((o) => { o.handSide = opposite(side); });
  }
}

/**
 * No pitch decides a stem on a staff of one line. If all the stems the song
 * states for notes on such lines point one way, the others follow them, in
 * every part; if they differ, each of them is an exception.
 */
function followStemsOnOneLine(staves) {
  const single = staves.filter((s) => s.lines === 1 || (s.lineChanges || []).some((c) => c.lines === 1));
  const onLine = single.flatMap((s) => s.bars.flatMap((sb) => sb.entries))
    .filter((e) => e.alone && !e.rest && !e.hidden && e.notes.every((n) => n.staff === e.staff && n.pos === 0) && linesOf(e.staff, e.at) === 1);
  const [side, other] = new Set(onLine.map(stated).filter(Boolean));
  if (side && !other) onLine.forEach((e) => { e.handSide = e.handSide || side; });
}

/** The side a note's stem takes for its voice, or null where its pitch decides. */
const voiceSide = (e) => e.handSide || (e.forced && !e.alone ? e.forced : null);

/** A chord's lowest and highest head, each counted on its own staff. */
const outerPositions = (e) => [e.notes[0].pos, e.notes[e.notes.length - 1].pos];

function assignStems(voices) {
  for (const voice of voices) {
    for (const { entry: e } of voice.events) {
      e.split = e.crossStaff && e.notes.some((n) => n.staff !== e.notes[0].staff);
      if (e.rest || !e.value.stem || e.el.stem === 'none') continue; // eslint-disable-line no-continue
      if (e.beam) continue; // eslint-disable-line no-continue
      const side = stated(e) || voiceSide(e);
      e.stemDown = side ? side === 'down' : stemDownFor(outerPositions(e));
    }
    for (const b of voice.beams) {
      const notes = b.entries.filter((e) => !e.rest);
      const first = notes[0];
      if (!first) continue; // eslint-disable-line no-continue
      b.cross = notes.some((e) => e.crossStaff) && new Set(notes.flatMap((e) => e.notes.map((n) => n.staff.index))).size > 1;
      const upper = Math.min(...notes.flatMap((e) => e.notes.map((n) => n.staff.index)));
      const hangs = (e) => e.notes[0].staff.index === upper;
      // One chord on both staves leaves no room between them: the beam goes
      // outside, on the side of the staff that holds more of its notes.
      b.split = b.cross && notes.some((e) => e.split);
      const side = notes.map(stated).find(Boolean) || (!b.cross && notes.map(voiceSide).find(Boolean));
      if (side) b.stemDown = side === 'down';
      else if (b.cross && !b.split) b.stemDown = first.staff.index > upper; // its hand's side, as for visitors
      else if (b.split) b.stemDown = notes.filter(hangs).length * 2 <= notes.length;
      else b.stemDown = beamStemDown(notes.flatMap((e) => e.notes.map((n) => n.pos)));
      // A beam between staves: upper-staff notes hang down, lower ones reach up.
      notes.forEach((e) => { e.stemDown = b.cross && !b.split ? hangs(e) : b.stemDown; });
    }
    // Stemless notes still need a side for ties, articulations and tremolos.
    // On a staff of one line the strokes stand above, but for a held note: all its ties go on one side.
    for (const { entry: e } of voice.events) {
      if (e.stemDown !== undefined || e.rest) continue; // eslint-disable-line no-continue
      const side = voiceSide(e) || (e.el.tremolo && !e.el.tremolo.type && linesOf(e.staff, e.at) === 1 && !e.notes.some((n) => n.tie) ? 'up' : null);
      e.stemDown = side ? side === 'down' : stemDownFor(outerPositions(e));
    }
  }
}
