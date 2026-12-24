/**
 * Draw one system. Every staff is drawn in its own coordinates (top line at
 * y = 0) while a skyline records its ink; marks outside the staff are placed
 * against that skyline from the notes outward, and only then are the staves
 * set apart, so nothing collides whatever the line breaks are.
 */
import {
  SP, FU, GLYPHS, box, width, textWidth, Skyline,
} from './metrics.js';
import {
  GLISS_GAP, HEAD_W, GRACE, yOf, restGlyph, keyWidth, timeWidth, timeText, clefWidth, signatureWidth, solveStretch, graceTieSide, headInk, hasFlag, FLAG_NAMES, SIG_GAP, SIG_PAD, REPEAT_START, BOX_SIDE,
} from './spacing.js';
import { clefParts } from './model.js';
import { getKeySignature, SHARP_ORDER, FLAT_ORDER } from '../lib/keySignatures.js';

const EPS = 1e-4;
const STEM = 2.4;
const STAFF_LINE = 2.6;
const THIN = 3.2;
const THICK = 10;
const BEAM = 10;
const BEAM_GAP = 5;
const REST_CLEAR = 0.4 * SP; // between a rest and the beam that runs over it
const CROSS_CLEAR = 0.5 * SP; // from a beam between two staves down to a dynamic
const CROSS_STEMS = [3 * SP, 2 * SP]; // least length of a stem hanging to such a beam; the second if nothing else fits
const CROSS_GAP = 8 * SP; // the widest gap two staves open to keep a dynamic between them
const STAFF_CLEAR = SP; // between the ink of one staff and that of the next, down and sideways
const CROSS_FLOOR = 0.6 * SP; // the same, straight down only, where a beam runs between the two staves
// The line that dynamics and hairpins of one staff share.
const DYN_LINE = 2.5 * SP; // from the staff down to its middle, with nothing in the way
const DYN_CLEAR = SP; // between the line and other ink
const DYN_TIGHT = 0.5 * SP; // the least, before a mark leaves the line
const DYN_DROP = 2.5 * SP; // a mark leaves the line only to go farther than this
const DYN_JOIN = 3; // between two dynamics on one beat
const HAIRPIN = 11; // half of a hairpin's full opening
const F_LEAN = 8; // an f leans this far past its width
const HARMONIC = 'noteheadDiamondWhite';
const TRILL = 'ornamentTrill';
const NAME_GAP = 0.6 * SP; // between a string's letter and the ink next to it
const NAME_DROP = 3.5 * SP; // a letter further below the usual one than a stem is long leaves the row
const NEST = 2.7; // a marcato's open end lies this far off its middle
const LYRIC = 34;
const SLUR_GAP = 11; // from a note's ink to the tip of its slur
const STACK_CLEAR = 0.15 * SP; // between a slur and the marks its end stands under
const MODEST = 1.5; // a bow so many times its plain height, and 6 more, still looks at ease
const STACK_SLOPE = 0.7; // the steepest way out from under them
const STACK_LEFT = 1.5 * SP; // what must be left of a slur that makes way for such marks
const SLUR_THICK = 6.65; // between the control points of a slur's two edges
const GRACE_SLUR = 4.8; // the same for the small slur of a grace note
const TIE_THICK = 5; // and for a tie
const TIE_MIN = 24; // a shorter tie comes nearer to its notes
const RULE_GAP = 0.8 * SP; // between a word and its dashes
const RULE_CLEAR = 0.6 * SP; // between a rule and other ink
const RULE_RISE = 9; // a rule lies this far above the baseline of its word
const RULE_DASH = 0.75 * SP; // a dash after a word or an octave sign, and the gap after it
const DASH_LINE = 2.8;
const HOOK = 12;
const ROW_GAP = 0.8 * SP; // from a row under the staff down to the octave line or the pedal
const OTTAVA = 0.8; // size of the figure of an octave line, also where it comes as text
const OTTAVA_GAP = 0.25 * SP; // from that figure to its dashes
const OTTAVA_STEP = 2 * RULE_DASH; // a dash of the line and the gap after it
// Boxes round free notes, and the lines that show how long these go on.
const HEAVY = 7;
const BOX_PAST = 2 * SP; // from the staff to the box, at least
const BOX_AIR = 2.5 * SP; // from its notes to its side, at most, beyond the least room
const LINE_GAP = 0.5 * SP; // from such a line to other ink
const STAFF_BACK = SP; // staff lines that come back start so far before the note
const PEDAL = 0.8; // size of the pedal signs
const PEDAL_GAP = 0.5 * SP; // between two pedal marks side by side
/** Words that ask for a gradual change, and "a tempo", which ends one. */
export const CHANGE = /\b(accel|rit|rall|string(endo|\.)|allarg|slarg|calando|morendo|smorz|cresc|decresc|dim|tempo)/i;
const LOUDER = /^((poco|molto|sempre|sub\.?|subito|e|a) )*(cresc|decresc|dim)/i;
/** Words that say how to play, and for how long if a line follows. */
export const PLAYING = /\b(sul|ricochet|spicc|pizz|arco|col legno|(con|senza) sord|mute|trem|flutter|growl)/i;
/** A text mark's words, one string. */
export const wordsOf = (el) => (Array.isArray(el.text) ? el.text.map((r) => r.text || '').join('') : String(el.text ?? el.expression ?? el.tempoChange ?? '')).replace(/\s+/g, ' ').trim();
export const wordsAbove = (el) => (el.placement ? el.placement !== 'below' : el.expression === undefined);
/** "cresc." and the like stand on the line of the dynamics. */
export const levelWord = (el) => !el.system && LOUDER.test(wordsOf(el));
const r1 = (v) => Math.round(v * 100) / 100;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// The wave of a rolled chord, and of a wavy glissando: its glyph, and how much it covers.
const WAVE = 'wiggleArpeggiatoUp';
const WAVE_STEP = GLYPHS[WAVE].advance * FU;
const waveLength = (n) => width(WAVE) + (n - 1) * WAVE_STEP;
const wavesFor = (length, round = Math.ceil) => Math.max(1, round((length - width(WAVE)) / WAVE_STEP) + 1);
const ROLL_PAST = 6; // beyond the edge of the outer heads, at least
const GLISS_TEXT = 26;
const line = (x1, y1, x2, y2, w, extra = '') => `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="currentColor" stroke-width="${w}"${extra}/>`;
/** Left edge of some heads and their accidentals. */
const leftOf = (x, heads) => Math.min(...heads.map((h) => x + Math.min(h.dx, h.accidental ? h.accidental.dx : 0)));
const rect = (x, y, w, h) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"/>`;

/** The ink of an accidental in boxes: a flat or a natural leaves a corner free above, a natural one below. */
const signInk = (glyph, x, y, scale = 1) => {
  const b = box(glyph);
  const at = (x0, x1, y0, y1) => [x + x0 * scale, x + x1 * scale, y + y0 * scale, y + y1 * scale];
  if (glyph === 'flat') return [at(0, 4, b.y0, b.y1), at(4, b.x1, -12, b.y1)];
  if (glyph === 'natural') return [at(0, b.x1 - 4, b.y0, 15), at(b.x1 - 4, b.x1, -15, b.y1)];
  return [at(0, b.x1, b.y0, b.y1)];
};

/**
 * How far a hairpin is open (half) at its two ends. Broken over lines, each
 * piece shows its direction, however little of the time it covers: the narrow
 * end at the break is a third open and the wide one full, but a diminuendo
 * goes on two thirds open, so that it does not read as a new one.
 */
const hairpinEnds = ({ hairpin, opens, closes }) => (hairpin.type === 'crescendo'
  ? [opens ? 0 : HAIRPIN / 3, HAIRPIN]
  : [opens ? HAIRPIN : (HAIRPIN * 2) / 3, closes ? 0 : HAIRPIN / 3]);

const CLEFS = {
  treble: ['gClef', 60], french: ['gClef', 80], bass: ['fClef', 20], baritone: ['fClef', 40], percussion: ['unpitchedPercussionClef1', 40], alto: ['cClef', 40], tenor: ['cClef', 20], soprano: ['cClef', 80], mezzo: ['cClef', 60],
};
// Staff positions of key accidentals in the treble clef, then moved per clef.
const SHARP_POS = [4, 1, 5, 2, -1, 3, 0];
const FLAT_POS = [0, 3, -1, 2, -2, 1, -3];
const KEY_SHIFT = {
  treble: 0, french: -2, bass: -2, baritone: -4, alto: -1, tenor: 1, soprano: 2, mezzo: -3, percussion: 0,
};

export class SystemDrawer {
  constructor(score, range, options) {
    Object.assign(this, { score, options });
    this.model = score.model;
    [this.first, this.last] = range;
    this.isFirst = this.first === 0;
    this.isLast = this.last === this.model.bars.length - 1;
    this.used = score.used;
  }

  glyph(name, x, y, scale = 1, extra = '') {
    if (!GLYPHS[name]) throw new Error(`No glyph "${name}".`);
    this.used.add(name);
    return scale === 1 ? `<use href="#rs-${name}" x="${r1(x)}" y="${r1(y)}"${extra}/>`
      : `<use href="#rs-${name}" transform="translate(${r1(x)} ${r1(y)}) scale(${scale})"${extra}/>`;
  }

  // ---- horizontal ------------------------------------------------------

  layoutX(systemWidth) {
    const { model } = this;
    const bars = [];
    for (let i = this.first; i <= this.last; i += 1) bars.push(this.score.sizes[i]);
    this.preludeW = this.score.preludeWidth(this.first);
    this.nameW = this.score.nameWidth(this.isFirst);
    const x0 = this.nameW;
    this.x0 = x0;
    const courtesy = this.courtesyWidth();
    const fix = bars.reduce((s, b, k) => s + b.lead + b.tail + (k ? b.head : 0), 0);
    const music = x0 + this.preludeW - (this.score.bareClef(this.first) ? SIG_PAD : 0);
    const room = systemWidth - music - courtesy - fix;
    let f = solveStretch(bars, room);
    if (this.isLast) {
      // A short last line keeps a natural density instead of stretching.
      const cap = this.isFirst ? 1.35 : 1.25;
      if (f > cap) f = cap;
    }
    let x = music;
    this.bars = bars.map((size, k) => {
      const bi = this.first + k;
      const b = { bi, size, bar: model.bars[bi], x0: x };
      if (k) x += size.head;
      b.headX = b.x0;
      x += size.lead;
      b.colX = size.cols.map((c, i) => {
        const at = x;
        x += Math.max(size.min[i], size.ideal[i] * f);
        return at;
      });
      b.contentEnd = x;
      x += size.tail;
      b.x1 = x;
      return b;
    });
    this.x1 = x;
    this.endX = x + courtesy;
    this.start = this.bars[0].bar.start;
    const lastBar = this.bars[this.bars.length - 1].bar;
    this.end = lastBar.start + lastBar.beats;
  }

  courtesyWidth() {
    const next = this.model.bars[this.last + 1];
    if (!next) return 0;
    const size = this.score.sizes[this.last + 1];
    return signatureWidth(size.keyW, size.timeW);
  }

  /** Work in one staff's own units: a cue-size staff is drawn full size, then scaled. */
  useStaff(s) {
    const k = s ? s.k : 1;
    if (!this.views) this.views = new Map();
    if (!this.views.has(1)) this.views.set(1, { x0: this.x0, x1: this.x1, endX: this.endX, preludeW: this.preludeW, bars: this.bars });
    if (!this.views.has(k)) {
      const v = this.views.get(1);
      this.views.set(k, {
        x0: v.x0 / k, x1: v.x1 / k, endX: v.endX / k, preludeW: v.preludeW / k,
        bars: v.bars.map((b) => ({ ...b, x0: b.x0 / k, x1: b.x1 / k, headX: b.headX / k, contentEnd: b.contentEnd / k, colX: b.colX.map((x) => x / k), headW: b.size.head / k })),
      });
    }
    this.k = k;
    Object.assign(this, this.views.get(k));
  }

  /** x of a beat in the piece, between columns when nothing sounds there. */
  xAt(at, atEnd = false) {
    let b = this.bars[this.bars.length - 1];
    for (const c of this.bars) if (at < c.bar.start + c.bar.beats - (atEnd ? -EPS : EPS)) { b = c; break; }
    const beat = at - b.bar.start;
    const { cols } = b.size;
    if (cols[0].virtual) return b.colX[0] + (beat / b.bar.beats) * (b.contentEnd - b.colX[0]);
    let px = b.colX[0];
    let pb = 0;
    for (let i = 0; i < cols.length; i += 1) {
      if (Math.abs(cols[i].beat - beat) < EPS) return b.colX[i];
      if (cols[i].beat > beat) return px + ((beat - pb) / (cols[i].beat - pb || 1)) * (b.colX[i] - px);
      px = b.colX[i];
      pb = cols[i].beat;
    }
    return px + ((beat - pb) / (b.bar.beats - pb || 1)) * (b.contentEnd - px);
  }

  entryX(e) { return this.xAt(e.at) + (e.dx || 0); }

  // ---- the system ------------------------------------------------------

  draw(systemWidth) {
    this.layoutX(systemWidth);
    this.staves = this.model.staves.map((staff) => ({
      staff, k: staff.size, out: [], voices: new Map(), sky: new Skyline(0, (this.endX + 40) / staff.size), late: [], beams: new Set(), lateRests: [], ledgers: [],
    }));
    this.later = [];
    this.waves = [];
    this.crossBeams = [];
    this.spanners = this.score.spannersIn(this.start, this.end);
    this.staves.forEach((s) => { s.sky.add(this.x0 / s.k, this.endX / s.k, 0, 80); });
    this.hideSilent();
    this.largeTimes = this.largeTimeStaves();
    this.staves.forEach((s) => { this.useStaff(s); this.drawStaff(s); });
    this.staves.forEach((s) => { this.useStaff(s); this.placeCells(s); });
    this.crossBeams.forEach((c) => this.shapeCrossBeam(c));
    this.staves.forEach((s) => this.attachMarks(s));
    this.staves.forEach((s) => {
      this.useStaff(s);
      this.drawTies(s);
      this.drawArticulations(s, false);
    });
    this.staves.forEach((s) => { this.useStaff(s); this.drawGraceMarks(s); });
    this.drawSlurs();
    this.staves.forEach((s) => { this.useStaff(s); this.drawArticulations(s, true); });
    this.staves.forEach((s) => {
      this.useStaff(s);
      this.drawTuplets(s);
      this.drawOrnaments(s);
      this.drawStringNames(s);
      this.drawCells(s);
      this.drawOttavas(s, true);
      this.drawLyrics(s);
      // Under a keyboard staff the octave line goes below the dynamics, under any other staff it stays next to the notes.
      const keys = this.instrument(s).length > 1;
      if (!keys) this.drawOttavas(s, false);
      this.drawDynamics(s);
      if (keys) this.drawOttavas(s, false);
      this.drawTexts(s);
      this.drawPedals(s);
    });
    const top = this.shown()[0];
    this.useStaff(top);
    this.drawEndings(top);
    this.drawSystemMarks(top);
    this.useStaff(null);
    this.placeStaves();
    if (this.crossBeamsMoved()) return this.draw(systemWidth);
    this.later.forEach((fn) => fn());
    return this.assemble();
  }

  drawStaff(s) {
    const { staff } = s;
    // All ink but the staff itself, for slurs, which may run inside it.
    s.sky.boxes = [];
    s.rests = [];
    s.times = [];
    // The number of lines may change along the way (improvised bars, say).
    const changes = [{ x: this.x0, lines: this.linesAt(staff, this.start) }];
    for (const c of staff.lineChanges || []) if (c.at > this.start + EPS && c.at < this.end - EPS) {
      const bar = this.bars.find((b) => Math.abs(b.bar.start - c.at) < EPS);
      // Lines that return for a note start well before it, clear of its accidental.
      const from = this.bars.find((b) => c.at < b.bar.start + b.bar.beats - EPS);
      changes.push({ x: bar ? bar.x0 : Math.max(from.x0, this.xAt(c.at) - (c.forNotes ? 72 : 6)), lines: c.lines });
    }
    s.runs = changes.map((c, i) => ({ x0: c.x, x1: i + 1 < changes.length ? changes[i + 1].x : this.endX, lines: c.lines }));
    // Prelude: clef, key, time.
    const sb0 = staff.bars[this.first];
    const gap = SIG_GAP / this.k;
    let x = this.x0 + gap;
    this.drawClef(s, sb0.clef, x, 1);
    x = this.x0 + this.score.clefColumn(this.first) / this.k;
    this.drawKey(s, sb0.keyShown, null, sb0.clef, x + gap);
    if (this.score.keyColumn(this.first)) x += this.score.keyColumn(this.first) / this.k + gap;
    if (this.score.showsTime(this.first)) this.drawTime(s, this.score.timeInForce(this.first), x + gap);
    for (const b of this.bars) {
      const sb = staff.bars[b.bi];
      if (b.bi !== this.first) {
        let hx = b.headX + gap + (b.bar.repeatStart ? REPEAT_START / this.k : 0);
        if (sb.keyChange) this.drawKey(s, sb.keyChange.to, sb.keyChange.from, sb.clef, hx);
        if (b.size.keyW) hx += b.size.keyW / this.k + gap;
        if (b.size.timeW) this.drawTime(s, b.bar, hx);
      }
      // The clef for the next bar prints before this bar's closing barline.
      const next = staff.bars[b.bi + 1];
      if (next && next.clefBefore) this.drawClef(s, next.clefBefore, b.x1 - clefWidth(next.clefBefore) * 0.7 - 7 - b.size.barlineW, 0.7);
      for (const c of sb.clefChanges) if (c.owner !== undefined) this.drawClef(s, c.clef, this.xAt(b.bar.start + c.owner / 4096) + c.dx, 0.7);
      this.drawBarContent(s, sb, b);
    }
    // After every bar: a beam may cross a barline.
    for (const beam of s.beams) this.drawBeam(s, beam);
    // These rests give way to stems and beams, so they come last.
    for (const args of s.lateRests) this.drawRest(s, ...args);
    // Courtesy key and time for a change that opens the next line.
    const next = this.model.bars[this.last + 1];
    if (next) {
      let cx = this.x1 + gap;
      const size = this.score.sizes[this.last + 1];
      const sb = staff.bars[this.last + 1];
      if (sb.keyChange) this.drawKey(s, sb.keyChange.to, sb.keyChange.from, sb.clef, cx);
      if (size.keyW) cx += size.keyW / this.k + gap;
      if (size.timeW) this.drawTime(s, next, cx);
    }
  }

  /** Print another number of staff lines between two places. */
  setLines(s, x0, x1, lines) {
    s.runs = s.runs.flatMap((r) => {
      const [from, to] = [Math.max(r.x0, x0), Math.min(r.x1, x1)];
      return from >= to ? [r] : [{ ...r, x1: from }, { x0: from, x1: to, lines }, { ...r, x0: to }].filter((q) => q.x1 > q.x0);
    });
  }

  /** Print the staff between two places, though the file hides it there. */
  staffBack(s, x0, x1, at) { if (this.linesAt(s.staff, at) === 0) this.setLines(s, x0, x1, s.staff.lines || 5); }

  drawStaffLines(s) {
    const d = s.runs.flatMap((r) => (r.lines === 1 ? [40] : Array.from({ length: r.lines }, (_, k) => k * SP)).map((y) => `M${r1(r.x0)} ${y}H${r1(r.x1)}`)).join('');
    if (d) s.out.unshift(`<path class="staff-lines" d="${d}" stroke="currentColor" stroke-width="${STAFF_LINE}" fill="none"/>`);
  }

  drawClef(s, clef, x, scale) {
    const { base, suffix } = clefParts(clef);
    const [name, y] = CLEFS[base];
    s.out.push(this.glyph(name, x - box(name).x0 * scale, y, scale, ' class="clef"'));
    const b = box(name);
    s.sky.add(x, x + width(name) * scale, y + b.y0 * scale, y + b.y1 * scale);
    if (suffix) {
      const up = suffix.endsWith('a');
      const ty = up ? y + b.y0 * scale - 2 : y + b.y1 * scale + 16;
      s.out.push(`<text x="${r1(x + width(name) * scale / 2)}" y="${r1(ty)}" font-size="20" font-style="italic" text-anchor="middle">${suffix.replace(/\D/g, '')}</text>`);
      s.sky.add(x, x + 30, ty - 16, ty);
    }
  }

  drawKey(s, key, from, clef, x) {
    const { base } = clefParts(clef);
    if (base === 'percussion') return;
    const k = getKeySignature(key);
    const old = from ? getKeySignature(from) : null;
    const type = k.count ? k.type : old && old.count ? 'natural' : null;
    if (!type) return;
    const source = k.count ? k : old;
    const table = source.type === 'sharp' ? SHARP_POS : FLAT_POS;
    const order = source.type === 'sharp' ? SHARP_ORDER : FLAT_ORDER;
    const unit = type === 'flat' ? 17.5 : 20;
    for (let i = 0; i < source.count; i += 1) {
      let pos = table[order.indexOf(source.accidentals[i])] + KEY_SHIFT[base];
      // Tenor sharps climb from the lower F so the signature stays on the staff.
      if (base === 'tenor' && source.type === 'sharp') pos = [-2, 2, -1, 3, 0, 4, 1][i];
      if (pos > 5) pos -= 7;
      if (pos < -4) pos += 7;
      const y = yOf(pos);
      s.out.push(this.glyph(type, x + i * unit, y, 1, ' class="key-accidental"'));
      const b = box(type);
      s.sky.add(x + i * unit, x + i * unit + b.x1, y + b.y0, y + b.y1);
    }
  }

  drawTime(s, bar, x) {
    if (!bar.time || bar.timeHidden) return;
    if (bar.timeScale) {
      // Centred on the staff that carries it; its size does not follow the staff's.
      if (!this.largeTimes.includes(s)) return;
      const k = bar.timeScale / this.k;
      const pen = { out: [] };
      this.drawTime(pen, { ...bar, timeScale: 0 }, 0);
      s.out.push(`<g class="time-large" transform="translate(${r1(x)} ${r1(40 - 40 * k)}) scale(${r1(k)})">${pen.out.join('')}</g>`);
      s.sky.add(x, x + timeWidth(bar) / this.k, 40 - 40 * k, 40 + 40 * k);
      return;
    }
    if (s.times) s.times.push({ x0: x, x1: x + timeWidth(bar), y0: 0, y1: 80 });
    if (bar.timeSymbol) { s.out.push(this.glyph(bar.timeSymbol === 'cut' ? 'timeSigCutCommon' : 'timeSigCommon', x, 40)); return; }
    const w = timeWidth(bar);
    const row = (digits, y) => {
      const wd = digits.map((d) => width(`time-${d === '+' ? 'plus' : d}`) + 2);
      let cx = x + (w - wd.reduce((a, b) => a + b, 0)) / 2;
      digits.forEach((d, i) => {
        const name = `time-${d === '+' ? 'plus' : d}`;
        s.out.push(this.glyph(name, cx - box(name).x0, y, 1, ' class="time-digit"'));
        cx += wd[i];
      });
    };
    row(timeText(bar), 20);
    row(String(bar.time[1]).split(''), 60);
  }

  linesAt(staff, at) {
    let n = staff.lines;
    for (const c of staff.lineChanges || []) if (c.at <= at + EPS) n = c.lines;
    return n;
  }

  voiceOut(s, voice) {
    if (!s.voices.has(voice.id)) s.voices.set(voice.id, []);
    return s.voices.get(voice.id);
  }

  drawBarContent(s, sb, b) {
    if (b.bar.rests) {
      const xa = b.x0 + b.size.lead + 14;
      const xb = b.x1 - 22;
      s.out.push(rect(xa + 26, 32, Math.max(0, xb - xa - 52), 16), this.glyph('restHBarLeft', xa, 40), this.glyph('restHBarRight', xb - width('restHBarRight'), 40));
      const digits = String(b.bar.rests).split('');
      let x = (xa + xb) / 2 - digits.reduce((a, d) => a + width(`time-${d}`) + 2, 0) / 2;
      digits.forEach((d) => { s.out.push(this.glyph(`time-${d}`, x, -26)); x += width(`time-${d}`) + 2; });
      s.sky.add(xa, xb, -48, 60);
      return;
    }
    for (const e of sb.entries) {
      (e.signs || []).forEach((q) => { q.absX = (q.col < b.colX.length ? b.colX[q.col] : b.contentEnd) + q.x; });
      if (e.graces.length && (e.hidden || e.rest)) this.drawGraces(s, this.voiceOut(s, e.voice), e, b);
      if (e.hidden) continue; // eslint-disable-line no-continue
      const out = this.voiceOut(s, e.voice);
      if (e.rest) {
        const late = !e.fullMeasure && ((e.beam && e.alone) || (sb.polyphonic && e.restPos !== undefined));
        if (late) s.lateRests.push([out, sb, e, b, true]); else this.drawRest(s, out, sb, e, b);
        continue; // eslint-disable-line no-continue
      }
      const x = this.entryX(e);
      e.x = x;
      e.sys = this;
      e.stemTip = undefined; // known once its stem or beam is drawn
      e.tieAbove = false;
      e.tieBelow = false;
      const parts = [];
      this.drawHeads(s, parts, e, x);
      e.stemX = e.stemDown ? x + STEM / 2 : x + HEAD_W * e.scale - STEM / 2 - 0.6;
      if (e.heads.some((h) => h.shape === 'half') && !e.stemDown) e.stemX -= 0.6;
      if (!e.beam) this.drawStem(s, parts, e);
      this.drawGraces(s, parts, e, b);
      for (const roll of e.rolls || []) this.drawArpeggio(s, parts, roll);
      out.push(`<g class="note" data-beat="${r1(e.at)}" data-dur="${r1(e.dur)}">${parts.join('')}</g>`);
      if (e.beam) s.beams.add(e.beam);
    }
  }

  drawRest(s, out, sb, e, b, late = false) {
    if (e.fullMeasure) {
      if (sb.polyphonic && e.rank > 0) return;
      const mid = (b.x0 + (b.bi === this.first ? 0 : b.size.head / this.k) + b.x1 - b.size.tail / this.k) / 2;
      const y = (this.linesAt(e.staff, e.at) === 1 ? 40 : 20) + (sb.polyphonic ? -SP : 0);
      const g = e.dur > 6 && b.bar.time && b.bar.time[0] / b.bar.time[1] >= 2 ? 'rest-whole' : 'rest-whole';
      out.push(this.glyph(g, mid - width(g) / 2, y, 1, ` class="rest" data-beat="${r1(e.at)}"`));
      s.sky.add(mid - 12, mid + 12, y, y + 12);
      e.x = mid - width(g) / 2;
      s.rests.push(e);
      return;
    }
    let x = this.entryX(e);
    const g = restGlyph(e.value);
    let y = g === 'rest-whole' && this.linesAt(e.staff, e.at) !== 1 ? 20 : 40;
    // Voices that rest together share one rest, in the middle.
    const alike = sb.entries.filter((o) => o.rest && !o.hidden && !o.fullMeasure && Math.abs(o.at - e.at) < EPS && o.restPos === undefined && Math.abs(o.dur - e.dur) < EPS);
    const shared = e.restPos === undefined && alike.length > 1 && !sb.entries.some((o) => !o.rest && !o.hidden && o.at < e.at + e.dur - EPS && o.at + o.dur > e.at + EPS);
    if (shared && alike[0] !== e) return;
    if (shared) { /* stays centred */ } else if (e.restPos !== undefined) y = yOf(Math.round(e.restPos / 2) * 2) - (g === 'rest-whole' ? 20 : 0);
    else if (sb.polyphonic) {
      y += (e.rank % 2 === 0 ? -1 : 1) * SP;
      // Step clear of the other voice's notes at this beat.
      const bx = box(g);
      for (const o of sb.entries) {
        if (o === e || o.rest || o.hidden || o.at > e.at + e.dur - EPS || o.at + o.dur < e.at + EPS) continue; // eslint-disable-line no-continue
        const ys = o.notes.map((n) => yOf(n.pos));
        if (e.rank % 2 === 0) while (y + bx.y1 > Math.min(...ys) - 12) y -= SP;
        else while (y + bx.y0 < Math.max(...ys) + 12) y += SP;
      }
    }
    if (late) [x, y] = this.clearRest(sb, e, x, y, box(g));
    e.x = x;
    s.rests.push(e);
    out.push(this.glyph(g, x, y, 1, ` class="rest" data-beat="${r1(e.at)}"`));
    if ((g === 'rest-whole' || g === 'rest-half') && (y < 0 || y > 80)) out.push(line(x - 6, y, x + width(g) + 6, y, THIN));
    const bx = box(g);
    s.sky.add(x, x + bx.x1, y + bx.y0, y + bx.y1);
    for (let i = 0; i < e.dots; i += 1) out.push(this.glyph('dot', x + bx.x1 + 7 + i * 11, y + (g === 'rest-whole' ? 10 : -10)));
    e.top = y + bx.y0;
    e.bottom = y + bx.y1;
  }

  /**
   * Step a rest, by whole spaces, clear of the other voices' notes and of the
   * beam that runs over it. Beside a stem alone it moves right instead.
   */
  clearRest(sb, e, x0, y0, bx) {
    let x = x0;
    let y = y0;
    const meets = (top, bottom) => y + bx.y0 < bottom + 2 && y + bx.y1 > top - 2;
    for (const o of sb.entries) {
      if (o.voice === e.voice || o.rest || o.hidden || o.sys !== this) continue; // eslint-disable-line no-continue
      const heads = o.heads.filter((h) => h.note.staff === e.staff);
      const stem = o.stemTip !== undefined && !o.crossStaff && !(o.beam && o.beam.cross);
      const inHeads = () => heads.some((h) => o.x + h.dx < x + bx.x1 && o.x + h.dx + h.w > x) && meets(o.top, o.bottom);
      const inStem = () => stem && o.stemX > x - 3 && o.stemX < x + bx.x1 + 3 && meets(Math.min(o.stemTip, o.top), Math.max(o.stemTip, o.bottom));
      if (o.stemDown && (o.beam || !o.value.flags) && inStem() && !inHeads()) x = Math.max(x, o.stemX + 0.35 * SP);
      const middle = y + (bx.y0 + bx.y1) / 2;
      const up = middle < o.top || (middle <= o.bottom && e.rank % 2 === 0);
      while (inHeads() || inStem()) y += up ? -SP : SP;
    }
    for (const { dir, xa, xb, edge } of (e.beam && e.beam.strokes) || []) {
      if (xa > x + bx.x1 + 3 || xb < x - 3) continue; // eslint-disable-line no-continue
      const [l, r] = [edge(x), edge(x + bx.x1)];
      if (dir < 0) while (y + bx.y0 < Math.max(l, r) + REST_CLEAR) y += SP;
      else while (y + bx.y1 > Math.min(l, r) - REST_CLEAR) y -= SP;
    }
    return [x, y];
  }

  drawHeads(s, parts, e, x) {
    const sc = e.scale;
    const ledger = new Map();
    for (const h of e.heads) {
      const target = h.note.staff === e.staff ? null : h.note.staff;
      const piece = [];
      const hx = x + h.dx;
      if (!h.invisible) {
        if (h.accidental) {
          const a = h.accidental;
          piece.push(this.glyph(a.glyph, x + a.dx, a.y, sc, ' class="accidental"'));
          const ab = box(a.glyph);
          (target ? this.staves[target.index] : s).sky.add(x + a.dx, x + a.dx + ab.x1 * sc, a.y + ab.y0 * sc, a.y + ab.y1 * sc, { accidentalOf: e });
          if (a.parens) {
            const p = box('accidentalParensLeft');
            piece.push(this.glyph('accidentalParensLeft', x + a.dx - p.x1 * sc, a.y, sc), this.glyph('accidentalParensRight', x + a.dx + ab.x1 * sc, a.y, sc));
            (target ? this.staves[target.index] : s).sky.add(x + a.dx - (p.x1 - p.x0) * sc, x + a.dx + (ab.x1 + box('accidentalParensRight').x1) * sc, a.y + p.y0 * sc, a.y + p.y1 * sc, { accidentalOf: e });
          }
        }
        const g = box(h.glyph);
        piece.push(this.glyph(h.glyph, hx - g.x0 * sc, h.y, sc, ' class="note-head"'));
        if (h.parens) {
          const p = h.parens;
          const px = x - e.dx;
          piece.push(this.headParens(p, px));
          (target ? this.staves[target.index] : s).sky.add(px + p.x0, px + p.x1, p.y0, p.y1);
        }
        const { pos } = h.note;
        const edge = e.staff.lines === 5 || e.staff.lines === 0 ? 6 : 99;
        for (let p = edge; p <= pos; p += 2) this.ledger(ledger, target, p, hx, h.w);
        for (let p = -edge; p >= pos; p -= 2) this.ledger(ledger, target, p, hx, h.w);
      }
      if (target) this.onStaff(target.index, piece.join(''), hx - 4, hx + h.w + 4, h.y - 10, h.y + 10);
      else { parts.push(...piece); s.sky.add(hx, hx + h.w, h.y - 10, h.y + 10); }
    }
    for (const [key, [a, b]] of ledger) {
      const [si, p] = key.split('|');
      if (si === '-') s.ledgers.push({ x0: a - 7 * sc, x1: b + 7 * sc, y: yOf(Number(p)) });
      const mark = line(a - 7 * sc, yOf(Number(p)), b + 7 * sc, yOf(Number(p)), THIN);
      if (si === '-') parts.push(mark); else this.onStaff(Number(si), mark, a, b, yOf(Number(p)), yOf(Number(p)));
    }
    if (e.dots) {
      e.dotYs.forEach((y) => {
        for (let i = 0; i < e.dots; i += 1) {
          const dot = this.glyph('dot', x + e.dotX + i * 11 * sc, y, sc, ' class="augmentation-dot"');
          if (e.crossStaff) this.onStaff(e.notes[0].staff.index, dot, x, x, y, y); else parts.push(dot);
        }
      });
    }
    const own = e.heads.filter((h) => h.note.staff === e.staff);
    const ys = (own.length ? own : e.heads).map((h) => h.y);
    e.top = Math.min(...ys) - 10;
    e.bottom = Math.max(...ys) + 10;
  }

  /** Parentheses round a head; `x` is the left edge of its column. */
  headParens(p, x) {
    const y = (p.y0 + p.y1) / 2;
    return this.glyph('accidentalParensLeft', x + p.x0, y, p.scale, ' class="head-parenthesis"') + this.glyph('accidentalParensRight', x + p.x1 - p.w, y, p.scale, ' class="head-parenthesis"');
  }

  ledger(map, target, p, x, w) {
    const k = `${target ? target.index : '-'}|${p}`;
    const m = map.get(k);
    if (m) { m[0] = Math.min(m[0], x); m[1] = Math.max(m[1], x + w); } else map.set(k, [x, x + w]);
  }

  /** Ink that belongs to another staff of this system. */
  onStaff(index, svg, x0, x1, y0, y1) {
    const t = this.staves[index];
    t.sky.add(x0, x1, y0, y1);
    t.late.push(svg);
  }

  /** Where a stem would end on its own, in staff coordinates. */
  stemEnd(e) {
    const ys = e.heads.map((h) => h.y);
    const extra = Math.min(1, Math.max(0, e.value.flags - 2)) * 14; // longer flags carry their own stem
    const len = (3.5 * SP + extra) * (e.cue ? 0.8 : 1);
    if (e.stemDown) {
      const y = Math.max(...ys);
      let end = y + (y > 40 ? Math.max(2.5 * SP + extra, len - (y - 40) * 0.25) : len);
      if (e.alone && end < 40) end = 40;
      return end;
    }
    const y = Math.min(...ys);
    let end = y - (y < 40 ? Math.max(2.5 * SP + extra, len - (40 - y) * 0.25) : len);
    if (e.alone && end > 40) end = 40;
    return end;
  }

  drawStem(s, parts, e) {
    if (!e.value.stem || e.el.stem === 'none' || !e.heads.length) return;
    const ys = e.heads.map((h) => h.y);
    const y0 = e.stemDown ? Math.min(...ys) + 2 : Math.max(...ys) - 2;
    let y1 = this.stemEnd(e);
    const strokes = typeof e.el.tremolo === 'number' ? e.el.tremolo : 0;
    if (strokes) y1 += (e.stemDown ? 1 : -1) * Math.max(0, strokes - 1) * 6;
    const svg = line(e.stemX, y0, e.stemX, y1, STEM, ' class="note-stem"');
    e.stemTip = y1;
    let flag = '';
    if (e.value.flags) {
      flag = this.glyph(`flag${FLAG_NAMES[Math.min(8, e.value.flags) - 1]}${e.stemDown ? 'Down' : 'Up'}`, e.stemX - STEM / 2, y1, e.scale, ' class="flag"');
    }
    const trem = strokes ? this.tremolo(e, strokes, y1) : '';
    if (e.crossStaff && e.heads.every((h) => h.note.staff !== e.staff)) {
      this.onStaff(e.notes[0].staff.index, svg + flag + trem, e.stemX - 1, e.stemX + (flag ? 22 : 1), Math.min(y0, y1), Math.max(y0, y1));
      return;
    }
    if (e.crossStaff) { // a chord spread over two staves
      this.later.push(() => {
        const abs = e.heads.map((h) => this.staves[h.note.staff.index].y + h.y);
        const own = this.staves[e.staff.index].y;
        const far = e.stemDown ? Math.max(...abs) + 3.5 * SP : Math.min(...abs) - 3.5 * SP;
        this.overlay.push(line(e.stemX, e.stemDown ? Math.min(...abs) : Math.max(...abs), e.stemX, far, STEM));
        e.stemTip = far - own;
      });
      return;
    }
    parts.push(svg, flag, trem);
    if (trem) s.sky.add(...e.tremoloInk);
    s.sky.add(e.stemX - 1, e.stemX + (flag ? 20 : 1), Math.min(y0, y1), Math.max(y0, y1));
  }

  tremolo(e, strokes, tip) {
    const n = Math.min(5, strokes);
    const near = e.stemDown ? Math.max(...e.heads.map((h) => h.y)) : Math.min(...e.heads.map((h) => h.y));
    const mid = e.value.flags || e.beam ? tip + (e.stemDown ? -1 : 1) * (e.value.flags * 15 + n * 7) : (near + tip) / 2 + (e.stemDown ? 4 : -4);
    return this.strokes(e, n, mid);
  }

  /** Tremolo strokes on a stem, and the room they take. */
  strokes(e, n, y) {
    const b = box(`tremolo${n}`);
    e.tremoloInk = [e.stemX + b.x0, e.stemX + b.x1, y + b.y0, y + b.y1];
    return this.glyph(`tremolo${n}`, e.stemX, y, 1, ' class="tremolo"');
  }

  drawGraces(home, main, e, b) {
    const shown = e.graces.filter((g) => !g.hidden);
    for (const g of shown) {
      g.sys = this;
      g.absX = g.x + (g.col === undefined ? this.entryX(e) : b.colX[g.col] ?? b.contentEnd);
    }
    for (const list of shown.filter((g) => !g.beam || g.beam[0] === g).map((g) => g.beam || [g])) {
      // They may stand on the other staff of the instrument.
      const s = list[0].notes.length ? this.staves[list[0].notes[0].staff.index] : home;
      const parts = s === home ? main : [];
      const beamed = list.length > 1;
      const along = (i) => (list[i].absX - list[0].absX) / (list[list.length - 1].absX - list[0].absX);
      const dir = list[0].stemDown ? 1 : -1;
      const tips = list.map((g) => {
        const ys = g.heads.map((h) => h.y);
        return dir > 0 ? Math.max(...ys) + 46 : Math.min(...ys) - 46;
      });
      let a = tips[0];
      let z = tips[tips.length - 1];
      if (beamed) {
        const slope = Math.max(-10, Math.min(10, z - a));
        const at = (i) => slope * along(i);
        a = (dir > 0 ? Math.max : Math.min)(...tips.map((t, i) => t - at(i)));
        z = a + slope;
      }
      list.forEach((g, i) => {
        const gx = g.absX;
        const led = new Map();
        for (const h of g.heads) {
          if (h.accidental) parts.push(this.glyph(h.accidental.glyph, gx + h.accidental.dx, h.y, GRACE));
          if (h.accidental && h.accidental.parens) {
            const ax = gx + h.accidental.dx;
            parts.push(this.glyph('accidentalParensLeft', ax - box('accidentalParensLeft').x1 * GRACE, h.y, GRACE), this.glyph('accidentalParensRight', ax + box(h.accidental.glyph).x1 * GRACE, h.y, GRACE));
          }
          parts.push(this.glyph(h.glyph, gx + h.dx, h.y, GRACE, ' class="note-head grace"'));
          if (h.parens) { parts.push(this.headParens(h.parens, gx)); s.sky.add(gx + h.parens.x0, gx + h.parens.x1, h.parens.y0, h.parens.y1); }
          for (let p = 6; p <= h.note.pos; p += 2) this.ledger(led, null, p, gx + h.dx, h.w);
          for (let p = -6; p >= h.note.pos; p -= 2) this.ledger(led, null, p, gx + h.dx, h.w);
          s.sky.add(gx + h.dx, gx + h.dx + h.w, h.y - 7, h.y + 7);
        }
        for (const [k, [l, r]] of led) parts.push(line(l - 4, yOf(Number(k.split('|')[1])), r + 4, yOf(Number(k.split('|')[1])), 2.4));
        g.top = Math.min(...g.heads.map((h) => h.y)) - 7;
        g.bottom = Math.max(...g.heads.map((h) => h.y)) + 7;
        if (!g.value.stem) return;
        const sx = dir > 0 ? gx + 0.8 : gx + HEAD_W * GRACE - 1.2;
        const tip = beamed ? a + (z - a) * along(i) : tips[i];
        g.stemX = sx;
        g.tip = tip;
        if (g.src.stem === 'none') return;
        parts.push(line(sx, dir > 0 ? Math.min(...g.heads.map((h) => h.y)) : Math.max(...g.heads.map((h) => h.y)), sx, tip, 1.7));
        s.sky.add(sx - 1, sx + (!beamed && g.value.flags ? 15 : 1), Math.min(tip, g.top), Math.max(tip, g.bottom));
        if (!beamed && g.value.flags) {
          parts.push(this.glyph(`flag${['', '8th', '16th', '32nd'][Math.min(3, g.value.flags)]}${dir > 0 ? 'Down' : 'Up'}`, sx - 0.8, tip, GRACE));
          if (g.type === 'acciaccatura') parts.push(line(sx - 9, tip - dir * 12, sx + 14, tip - dir * 30, 1.8));
        }
      });
      if (beamed) {
        const n = Math.min(...list.map((g) => g.value.flags));
        for (let k = 0; k < n; k += 1) {
          const o = -dir * k * 9;
          const xa = list[0].stemX - 0.8;
          const xz = list[list.length - 1].stemX + 0.8;
          parts.push(`<path class="beam" d="M${r1(xa)} ${r1(a + o)}L${r1(xz)} ${r1(z + o)}v${-dir * 6}L${r1(xa)} ${r1(a + o - dir * 6)}Z"/>`);
        }
        if (list[0].type === 'acciaccatura') parts.push(line(list[0].stemX - 9, a - dir * 16, list[0].stemX + 14, a + dir * 5, 1.8));
      }
      if (s !== home) s.late.push(parts.join(''));
    }
  }

  /** The wave left of a rolled chord, clear past its outer noteheads. */
  drawArpeggio(s, parts, roll) {
    if (roll.drawn === this.staves) return; // each pass has its own staves
    roll.drawn = this.staves;
    const wave = (x, top, bottom) => `<g class="arpeggio" transform="translate(${r1(x)} ${r1(bottom)}) rotate(-90)">${this.wave(bottom - top)}</g>`;
    const [up, low] = [roll.high, roll.low].map((n) => this.staves[n.staff.index]);
    const top = yOf(roll.high.pos) - 10 - ROLL_PAST;
    const bottom = yOf(roll.low.pos) + 10 + ROLL_PAST;
    // Whole waves reach a little farther; how far is known once the staves are placed.
    const more = up === low ? (waveLength(wavesFor(bottom - top)) - (bottom - top)) / 2 : WAVE_STEP / 2;
    const at = this.views.get(1).bars.find((b) => roll.at < b.bar.start + b.bar.beats - EPS);
    const x = at.colX[at.size.cols.findIndex((c) => Math.abs(at.bar.start + c.beat - roll.at) < EPS)] + roll.x;
    for (const t of up === low ? [up] : [up, low]) t.sky.add(x / t.k - 5, x / t.k + 5, t === up ? top - more : 0, t === low ? bottom + more : 80);
    if (up === low && up === s) parts.push(wave(x / s.k, top, bottom));
    else {
      this.waves.push({ x, up: up.staff.index, low: low.staff.index });
      this.later.push(() => this.overlay.push(wave(x, up.y + top * up.k, low.y + bottom * low.k)));
    }
  }

  // ---- beams -----------------------------------------------------------

  drawBeam(s, beam) {
    const notes = beam.entries.filter((e) => !e.rest && !e.hidden && e.sys === this && e.heads.length);
    beam.strokes = null;
    if (notes.length < 2) { notes.forEach((e) => { const p = []; this.drawStem(s, p, e); this.voiceOut(s, e.voice).push(...p); }); return; }
    if (beam.cross) {
      const top = Math.min(...notes.map((e) => e.notes[0].staff.index));
      const inUpper = notes.filter((e) => e.notes[0].staff.index === top);
      const inLower = notes.filter((e) => e.notes[0].staff.index !== top);
      if (inUpper.length && inLower.length) {
        const levels = Math.max(...notes.map((e) => e.value.flags));
        this.crossBeams.push({
          upper: top, lower: Math.max(...inLower.map((e) => e.notes[0].staff.index)),
          reach: Math.max(...inUpper.flatMap((e) => e.heads.map((h) => h.y))) - Math.min(...inLower.flatMap((e) => e.heads.map((h) => h.y))) + 5.2 * SP + (levels - 1) * 15,
        });
        const c = this.crossBeams[this.crossBeams.length - 1];
        Object.assign(c, { beam, notes, hang: inUpper, levels });
        if (beam.split) return;
        inUpper.forEach((e) => this.staves[top].sky.add(e.stemX - 2, e.stemX + 2, e.top, e.bottom + 1.6 * SP));
        this.later.push(() => this.drawCrossBeam(c));
        return;
      }
    }
    const home = notes[0].notes[0].staff;
    const t = this.staves[home.index];
    const dir = beam.stemDown ? 1 : -1;
    // A rest with another voice beyond it has nowhere to go: the beam clears it.
    const rests = home === s.staff ? beam.entries.filter((e) => e.rest && !e.hidden && !e.alone && e.restPos === undefined && e.top !== undefined && e.bar >= this.first && e.bar <= this.last) : [];
    const out = this.beamInk(notes, dir, (e, y) => y, rests);
    if (home === s.staff) beam.strokes = out.strokes;
    const target = home === s.staff ? this.voiceOut(s, beam.voice) : t.late;
    target.push(out.svg);
    notes.forEach((e) => t.sky.add(e.stemX - 2, e.stemX + 2, Math.min(e.stemTip, e.top), Math.max(e.stemTip, e.bottom)));
    notes.forEach((e) => { if (e.tremoloInk) t.sky.add(...e.tremoloInk); });
    for (let i = 1; i < notes.length; i += 1) {
      const [p, q] = [notes[i - 1], notes[i]];
      t.sky.add(p.stemX, q.stemX, Math.min(p.stemTip, q.stemTip), Math.max(p.stemTip, q.stemTip));
    }
  }

  /** The beam's slope and height, then its stems and strokes. */
  beamInk(notes, dir, toY, rests = []) {
    const near = notes.map((e) => {
      const ys = e.heads.map((h) => toY(e, h.y, h));
      return dir > 0 ? Math.max(...ys) : Math.min(...ys);
    });
    const far = notes.map((e) => {
      const ys = e.heads.map((h) => toY(e, h.y, h));
      return dir > 0 ? Math.min(...ys) : Math.max(...ys);
    });
    const n = notes.length;
    const xs = notes.map((e) => e.stemX);
    const span = xs[n - 1] - xs[0] || 1;
    const maxFlags = Math.max(...notes.map((e) => e.value.flags));
    const small = notes.every((e) => e.cue) ? 0.75 : 1;
    let rise = near[n - 1] - near[0];
    // A middle note beyond the line between the ends keeps the beam level.
    const inner = near.slice(1, -1);
    const outer = dir > 0 ? Math.max(near[0], near[n - 1]) : Math.min(near[0], near[n - 1]);
    if (inner.some((y) => (dir > 0 ? y >= outer : y <= outer)) && n > 2) rise = 0;
    const cap = Math.min(SP * 1.25, span * 0.18, Math.abs(rise) * 0.5);
    rise = Math.sign(rise) * cap;
    const at = (x) => rise * ((x - xs[0]) / span);
    const stack = (maxFlags - 1) * (BEAM + BEAM_GAP) * small;
    const min = (maxFlags >= 3 ? 2.6 : 3) * SP * small + stack * (maxFlags >= 3 ? 1 : 0.55);
    let y0 = (dir > 0 ? Math.max : Math.min)(...notes.map((e, i) => near[i] + dir * min - at(xs[i])));
    // Beams reach at least the middle line when the notes sit on ledgers.
    if (notes[0].alone && toY(notes[0], 0) === 0) {
      if (dir > 0 && y0 < 40 - Math.min(0, rise)) y0 = 40 - Math.min(0, rise);
      if (dir < 0 && y0 > 40 - Math.max(0, rise)) y0 = 40 - Math.max(0, rise);
    }
    for (const e of rests) {
      const gap = REST_CLEAR + stack + BEAM * small - dir * at(e.x);
      y0 = dir > 0 ? Math.max(y0, e.bottom + gap) : Math.min(y0, e.top - gap);
    }
    const yAt = (x) => y0 + at(x);
    const svg = [];
    notes.forEach((e, i) => {
      const tip = yAt(xs[i]);
      if (e.el.stem !== 'none') svg.push(line(xs[i], far[i] + (dir > 0 ? 2 : -2), xs[i], tip, STEM, ' class="note-stem"'));
      e.stemTip = tip;
      if (typeof e.el.tremolo === 'number') svg.push(this.tremoloAt(e, tip, dir));
    });
    const strokes = [];
    svg.push(this.beamStrokes(notes, xs, yAt, dir, small, strokes));
    return { svg: `<g class="beam-group">${svg.join('')}</g>`, strokes };
  }

  tremoloAt(e, tip, dir) {
    return this.strokes(e, Math.min(5, e.el.tremolo), tip - dir * (e.value.flags * 15 + e.el.tremolo * 6 + 2));
  }

  beamStrokes(notes, xs, yAt, dir, small = 1, strokes = []) {
    const n = notes.length;
    const th = BEAM * small;
    const pitch = (BEAM + BEAM_GAP) * small;
    const stroke = (xa, xb, level) => {
      const o = -dir * level * pitch;
      strokes.push({ dir, xa, xb, edge: (x) => yAt(x) + o - dir * th }); // the side toward the notes
      return `<path class="beam" d="M${r1(xa)} ${r1(yAt(xa) + o)}L${r1(xb)} ${r1(yAt(xb) + o)}v${r1(-dir * th)}L${r1(xa)} ${r1(yAt(xa) + o - dir * th)}Z"/>`;
    };
    let svg = '';
    const levels = Math.max(...notes.map((e) => e.value.flags));
    for (let level = 0; level < levels; level += 1) {
      let i = 0;
      while (i < n) {
        if (notes[i].value.flags <= level) { i += 1; continue; } // eslint-disable-line no-continue
        let j = i;
        while (j + 1 < n && notes[j + 1].value.flags > level && !(level >= 1 && this.beamSplits(notes[j], notes[j + 1], level))) j += 1;
        if (j > i) svg += stroke(xs[i] - STEM / 2, xs[j] + STEM / 2, level);
        else {
          // A lone short note: a stub toward the note it shares a beat with.
          const back = i === n - 1 || (i > 0 && notes[i - 1].dots > 0) || (i > 0 && notes[i].at - notes[i - 1].at > notes[i].dur + EPS && Math.floor(notes[i - 1].beat + EPS) === Math.floor(notes[i].beat + EPS));
          const room = back ? xs[i] - xs[i - 1] : xs[i + 1] - xs[i];
          const len = Math.min(22 * small, room * 0.5);
          svg += back ? stroke(xs[i] - len, xs[i] + STEM / 2, level) : stroke(xs[i] - STEM / 2, xs[i] + len, level);
        }
        i = j + 1;
      }
    }
    return svg;
  }

  beamSplits(a, b, level) {
    // Only the main beam runs on over a rest.
    if (b.at > a.at + a.dur + EPS) return true;
    return b.el.beamBreak !== undefined && b.el.beamBreak <= level + 1 && a.dur > 0;
  }

  /**
   * Place a beam between two staves before the marks, so that they can keep
   * clear of it. That takes the distance between the staves: a guess at first,
   * and `crossBeamsMoved` draws the system again if the marks widened it.
   */
  shapeCrossBeam(c) {
    if (!this.apart) this.apart = new Map();
    if (!this.crossRoom) this.crossRoom = new Map();
    const key = `${c.upper}|${c.lower}`;
    const [up, low] = [this.staves[c.upper], this.staves[c.lower]];
    const { room, stem } = this.crossRoom.get(c.beam) || {}; // the beam stays above `room`, in the lower staff's units
    const wanted = Math.min(80 + 9 * SP, c.beam.split ? 0 : c.reach);
    const held = room === undefined ? 0 : this.crossLowest(c, 0) + stem + c.levels * 15 - room;
    c.apart = Math.max(this.floorBetween(up, low), wanted, held, this.apart.get(key) || 0);
    this.apart.set(key, c.apart);
    c.ink = [];
    if (c.beam.split) { this.drawSplitBeam(c); return; }
    const { yAt, stems, xs } = this.crossBeamShape(c, 0, c.apart);
    stems.forEach(([x, y0, y1], i) => c.ink.push({ x0: x - 2, x1: x + 2, y0: Math.min(y0, y1), y1: Math.max(y0, y1), stands: !c.hang.includes(c.notes[i]) }));
    for (let i = 1; i < xs.length; i += 1) c.ink.push({ x0: xs[i - 1], x1: xs[i], y0: Math.min(yAt(xs[i - 1]), yAt(xs[i])) - c.levels * 15 + 5, y1: Math.max(yAt(xs[i - 1]), yAt(xs[i])) });
  }

  /** The lowest head whose stem hangs down to the beam. */
  crossLowest({ hang }, y) { return y + Math.max(...hang.flatMap((e) => e.heads.map((h) => h.y))); }

  /** Whether the staves ended up farther apart than the beams between them assumed. */
  crossBeamsMoved() {
    this.passes = (this.passes || 0) + 1;
    let moved = false;
    for (const c of this.crossBeams) {
      const apart = this.staves[c.lower].y - this.staves[c.upper].y;
      if (apart > c.apart + 0.5 || c.retry) { this.apart.set(`${c.upper}|${c.lower}`, apart); moved = true; }
    }
    return moved && this.passes < 6;
  }

  /** Slope, height and stems of a beam between staves whose top lines lie at `top` and `bottom`. */
  crossBeamShape(c, top, bottom) {
    const { notes, hang, levels } = c;
    const yOfHead = (h) => (h.note.staff.index === c.upper ? top : h.note.staff.index === c.lower ? bottom : this.staves[h.note.staff.index].y) + h.y;
    const highest = Math.min(...notes.filter((e) => !hang.includes(e)).flatMap((e) => e.heads.map(yOfHead)));
    const xs = notes.map((e) => e.stemX);
    const a = notes[0].heads[0].y;
    const slope = notes[0].heads[0].note.staff === notes[notes.length - 1].heads[0].note.staff
      ? Math.max(-10, Math.min(10, (notes[notes.length - 1].heads[0].y - a) * 0.3)) : 0;
    let mid = (this.crossLowest(c, top) + highest) / 2 + ((levels - 1) * 15) / 2;
    if (this.crossRoom.has(c.beam)) mid = Math.min(mid, bottom + this.crossRoom.get(c.beam).room - Math.abs(slope) / 2);
    const yAt = (x) => mid + slope * ((x - xs[0]) / (xs[xs.length - 1] - xs[0] || 1) - 0.5);
    const stems = notes.map((e, i) => {
      const abs = e.heads.map(yOfHead);
      // The main beam is the lower edge, so stems from above run through to it.
      return [xs[i], hang.includes(e) ? Math.min(...abs) : Math.max(...abs), yAt(xs[i]) - (hang.includes(e) ? 0 : (e.value.flags - 1) * 15)];
    });
    return { xs, yAt, stems };
  }

  /** A beam whose notes sit on two staves, drawn once the staves are placed. */
  drawCrossBeam(c) {
    const { xs, yAt, stems } = this.crossBeamShape(c, this.staves[c.upper].y, this.staves[c.lower].y);
    stems.forEach(([x, y0, y1], i) => {
      const e = c.notes[i];
      if (e.el.stem !== 'none') this.overlay.push(line(x, y0, x, y1, STEM));
      e.stemTip = y1 - (c.hang.includes(e) ? 0 : BEAM) - this.staves[e.notes[0].staff.index].y;
    });
    this.overlay.push(this.beamStrokes(c.notes, xs, yAt, 1));
  }

  /** The beam of a chord on both staves lies outside them, like that of one staff. */
  drawSplitBeam(c) {
    const down = c.notes[0].stemDown;
    const index = down ? c.lower : c.upper;
    const t = this.staves[index];
    const shift = (staff) => (staff.index === index ? 0 : down ? -c.apart : c.apart);
    t.late.push(this.beamInk(c.notes, down ? 1 : -1, (e, y, h) => (h ? y + shift(h.note.staff) : NaN)).svg);
    c.notes.forEach((e, i) => {
      const ys = e.heads.map((h) => h.y + shift(h.note.staff));
      if (i) t.sky.add(c.notes[i - 1].stemX, e.stemX, Math.min(c.notes[i - 1].stemTip, e.stemTip), Math.max(c.notes[i - 1].stemTip, e.stemTip));
      const toUpper = down ? c.apart : 0;
      c.ink.push({ x0: e.stemX - 2, x1: e.stemX + 2, y0: Math.min(e.stemTip, ...ys) + toUpper, y1: Math.max(e.stemTip, ...ys) + toUpper, stands: true });
    });
    c.notes.forEach((e) => { e.stemTip -= shift(e.notes[0].staff); });
  }

  /**
   * Room between the staves for a dynamic beside or under a beam that joins
   * them: it moves up to 2.5 spaces left, or a little right, to clear stems and
   * barlines. Under a beam it sits close, and the beam gives way upward.
   * False if there is none.
   */
  fitBetween(s, it, others) {
    const beams = this.crossBeams.filter((c) => c.upper === s.staff.index);
    const meets = (x0, x1, pad) => (o) => o.x1 > x0 - pad && o.x0 < x1 + pad;
    const inks = beams.flatMap((c) => c.ink.map((k) => ({ ...k, c })));
    const lean = /f$/.test(it.el.dynamic) ? F_LEAN : 0;
    if (!inks.some(meets(it.x0, it.x1 + lean, 4))) return true;
    const [top, bottom] = this.dynamicInk(it.size);
    const waves = this.waves.filter((w) => w.up <= s.staff.index && s.staff.index < w.low).map((w) => ({ x0: w.x / s.k - 6, x1: w.x / s.k + 6 }));
    const walls = [...others, ...waves, ...[this.x0, ...this.bars.map((b) => b.x1)].map((x) => ({ x0: x - 2, x1: x + 2 }))];
    for (const by of [0, -4, 4, -8, 8, -12, -16, -20, -24, -28, -32, -36, -40, -44, -50]) {
      const [x0, x1] = [it.x0 + by, it.x1 + by + lean];
      const over = inks.filter(meets(x0, x1, 4));
      if (walls.some(meets(x0, x1, 4)) || over.some((k) => k.stands)) continue; // eslint-disable-line no-continue
      const low = this.staves[beams[0].lower];
      const floor = Math.min(0, low.sky.topIn(x0, x1)) - CROSS_FLOOR - (bottom - top); // the highest the mark's top may lie, from the lower staff
      const under = s.sky.bottomIn(x0, x1);
      const need = (stem) => (over.length ? Math.max(...over.map((k) => this.crossLowest(k.c, 0) + stem + k.c.levels * 15)) + CROSS_CLEAR : Math.max(80, under) + 7);
      const stem = CROSS_STEMS.find((v) => need(v) - floor <= 80 + CROSS_GAP);
      if (!stem) continue; // eslint-disable-line no-continue
      it.x0 = x0;
      it.x1 = x1 - lean;
      if (over.length) {
        const beamLow = Math.max(...over.map((k) => k.y1));
        const room = floor - CROSS_CLEAR;
        for (const { c } of over) {
          if (beamLow <= c.apart + room + 0.5) continue; // eslint-disable-line no-continue
          const old = this.crossRoom.get(c.beam) || { room, stem };
          this.crossRoom.set(c.beam, { room: Math.min(room, old.room), stem: Math.min(stem, old.stem) });
          c.retry = true;
        }
        it.mid = Math.max(beamLow, under) + CROSS_CLEAR - top - 8;
      } else {
        // Beside the beam: toward the middle of the space, up to 1.75 spaces lower than it has to be.
        const high = Math.max(80, under) + 7;
        it.mid = high + Math.max(0, Math.min(1.75 * SP, (beams[0].apart + floor - high) / 2)) - top - 8;
      }
      return true;
    }
    return false;
  }

  // ---- marks attached to notes ------------------------------------------

  staffEntries(s) {
    const list = [];
    for (const b of this.bars) for (const e of s.staff.bars[b.bi].entries) if (!e.hidden && e.x !== undefined && e.sys === this) list.push(e);
    return list;
  }

  /**
   * Harmonic diamonds and the letters of strings come as text at a beat, but
   * belong to the note there: the highest one, or the lowest if they are
   * written below. The rest of the text is left to drawTexts.
   */
  attachMarks(s) {
    const outer = (e, below) => e.heads.reduce((a, b) => ((below ? b.y > a.y : b.y < a.y) ? b : a));
    s.attached = new Set();
    s.stringNames = new Map();
    const entries = this.staffEntries(s).filter((e) => !e.rest && e.heads.length);
    entries.forEach((e) => { e.harmonic = null; });
    for (const m of this.markers(s, (el) => el.text !== undefined && !el.system)) {
      const runs = this.runsOf(m.el);
      const harmonic = runs.length === 1 && /^noteheadDiamond/.test(runs[0].glyph || '');
      if (!harmonic && !(runs.length === 1 && /^\s*[A-EG]\s*$/.test(runs[0].text || ''))) continue; // eslint-disable-line no-continue
      const below = m.el.placement === 'below';
      const height = (e) => outer(e, below).y * (below ? -1 : 1);
      const [e] = entries.filter((o) => Math.abs(o.at - m.at) < EPS).sort((a, b) => height(a) - height(b));
      if (!e) continue; // eslint-disable-line no-continue
      s.attached.add(m);
      const head = outer(e, below);
      const cx = e.x + head.dx + head.w / 2;
      if (harmonic) e.harmonic = { above: !below, cx, w: head.w }; else s.stringNames.set(m, { e, cx });
    }
  }

  /**
   * String letters, before the dynamics so that these stay outside: centred
   * on their note, below the staff in one row, above it each close to its
   * note. Two letters of one note stand in a column.
   */
  drawStringNames(s) {
    const columns = new Map();
    for (const [m, { e, cx }] of s.stringNames) {
      const above = m.el.placement !== 'below';
      const key = `${above}${e.at}`;
      if (!columns.has(key)) columns.set(key, { above, cx, items: [] });
      const [run] = this.runsOf(m.el);
      const item = this.textItem([{ ...run, text: run.text.trim() }]);
      columns.get(key).items.push({ ...item, h: item.h - 7 });
    }
    const all = [...columns.values()];
    for (const c of all) {
      const w = Math.max(...c.items.map((i) => i.w)) / 2;
      c.y = c.above ? Math.min(0, s.sky.topIn(c.cx - w, c.cx + w)) - NAME_GAP : Math.max(80, s.sky.bottomIn(c.cx - w, c.cx + w)) + NAME_GAP;
    }
    const low = all.filter((c) => !c.above).sort((a, b) => a.y - b.y);
    if (low.length) {
      const usual = low[Math.floor((low.length - 1) / 2)].y;
      const row = Math.max(...low.filter((c) => c.y <= usual + NAME_DROP).map((c) => c.y));
      low.forEach((c) => { c.y = Math.max(c.y, row); });
    }
    for (const { cx, items, above, y } of all) {
      let at = y;
      for (const { w, h, svg } of items) {
        const base = above ? at : at + h;
        s.out.push(`<g class="string-name" transform="translate(${r1(cx - w / 2)} ${r1(base)})">${svg}</g>`);
        s.sky.add(cx - w / 2, cx + w / 2, base - h, base);
        at = above ? base - h - NAME_GAP : base + NAME_GAP;
      }
    }
  }

  /** A grace note as `drawTies` sees a note. */
  tiedGrace(e, g) {
    return { ...e, sys: g.sys, x: g.absX, heads: g.heads, stemX: g.stemX, stemDown: g.stemDown, value: g.value, el: g.src, beam: g.beam, dots: 0, articulations: [], scale: GRACE };
  }

  drawTies(s) {
    for (const t of this.spanners.ties.get(s.staff) || []) {
      const a = t.from.at >= this.start - EPS && t.from.at < this.end - EPS;
      const z = t.to && t.to.at >= this.start - EPS && t.to.at < this.end - EPS;
      if (!a && !z) continue; // eslint-disable-line no-continue
      const origin = t.g ? this.tiedGrace(t.from, t.g) : t.from;
      const src = a ? origin : t.to;
      const note = a ? t.note : t.toNote;
      if (src.sys !== this || !src.heads) continue; // eslint-disable-line no-continue
      const target = note.staff === s.staff ? s : this.staves[note.staff.index];
      const y = yOf(note.pos);
      const chord = src.heads.filter((h) => h.note.staff === note.staff).map((h) => h.note.pos);
      // Where the stems split no voices, a tie into another stem or into a split voice
      // keeps its note's stem side, on both lines if it is broken.
      const lead = t.from.stemSide ? t.from : src;
      const far = lead === t.from ? t.to : t.from;
      const turns = lead.stemSide && far && (far.stemDown !== lead.stemDown || (far.forced && !far.stemSide));
      const small = t.g && graceTieSide(t.from, t.g, t.note);
      let up;
      if (small) up = small.up;
      else if (turns) up = !lead.stemDown;
      else if (src.forced && !src.alone) up = (src.forced === 'up') !== Boolean(src.crossed);
      else if (chord.length > 1) up = this.chordTieUp(chord, note.pos);
      else up = src.stemDown;
      // Between two notes of a chord it lies in the gap between them, else outside the head.
      const d = up ? -1 : 1;
      const within = (e) => Boolean(e) && Boolean(e.heads) && e.heads.some((h) => h.note.staff === note.staff && d * (note.pos - h.note.pos) > 0);
      // Also from the left head of a second without a stem, when the chord has marks on that side: they stand under its neighbour.
      const marked = a && t.from.articulations.some((k) => ['accent', 'tenuto', 'portato', 'staccato', 'staccatissimo'].includes(k)) && up === (t.from.forced && !t.from.alone ? t.from.forced === 'up' : Boolean(t.from.stemDown));
      const aside = marked && !(t.from.value.stem && t.from.el.stem !== 'none') && t.from.heads.some((h) => h.note === note && h.dx < 0);
      // Beside a harmonic's diamond too.
      const inner = small ? small.inner : within(t.from) || within(t.to) || aside || [t.from, t.to].some((e) => e && e.harmonic);
      const ya = y + d * (inner ? 5 : 15.6) * (small ? 1 : src.scale);
      let xa = a ? this.tieEnd(origin, t.note, up, inner, true) : 0;
      let xz = z ? this.tieEnd(t.to, t.toNote, up, inner, false) : this.x1 - 3;
      if (!t.to) xz = this.ringEnd(t.from, note.staff, xa, t.g);
      // From the line before: from just after the signatures, nearer to them when its note is close.
      if (!a) xa = Math.max(this.x0 + this.preludeW - 13, Math.min(this.x0 + this.preludeW, xz - 1.5 * SP));
      // Where the notes stand close it comes nearer to them, but is always there to see.
      const lack = Math.max(0, TIE_MIN - (xz - xa));
      if (a) xa -= Math.min(10, z ? lack / 2 : lack);
      if (z) xz += Math.min(10, a ? lack / 2 : lack);
      for (const [e, there] of [[origin, a], [t.to, z]]) if (there) e[up ? 'tieAbove' : 'tieBelow'] = true;
      const h = this.tieHeight(target.staff, ya, d, (xz - xa) / SP);
      const arm = (xz - xa) * 0.2;
      const curve = (from, to, k) => `C${r1(from)} ${r1(ya + d * k)} ${r1(to)} ${r1(ya + d * k)}`;
      target.late.push(`<path class="tie" d="M${r1(xa)} ${r1(ya)}${curve(xa + arm, xz - arm, h)} ${r1(xz)} ${r1(ya)}${curve(xz - arm, xa + arm, h - TIE_THICK)} ${r1(xa)} ${r1(ya)}Z" stroke="currentColor" stroke-width="0.8" stroke-linejoin="round"/>`);
      // In eight pieces, so that a slur can follow the tie's curve.
      const at = (k) => [xa + (xz - xa) * (0.6 * k + 1.2 * k * k - 0.8 * k ** 3), 3 * h * k * (1 - k)];
      for (let i = 0; i < 8; i += 1) {
        const [[x0, y0], [x1, y1]] = [at(i / 8), at((i + 1) / 8)];
        const top = ya + d * Math.max(y0, y1);
        target.sky.add(x0, x1, Math.min(ya, top), Math.max(ya, top), { voice: src.voice });
      }
    }
  }

  /**
   * Side of a tie in a chord. The outer ones go outward, the others away from the
   * middle line, but not toward a second or into a gap that holds one already.
   */
  chordTieUp(chord, pos) {
    const list = [...new Set(chord)].sort((a, b) => b - a);
    let up = true;
    for (let i = 1; i < list.length && list[i - 1] !== pos; i += 1) {
      const free = up && list[i - 1] - list[i] > 1;
      up = i < list.length - 1 && free && (list[i] >= 0 || list[i] - list[i + 1] === 1);
    }
    return up;
  }

  /** Where a tie leaves a note, or reaches it: over the head, or beside it if something stands there. */
  tieEnd(e, note, up, inner, isStart) {
    const own = e.heads.find((h) => h.note === note);
    if (!own) return e.x + (isStart ? HEAD_W : 0);
    const d = up ? -1 : 1;
    const middle = e.x + own.dx + (own.w || HEAD_W) / 2;
    // A stem on the tie's side, with its flag.
    const stem = e.value.stem && e.el.stem !== 'none' && e.stemDown !== up ? e.stemX : null;
    // A tenuto in the next space of the staff leaves no way under it, only beside it.
    const mark = own.y + d * SP;
    const beside = !inner && stem === null && mark > 0 && mark < 80 && own.y % SP !== 0 && e.articulations.some((k) => k === 'tenuto' || k === 'portato');
    // Within a chord: the heads on its way, seconds too.
    const near = e.heads.filter((h) => h.note.staff === note.staff && d * (h.y - own.y) >= 0 && d * (h.y - own.y) <= SP);
    if (isStart) {
      let x = middle + (beside ? 17 : 7);
      if (stem !== null && stem > x - 8) x = stem + 16;
      if (stem !== null && e.value.flags && !e.beam) x = Math.max(x, stem + 26 * e.scale);
      if (inner) x = Math.max(...near.map((h) => e.x + h.dx + h.w + 16), e.dots ? e.x + e.dotX + (e.dots - 1) * 11 * e.scale + 24 : 0);
      return x;
    }
    let x = inner ? Math.min(...near.map((h) => e.x + h.dx - 14)) : middle - (beside ? 17 : 6);
    if (stem !== null && stem < x + 8) x = Math.min(x, stem - 15);
    for (const h of e.heads) if (h.accidental && h.note.staff === note.staff && Math.abs(h.y + d * 12 - own.y) < 36) x = Math.min(x, e.x + h.accidental.dx - 5);
    return x;
  }

  /** A tie that only rings on reaches toward what its staff shows next, or to the barline. */
  ringEnd(e, staff, xa, g) {
    const b = this.bars.find((q) => e.at < q.bar.start + q.bar.beats - EPS);
    const after = staff.bars[b.bi + 1];
    const past = g && !g.after ? e.at : e.at + e.dur;
    let end = Math.min(...this.staves[staff.index].cells.filter((c) => c.opens && c.x0 > xa).map((c) => c.x0));
    for (const o of this.staves.flatMap((q) => q.staff.bars[b.bi].entries)) {
      if (o.hidden || o.at < past - EPS || !(o.rest ? o.staff === staff : o.notes.some((n) => n.staff === staff))) continue; // eslint-disable-line no-continue
      const ink = (o.heads || []).flatMap((h) => [h.dx, h.accidental ? h.accidental.dx : 0]);
      end = Math.min(end, this.entryX(o) + Math.min(0, ...ink), ...o.graces.map((q) => q.absX).filter((x) => x > xa));
    }
    if (end < Infinity) return end - Math.max(5, Math.min(0.8 * SP, end - xa - 2 * SP));
    return b.x1 - Math.max(3, b.size.barlineW / this.k) - (after && after.clefBefore ? clefWidth(after.clefBefore) * 0.7 + 10 : 0);
  }

  /** Height of a tie's control points: more for a long one, and its top never on a staff line. */
  tieHeight(staff, ya, d, len) {
    const h = SP * Math.max(0.75, Math.min(0.75 + (len - 7) * 0.15, 1.5 + (len - 12) * 0.045, 2.08));
    const lines = staff.lines === 5 ? [0, 20, 40, 60, 80] : staff.lines === 1 ? [40] : [];
    const top = ya + d * 0.75 * h;
    const [clear, thick] = [STAFF_LINE / 2 + 3, 0.75 * TIE_THICK];
    // How far the band of ink at the top is from standing free, inward or outward.
    for (const y of lines) {
      const past = d * (top - y);
      if (past > -clear && past < clear + thick) return h + (past + clear < clear + thick - past ? -(past + clear) : clear + thick - past) / 0.75;
    }
    return h;
  }

  /**
   * The inner control points of a slur whose bow is h1 and h2 high. It leans with
   * the line between its ends; what a high bow has over that stands upright.
   */
  bow([xa, ya], [xz, yz], up, h1, h2) {
    const slope = Math.max(-1, Math.min(1, (yz - ya) / Math.max(1, xz - xa)));
    const ux = 1 / Math.hypot(1, slope);
    const uy = slope * ux;
    const len = Math.hypot(xz - xa, yz - ya);
    const arm = Math.min(len * 0.3, 10 + len * 0.2, 130);
    const d = up ? -1 : 1;
    const lean = Math.min(h1, h2, 28);
    const [x1, x2] = [-1, 1].map((k) => Math.max(0, Math.min((xz - xa) * 0.6, (arm + k * d * lean * slope) * ux)));
    const rise = (h) => d * (h - lean + lean * ux);
    return [xa + x1, ya + arm * uy + rise(h1), xz - x2, yz - arm * uy + rise(h2)];
  }

  /** A slur with the two heights of its bow, tapered to its ends. */
  slurPath(from, to, up, h1, h2, dashed, thick = SLUR_THICK) {
    const side = (t) => this.bow(from, to, up, h1 - t, h2 - t).map(r1);
    const [a, z] = [from.map(r1).join(' '), to.map(r1).join(' ')];
    const [x1, y1, x2, y2] = side(0);
    const outer = `M${a}C${x1} ${y1} ${x2} ${y2} ${z}`;
    if (dashed) return `<path class="slur" d="${outer}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-dasharray="9 7"/>`;
    const [i1, j1, i2, j2] = side(thick);
    return `<path class="slur" d="${outer}C${i2} ${j2} ${i1} ${j1} ${a}Z" stroke="currentColor" stroke-width="0.8" stroke-linejoin="round"/>`;
  }

  /**
   * All marks of a note in one stack: dot or line nearest, then the accent.
   * Dots and lines alone may sit in a space of the staff; a stack with an
   * accent or a harmonic's diamond stands wholly outside it. The diamond goes
   * over dots and lines, under an accent, and a slur meets it at its side.
   * A slur that ends on the note stays there, under a stack with an accent. With
   * two spaces free in the staff the stack is drawn after it (`afterSlurs`); with
   * less it keeps its place, and drawSlurs moves the slur's end clear of `e.stack`.
   */
  drawArticulations(s, afterSlurs) {
    const NAMES = {
      staccato: 'staccato', accent: 'accent', tenuto: 'tenuto', marcato: 'marcato', portato: ['tenuto', 'staccato'], staccatissimo: 'staccatissimo',
    };
    const order = ['staccato', 'staccatissimo', 'tenuto', 'harmonic', 'accent', 'marcato'];
    for (const e of this.staffEntries(s)) {
      const list = e.articulations.flatMap((a) => NAMES[a] || []);
      const { harmonic } = e;
      if (!afterSlurs) { e.stack = null; e.accented = null; }
      if (harmonic) list.push('harmonic');
      if (!list.length || e.rest) continue; // eslint-disable-line no-continue
      list.sort((a, b) => order.indexOf(a) - order.indexOf(b));
      // A beam between two staves leaves only the notehead side free.
      const poly = e.forced && !e.alone && !(e.beam && e.beam.cross);
      const marcato = list.includes('marcato');
      const lifted = marcato && !poly && !e.stemDown && !(e.beam && e.beam.cross); // marcato prefers above, even past a stem
      const above = harmonic && !(e.beam && e.beam.cross) ? harmonic.above : lifted || (poly ? e.forced === 'up' : e.stemDown);
      const stemSide = e.stemDown !== above && e.value.stem && e.stemTip !== undefined && !(e.beam && e.beam.cross);
      const dotted = marcato && !harmonic && list.includes('staccato');
      const strong = list.some((a) => a === 'harmonic' || a === 'accent' || a === 'marcato' || a === 'staccatissimo') && !(dotted && above && !stemSide);
      // The small slur of a grace note, alone there, has the stack drawn after it too.
      const room = stemSide || (above ? e.top >= 2 * SP : e.bottom <= 2 * SP);
      if (strong || dotted) e.accented = above ? 'above' : 'below';
      const slurs = (strong || (dotted && !stemSide)) && !harmonic ? this.slursAt(e, above) : [];
      if (afterSlurs !== (strong && slurs.length > 0 && (room || slurs.every((q) => this.graceSlur(q))))) continue; // eslint-disable-line no-continue
      // A chord on two staves carries its marks on the staff at that end.
      const t = e.crossStaff ? this.staves[e.notes[above ? e.notes.length - 1 : 0].staff.index] : s;
      const near = e.heads.filter((h) => h.note.staff === t.staff).map((h) => h.y);
      const split = near.length && near.length < e.heads.length;
      const cx = harmonic ? harmonic.cx : e.x + (HEAD_W * e.scale) / 2;
      const dir = above ? -1 : 1;
      const mx = stemSide && !lifted && !harmonic ? e.stemX : cx;
      let y = above ? e.top : e.bottom;
      if (split) y = above ? Math.min(...near) - 10 : Math.max(...near) + 10;
      if (stemSide) y = above ? Math.min(e.stemTip, e.top) : Math.max(e.stemTip, e.bottom);
      if (strong) {
        // Clear of the staff and of what stands right over the note, not of what is beside it.
        const half = Math.max(...list.map((a) => { const b = box(a === 'harmonic' ? HARMONIC : `${a}Above`); return (b.x1 - b.x0) / 2; })) + 1;
        const ink = t.sky.reach(mx - half, mx + half, above, e);
        y = above ? Math.min(y, 0, ink) : Math.max(y, 80, ink);
      }
      let gap = strong || dotted ? 0.4 * SP : 5;
      e.diamond = null;
      if (slurs.length && !afterSlurs) e.stack = { above, edge: above ? e.top : e.bottom, marks: [] };
      list.forEach((a, i) => {
        if (a === 'harmonic') {
          const b = box(HARMONIC);
          const w = (b.x1 - b.x0) / 2;
          const mid = y + dir * (0.4 * SP + b.y1);
          t.late.push(this.glyph(HARMONIC, mx - w, mid, 1, ' class="harmonic"'));
          y = mid + dir * b.y1;
          // A little narrower than it is: ties and slurs start right beside it.
          t.sky.add(mx - w + 4, mx + w - 4, mid + b.y0, mid + b.y1, { markOf: e });
          if (i === list.length - 1) e.diamond = { above, y: mid, x: mx, w };
          gap = 0.4 * SP;
          return;
        }
        const name = `${a}${above ? 'Above' : 'Below'}`;
        const b = box(name);
        const h = b.y1 - b.y0;
        let at = y + dir * gap;
        let x = mx - (b.x0 + b.x1) / 2;
        if (dotted && a === 'staccato') { at -= dir * (h / 2); x += dir * NEST; } // the dot sits in the marcato's open end
        else if (dotted && a === 'marcato') at = y - dir * (box('staccatoAbove').y1 - box('staccatoAbove').y0) / 2;
        // Small marks between the note and the far side of the staff sit in a space, never on
        // a line of the staff or a ledger line: from C4 up in the space over the lowest line.
        else if (!strong) {
          const inside = at > -4 && at < 84;
          const tied = !inside && (above ? e.tieAbove : e.tieBelow) ? 6 : 0; // over the end of a tie
          if (inside || (above ? at >= 84 : at <= -4)) {
            let c = at + dir * (h / 2);
            c = dir < 0 ? Math.floor((c - 10) / SP) * SP + 10 : Math.ceil((c - 10) / SP) * SP + 10;
            at = dir * Math.max(dir * (c - dir * (h / 2)), tied ? dir * at + tied : -Infinity);
          } else at += dir * tied;
        }
        t.late.push(this.glyph(name, x, at, 1, ' class="articulation"'));
        y = at + dir * h;
        const ink = [mx - (b.x1 - b.x0) / 2, mx + (b.x1 - b.x0) / 2, Math.min(at, y), Math.max(at, y)];
        t.sky.add(...ink, { markOf: e });
        if (e.stack) e.stack.marks.push({ name: a, ink });
        if (strong) gap = 0.15 * SP;
      });
      if (afterSlurs) continue; // eslint-disable-line no-continue
      if (above) e.top = Math.min(e.top, y); else e.bottom = Math.max(e.bottom, y);
    }
  }

  /**
   * Articulations of grace notes, at grace size. Dots and tenutos alone stand at
   * the head, away from the stem, and a slur starts beyond them. A stack with an
   * accent stands outside the staff on the side its slur leaves free.
   */
  drawGraceMarks(s) {
    const order = ['staccato', 'staccatissimo', 'tenuto', 'accent', 'marcato'];
    for (const b of this.bars) for (const e of s.staff.bars[b.bi].entries) for (const g of e.graces) {
      const marks = [...new Set([].concat(g.src.articulation || []).flatMap((a) => (a === 'portato' ? ['tenuto', 'staccato'] : a)))].filter((a) => order.includes(a));
      if (!marks.length || g.hidden || g.sys !== this) continue; // eslint-disable-line no-continue
      marks.sort((a, z) => order.indexOf(a) - order.indexOf(z));
      const strong = marks.some((a) => a !== 'staccato' && a !== 'tenuto');
      const slurs = strong ? this.spanners.slurs.filter((q) => q.from.g === g || q.to.g === g) : [];
      let above = g.stemDown || marks.includes('marcato');
      if (e.forced && !e.alone) above = e.forced === 'up';
      else if (slurs.length && slurs.every((q) => q.up === slurs[0].up)) above = !slurs[0].up;
      const dir = above ? -1 : 1;
      const cx = g.absX + (HEAD_W * GRACE) / 2;
      const outside = strong || (g.value.stem && above !== g.stemDown);
      let y = above ? g.top : g.bottom;
      if (outside) y = above ? s.sky.topIn(cx - 9, cx + 9) : s.sky.bottomIn(cx - 9, cx + 9);
      let gap = outside ? 0.4 * SP : 3;
      for (const a of marks) {
        const name = `${a}${above ? 'Above' : 'Below'}`;
        const m = box(name);
        const h = (m.y1 - m.y0) * GRACE;
        const w = (m.x1 - m.x0) * GRACE;
        let at = y + dir * gap;
        // Beside the head: the middle of the nearest free space, never on a staff or ledger line.
        const mid = y + dir * (h / 2 + 1.5);
        if (!outside && (above ? mid > 0 : mid < 80)) at = (above ? Math.floor : Math.ceil)((mid - 10) / SP) * SP + 10 - dir * (h / 2);
        s.late.push(this.glyph(name, cx - w / 2 - m.x0 * GRACE, at - (above ? m.y1 : m.y0) * GRACE, GRACE, ' class="articulation"'));
        y = at + dir * h;
        s.sky.add(cx - w / 2, cx + w / 2, Math.min(at, y), Math.max(at, y));
        if (outside) gap = 0.15 * SP;
      }
      if (above) g.top = Math.min(g.top, y - 2); else g.bottom = Math.max(g.bottom, y + 2);
    }
  }

  /** The slurs that start or end on this note, on the given side. */
  slursAt(e, up) {
    return this.spanners.slurs.filter((q) => q.up === up && ((q.from.e === e && !q.from.g) || (q.to.e === e && !q.to.g)));
  }

  /** From a grace note to its own note or the next one. */
  graceSlur({ from, to }) {
    return Boolean(from.g && !to.g && to.e.heads && to.e.at < from.e.at + from.e.dur + EPS);
  }

  /** Where a slur meets a note, on the given side. */
  slurAnchor(end, up, isStart) {
    const { e, g } = end;
    if (g && g.tip !== undefined && up !== Boolean(g.stemDown)) return { x: g.stemX + (isStart ? 5 : -2), y: g.tip + (up ? -7 : 7) };
    if (g) return { x: g.absX + (HEAD_W * GRACE) / 2, y: this.offLine(up ? g.top - 9 : g.bottom + 9, up) };
    if (e.rest || !e.heads) return { x: e.x + 10, y: up ? (e.top || 0) - 6 : (e.bottom || 80) + 6 };
    if (e.diamond && e.diamond.above === up) return { x: e.diamond.x + (isStart ? 1 : -1) * (e.diamond.w + 4), y: e.diamond.y };
    const stemThere = e.value.stem && e.stemTip !== undefined && (up ? !e.stemDown : e.stemDown);
    const d = up ? -1 : 1;
    if (stemThere) {
      const beam = e.beam ? e.beam.entries.filter((o) => o.stemTip !== undefined && !o.hidden) : [];
      const over = beam.length > 1 ? e !== beam[isStart ? beam.length - 1 : 0] : isStart && e.value.flags;
      // Over a beam or a flag; else beside the stem, on the side the slur goes.
      if (over || (e.beam && e.beam.cross)) return { x: e.stemX + (isStart ? 2 : -2), y: e.stemTip + d * (e.beam && e.beam.cross ? 7 : SLUR_GAP) };
      const head = up ? e.top : e.bottom;
      const y = d * Math.max(d * head + SLUR_GAP, Math.min(d * head + 41, d * e.stemTip - 18));
      return { x: e.stemX + (isStart ? 12 : up ? -9 : -13), y, beside: true };
    }
    return { x: e.x + (HEAD_W * e.scale) / 2, y: this.offLine(this.noteEdge(e, up) + d * SLUR_GAP, up), stack: this.stackAt(e, up) };
  }

  /** The stack with an accent under which a slur ends on this note. */
  stackAt(e, up) { return e.stack && e.stack.above === up ? e.stack : null; }

  /** How far a note reaches on one side, with its dots and tenutos but not such a stack. */
  noteEdge(e, up) { return (this.stackAt(e, up) || { edge: up ? e.top : e.bottom }).edge; }

  /**
   * A slur on notes with an accent, marcato or staccatissimo on its side. It starts
   * under these marks, and ends under them if it climbs to that note: the end moves
   * toward the slur's middle until the marks are clear. Where that leaves no clean
   * way, at an end it comes down to, and over a run with such marks on every note it
   * goes outside them. Null: no such marks.
   */
  underStacks(q, { s, from, to, A, Z, off, bend, climbs }) {
    const { up } = q;
    const d = up ? -1 : 1;
    const ends = [q.from, q.to];
    const all = [A, Z].map((end) => (end && end.stack) || null);
    if (!all[0] && !all[1]) return null;
    const reach = ({ e, g }) => Math.max(...(g ? g.notes : e.notes).map((n) => -d * n.pos));
    const rises = climbs || reach(q.to) > reach(q.from);
    const over = all.map((stack, i) => (stack ? this.offLine(d * Math.max(...stack.marks.flatMap((m) => m.ink.slice(2)).map((v) => d * v)) + d * SLUR_GAP, up) + off(ends[i]) : null));
    // The open end of half a slur keeps level with its note's.
    const outside = ([x, y], i) => [x, over[i] ?? ([A, Z][i] || over[1 - i] === null ? y : d * Math.max(d * y, d * over[1 - i]))];
    const near = this.staves.flatMap((o) => this.staffEntries(o)).filter((e) => !e.rest && e.heads);
    const inner = near.filter((e) => e.voice === q.from.e.voice && e.notes.some((n) => n.staff === s.staff) && e.at > q.from.e.at + EPS && e.at < q.to.e.at - EPS);
    const run = inner.length > 0 && inner.every((e) => e.accented === (up ? 'above' : 'below'));
    // The notes of other voices are no obstacle for the fit when they lie beyond the slur.
    const heads = near.filter((e) => ![q.from.e.voice, q.to.e.voice].includes(e.voice)).flatMap((e) => e.heads.filter((h) => h.note.staff === s.staff).map((h) => [e.x + h.dx + h.w / 2, h.y + off(ends[0])]));
    const meetsHead = (shape) => this.slurPoints(...shape).some(([x, y]) => heads.some(([cx, cy]) => Math.abs(x - cx) < 13 && Math.abs(y - cy) < 11));
    for (const stacks of run ? [] : [[all[0], rises ? all[1] : null], [all[0], null]]) {
      const shift = [0, 0];
      const tip = (i) => {
        const [x, y] = i ? to : from;
        if (!stacks[i]) return stacks[1 - i] && ![A, Z][i] ? [x, y] : outside([x, y], i);
        if (!shift[i]) return [x, y];
        // Beside the middle of the head it may stand a little closer to it.
        const near = this.offLine(stacks[i].edge + d * (SLUR_GAP - 5 * Math.min(1, shift[i] / 10)), up) + off(ends[i]);
        return [x + (i ? -shift[i] : shift[i]), d * Math.min(d * y, d * near)];
      };
      for (let k = 0; k < 24 && (stacks[0] || stacks[1]); k += 1) {
        const [one, other] = [tip(0), tip(1)];
        if (k && other[0] - one[0] < Math.min(STACK_LEFT, to[0] - from[0])) break;
        // Down to a note far outside the first one it would run steeply along the accent.
        if (stacks[0] && d * (other[1] - one[1]) > STACK_SLOPE * (other[0] - one[0])) break;
        const { shape, ink } = bend(one, other, stacks.filter(Boolean));
        const hit = stacks.map((stack, i) => Boolean(stack) && this.meets(shape, stack, off(ends[i])));
        if (!hit.includes(true)) {
          if (this.slurClean(shape, ink, one, other) && !meetsHead(shape) && !stacks.some((stack, i) => shift[i] && this.meetsOwn(shape, ends[i].e, !i, off(ends[i])))) return shape;
          break;
        }
        hit.forEach((h, i) => { if (h) shift[i] += 2; });
      }
    }
    return bend(outside(from, 0), outside(to, 1), []).shape;
  }

  /** Did a slur find its way with a modest bow, round all voices, its ends by their notes? */
  slurClean([a, z, up, h1, h2], ink, from, to) {
    const d = up ? -1 : 1;
    if (!ink || Math.max(h1, h2) > this.plainBow(a, z) * MODEST + 6) return false;
    if (d * (a[1] - from[1]) > 12 || d * (z[1] - to[1]) > 12) return false;
    return !this.slurPoints(a, z, up, h1, h2).some(([x, y]) => {
      const edge = up ? ink.topIn(x - 3, x + 3) : ink.bottomIn(x - 3, x + 3);
      return Number.isFinite(edge) && d * (edge - y) > -2;
    });
  }

  /** Does a slur whose end has moved meet the dots of its first note, or the accidentals of its last? */
  meetsOwn(shape, e, isStart, off) {
    const ink = isStart
      ? (e.dots ? e.dotYs.map((y) => [e.x + e.dotX, e.x + e.dotX + (e.dots - 1) * 11 * e.scale + 8, y - 4, y + 4]) : [])
      : e.heads.filter((h) => h.accidental).flatMap((h) => signInk(h.accidental.glyph, e.x + h.accidental.dx, h.y, e.scale));
    return this.slurPoints(...shape).some(([x, y]) => ink.some(([x0, x1, y0, y1]) => x > x0 - 5 && x < x1 + 5 && y - off > y0 - 5 && y - off < y1 + 5));
  }

  /** Does the slur meet these marks? Under an accent's closed end there is room. */
  meets(shape, stack, off) {
    const d = stack.above ? -1 : 1;
    const points = this.slurPoints(...shape);
    return stack.marks.some(({ name, ink: [x0, x1, y0, y1] }) => points.some(([x, y]) => {
      if (x < x0 - STACK_CLEAR || x > x1 + STACK_CLEAR) return false;
      const slant = name === 'accent' ? Math.max(0, Math.min(1, (x - x0) / (x1 - x0))) * 0.4 * (y1 - y0) : 0;
      const [near, far] = stack.above ? [y1 - slant, y0] : [y0 + slant, y1];
      return d * (y - off - near) > -STACK_CLEAR && d * (y - off - far) < STACK_CLEAR;
    }));
  }

  /** The tip of a slur never lies on a staff line. */
  offLine(y, up) {
    const line = Math.round(y / SP) * SP;
    return line >= 0 && line <= 80 && Math.abs(y - line) < 3.5 ? line + (up ? -3.5 : 3.5) : y;
  }

  /** Ends of a slur from a grace note to the note it leads to: from head to head, or from the stem tip above. */
  graceAnchors(A, Z, { e: from, g }, { e }, up) {
    const mid = e.x + (HEAD_W * e.scale) / 2;
    if (up) {
      Object.assign(Z, { x: mid, y: this.offLine(this.noteEdge(e, up) - SLUR_GAP, up), beside: false, stack: this.stackAt(e, up) });
      if (g.tip === undefined || g.stemDown) return;
      // From the stem's tip, however far that is below the note: the curve rises steeply beside the head.
      Object.assign(A, { x: g.stemX + 7, y: g.tip - 5 });
      Z.x = Math.max(g.stemX + 24, mid);
      // Under the note's own beam: it stays below that, and then starts right of the flag.
      Z.under = Boolean(e.beam && !e.beam.cross && !e.stemDown && e.stemTip !== undefined);
      const low = Z.under ? Math.max(...e.beam.entries.filter((o) => o.stemTip !== undefined).map((o) => o.stemTip)) + 16 : A.y;
      if (A.y < low) Object.assign(A, { x: g.stemX + 15, y: low });
      return;
    }
    if (!e.value.stem || !e.stemDown) return;
    // Left of a stem that points down, close under the two heads and the note's accidental.
    const low = Math.max(this.noteEdge(e, up), ...e.heads.filter((n) => n.accidental).map((n) => n.y + box(n.accidental.glyph).y1));
    Object.assign(Z, { x: e.stemX - 5, y: this.offLine(low + 4, up), beside: false, stack: this.stackAt(e, up) });
    if (g.tip === undefined || !g.stemDown) A.y = this.offLine(g.bottom + 3, up);
    // The flag of a single grace leaves no way up steeper than 45 degrees: a short slur ends level by the stem, a long one climbs as far as it is long.
    const len = Z.x - A.x;
    const flag = g.value.flags && from.graces.filter((o) => Boolean(o.after) === Boolean(g.after)).length === 1;
    if (flag && A.y - Z.y > 1.1 * Math.max(len, 1.5 * SP)) Z.y = this.offLine(A.y - (len < 2 * SP ? 0 : len), up);
  }

  /**
   * Ink of the notes under a slur between two staves: of one staff in its own
   * units, or of all staves, once they are placed, in those of the system. Given
   * the `stacks` its ends stand under, the other marks of its notes count too.
   */
  crossInk(q, only, step, stacks) {
    const ink = new Skyline(0, this.endX + 40, step);
    const voices = [q.from.e.voice, q.to.e.voice];
    const list = this.staves.flatMap((s) => this.staffEntries(s))
      .filter((e) => e.heads && voices.includes(e.voice) && e.at >= q.from.e.at - EPS && e.at <= q.to.e.at + EPS);
    const top = (staff) => (only ? 0 : this.staves[staff.index].y);
    const lead = q.from.g && !q.from.g.after; // it starts left of its own note's accidentals
    for (const e of list) {
      for (const h of e.heads) {
        if (only && h.note.staff !== only.staff) continue; // eslint-disable-line no-continue
        const y = top(h.note.staff) + h.y;
        ink.add(e.x + h.dx, e.x + h.dx + HEAD_W, y - 10, y + 10);
        if (h.accidental && (e.at > q.from.e.at + EPS || lead)) signInk(h.accidental.glyph, e.x + h.accidental.dx, y, e.scale).forEach((b) => ink.add(...b));
      }
      if (e.stemTip === undefined || (only && e.notes[0].staff !== only.staff)) continue; // eslint-disable-line no-continue
      const y = top(e.notes[0].staff);
      ink.add(e.stemX, e.stemX, y + Math.min(e.heads[0].y, e.stemTip), y + Math.max(e.heads[0].y, e.stemTip));
    }
    if (stacks) {
      for (const s of only ? [only] : this.staves) for (const b of s.sky.boxes) {
        if (list.includes(b.markOf) && !stacks.includes(b.markOf.stack)) ink.add(b.x0, b.x1, top(s.staff) + b.y0, top(s.staff) + b.y1);
      }
    }
    return ink;
  }

  /**
   * Ink an ordinary slur has to clear: that of its own voice, and with `others`
   * all else on the staff that does not lie wholly beyond the slur. Never the staff lines.
   */
  slurInk(q, s, up, [xa, ya], [xz, yz], others, stacks) {
    const ink = this.crossInk(q, s, 4);
    const voices = [q.from.e.voice, q.to.e.voice];
    const signs = []; // already there, by their real shape
    const graces = [];
    const own = (e) => stacks.find((k) => k === e.stack);
    for (const e of this.staffEntries(s)) {
      if (!voices.includes(e.voice) || e.at < q.from.e.at - EPS || e.at > q.to.e.at + EPS) continue; // eslint-disable-line no-continue
      const under = own(e); // the slur ends under its marks
      if (e.top !== undefined && !e.crossStaff) ink.add(e.x, e.x + (e.rest ? 20 : HEAD_W * e.scale), under && up ? under.edge : e.top, under && !up ? under.edge : e.bottom);
      for (const h of e.heads || []) if (h.accidental) signs.push(e.x + h.accidental.dx);
      for (const g of e.graces) {
        if (g.absX === undefined) continue; // eslint-disable-line no-continue
        graces.push(g);
        ink.add(g.absX, g.absX + HEAD_W * GRACE, g.top, g.bottom);
        if (g.tip !== undefined) ink.add(g.stemX, g.stemX, Math.min(g.top, g.tip), Math.max(g.bottom, g.tip));
        for (const h of g.heads) if (h.accidental) signInk(h.accidental.glyph, g.absX + h.accidental.dx, h.y, GRACE).forEach((b) => ink.add(...b));
      }
    }
    for (const b of s.sky.boxes) {
      if (b.x1 < xa || b.x0 > xz || signs.includes(b.x0) || (b.markOf && own(b.markOf))) continue; // eslint-disable-line no-continue
      if (graces.some((g) => b.x0 === g.absX || Math.abs(b.x0 - g.stemX) < 2)) continue; // eslint-disable-line no-continue
      const chord = ya + (yz - ya) * (((b.x0 + b.x1) / 2 - xa) / Math.max(1, xz - xa));
      if (voices.includes(b.voice || (b.markOf && b.markOf.voice)) || (others && (up ? b.y1 > chord : b.y0 < chord))) ink.add(b.x0, b.x1, b.y0, b.y1);
    }
    return ink;
  }

  /** Points of a slur's outer edge. */
  slurPoints(from, to, up, h1, h2) {
    const [x1, y1, x2, y2] = this.bow(from, to, up, h1, h2);
    const n = Math.max(12, Math.ceil((to[0] - from[0]) / 5));
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const m = 1 - t;
      const mix = (a, b, c, e) => m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * e;
      return [mix(from[0], x1, x2, to[0]), mix(from[1], y1, y2, to[1]), t];
    });
  }

  /** Height of the control points of a slur that has nothing in its way. */
  plainBow([xa, ya], [xz, yz], small) {
    const rise = Math.abs(yz - ya);
    const len = Math.hypot(xz - xa, rise);
    return Math.min(56, small ? 7 + len * 0.19 : Math.max(13 + len * 0.08, 6 + len * 0.185) + Math.max(0, rise - (xz - xa) * 0.25) * 0.25);
  }

  /**
   * Bend a slur until it clears the ink under it. Its middle rises first, more so on
   * the side of the obstacle, up to `top`; only then an end moves, as `ends` says.
   * Far from its ends it keeps a good distance (`pads`) if a modest bow gives it that.
   */
  fitSlur(from, to, up, ink, { pads, top, ends, small, limit = Infinity }) {
    const d = up ? -1 : 1;
    const base = Math.min(top, this.plainBow(from, to, small));
    let [a, z, h1, h2] = [from, to, base, base];
    let p = 0;
    for (let k = 0; k < 90; k += 1) {
      let hit = 0;
      let at = 0;
      for (const [x, y, t] of this.slurPoints(a, z, up, h1, h2)) {
        const near = Math.min(x - a[0], z[0] - x);
        const edge = up ? ink.topIn(x - 4, x + 4) : ink.bottomIn(x - 4, x + 4);
        const over = near >= 9 && Number.isFinite(edge) ? d * (edge - y) + Math.min(pads[p], Math.max(4, near * 0.4)) : 0;
        if (over > hit) { hit = over; at = t; }
      }
      if (hit < 0.5) break;
      const last = p === pads.length - 1;
      const cap = last ? top : Math.min(top, base * MODEST + 6);
      if (Math.max(h1, h2) < cap - 0.5) {
        const [k1, k2] = [3 * (1 - at) ** 2 * at, 3 * (1 - at) * at ** 2];
        const by = Math.min(12, hit) / (k1 * k1 + k2 * k2);
        [h1, h2] = [h1 + by * k1, h2 + by * k2];
        [h1, h2] = [Math.min(cap, Math.max(h1, h2 * 0.6)), Math.min(cap, Math.max(h2, h1 * 0.6))];
      } else if (Math.min(h1, h2) < cap - 0.5) [h1, h2] = [cap, cap];
      else if (!last) { p += 1; [h1, h2] = [base, base]; }
      else {
        const [first, second] = ends(at > 0.5);
        const by = d * Math.min(6, hit);
        if (first) a = [a[0], a[1] + by];
        if (second) z = [z[0], z[1] + by];
        if (Math.max(Math.abs(a[1] - from[1]), Math.abs(z[1] - to[1])) > limit) return null;
      }
    }
    return [a, z, up, h1, h2];
  }

  drawSlurs() {
    const inside = (at) => at >= this.start - EPS && at < this.end - EPS;
    const list = [...this.spanners.slurs].sort((a, b) => (a.to.e.at - a.from.e.at) - (b.to.e.at - b.from.e.at));
    for (const q of list) {
      const a = inside(q.from.e.at);
      const z = inside(q.to.e.at);
      const home = ({ e, g }) => this.staves[((g ? g.notes : e.heads ? e.notes : [])[0]?.staff || e.staff).index];
      // Half of a slur broken over two lines lies on the staff of its one note.
      const half = a !== z ? (a ? q.from : q.to) : null;
      // A stem that ends in a beam between two staves, on the slur's side.
      const tip = ({ e, g }) => !g && Boolean(e.beam && e.beam.cross) && e.stemDown !== q.up;
      const cross = half ? half.e.crossStaff || tip(half) : a && (q.from.e.crossStaff || q.to.e.crossStaff || tip(q.from) || tip(q.to) || q.from.e.staff !== q.to.e.staff || home(q.from) !== home(q.to));
      const s = half ? home(half) : cross ? home(q.from) : this.staves[q.from.e.staff.index];
      // That tip, and the way to another staff, are known once the staves are placed.
      const spread = ({ e, g }) => !g && Boolean(e.heads) && e.notes.some((n) => n.staff !== e.notes[0].staff);
      const wait = cross && ((half ? [half] : [q.from, q.to]).some((o) => tip(o) || spread(o)) || (!half && home(q.from) !== home(q.to)));
      const placed = ({ e, g }) => (g ? g.absX !== undefined : e.x !== undefined);
      if ((a && !placed(q.from)) || (z && !placed(q.to))) continue; // eslint-disable-line no-continue
      const run = () => {
        const { up } = q;
        this.useStaff(wait ? null : s);
        const A = a ? this.slurAnchor(q.from, up, true) : null;
        const Z = z ? this.slurAnchor(q.to, up, false) : null;
        // From a grace note to its own note or the next one: to the head, not to the stem's end.
        const small = Boolean(A && Z && this.graceSlur(q));
        if (small) this.graceAnchors(A, Z, q.from, q.to, up);
        const grace = Boolean(q.from.g && (half || small || q.to.g));
        const off = (end) => (wait ? home(end).y : 0);
        if (A) A.y += off(q.from);
        if (Z) Z.y += off(q.to);
        // An open end stands at the barline, or just clear of the signatures: nearer
        // to them when the first note is close, but never on them.
        const music = this.x0 + this.preludeW;
        const xz = Z ? Z.x : this.x1 - 3;
        const xa = A ? (Z ? A.x : Math.min(A.x, xz - SP)) : Math.max(music - SP / 2, Math.min(music, Z ? Z.x - 2 * SP : music));
        const sky = (x0, x1) => (up ? s.sky.topIn(x0, x1) : s.sky.bottomIn(x0, x1));
        // Its height is that of the slur's note here, or higher to clear the staff and what is near.
        // A short half keeps its ends level.
        const short = xz - xa < 3 * SP;
        const open = (y, x0, x1) => {
          if (cross) {
            // Level with a note that hangs on a beam between the staves, clear of its neighbours' heads.
            const near = this.staves.flatMap((o) => this.staffEntries(o)).filter((e) => e.heads && home({ e }) === s && e.x + HEAD_W > xa && e.x < xz);
            return up ? Math.min(y, ...near.map((e) => off({ e }) + e.top - 6)) : Math.max(y, ...near.map((e) => off({ e }) + e.bottom + 6));
          }
          const ink = short ? 40 : sky(x0, x1);
          return up ? Math.min(y, -6, ink - 6) : Math.max(y, 86, ink + 6);
        };
        const level = A || Z ? null : open(up ? -6 : 86, xa, xz);
        let ya = A ? A.y : level ?? open(Z.y, xa, Math.min(xz, xa + 2 * SP));
        let yz = Z ? Z.y : level ?? open(A.y, Math.max(xa, xz - 2 * SP), xz);
        const [from, to] = [[xa, ya], [xz, yz]];
        const span = xz - xa;
        // The end nearer an obstacle moves. Half a slur moves its open end alone, or both.
        const ends = (late) => {
          if (!half) return [!late, late];
          const alone = !short && Boolean(a) === late;
          return [!alone || z, !alone || a];
        };
        const top = Math.min(110, cross ? 24 + span * 0.28 : grace ? 12 + span * 0.45 : 16 + span * 0.7);
        // An end beside a stem gives way to a neighbour's ink.
        const place = ([x, y], end, ink) => {
          if (cross || !end || !end.beside) return [x, y];
          return [x, up ? Math.min(y, ink.topIn(x - 6, x + 6) - 6) : Math.max(y, ink.bottomIn(x - 6, x + 6) + 6)];
        };
        const fit = (one, other, ink, how) => this.fitSlur(place(one, A, ink), place(other, Z, ink), up, ink, { pads: grace ? [6, 4] : [16, 10, 6], top, ends, small: grace, ...how });
        // Between two hands an end stays by its note, even if the arc then meets another voice.
        // On one staff the slur's own notes come first if there is no way round all voices.
        const bend = (one, other, stacks) => {
          for (const others of cross ? [null] : [!(Z && Z.under), false]) {
            const ink = cross ? this.crossInk(q, wait ? null : s, undefined, stacks) : this.slurInk(q, s, up, one, other, others, stacks);
            const shape = fit(one, other, ink, cross ? { pads: [6], limit: wait ? 3 * SP : Infinity } : others ? { limit: 2 * SP } : {});
            if (shape) return { shape, ink: cross || others || (Z && Z.under) ? ink : null };
          }
          return { shape: fit(one, other, new Skyline(0, 1)), ink: null };
        };
        const shape = this.underStacks(q, { s, from, to, A, Z, off, bend, climbs: small }) || bend(from, to, []).shape;
        const svg = this.slurPath(...shape, q.dashed, grace ? GRACE_SLUR : SLUR_THICK);
        if (wait) { this.overlay.push(svg); return; }
        s.late.push(svg);
        this.slurPoints(...shape).forEach(([x1, y1], i, all) => {
          if (!i) return;
          const [x0, y0] = all[i - 1];
          s.sky.add(x0, x1, Math.min(y0, y1) - 3, Math.max(y0, y1) + 3, { voice: q.from.e.voice });
        });
      };
      if (wait) this.later.push(run); else run();
    }
  }

  drawTuplets(s) {
    const groups = [];
    for (const voice of s.staff.voices) {
      for (const t of voice.tuplets) {
        if (!t.entries.length || t.el.show === false || t.el.number === 'none') continue; // eslint-disable-line no-continue
        const vis = t.entries.map((ev) => ev.entry).filter((e) => !e.hidden && e.x !== undefined && (e.sys === this || (e.rest && e.at >= this.start - EPS && e.at < this.end - EPS)));
        if (vis.length) groups.push({ t, vis });
      }
    }
    groups.sort((a, b) => b.t.depth - a.t.depth);
    for (const { t, vis } of groups) {
      const notes = vis.filter((e) => !e.rest);
      const beam = notes.length ? notes[0].beam : null;
      const wholeBeam = beam && vis.every((e) => e.beam === beam) && beam.entries.length === vis.length;
      const lead = notes[0] || vis[0];
      let above = lead.forced && !lead.alone && !lead.stemSide ? lead.forced === 'up' : notes.length ? notes.filter((e) => !e.stemDown).length * 2 >= notes.length : true;
      if (beam && beam.cross) above = true;
      const bracket = !wholeBeam && t.el.bracket !== false;
      const x0 = vis[0].x - 2;
      const end = vis[vis.length - 1];
      const x1 = end.x + (end.rest ? 18 : HEAD_W) + 2;
      const cx = wholeBeam && notes.length ? (notes[0].stemX + notes[notes.length - 1].stemX) / 2 : (x0 + x1) / 2;
      const text = String(t.el.tuplet[0]) + (t.el.number === 'both' ? `:${t.el.tuplet[1]}` : '');
      const dw = [...text].map((c) => (c === ':' ? 10 : width(`tuplet-${c}`) - 1));
      const w = dw.reduce((a, b) => a + b, 0);
      const probe = bracket ? [x0, x1] : [cx - w / 2 - 2, cx + w / 2 + 2];
      const y = above ? Math.min(-8, s.sky.topIn(...probe) - 6) : Math.max(88, s.sky.bottomIn(...probe) + 6);
      const mid = above ? y - 14 : y + 14;
      let nx = cx - w / 2;
      const parts = [...text].map((c, i) => {
        const at = nx;
        nx += dw[i];
        return c === ':' ? `<text x="${r1(at + 1)}" y="${r1(mid + 8)}" font-size="28" font-weight="bold">:</text>` : this.glyph(`tuplet-${c}`, at - box(`tuplet-${c}`).x0, mid + 14.6);
      });
      if (bracket && x1 - x0 > w + 16) {
        const by = mid;
        const hook = above ? 11 : -11;
        parts.push(`<path d="M${r1(x0)} ${r1(by + hook)}V${r1(by)}H${r1(cx - w / 2 - 6)}M${r1(cx + w / 2 + 6)} ${r1(by)}H${r1(x1)}V${r1(by + hook)}" fill="none" stroke="currentColor" stroke-width="2.4"/>`);
        s.sky.add(x0, x1, by - 2, by + 2);
      }
      s.sky.add(cx - w / 2, cx + w / 2, mid - 15, mid + 15);
      s.out.push(`<g class="tuplet">${parts.join('')}</g>`);
    }
  }

  /** Put a mark just outside everything drawn so far. */
  outside(s, x0, x1, above, h, pad = 7, floor = 6) {
    const y = above ? Math.min(-floor, s.sky.topIn(x0, x1) - pad) : Math.max(80 + floor, s.sky.bottomIn(x0, x1) + pad);
    const box_ = above ? [y - h, y] : [y, y + h];
    s.sky.add(x0, x1, box_[0], box_[1]);
    return box_;
  }

  drawOrnaments(s) {
    const entries = this.staffEntries(s);
    const all = [...entries];
    for (const b of this.bars) for (const e of s.staff.bars[b.bi].entries) if (e.rest && !e.hidden && e.articulations.length && e.x !== undefined) all.push(e);
    const held = new Set();
    for (const e of all) {
      const cx = e.harmonic ? e.harmonic.cx : e.x + (e.rest ? 12 : (HEAD_W * e.scale) / 2);
      const below = e.forced === 'down' && !e.alone;
      const put = (name, above = !below) => this.putOrnament(s, name, cx, above);
      for (const [a, name] of STRING_MARKS) if (e.articulations.includes(a)) put(name, true);
      for (const o of e.ornaments) if (o !== 'trill') put({ turn: 'ornamentTurn', mordent: 'ornamentMordent', invertedMordent: 'ornamentShortTrill', invertedTurn: 'ornamentTurnInverted' }[o], true);
      if (!e.ornaments.includes('trill')) this.drawOrnamentAccidental(s, e, cx);
      if (e.articulations.includes('fermata')) {
        const under = e.el.fermataSide ? e.el.fermataSide === 'below' : below;
        const spot = `${under}|${Math.round(e.at * 1000)}`;
        if (!held.has(spot)) put(`fermata${FERMATAS[e.el.fermata] || ''}${under ? 'Below' : 'Above'}`, !under);
        held.add(spot); // two voices may share one fermata
      }
    }
    // Trills go over fermatas. The sign and its line stand level, clear of all that is under either.
    const lines = this.spanners.trills.get(s.staff) || [];
    for (const e of entries) if (e.ornaments.includes('trill')) {
      const cx = e.harmonic ? e.harmonic.cx : e.x + (HEAD_W * e.scale) / 2;
      const x0 = cx + (box(TRILL).x1 - box(TRILL).x0) / 2 + 4;
      const line_ = lines.find((t) => t.from === e);
      const x1 = line_ ? this.trillLine(all, line_, x0) : null;
      const base = this.putOrnament(s, TRILL, cx, true, x1 ? s.sky.topIn(x0 + 8, x1) - 4 : Infinity);
      this.drawOrnamentAccidental(s, e, cx);
      if (x1) this.drawTrillLine(s, x0, x1, base - 10);
    }
    for (const t of lines) if (t.from.at < this.end - EPS && t.from.sys !== this) {
      const x0 = this.x0 + this.preludeW - 8;
      const x1 = this.trillLine(all, t, x0);
      if (x1) this.drawTrillLine(s, x0, x1, this.outside(s, x0, x1, true, 14)[0] + 7);
    }
    this.drawBreaths(s);
    for (const g of this.spanners.glisses.get(s.staff) || []) this.drawGliss(s, g);
    this.drawPairTremolos(s, entries);
  }

  /** An ornament or the like centred on cx; its baseline is no lower than `floor`. Returns the baseline. */
  putOrnament(s, name, cx, above, floor = Infinity) {
    const b = box(name);
    const w = b.x1 - b.x0;
    const [y0] = this.outside(s, cx - w / 2, cx + w / 2, above, b.y1 - b.y0, 7, Math.max(6, -floor - b.y1));
    s.out.push(this.glyph(name, cx - w / 2 - b.x0, y0 - b.y0, 1, ' class="ornament"'));
    return y0 - b.y0;
  }

  drawOrnamentAccidental(s, e, cx) {
    const name = e.el.ornamentAccidental;
    if (!name || !box_has(name)) return;
    const b = box(name);
    const w = (b.x1 - b.x0) * 0.7;
    const [y0] = this.outside(s, cx - w / 2, cx + w / 2, true, (b.y1 - b.y0) * 0.7, 4);
    s.out.push(this.glyph(name, cx - w / 2, y0 - b.y0 * 0.7, 0.7));
  }

  /** Where a trill's line that starts at x0 ends, in whole waves; null if it is not on this line or has no room. */
  trillLine(entries, t, x0) {
    const { to: last, end: z } = t;
    if (z <= this.start + EPS) return null;
    const sign = z <= this.end + EPS && last.signs[0];
    const step = GLYPHS.wiggleTrill.advance * FU;
    const waves = Math.floor((Math.min(this.trillEnd(entries, last, z), sign ? sign.absX - 10 : Infinity) - x0) / step);
    return waves < 1 ? null : x0 + waves * step;
  }

  drawTrillLine(s, x0, x1, y) {
    s.sky.add(x0, x1, y - 7, y + 7);
    s.out.push(this.wavy(x0, x1, y));
  }

  /** A trill's line ends just before the barline or the next ink on its staff: graces, accidental, head, sign or rest. */
  trillEnd(entries, last, z) {
    const gap = SP / 2;
    const bar = this.bars.find((b) => z < b.bar.start + b.bar.beats + EPS) || this.bars[this.bars.length - 1];
    const atBarline = z > bar.bar.start + bar.bar.beats - EPS;
    const onset = Math.min(...entries.map((e) => e.at).filter((at) => at > z - EPS));
    const next = entries.filter((e) => Math.abs(e.at - onset) < EPS).flatMap((e) => [this.leftInk(e), ...(e.ornaments.length || e.articulations.includes('fermata') ? [e.x - 14] : [])]);
    return Math.min(atBarline ? bar.contentEnd - 4 : Math.min(this.xAt(z), ...next) - gap, this.leftOfGraces(last, true) - gap);
  }

  /** Left edge of a note with its accidentals and the graces before it. */
  leftInk(e) { return Math.min(leftOf(e.x, e.heads || []), this.leftOfGraces(e, false)); }

  /** Both edges of a note or rest, with accidentals, ledger lines, dots, flag, graces and the breath after it. */
  inkOf(e) {
    const ink = e.heads ? headInk(e, e.scale, hasFlag(e), e.x) : [{ x0: e.x, x1: e.x + width(restGlyph(e.value)) + (e.dots ? 7 + e.dots * 11 : 0) }];
    const signs = (e.signs || []).map((q) => q.absX + width(q.glyph));
    return [Math.min(...ink.map((k) => k.x0), this.leftOfGraces(e, false)), Math.max(...ink.map((k) => k.x1), ...signs)];
  }

  leftOfGraces(e, after) {
    return Math.min(...e.graces.filter((g) => g.sys === this && Boolean(g.after) === after).map((g) => leftOf(g.absX, g.heads)));
  }

  /**
   * Breath marks and caesuras, at the end of their note's time. A comma stands on
   * the staff, a caesura across its top line. A comma rises with a note above the
   * staff, a caesura only when the note after it in the bar is up there too, or
   * none follows. Both rise over whatever else is in their way.
   */
  drawBreaths(s) {
    for (const b of this.bars) for (const e of b.bar.rests ? [] : s.staff.bars[b.bi].entries) for (const { glyph, absX } of e.signs) {
      const m = box(glyph);
      const comma = glyph === 'breathMarkComma';
      const top = (o) => Math.min(Infinity, ...(o.heads || []).filter((h) => h.note.staff === s.staff).map((h) => h.y));
      const next = !comma && s.staff.bars[b.bi].entries.find((o) => !o.hidden && o.x > absX);
      const head = next ? Math.max(top(e), top(next)) : top(e);
      // Other notes or a beam may run through the staff here, where only a comma is clear of them.
      const busy = s.staff.bars[b.bi].polyphonic || (e.beam && e.beam.entries[e.beam.entries.length - 1] !== e);
      let y = Math.min(comma || busy ? -4 : SP, head + (comma ? -18 : 10));
      const ink = s.sky.topIn(absX + 2, absX + m.x1 - 2);
      if (ink < 0) y = Math.min(y, ink - SP / 2);
      s.out.push(this.glyph(glyph, absX - m.x0, y, 1, ` class="${comma ? 'breath' : 'caesura'}"`));
      s.sky.add(absX, absX + m.x1 - m.x0, y + m.y0, y);
    }
  }

  /** A run of wiggles, centred on y; the last one ends at or before x1. */
  wavy(x0, x1, y, name = 'wiggleTrill') {
    const b = box(name);
    const step = GLYPHS[name].advance * FU;
    const n = Math.max(1, Math.round((x1 - x0) / step));
    const out = [];
    for (let i = 0; i < n; i += 1) out.push(this.glyph(name, x0 + i * step, y - (b.y0 + b.y1) / 2));
    return `<g class="wavy">${out.join('')}</g>`;
  }

  /**
   * A bold wave along a length, about y = 0: as many whole wiggles as cover it,
   * centred, or with `fit` stretched or squeezed to end exactly where it does.
   */
  wave(length, fit = false) {
    const n = wavesFor(length, fit ? Math.round : Math.ceil);
    const ink = waveLength(n);
    const from = (fit ? 0 : (length - ink) / 2) - box(WAVE).x0;
    const waves = this.wavy(from, from + n * WAVE_STEP, 0, WAVE);
    return fit ? `<g transform="scale(${Math.round((length / ink) * 1e4) / 1e4} 1)">${waves}</g>` : waves;
  }

  /** The ink beside one end of a glissando: its own head and whatever is level with it. */
  glissEdge({ e, g, n }, right) {
    const heads = (g || e).heads;
    const x = g ? g.absX : e.x;
    const y = yOf(n.pos);
    const level = heads.filter((h) => h.note.staff === n.staff && Math.abs(h.y - y) < SP);
    if (right) return x + Math.max(...level.map((h) => h.dx + h.w), !g && e.dots ? e.dotX + e.dots * 11 : 0);
    const signs = heads.filter((h) => h.accidental && h.note.staff === n.staff && Math.abs(h.y - y) < 1.6 * SP);
    return x + Math.min(...level.map((h) => h.dx), ...signs.map((h) => h.accidental.dx - (h.accidental.parens ? 7 : 0)));
  }

  drawGliss(s, q) {
    const inside = ({ e }) => e.at >= this.start - EPS && e.at < this.end - EPS;
    const drawn = ({ e, g }) => (g || e).sys === this && Boolean((g || e).heads) && (g ? g.absX : e.x) !== undefined;
    const [a, z] = [inside(q.from), inside(q.to)];
    if ((!a && !z) || (a && !drawn(q.from)) || (z && !drawn(q.to))) return;
    const [ya, yz] = [yOf(q.from.n.pos), yOf(q.to.n.pos)];
    const x0 = a ? this.glissEdge(q.from, true) + GLISS_GAP : this.x0 + this.preludeW - 10;
    let x1 = z ? this.glissEdge(q.to, false) - GLISS_GAP : this.x1 - 6;
    // Both ends on one note: a fall away from it.
    const fall = q.from.n === q.to.n;
    if (fall) {
      const next = q.from.e.voice.events.find(({ entry: o }) => !o.hidden && o.at > q.from.e.at + EPS);
      const limit = next && next.entry.at < this.end - EPS ? this.xAt(next.entry.at) : this.x1;
      x1 = x0 + (limit - x0 > 5 * SP ? 3 : 1.5) * SP;
    }
    if (x1 - x0 < 8) return;
    const stroke = (y0, y1) => {
      if (q.line !== 'wavy') return line(x0, y0, x1, y1, 2.4, ' class="glissando"');
      return `<g class="glissando" transform="translate(${r1(x0)} ${r1(y0)}) rotate(${r1((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI)})">${this.wave(Math.hypot(x1 - x0, y1 - y0), true)}</g>`;
    };
    const [from, to] = [q.from.n.staff.index, q.to.n.staff.index].map((i) => this.staves[i]);
    if (from !== to || from !== s) {
      this.later.push(() => {
        const mid = (from.y + ya * from.k + to.y + yz * to.k) / 2;
        const ends = [a ? from.y + ya * from.k : mid, z ? to.y + yz * to.k : mid];
        const ink = [from, to].flatMap((t) => t.sky.boxes.map((b) => ({ x0: b.x0 * t.k, x1: b.x1 * t.k, y0: t.y + b.y0 * t.k, y1: t.y + b.y1 * t.k })));
        const text = a && this.glissText(q, ink, [x0, ends[0]], [x1, ends[1]]);
        this.overlay.push(stroke(...ends), text ? text.svg : '');
      });
      return;
    }
    const y0 = a ? ya : (ya + yz) / 2;
    const y1 = fall ? ya + 2 * SP : z ? yz : (ya + yz) / 2;
    s.out.push(stroke(y0, y1));
    const text = a && this.glissText(q, s.sky.boxes, [x0, y0], [x1, y1]);
    const slant = (head, tail, half) => {
      const steps = Math.ceil((tail[0] - head[0]) / 10);
      const at = (i) => head.map((v, k) => v + ((tail[k] - v) * i) / steps);
      for (let i = 0; i < steps; i += 1) {
        const [[xa, p], [xb, r]] = [at(i), at(i + 1)];
        s.sky.add(xa, xb, Math.min(p, r) - half, Math.max(p, r) + half);
      }
    };
    slant([x0, y0], [x1, y1], q.line === 'wavy' ? 5 : 3);
    if (text) {
      s.out.push(text.svg);
      slant(text.from, text.to, text.half);
    }
  }

  /**
   * The words of a glissando, slanted along its line and centred on it, in the
   * first free place above; left out where the line is shorter. `ink` is what
   * they must not touch. Returns the svg and the middle axis of the words.
   */
  glissText(q, ink, [x0, y0], [x1, y1]) {
    const length = Math.hypot(x1 - x0, y1 - y0);
    const w = q.text ? textWidth(q.text, GLISS_TEXT) : Infinity;
    if (w > length) return null;
    const [cos, sin] = [(x1 - x0) / length, (y1 - y0) / length];
    const [descent, h] = [GLISS_TEXT * 0.22, GLISS_TEXT * 0.92];
    const span = [(length - w) / 2, (length + w) / 2];
    // Each box as seen from the line: how far along it, and how far above.
    const over = ink.map((b) => [[b.x0, b.y0], [b.x0, b.y1], [b.x1, b.y0], [b.x1, b.y1]].map(([x, y]) => [x - x0, y - y0]))
      .map((corners) => ({ along: corners.map(([x, y]) => x * cos + y * sin), up: corners.map(([x, y]) => x * sin - y * cos) }))
      .filter((b) => Math.max(...b.along) > span[0] - 3 && Math.min(...b.along) < span[1] + 3)
      .map((b) => [Math.min(...b.up), Math.max(...b.up)])
      .sort((p, r) => p[0] - r[0]);
    let up = 0.4 * SP + (q.line === 'wavy' ? 5 : 1.2);
    for (const [low, high] of over) if (low < up + h + 3 && high > up - 3) up = high + 3;
    const point = (along) => [x0 + along * cos + (up + h / 2) * sin, y0 + along * sin - (up + h / 2) * cos];
    return {
      svg: `<text class="glissando-text" transform="translate(${r1(x0)} ${r1(y0)}) rotate(${r1((Math.atan2(sin, cos) * 180) / Math.PI)})" x="${r1(length / 2)}" y="${r1(-up - descent)}" font-size="${GLISS_TEXT}" font-style="italic" text-anchor="middle">${esc(q.text)}</text>`,
      from: point(span[0]), to: point(span[1]), half: h / 2 / cos,
    };
  }

  drawPairTremolos(s, entries) {
    entries.forEach((e, i) => {
      if (!e.el.tremolo || e.el.tremolo.type !== 'start') return;
      const f = entries.slice(i + 1).find((o) => o.voice === e.voice && o.el.tremolo && o.el.tremolo.type === 'stop');
      if (!f) return;
      const y0 = e.stemTip !== undefined ? e.stemTip : 40;
      const y1 = f.stemTip !== undefined ? f.stemTip : 40;
      const dir = e.stemDown ? -1 : 1;
      for (let k = 0; k < e.el.tremolo.strokes; k += 1) {
        const o = dir * k * 15;
        const [xa, xb] = [e.stemX + 6, f.stemX - 6];
        s.out.push(`<path class="tremolo" d="M${r1(xa)} ${r1(y0 + o)}L${r1(xb)} ${r1(y1 + o)}v${dir * 10}L${r1(xa)} ${r1(y0 + o + dir * 10)}Z"/>`);
        s.sky.add(xa, xb, Math.min(y0, y1) + Math.min(o, o + dir * 10), Math.max(y0, y1) + Math.max(o, o + dir * 10));
      }
    });
  }

  drawOttavas(s, above) {
    const items = s.staff.ottavas.filter((o) => o.type.endsWith('a') === above && o.first < this.end - EPS && o.last > this.start - EPS).map((o) => this.ottavaSpan(s, o));
    // Lines below the staff share one height: 26 is that of the figure, the line lies 4 above its foot.
    const under = (x0, x1) => Math.max(80, s.sky.bottomIn(x0, x1)) + ROW_GAP;
    const foot = above ? 0 : Math.max(...items.map(({ x0, from, x1, closes }) => Math.max(under(x0, from) + 28, under(x0, x1) + 4, closes ? under(x1 - 4, x1 + 4) + 4 + HOOK : 0)));
    for (const { label, x0, from, x1, closes } of items) {
      const [y0, y1] = above ? this.outside(s, x0, x1, true, 30, 8, 14) : [foot - 28, foot];
      if (!above) { s.sky.add(x0, from, y0, y1); s.sky.add(x0, x1, y1 - 7, y1 - 1); if (closes) s.sky.add(x1 - 2, x1 + 2, y1 - 4 - HOOK, y1); }
      const ly = above ? y0 + 6 : y1 - 4;
      // Whole dashes: one at the start, and one at a line break; before the hook a gap.
      const parts = closes ? 2 * Math.max(1, Math.round((x1 - from) / OTTAVA_STEP)) : 2 * Math.max(1, Math.round((x1 - from) / OTTAVA_STEP + 0.5)) - 1;
      s.out.push(`<g class="ottava">${label(y1 - 1)}<path d="M${r1(from)} ${r1(ly)}H${r1(x1)}" stroke="currentColor" stroke-width="${DASH_LINE}" stroke-dasharray="${r1((x1 - from) / parts)}" fill="none"/>${closes ? line(x1, ly, x1, ly + (above ? HOOK : -HOOK), DASH_LINE) : ''}</g>`);
    }
  }

  /** The figure of an octave line, in brackets where it goes on from the line before: its width, and what draws it at x on a baseline. */
  ottavaLabel(type, again) {
    const name = { '8va': 'ottavaAlta', '8vb': 'ottavaBassaVb' }[type];
    const w = name ? width(name) * OTTAVA : textWidth(type, 30);
    const bracket = again ? width('accidentalParensLeft') * OTTAVA : 0;
    return {
      w: w + 2 * bracket,
      draw: (x, y) => {
        const figure = name ? this.glyph(name, x + bracket, y, OTTAVA) : `<text x="${r1(x + bracket)}" y="${r1(y)}" font-size="30" font-style="italic">${type}</text>`;
        const middle = y + ((box('ottavaAlta').y0 + box('ottavaAlta').y1) / 2) * OTTAVA;
        return again ? this.glyph('accidentalParensLeft', x, middle, OTTAVA) + figure + this.glyph('accidentalParensRight', x + bracket + w, middle, OTTAVA) : figure;
      },
    };
  }

  /**
   * Where an octave line runs in this system: from the head of its first note
   * to where the song stops it, or to the barline if nothing more starts in the
   * bar. It keeps clear of the last note under it and of the next one, but there
   * is always room for one dash and the hook, first up to the next note or the
   * barline, then to the left.
   */
  ottavaSpan(s, o) {
    const opens = o.first > this.start - EPS;
    const closes = o.last < this.end - EPS;
    const { w, draw } = this.ottavaLabel(o.type, !opens);
    const entries = this.staffEntries(s).filter((e) => e.heads);
    const covered = entries.filter((e) => e.at > o.first - EPS && e.at < o.last + EPS);
    const left = (e) => Math.min(...e.heads.map((h) => e.x + h.dx), ...e.graces.filter((g) => !g.after && !g.hidden).flatMap((g) => g.heads.map((h) => g.absX + h.dx)));
    let x0 = this.x0 + this.preludeW - 12;
    if (opens) x0 = covered.length ? Math.min(...covered.filter((e) => e.at < o.first + EPS).map(left)) : this.xAt(o.start) - 4;
    const least = w + OTTAVA_GAP + OTTAVA_STEP;
    const barlineOf = (b) => b.x1 - Math.max(3, b.size.barlineW / this.k);
    let x1 = barlineOf(this.bars[this.bars.length - 1]) - 3;
    if (closes) {
      const stop = Math.min(o.end, this.end);
      const bar = this.bars.find((b) => stop < b.bar.start + b.bar.beats + EPS);
      const barline = barlineOf(bar) - 0.3 * SP;
      const more = s.staff.bars[bar.bi].entries.some((e) => !e.hidden && e.at > o.last + EPS);
      const after = this.staves.flatMap((t) => this.staffEntries(t)).filter((e) => e.at > stop - EPS && e.heads && e.heads.some((h) => h.note.staff === s.staff));
      const next = Math.min(x1, ...after.map((e) => this.leftInk(e)));
      const head = Math.max(...covered.flatMap((e) => e.heads.map((h) => e.x + h.dx + h.w)));
      // With too little room between the two notes it ends midway.
      x1 = Math.min(Math.max(more ? this.xAt(stop, true) : barline, head + SP / 2), barline, Math.max(next - SP / 2, (head + next) / 2));
      x1 = Math.max(x1, Math.min(x0 + least, next, barline));
    }
    x0 = Math.min(x0, x1 - least);
    return { x0, from: x0 + w + OTTAVA_GAP, x1, closes, label: (y) => draw(x0, y) };
  }

  // ---- marks between and around staves -----------------------------------

  markers(s, pick) {
    const list = [];
    for (const b of this.bars) for (const m of s.staff.bars[b.bi].markers) if (pick(m.el)) list.push(m);
    return list;
  }

  /** An f leans over its neighbour, so its advance is less than its ink. */
  dynAdvance(c) { return box(`dyn-${c}`).x1 - (c === 'f' ? F_LEAN : 0); }

  dynamicSize(text) {
    const letters = [...text];
    if (!letters.every((c) => GLYPHS[`dyn-${c}`])) return { w: textWidth(text, 32, { bold: true }), text: true };
    return { w: letters.reduce((a, c) => a + this.dynAdvance(c), 0) - box(`dyn-${letters[0]}`).x0, letters };
  }

  /** How far a dynamic reaches above and below its baseline. */
  dynamicInk({ letters }) {
    const boxes = (letters || []).map((c) => box(`dyn-${c}`));
    return letters ? [Math.min(...boxes.map((b) => b.y0)), Math.max(...boxes.map((b) => b.y1))] : [-24, 10];
  }

  /**
   * Dynamics close together sit side by side, never on top of each other, and
   * each stays between the barlines of its bar. Those of one beat are one mark,
   * "fmp", in the order of the song, but an accent comes before the level: "sfz p".
   */
  spreadDynamics(items) {
    const bars = this.bars.map((b, i) => [i ? b.x0 + 4 : -Infinity, b.x1 - 4]);
    const by = (it, d) => { it.x0 += d; it.x1 += d; };
    for (const side of [true, false]) {
      const joined = (a, b) => Boolean(a && b) && Math.abs(a.at - b.at) < EPS;
      const accent = (it) => /^(s|r|f+z)/.test(it.el.dynamic);
      const row = items.filter((o) => o.above === side).sort((a, b) => (joined(a, b) ? accent(b) - accent(a) : a.at - b.at));
      const ink = (it) => it.x1 + (/f$/.test(it.el.dynamic) ? F_LEAN : 0);
      const gap = (a, b) => (joined(a, b) ? DYN_JOIN : 5);
      const push = () => row.forEach((it, i) => { if (i) by(it, Math.max(0, row[i - 1].x1 + gap(row[i - 1], it) - it.x0)); });
      row.forEach((it, i) => {
        if (joined(row[i - 1], it)) return;
        // Half of what follows on the same beat goes to the left of it.
        for (let k = i + 1; joined(it, row[k]); k += 1) by(it, -(row[k].x1 - row[k].x0 + DYN_JOIN) / 2);
      });
      for (const it of row) {
        const [lo, hi] = bars[it.bar];
        by(it, Math.min(0, hi - ink(it)));
        by(it, Math.max(0, lo - it.x0));
      }
      push();
      for (let i = row.length - 1; i >= 0; i -= 1) {
        const it = row[i];
        const next = row[i + 1];
        const [lo, hi] = bars[it.bar];
        by(it, Math.max(Math.min(0, lo - it.x0), Math.min(0, hi - ink(it), next ? next.x0 - gap(it, next) - it.x1 : 0)));
      }
      push();
    }
  }

  /** The bar a beat lies in, and where its music may start and must end. */
  barSpan(at) {
    const b = this.bars.find((q) => at < q.bar.start + q.bar.beats) || this.bars[this.bars.length - 1];
    return { b, from: b.colX[0] - b.size.lead / this.k, to: b.x1 - b.size.barlineW / this.k };
  }

  /** Notes and rests of a staff, in the order of time. */
  shownEntries(s) { return [...this.staffEntries(s).filter((e) => !e.rest), ...s.rests].sort((a, b) => a.at - b.at); }

  /** Where the boxes round free notes stand: at their own beats, but near the notes inside and clear of all ink. */
  placeCells(s) {
    const entries = this.shownEntries(s);
    s.cells = (this.spanners.boxes.get(s.staff) || []).map((q) => {
      const [start, end] = [q.entries[0].at, q.entries[q.entries.length - 1].at];
      const opens = start > this.start - EPS;
      const closes = end < this.end - EPS;
      const inks = entries.filter((e) => q.entries.includes(e)).map((e) => this.inkOf(e));
      const before = entries.filter((e) => e.at < start - EPS).map((e) => this.inkOf(e)[1] + BOX_SIDE);
      const after = entries.filter((e) => e.at > end + EPS).map((e) => this.inkOf(e)[0] - BOX_SIDE);
      const left = Math.min(...inks.map((i) => i[0])) - BOX_SIDE;
      const right = Math.max(...inks.map((i) => i[1])) + BOX_SIDE;
      return {
        q, opens, closes,
        x0: opens ? Math.min(left, Math.max(this.barSpan(start + EPS).from + BOX_SIDE, left - BOX_AIR, ...before, Math.min(this.xAt(q.from), left - SP / 2))) : this.x0 + this.preludeW,
        x1: closes ? Math.max(right, Math.min(this.barSpan(end + EPS).to - BOX_SIDE, right + BOX_AIR, ...after, Math.max(this.xAt(q.to, true), right + SP / 2))) : this.x1,
      };
    });
  }

  /** The boxes, round all ink of their notes, which always stand on a staff, and the heavy lines after them. */
  drawCells(s) {
    for (const { q, opens, closes, x0, x1 } of s.cells) {
      const ink = s.sky.boxes.filter((b) => b.x0 < x1 && b.x1 > x0);
      const y0 = Math.min(-BOX_PAST, ...ink.map((b) => b.y0 - BOX_SIDE));
      const y1 = Math.max(80 + BOX_PAST, ...ink.map((b) => b.y1 + BOX_SIDE));
      // Broken over two lines of music, it stays open at the break.
      const d = closes ? `M${r1(x0)} ${r1(y0)}H${r1(x1)}V${r1(y1)}H${r1(x0)}${opens ? 'Z' : ''}`
        : `M${r1(x1)} ${r1(y0)}H${r1(x0)}${opens ? 'V' : `M${r1(x0)} `}${r1(y1)}H${r1(x1)}`;
      s.out.push(`<path class="cell-box" d="${d}" fill="none" stroke="currentColor" stroke-width="${HEAVY}"/>`);
      this.staffBack(s, x0, x1, q.from);
      s.sky.add(x0 - HEAVY / 2, x1 + HEAVY / 2, y0 - HEAVY / 2, y1 + HEAVY / 2);
    }
    for (const l of this.spanners.durations.get(s.staff) || []) this.drawDuration(s, l);
    this.drawStaffLines(s);
  }

  /**
   * A heavy line on the middle line of the staff, or midway between the two
   * hands, from its box or the last ink before it to what comes next. It takes
   * the place of the staff's own lines, which come back for the notes after it,
   * goes on over barlines and breaks, and opens only round a sign that stands in
   * its way, such as a new time.
   */
  drawDuration(s, l) {
    const staves = this.staves.filter((t) => l.staves.includes(t.staff));
    const entries = staves.flatMap((t) => this.shownEntries(t));
    let x0 = this.x0 + this.preludeW;
    const cell = s.cells.find((c) => c.q === l.box);
    if (l.from > this.start - EPS) {
      const { b, from } = this.barSpan(l.from + EPS);
      const before = entries.filter((e) => e.at < l.from + EPS).map((e) => this.inkOf(e)[1] + LINE_GAP);
      x0 = cell ? cell.x1 : Math.max(l.from < b.bar.start + EPS ? from + LINE_GAP : this.xAt(l.from), ...before);
    }
    let { x1 } = this;
    let back = x1;
    if (l.to < this.end + EPS) {
      const { b, to } = this.barSpan(l.to - EPS);
      const next = s.cells.find((c) => c.opens && c.x0 > x0 && c.q.from < b.bar.start + b.bar.beats + EPS);
      const after = entries.filter((e) => e.at > l.from + EPS && e.at < b.bar.start + b.bar.beats - EPS).map((e) => this.inkOf(e)[0]).filter((x) => x > x0);
      const ink = Math.min(...after) - LINE_GAP;
      const returns = staves.flatMap((t) => t.runs.filter((r, i) => i && r.x0 > x0 && r.lines && !t.runs[i - 1].lines)).map((r) => r.x0 - LINE_GAP);
      if (next && next.x0 < ink) { x1 = next.x0; back = x1; } else {
        x1 = Math.min(to - LINE_GAP, ink - STAFF_BACK, ...returns);
        back = Math.min(b.x1, x1 + LINE_GAP);
        if (x1 === ink - STAFF_BACK) staves.forEach((t) => this.staffBack(t, back, b.x1, l.to));
      }
    }
    if (x1 - x0 < LINE_GAP) return;
    staves.forEach((t) => this.setLines(t, cell ? x0 : x0 - LINE_GAP, back, 0));
    const y = 40 + (staves.length > 1 ? this.floorBetween(s, staves[staves.length - 1]) / 2 / this.k : 0);
    let d = `M${r1(x0)} ${r1(y)}`;
    for (const b of [...s.sky.boxes, ...s.times].filter((q) => q.y0 < y + HEAVY / 2 && q.y1 > y - HEAVY / 2 && q.x0 > x0 && q.x1 < x1).sort((p, q) => p.x0 - q.x0)) {
      d += `H${r1(b.x0 - LINE_GAP)}M${r1(b.x1 + LINE_GAP)} ${r1(y)}`;
    }
    s.out.push(`<path class="duration-line" d="${d}H${r1(x1)}" fill="none" stroke="currentColor" stroke-width="${HEAVY}"/>`);
    s.sky.add(x0, x1, y - HEAVY / 2, y + HEAVY / 2);
  }

  /** How far a mark on the dynamics line reaches above and below its middle. */
  levelInk(it) {
    if (it.hairpin) return [-12, 12];
    if (it.rule) return [5 - RULE_RISE, 11 - RULE_RISE];
    return it.word ? [15 - it.word.h, 15] : this.dynamicInk(it.size).map((v) => v + 8);
  }

  /** "cresc." and its like, side by side with the dynamics, or outside them where they have no room. */
  levelWords(s, points) {
    s.level = new Map();
    for (const m of this.markers(s, (el) => el.text !== undefined || el.expression !== undefined)) {
      if (!levelWord(m.el) || s.attached.has(m)) continue; // eslint-disable-line no-continue
      const word = this.textItem(this.wordRuns(m.el));
      const above = wordsAbove(m.el);
      const at = Math.max(this.x0, Math.min(this.xAt(m.at), this.endX - word.w));
      let x0 = at;
      const row = points.filter((p) => p.above === above).sort((a, b) => a.x0 - b.x0);
      for (const p of row) if (p.x0 < x0 + word.w + 8 && p.x1 > x0 - 8) x0 = p.x1 + (p.word ? RULE_GAP : 12);
      const apart = x0 > at + 5 * SP || x0 + word.w > this.endX;
      if (apart) x0 = at;
      const it = { x0, x1: x0 + word.w, word, above, apart };
      points.push(it);
      s.level.set(m, it);
    }
  }

  /** The dashes after such a word: on its line, up to the next mark there. */
  levelRules(s, points) {
    const out = [];
    for (const l of (this.spanners.lines.get(s.staff) || []).filter((q) => q.level)) {
      const r = this.ruleSpan(l);
      const own = s.level.get(l.head.word);
      if (own) r.x = l.head === l ? own.x1 + RULE_GAP : Math.max(r.x, own.x1 + RULE_GAP);
      const row = points.filter((p) => p.above === l.above && p !== own && Boolean(p.apart) === Boolean(own && own.apart) && p.x1 > r.x - 8).sort((a, b) => a.x0 - b.x0);
      let { x } = r;
      const piece = (x1) => { if (x1 - x >= SP) out.push({ x0: x, x1, rule: l, above: l.above, apart: own && own.apart, own }); };
      for (const p of row) if (p.x0 < r.x1 + 8) { piece(p.x0 - 8); x = Math.max(x, p.x1 + 8); }
      piece(r.x1);
    }
    return out;
  }

  /** The height, for its middle, at which a dynamic or hairpin clears the ink on its side by `gap`. */
  dynamicLevel(s, it, gap) {
    const [top, bottom] = this.levelInk(it);
    const x1 = it.x1 + (it.size ? F_LEAN : 0);
    return it.above ? Math.min(0, s.sky.topIn(it.x0, x1)) - gap - bottom : Math.max(80, s.sky.bottomIn(it.x0, x1)) + gap - top;
  }

  /**
   * One line for all marks on one side of the staff, clear of the lowest ink
   * under any of them. A few marks that would drag it down by more than
   * DYN_DROP go lower alone, with the marks next to them.
   */
  dynamicLine(s, items) {
    const { above } = items[0];
    const d = above ? -1 : 1;
    const chains = [];
    for (const it of items) {
      const last = chains[chains.length - 1];
      if (last && it.x0 - last.x1 < 2 * SP) { last.items.push(it); last.x1 = Math.max(last.x1, it.x1); } else chains.push({ x1: it.x1, items: [it] });
    }
    const deepest = (c, gap) => Math.max(...c.items.map((it) => d * this.dynamicLevel(s, it, gap)));
    chains.forEach((c) => { c.want = deepest(c, DYN_CLEAR); c.need = deepest(c, DYN_TIGHT); });
    chains.sort((p, q) => p.want - q.want);
    const rest = above ? -Infinity : 80 + DYN_LINE;
    let level;
    for (let n = 1; n <= chains.length; n += 1) {
      level = Math.max(rest, chains[n - 1].want);
      const out = chains.slice(n);
      const few = out.length < 2 || out.reduce((sum, c) => sum + c.items.length, 0) * 3 <= items.length;
      if (few && out.every((c) => c.need > level + DYN_DROP)) break; // eslint-disable-line no-loop-func
    }
    for (const c of chains) for (const it of c.items) it.mid = d * (c.need > level + DYN_DROP ? c.want : level);
  }

  /** Dynamics and the hairpins between them share one line. */
  drawDynamics(s) {
    let items = [];
    const add = (at, cx, el, above) => {
      const size = this.dynamicSize(String(el.dynamic));
      items.push({ x0: cx - size.w / 2, x1: cx + size.w / 2, size, el, at, above, bar: Math.max(0, this.bars.findIndex((b) => at < b.bar.start + b.bar.beats - EPS)) });
    };
    for (const m of this.markers(s, (el) => el.dynamic !== undefined)) add(m.at, this.xAt(m.at) + HEAD_W / 2, m.el, m.el.placement === 'above');
    for (const e of this.staffEntries(s)) for (const dynamic of [].concat(e.el.dynamics || [])) add(e.at, e.x + HEAD_W / 2, { dynamic }, false);
    items.push(...(s.guests || []));
    // The same mark twice at one spot is printed once.
    items = items.filter((it, i) => !items.slice(0, i).some((o) => o.above === it.above && o.el.dynamic === it.el.dynamic && Math.abs(o.at - it.at) < EPS));
    // Beside, never on, a rolled chord's wave that runs through this gap.
    const { index } = s.staff;
    const waves = (above) => this.waves.filter((w) => (above ? w.up < index && index <= w.low : w.up <= index && index < w.low)).map((w) => w.x / s.k);
    for (const it of items) {
      for (const w of waves(it.above)) {
        if (it.x0 > w + 10 || it.x1 < w - 10) continue; // eslint-disable-line no-continue
        const by = (it.x0 + it.x1) / 2 > w ? w + 11 - it.x0 : w - 11 - it.x1;
        it.x0 += by;
        it.x1 += by;
      }
    }
    this.spreadDynamics(items);
    for (const it of [...items]) {
      if (it.above || this.fitBetween(s, it, items.filter((o) => o !== it && !o.above))) continue; // eslint-disable-line no-continue
      // No room under a beam between two staves: the mark goes below the lower one.
      items.splice(items.indexOf(it), 1);
      const low = this.staves[this.crossBeams.find((c) => c.upper === s.staff.index).lower];
      (low.guests = low.guests || []).push(it);
    }
    this.levelWords(s, items);
    const points = items.filter((it) => !it.apart);
    for (const h of this.spanners.hairpins.get(s.staff) || []) {
      const breaks = [this.start, this.end].some((at) => Math.abs(at - h.toAtBreak) < EPS);
      const to = breaks ? h.toAtBreak : h.to;
      if (h.from >= this.end - EPS || to <= this.start + EPS) continue; // eslint-disable-line no-continue
      const opens = h.from >= this.start - EPS;
      const closes = to <= this.end + EPS;
      let x0 = opens ? this.xAt(h.from) + 2 : this.x0 + this.preludeW - 10;
      let x1 = closes ? this.xAt(to, true) + (to > this.end - EPS ? -8 : 0) : this.x1 - 6;
      for (const p of points) {
        if (p.above !== h.above) continue; // eslint-disable-line no-continue
        if (p.x1 > x0 - 6 && p.x0 < x0 + 14) x0 = Math.max(x0, p.x1 + 7);
        if (p.x0 < x1 + 8 && p.x1 > x1 - 24 && p.x0 > x0 + 10) x1 = Math.min(x1, p.x0 - 7);
      }
      const before = [...items].reverse().find((i) => i.hairpin && i.above === h.above);
      if (before) x0 = Math.max(x0, before.x1 + 3);
      for (const w of waves(h.above)) if (closes && x1 > w - 10 && x1 < w + 40 && x0 < w - 26) x1 = w - 10;
      if (x1 - x0 < 16) x1 = x0 + 16;
      items.push({ x0, x1, hairpin: h, opens, closes, above: h.above });
    }
    // A word inside a hairpin goes outside it, and its dashes with it.
    for (const it of items) if (it.word) it.apart = it.apart || items.some((h) => h.hairpin && h.above === it.above && h.x0 < it.x0 && h.x1 - 14 >= it.x0);
    items.push(...this.levelRules(s, items));
    // Marks that lie over each other cannot share a line: the later one goes outside.
    items.sort((a, b) => a.x0 - b.x0);
    const rows = [true, false].map((above) => {
      const row = { line: [], over: [] };
      let end = -Infinity;
      for (const it of items) {
        if (it.above !== above || it.mid !== undefined) continue; // eslint-disable-line no-continue
        if (!it.apart && it.x0 > end - 14) { row.line.push(it); end = Math.max(end, it.x1); } else row.over.push(it);
      }
      return row;
    });
    for (const { line: row } of rows) if (row.length) this.dynamicLine(s, row);
    s.dynamicBase = Math.max(0, ...rows[1].line.map((it) => it.mid + 8));
    items.filter((it) => it.mid !== undefined).forEach((it) => this.drawDynamic(s, it));
    for (const it of rows.flatMap((r) => r.over)) {
      if (it.done) continue; // eslint-disable-line no-continue
      // A word outside the line keeps its dashes.
      const group = it.word ? [it, ...rows.flatMap((r) => r.over).filter((o) => o.rule && o.own === it)] : [it];
      const levels = group.map((o) => this.dynamicLevel(s, o, o.rule ? RULE_CLEAR : 7));
      const mid = it.above ? Math.min(...levels) : Math.max(...levels);
      group.forEach((o) => { o.mid = mid; o.done = true; this.drawDynamic(s, o); });
    }
  }

  drawDynamic(s, it) {
    const { mid } = it;
    if (it.hairpin) {
      const [a, z] = hairpinEnds(it);
      s.out.push(`<path class="hairpin" d="M${r1(it.x0)} ${r1(mid - a)}L${r1(it.x1)} ${r1(mid - z)}M${r1(it.x0)} ${r1(mid + a)}L${r1(it.x1)} ${r1(mid + z)}" fill="none" stroke="currentColor" stroke-width="2.6"/>`);
      s.sky.add(it.x0, it.x1, mid - 12, mid + 12);
      return;
    }
    const y = mid + 8;
    if (it.rule) { this.drawRule(s, { ...this.ruleSpan(it.rule), x: it.x0, x1: it.x1 }, y); return; }
    if (it.word) {
      s.out.push(`<g class="text" transform="translate(${r1(it.x0)} ${r1(y)})">${it.word.svg}</g>`);
      s.sky.add(it.x0, it.x1, y + 7 - it.word.h, y + 7);
      return;
    }
    if (it.size.text) s.out.push(`<text class="dynamic" x="${r1(it.x0)}" y="${r1(y)}" font-size="32" font-weight="bold" font-style="italic">${esc(it.el.dynamic)}</text>`);
    else {
      let x = it.x0 - box(`dyn-${it.size.letters[0]}`).x0;
      s.out.push(`<g class="dynamic" data-dynamic="${esc(it.el.dynamic)}">${it.size.letters.map((c) => { const g = this.glyph(`dyn-${c}`, x, y); x += this.dynAdvance(c); return g; }).join('')}</g>`);
    }
    const [top, bottom] = this.dynamicInk(it.size);
    s.sky.add(it.x0, it.x1, y + top, y + bottom);
  }

  runsOf(el) {
    if (Array.isArray(el.text)) return el.text;
    return [{ text: String(el.text), italic: el.style !== 'normal' && el.style !== 'bold', bold: el.style === 'bold' }];
  }

  wordRuns(el) {
    return el.text !== undefined ? this.runsOf(el) : [{ text: String(el.expression ?? el.tempoChange), italic: true }];
  }

  /** Text as the song breaks it: the last line stands on the baseline. */
  textItem(runs) {
    const lines = [[]];
    for (const r of runs) {
      if (r.glyph) { lines[lines.length - 1].push(r); continue; } // eslint-disable-line no-continue
      r.text.split(/\r?\n/).forEach((text, i) => { if (i) lines.push([]); lines[lines.length - 1].push({ ...r, text }); });
    }
    const full = lines.filter((l) => l.some((r) => r.glyph || r.text.trim()));
    if (full.length < 2) return this.textLine(full[0] || runs);
    const enclosure = runs.some((r) => r.enclosure);
    const rows = full.map((l) => this.textLine(l.map((r) => ({ ...r, enclosure: undefined }))));
    const w = Math.max(...rows.map((r) => r.w));
    let up = 0;
    const svg = [];
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      svg.unshift(up ? `<g transform="translate(0 ${r1(-up)})">${rows[i].svg}</g>` : rows[i].svg);
      if (i) up += rows[i].h - 7 + 0.55 * SP;
    }
    const top = up + rows[0].h - 7;
    return { w, ...this.boxed(svg, w, top, enclosure) };
  }

  /** A rectangle round a text, if it has one. `side` is how far it stands out. */
  boxed(parts, w, top, enclosure) {
    if (!enclosure) return { h: top + 7, side: 0, svg: parts.join('') };
    return { h: top + 15, side: 8, svg: `${parts.join('')}<rect x="-7" y="${r1(-top - 6)}" width="${r1(w + 14)}" height="${r1(top + 14)}" fill="none" stroke="currentColor" stroke-width="2.4"/>` };
  }

  textLine(runs) {
    let x = 0;
    const parts = [];
    let top = 0;
    let enclosure = false;
    for (const r of runs) {
      const size = Math.max(22, Math.min(52, (r.size || 1.75) * SP));
      top = Math.max(top, size * 0.72);
      if (r.glyph) {
        const name = TEXT_GLYPHS[r.glyph] || r.glyph.replace(/^note(?=(Whole|Half|Quarter|8th|16th))/, 'metNote');
        if (GLYPHS[name]) {
          const k = /^ottava/.test(name) ? OTTAVA : size / 40 * (/^met|segno|coda/.test(name) ? 0.7 : 1);
          const b = box(name);
          const y = /^(accidental|flat|sharp|natural|notehead)/.test(name) ? -size * 0.3 : name === 'metAugmentationDot' ? -4 : /segno|coda/.test(name) ? -b.y1 * k : 0;
          parts.push(this.glyph(name, x - b.x0 * k, y, k));
          x += (b.x1 - b.x0) * k + 4;
          top = Math.max(top, -(b.y0 * k + y));
        }
        continue; // eslint-disable-line no-continue
      }
      const text = r.text.replace(/\s+/g, ' ');
      if (r.enclosure) enclosure = true;
      parts.push(`<text x="${r1(x)}" y="0" font-size="${r1(size)}"${r.italic ? ' font-style="italic"' : ''}${r.bold ? ' font-weight="bold"' : ''} xml:space="preserve">${esc(text)}</text>`);
      x += textWidth(text, size, r);
    }
    return { w: x, ...this.boxed(parts, x, top, enclosure) };
  }

  tempoItem(t) {
    const runs = [];
    if (t.text) runs.push({ text: `${t.text}  `, bold: true, size: 1.9 });
    const NOTE = {
      '1/1': 'Whole', '1/2': 'Half', '1/4': 'Quarter', '1/8': '8th', '1/16': '16th', '3/8': 'Quarter', '3/4': 'Half', '3/16': '8th',
    };
    const note = (beat, dotted) => { runs.push({ glyph: `metNote${NOTE[beat] || 'Quarter'}Up` }); if (dotted || /^3\//.test(beat)) runs.push({ glyph: 'metAugmentationDot' }); };
    if (t.bpm !== undefined || t.equals) {
      note(t.beat || '1/4', t.dotted);
      if (t.equals) { runs.push({ text: ' = ', size: 1.7 }); note(t.equals); } else runs.push({ text: ` = ${t.bpm}`, size: 1.7 });
    }
    return this.textItem(runs);
  }

  /** Where a line of dashes or a bracket runs in this system. */
  ruleSpan(l) {
    const opens = l.from >= this.start - EPS;
    const closes = l.to <= this.end + EPS;
    return {
      l, above: l.above, opens, closes, x: opens ? this.xAt(l.from) : this.x0 + this.preludeW - 8, x1: closes ? this.xAt(l.to, true) : this.x1 - 6,
    };
  }

  /** "accel. - - - a tempo" is one line of text: word, rule and next word level. */
  textRows(marks, rules) {
    const rows = marks.map((t) => [t]);
    for (const r of rules) {
      const word = marks.find((t) => t.m === r.l.head.word);
      let next = marks.find((t) => t.m === r.l.next);
      if (word) r.x = r.l.head === r.l ? word.x1 + RULE_GAP : Math.max(r.x, word.x1 + RULE_GAP);
      if (next) {
        // The next word gives way a little; if that is not enough it takes a line of its own.
        const by = Math.max(0, (word ? word.x1 + SP / 2 : r.x) - next.x);
        if (by > 2 * SP || next.x1 + by > this.endX + EPS) next = undefined;
        else { next.x += by; next.x1 += by; r.x1 = Math.min(r.x1, next.x - RULE_GAP); }
      }
      const joined = rows.filter((row) => row.includes(word) || row.includes(next) || row.some((t) => t.l && t.l.head === r.l.head));
      joined.forEach((row) => rows.splice(rows.indexOf(row), 1));
      rows.push([...joined.flat(), ...(r.x1 - r.x >= SP || r.l.begin || r.l.end ? [r] : [])]);
      r.x1 = Math.max(r.x1, r.x + 12);
    }
    // Words that a line passes over stand inside it, a line about playing inside one of tempo, and an octave sign next to its note.
    const ruled = (row) => Math.max(...row.map((t) => (t.item ? 0 : 1 + (t.l.head.word && CHANGE.test(wordsOf(t.l.head.word.el)) ? 1 : 0))));
    const octave = (row) => row.some((t) => t.item && this.wordRuns(t.m.el).some((run) => /^ottava/.test(run.glyph)));
    return rows.filter((row) => row.length).sort((p, q) => octave(q) - octave(p) || ruled(p) - ruled(q) || Math.min(...p.map((t) => t.x)) - Math.min(...q.map((t) => t.x)));
  }

  /** The hooks of a rule, as [x, down]. */
  hooks({ l, x, x1, opens, closes }) {
    return [opens && [x, l.begin], closes && [x1, l.end]].filter((h) => h && (h[1] === 'up' || h[1] === 'down')).map((h) => [h[0], h[1] === 'down']);
  }

  /** One baseline for a row, clear of all ink above or below the staff. */
  placeRow(s, row, floor = -15, pad = 7) {
    const { above } = row[0];
    const wants = [];
    const ink = (x0, x1) => {
      const ys = s.ledgers.filter((q) => q.x1 > x0 && q.x0 < x1).map((q) => q.y);
      return above ? Math.min(s.sky.topIn(x0, x1), ...ys.map((y) => y - 2)) : Math.max(s.sky.bottomIn(x0, x1), ...ys.map((y) => y + 2));
    };
    for (const t of row) {
      if (t.item) wants.push(above ? ink(t.x - t.item.side, t.x1 + t.item.side) - pad - 7 : Math.max(88, ink(t.x - t.item.side, t.x1 + t.item.side) + pad) + t.item.h - 7);
      else {
        const far = (x0, x1, reach) => (above ? Math.min(0, ink(x0, x1)) - reach : Math.max(80, ink(x0, x1)) + reach) + RULE_RISE;
        wants.push(far(t.x, t.x1, RULE_CLEAR), ...this.hooks(t).filter((h) => h[1] === above).map((h) => far(h[0] - 4, h[0] + 4, RULE_CLEAR + HOOK)));
      }
    }
    if (above) wants.push(floor);
    return above ? Math.min(...wants) : Math.max(...wants);
  }

  drawRule(s, t, base) {
    const y = base - RULE_RISE;
    const solid = t.l.dash === 'solid';
    const weight = solid ? 2.4 : DASH_LINE;
    const hooks = this.hooks(t).map(([x, down]) => line(x, y, x, y + (down ? HOOK : -HOOK), weight) + (s.sky.add(x - 2, x + 2, y - (down ? 0 : HOOK), y + (down ? HOOK : 0)) || ''));
    // Dashes and gaps are fitted so that the line begins and ends with a whole dash.
    const parts = 2 * Math.max(1, Math.round((t.x1 - t.x) / RULE_DASH / 2 + 0.5)) - 1;
    s.out.push(line(t.x, y, t.x1, y, weight, solid ? '' : ` stroke-dasharray="${r1((t.x1 - t.x) / parts)}"`) + hooks.join(''));
    s.sky.add(t.x, t.x1, y - 3, y + 3);
  }

  drawRow(s, row, name, floor, pad, base = this.placeRow(s, row, floor, pad)) {
    for (const t of row) {
      if (t.item) {
        s.out.push(`<g class="${name}" transform="translate(${r1(t.x)} ${r1(base)})">${t.item.svg}</g>`);
        s.sky.add(t.x - t.item.side, t.x1 + t.item.side, base + 7 - t.item.h, base + 7 + (t.item.side ? 2 : 0));
      } else this.drawRule(s, t, base);
    }
  }

  drawTexts(s) {
    const items = [];
    for (const m of this.markers(s, (el) => (el.text !== undefined || el.expression !== undefined || el.tempoChange !== undefined) && !el.system)) {
      if (s.attached.has(m) || s.level.has(m)) continue; // eslint-disable-line no-continue
      items.push({ m, item: this.textItem(this.wordRuns(m.el)), above: wordsAbove(m.el) });
    }
    // The part's own copy of a mark already printed for the whole system.
    if (s === this.staves[0]) {
      const flat = (el) => this.wordRuns(el).map((r) => r.text || r.glyph).join('').trim();
      const shared = new Set(this.staves.flatMap((t) => this.markers(t, (el) => el.text !== undefined && el.system)).map((m) => `${flat(m.el)}@${m.at.toFixed(2)}`));
      for (let i = items.length - 1; i >= 0; i -= 1) if (items[i].m.el.text !== undefined && shared.has(`${flat(items[i].m.el)}@${items[i].m.at.toFixed(2)}`)) items.splice(i, 1);
    }
    const marks = items.map(({ m, item, above }) => {
      let x = this.xAt(m.at);
      if (x + item.w > this.endX) x = Math.max(this.x0, this.endX - item.w);
      return { x, x1: x + item.w, item, above, m };
    });
    // A text that would run into a beam between two staves goes below the lower one.
    const beams = this.crossBeams.filter((c) => c.upper === s.staff.index);
    const meets = (t) => !t.above && beams.find((c) => c.ink.some((k) => k.x1 > t.x - 4 && k.x0 < t.x1 + 4));
    for (const t of marks.filter(meets)) {
      marks.splice(marks.indexOf(t), 1);
      const low = this.staves[meets(t).lower];
      (low.guestTexts = low.guestTexts || []).push(t);
    }
    marks.push(...(s.guestTexts || []));
    marks.sort((p, q) => p.x - q.x);
    const rules = (this.spanners.lines.get(s.staff) || []).filter((l) => !l.system && !l.level && !this.isPedal(s, l) && l.from < this.end - EPS && l.to > this.start + EPS).map((l) => this.ruleSpan(l));
    // Words about the pedal, with their dashes, wait for its row.
    const staves = this.instrument(s);
    const lowest = staves.length > 1 && staves[staves.length - 1] === s;
    const pedalled = (t) => {
      const m = t.item ? t.m : t.l.head.word;
      return lowest && m && !t.above && /\bped(\b|al)/i.test(wordsOf(m.el));
    };
    s.pedalWords = [];
    for (const row of this.textRows(marks, rules)) if (row.some(pedalled)) s.pedalWords.push(row); else this.drawRow(s, row, 'text');
  }

  /** The staves of the instrument that a staff belongs to. A brace may also join players, who then have a name each. */
  instrument(s) {
    const brace = this.model.groups.find((g) => g.type === 'brace' && s.staff.voices.some((v) => g.voiceIds.includes(v.id)));
    const staves = brace ? this.staves.filter((t) => t.staff.voices.some((v) => brace.voiceIds.includes(v.id))) : [s];
    return staves.filter((t) => t.staff.name).length > 1 ? [s] : staves;
  }

  /** A bracket with both hooks up, under a keyboard instrument, is a line of pedalling. */
  isPedal(s, l) {
    return !l.above && !l.system && l.dash === 'solid' && l.begin === 'up' && l.end === 'up' && this.instrument(s).length > 1;
  }

  /**
   * One row of pedalling, signs, brackets and words, under the lowest staff of
   * the instrument. It lies outside all other marks there, and never nearer the
   * staff than the dynamics, which it stands beside where it finds room.
   */
  drawPedals(s) {
    const mine = this.instrument(s);
    if (mine[mine.length - 1] !== s) return;
    const signs = mine.flatMap((t) => this.markers(t, (el) => el.pedal === 'start' || el.pedal === 'stop'))
      .map(({ at, el }) => ({ at, x: this.xAt(at), stop: el.pedal === 'stop', name: el.pedal === 'stop' ? 'keyboardPedalUp' : 'keyboardPedalPed' }))
      .sort((a, b) => (Math.abs(a.at - b.at) < EPS ? b.stop - a.stop : a.at - b.at));
    signs.forEach((g) => { g.w = width(g.name) * PEDAL; });
    // Signs side by side: a release gives way to the left, then the next sign to the right.
    signs.forEach((g, i) => { const next = signs[i + 1]; if (g.stop && next) g.x = Math.max(g.x - 1.5 * SP, Math.min(g.x, next.x - g.w - PEDAL_GAP)); });
    let end = -Infinity;
    for (const g of signs) { g.x = Math.max(g.x, end); end = g.x + g.w + PEDAL_GAP; }
    end = this.endX + PEDAL_GAP;
    for (const g of [...signs].reverse()) { g.x = Math.min(g.x, end - PEDAL_GAP - g.w); end = g.x; }
    const spans = mine.flatMap((t) => (this.spanners.lines.get(t.staff) || []).filter((l) => this.isPedal(t, l) && l.from < this.end - EPS && l.to > this.start + EPS))
      .sort((a, b) => a.from - b.from).map((l) => this.ruleSpan(l));
    const taken = [...spans];
    const words = s.pedalWords.filter((row) => this.fitPedalWords(row, signs, taken) || this.drawRow(s, row, 'text'));
    // Brackets stop short of each other and of the signs.
    const rules = [];
    spans.forEach((r, i) => {
      let { x } = r;
      const piece = (x1, last) => { if (x1 - x >= SP) rules.push({ ...r, x, x1, opens: r.opens && !rules.some((q) => q.l === r.l), closes: r.closes && last }); };
      const x1 = Math.max(x + SP, Math.min(r.x1, spans[i + 1] ? spans[i + 1].x - PEDAL_GAP : Infinity));
      for (const g of signs.filter((q) => q.x < x1 + PEDAL_GAP && q.x + q.w > x - PEDAL_GAP)) {
        piece(g.x - PEDAL_GAP, g.x + g.w + PEDAL_GAP + SP > x1);
        x = Math.max(x, g.x + g.w + PEDAL_GAP);
      }
      piece(x1, true);
    });
    const items = [
      ...signs.map((g) => ({ x0: g.x - PEDAL_GAP, x1: g.x + g.w + PEDAL_GAP, h: -box(g.name).y0 * PEDAL })),
      ...rules.flatMap((r) => [{ x0: r.x, x1: r.x1, h: 2 }, ...this.hooks(r).map(([x]) => ({ x0: x - PEDAL_GAP, x1: x + PEDAL_GAP, h: HOOK }))]),
    ];
    if (!items.length && !words.length) return;
    const y = Math.max(s.dynamicBase || 0, 88 + DYN_LINE, ...words.map((row) => this.placeRow(s, row, 0, ROW_GAP)), ...items.map((t) => s.sky.bottomIn(t.x0, t.x1) + ROW_GAP + t.h));
    for (const g of signs) {
      s.out.push(this.glyph(g.name, g.x, y, PEDAL, ' class="pedal"'));
      s.sky.add(g.x, g.x + g.w, y + box(g.name).y0 * PEDAL, y);
    }
    for (const r of rules) this.drawRule(s, r, y + RULE_RISE);
    for (const row of words) this.drawRow(s, row, 'text', 0, 0, y);
  }

  /** Words stand behind the sign they would touch. False if the row of pedalling has no room for them. */
  fitPedalWords(row, signs, taken) {
    const [word, ...more] = row.filter((t) => t.item);
    const lines = row.filter((t) => !t.item);
    let by = 0;
    if (word) for (const g of signs) if (g.x < word.x1 + by + PEDAL_GAP && g.x + g.w + PEDAL_GAP > word.x + by) by = g.x + g.w + PEDAL_GAP - word.x;
    const x = word ? word.x + by : lines[0].x;
    const x1 = Math.max(...row.map((t) => t.x1 + (t.item ? by : 0)));
    if (by > 5 * SP || (word && word.x1 + by > this.endX) || (by && more.length) || taken.some((t) => t.x < x1 + PEDAL_GAP && t.x1 > x - PEDAL_GAP)) return false;
    if (word) { word.x += by; word.x1 += by; }
    for (const dashes of lines) {
      if (word) dashes.x = Math.max(dashes.x, word.x1 + RULE_GAP);
      for (const g of signs) if (g.x + g.w > dashes.x) dashes.x1 = Math.min(dashes.x1, g.x - PEDAL_GAP);
      if (dashes.x1 - dashes.x < SP) row.splice(row.indexOf(dashes), 1);
    }
    taken.push({ x, x1 });
    return row.length > 0;
  }

  drawLyrics(s) {
    const sung = this.staffEntries(s).filter((e) => e.el.lyric !== undefined);
    if (!sung.length) return;
    const verses = Math.max(...sung.map((e) => [].concat(e.el.lyric).length));
    const base = Math.max(88, s.sky.bottomIn(this.x0, this.endX)) + LYRIC * 0.8;
    for (let v = 0; v < verses; v += 1) {
      const y = base + v * LYRIC * 1.1;
      const line_ = sung.filter((e) => [].concat(e.el.lyric)[v]);
      line_.forEach((e, i) => {
        const raw = [].concat(e.el.lyric)[v];
        const hyphen = raw.endsWith('-');
        const text = hyphen ? raw.slice(0, -1) : raw;
        const w = textWidth(text, LYRIC);
        const cx = e.x + HEAD_W / 2;
        s.out.push(`<text class="lyric" x="${r1(cx)}" y="${r1(y)}" font-size="${LYRIC}" text-anchor="middle">${esc(text)}</text>`);
        const next = line_[i + 1];
        const end = next ? next.x + HEAD_W / 2 - textWidth([].concat(next.el.lyric)[v].replace(/-$/, ''), LYRIC) / 2 : this.x1 - 8;
        const from = cx + w / 2;
        if (hyphen) {
          const n = Math.max(1, Math.floor((end - from) / 130));
          for (let k = 0; k < n; k += 1) { const hx = from + ((end - from) * (k + 0.5)) / n; if (end - from > 8) s.out.push(line(hx - 4, y - 10, hx + 4, y - 10, 2.6)); }
        } else {
          // A held syllable: rule to the last note before the next one.
          const held = this.staffEntries(s).filter((o) => o.voice === e.voice && o.at > e.at + EPS && (!next || o.at < next.at - EPS));
          const until = held.findIndex((o) => o.rest);
          const lastHeld = held[(until === -1 ? held.length : until) - 1];
          if (lastHeld && lastHeld.x + HEAD_W > from + 14) s.out.push(line(from + 4, y, lastHeld.x + HEAD_W, y, 1.8));
        }
      });
      s.sky.add(this.x0, this.x1, y - LYRIC * 0.7, y + 9);
    }
  }

  drawEndings(s) {
    let open = null;
    const close = (x1, hook) => {
      const x0 = open.x;
      const [y0, y1] = this.outside(s, x0, x1, true, 40, 6, 20);
      s.out.push(`<path class="ending" d="M${r1(x0 + 1)} ${open.start ? r1(y1) : r1(y0)}${open.start ? `V${r1(y0)}` : ''}H${r1(x1)}${hook ? `V${r1(y1)}` : ''}" fill="none" stroke="currentColor" stroke-width="2.6"/>${open.start ? `<text x="${r1(x0 + 9)}" y="${r1(y0 + 28)}" font-size="28">${esc(open.label)}</text>` : ''}`);
      open = null;
    };
    const before = this.model.bars.slice(0, this.first).flatMap((b) => b.endings || []).pop();
    if (before && before.type === 'start') open = { x: this.x0 + this.preludeW - 6, start: false };
    for (const b of this.bars) {
      for (const e of b.bar.endings || []) {
        if (e.type === 'start') open = { x: b.x0 + 2, start: true, label: e.text || `${e.number}.` };
        else if (open) close(b.x1 - 3, e.type === 'stop');
      }
    }
    if (open) close(this.x1 - 3, false);
  }

  /** Tempo, rehearsal letters and bar numbers: once, above the top staff. */
  drawSystemMarks(top) {
    if (this.options.measureNumbers && !this.isFirst) {
      const n = this.bars[0].bar.number || String(this.first + 1);
      const [, y1] = this.outside(top, this.x0, this.x0 + 30, true, 22, 6, 12);
      top.out.push(`<text class="measure-number" x="${r1(this.x0)}" y="${r1(y1 - 2)}" font-size="26" font-style="italic">${esc(n)}</text>`);
    }
    const marks = [];
    for (const s of this.staves) for (const m of this.markers(s, (el) => el.tempo !== undefined || el.rehearsal !== undefined || el.navigation !== undefined || (el.text !== undefined && el.system))) marks.push(m);
    // From the staff outward: instructions, then tempo, then rehearsal marks.
    const rank = ({ el }) => (el.rehearsal !== undefined ? 2 : el.tempo !== undefined || (el.text !== undefined && this.runsOf(el).some((r) => r.bold)) ? 1 : 0);
    marks.sort((a, b) => rank(a) - rank(b) || a.at - b.at);
    const seen = new Set();
    const items = [];
    for (const m of marks) {
      const { el } = m;
      let item;
      if (el.tempo !== undefined) item = this.tempoItem(typeof el.tempo === 'object' ? el.tempo : { text: String(el.tempo) });
      else if (el.rehearsal !== undefined) item = this.textItem([{ text: String(el.rehearsal), bold: true, size: 2.2, enclosure: 'rectangle' }]);
      else if (el.navigation !== undefined) item = this.textItem([['segno', 'coda'].includes(el.navigation) ? { glyph: el.navigation, size: 2.4 } : { text: NAVIGATION[el.navigation] || el.navigation, bold: true, size: 1.8 }]);
      else item = this.textItem(this.runsOf(el));
      const key = item.svg + m.at.toFixed(3);
      if (seen.has(key)) continue; // eslint-disable-line no-continue
      seen.add(key);
      const bar = this.model.bars[m.bar];
      let x = Math.abs(m.at - bar.start) < EPS && m.bar !== this.first ? this.bars[m.bar - this.first].x0 + 4 : this.xAt(m.at);
      if (x + item.w > this.endX && item.w < this.endX - this.x0) x = this.endX - item.w;
      items.push({ x, x1: x + item.w, item, above: true, m });
    }
    const rules = this.model.staves.flatMap((st) => this.spanners.lines.get(st) || []).filter((l) => l.system && l.from < this.end - EPS && l.to > this.start + EPS).map((l) => this.ruleSpan(l));
    const rows = this.textRows(items, rules).filter((row) => row.length > 1 || !row[0].item);
    rows.filter((row) => !row.some((t) => t.item)).forEach((row) => this.drawRow(top, row, 'system-text', -23, 9));
    const done = new Set();
    for (const t of items) {
      if (done.has(t)) continue; // eslint-disable-line no-continue
      const row = rows.find((q) => q.includes(t)) || [t];
      row.forEach((q) => done.add(q));
      this.drawRow(top, row, 'system-text', -23, 9);
    }
  }

  // ---- vertical ----------------------------------------------------------

  /** The least distance from one staff to the next. */
  floorBetween(up, s) {
    return 80 * up.k + (this.instrument(up).includes(s) ? this.options.braceGap : this.options.staffGap);
  }

  placeStaves() {
    this.overlay = [];
    let y = 0;
    const shown = this.shown();
    shown.forEach((s, i) => {
      if (i) {
        const up = shown[i - 1];
        let need = 0;
        const crossed = this.crossBeams.filter((c) => c.lower === s.staff.index && c.upper === up.staff.index);
        const [clear, side] = crossed.length ? [CROSS_FLOOR, 0] : [STAFF_CLEAR, STAFF_CLEAR];
        const n = Math.max(up.sky.bottom.length, s.sky.top.length);
        for (let k = 0; k < n; k += 1) {
          // Skylines are in each staff's own units. Ink a little to the side counts as well.
          const x = k * 10 * Math.min(up.k, s.k);
          const b = up.sky.bottomIn((x - side) / up.k, (x + side) / up.k) * up.k;
          const t = s.sky.topIn(x / s.k, x / s.k) * s.k;
          if (b > -Infinity && t < Infinity) need = Math.max(need, b - t + clear);
        }
        for (const c of crossed) need = Math.max(need, c.apart);
        y += Math.max(this.floorBetween(up, s), need);
      }
      s.y = y;
    });
    let top = Infinity;
    let bottom = -Infinity;
    for (const s of shown) {
      for (const v of s.sky.top) if (v < Infinity) top = Math.min(top, s.y + v * s.k);
      for (const v of s.sky.bottom) if (v > -Infinity) bottom = Math.max(bottom, s.y + v * s.k);
    }
    this.top = top;
    this.bottom = bottom;
  }

  barline(x, kind, y0, y1) {
    const v = (dx, w, extra = '') => line(x + dx, y0, x + dx, y1, w, extra);
    switch (kind) {
      case 'none': return '';
      case 'double': return v(-THIN / 2 - 8, THIN) + v(-THIN / 2, THIN);
      case 'final': return v(-THICK - 9.6, THIN) + v(-THICK / 2, THICK);
      case 'heavyLight': return v(-THICK / 2 - 11, THICK) + v(-THIN / 2, THIN);
      case 'heavyHeavy': return v(-THICK / 2 - 15, THICK) + v(-THICK / 2, THICK);
      case 'heavy': return v(-THICK / 2, THICK);
      case 'dashed': return v(-THIN / 2, THIN, ' stroke-dasharray="10 6"');
      case 'dotted': return v(-THIN / 2, THIN, ' stroke-dasharray="3 6"');
      case 'tick': return line(x, y0 - 10, x, y0 + 10, THIN);
      default: return v(-THIN / 2, THIN);
    }
  }

  drawBarlines() {
    const out = [];
    const staves = this.shown();
    const n = staves.length;
    // A single line has a barline of two spaces about it; so has a short barline.
    const two = (s) => [s.y + 20 * s.k, s.y + 60 * s.k];
    const span = (s, one) => (one ? two(s) : [s.y, s.y + 80 * s.k]);
    const single = (s, bar) => this.linesAt(s.staff, bar.start) === 1;
    const singleAtEnd = (s, bar) => this.linesAt(s.staff, bar.start + bar.beats - 2 * EPS) === 1;
    // Runs of staves whose barlines are drawn through.
    const joined = new Array(n).fill(false);
    for (const g of this.model.groups) {
      const idx = staves.map((s, i) => (s.staff.voices.some((v) => g.voiceIds.includes(v.id)) ? i : -1)).filter((i) => i >= 0);
      if (g.barlines === false || (g.type === 'square' && g.barlines !== true)) continue; // eslint-disable-line no-continue
      for (let i = Math.min(...idx); i < Math.max(...idx); i += 1) joined[i] = true;
    }
    const runs = [];
    for (let i = 0; i < n; i += 1) { const a = i; while (joined[i]) i += 1; runs.push([a, i]); }
    if (n > 1) out.push(line(this.x0 + THIN / 2, span(staves[0], single(staves[0], this))[0], this.x0 + THIN / 2, span(staves[n - 1], single(staves[n - 1], this))[1], THIN, ' class="system-barline"'));
    for (const b of this.bars) {
      const next = this.model.bars[b.bi + 1];
      let kind = b.bar.barline || (b.bi === this.model.bars.length - 1 ? 'final' : 'single');
      if (kind === 'single' && next && next.barlineLeft) kind = next.barlineLeft;
      if (b.bar.repeatEnd) kind = 'final';
      // A part may ask for a look of its own; it breaks the line drawn through.
      const own = (!b.bar.repeatEnd && b.bar.staffBarlines) || {};
      // Where five lines start again the barline spans them all.
      const looks = staves.map((s) => {
        const look = own[s.staff.key] || kind;
        const grows = singleAtEnd(s, b.bar) && b.bi < this.last && !single(s, next);
        return look === 'short' && grows ? 'single' : look;
      });
      const right = (i) => span(staves[i], looks[i] === 'short' || (singleAtEnd(staves[i], b.bar) && (b.bi === this.last || single(staves[i], next))));
      for (const [a, z] of runs) {
        for (let i = a; i <= z; i += 1) {
          const from = i;
          while (i < z && looks[i] !== 'short' && looks[i + 1] === looks[from]) i += 1;
          out.push(this.barline(b.x1, looks[from], right(from)[0], right(i)[1]));
        }
        if (b.bar.repeatStart) {
          const y0 = right(a)[0];
          const y1 = right(z)[1];
          const x = b.bi === this.first ? b.x0 - 34 : b.x0;
          out.push(line(x + THICK / 2 - THIN, y0, x + THICK / 2 - THIN, y1, THICK), line(x + 16, y0, x + 16, y1, THIN));
        }
      }
      for (const s of staves) {
        if (b.bar.repeatEnd) for (const y of [30, 50]) out.push(this.glyph('dot', b.x1 - 34, s.y + y * s.k));
        if (b.bar.repeatStart) { const x = b.bi === this.first ? b.x0 - 34 : b.x0; for (const y of [30, 50]) out.push(this.glyph('dot', x + 23, s.y + y * s.k)); }
      }
    }
    return `<g class="barlines">${out.join('')}</g>`;
  }

  drawBrackets() {
    const out = [];
    const staves = this.shown();
    const spans = [];
    for (const g of this.model.groups) {
      const idx = staves.map((s, i) => (s.staff.voices.some((v) => g.voiceIds.includes(v.id)) ? i : -1)).filter((i) => i >= 0);
      if (!idx.length || g.type === 'none') continue; // eslint-disable-line no-continue
      spans.push({ g, a: Math.min(...idx), z: Math.max(...idx) });
    }
    spans.sort((p, q) => (p.z - p.a) - (q.z - q.a));
    const depth = new Array(staves.length).fill(0);
    for (const { g, a, z } of spans) {
      if (a === z && g.type !== 'bracket') continue; // eslint-disable-line no-continue
      const y0 = staves[a].y;
      const y1 = staves[z].y + 80 * staves[z].k;
      const d = Math.max(...depth.slice(a, z + 1));
      const x = this.x0 - d * 15;
      if (g.type === 'brace') {
        this.used.add('brace');
        const h = y1 - y0;
        const b = GLYPHS.brace.bbox;
        out.push(`<use href="#rs-brace" transform="translate(${r1(x - 24)} ${r1(y1)}) scale(${r1(20 / ((b.xMax - b.xMin) * FU))} ${r1(h / ((b.yMax - b.yMin) * FU))})"/>`);
      } else if (g.type === 'square' || g.type === 'line') {
        out.push(`<path d="M${r1(x - 4)} ${r1(y0)}H${r1(x - 13)}V${r1(y1)}H${r1(x - 4)}" fill="none" stroke="currentColor" stroke-width="2.6"/>`);
      } else {
        out.push(rect(x - 16, y0 - 6, 9, y1 - y0 + 12), this.glyph('bracketTop', x - 16, y0 - 6), this.glyph('bracketBottom', x - 16, y1 + 6));
        this.top = Math.min(this.top, y0 - 32);
        this.bottom = Math.max(this.bottom, y1 + 32);
      }
      for (let i = a; i <= z; i += 1) depth[i] = d + (g.type === 'brace' ? 1.7 : 1);
    }
    // Names, centred on their staff or group.
    const right = this.x0 - this.score.bracketWidth - 8;
    const label = (text, y) => {
      if (!text) return;
      const rows = text.split('\n');
      rows.forEach((row, i) => out.push(`<text class="instrument-name" x="${r1(right)}" y="${r1(y + 10 + (i - (rows.length - 1) / 2) * 34)}" font-size="32" text-anchor="end">${esc(row)}</text>`));
    };
    for (const s of staves) label(this.isFirst ? s.staff.name : s.staff.abbreviation, s.y + 40 * s.k);
    for (const { g, a, z } of spans) label(this.isFirst ? g.name : g.abbreviation, (staves[a].y + staves[z].y + 80 * staves[z].k) / 2);
    return out.join('');
  }

  /**
   * The staves that carry a large time signature: those the song names, else the
   * first of each bracketed family. A hidden one hands it on within its family.
   */
  largeTimeStaves() {
    const families = this.model.groups.filter((g) => g.type === 'bracket')
      .map((g) => this.staves.filter((s) => s.staff.voices.some((v) => g.voiceIds.includes(v.id)))).filter((f) => f.length)
      .filter((f, i, all) => !all.some((o) => o.length > f.length && f.every((s) => o.includes(s))));
    const named = this.staves.filter((s) => s.staff.largeTime);
    const heirs = (named.length ? named : families.map((f) => f[0])).map((s) => {
      const family = families.find((f) => f.includes(s)) || [s];
      const at = family.indexOf(s);
      return [...family.slice(at), ...family.slice(0, at).reverse()].find((o) => !o.hidden);
    }).filter(Boolean);
    return heirs.length ? heirs : this.shown().slice(0, 1);
  }

  /** The staves this system prints; silent ones may be left out. */
  shown() { return this.staves.filter((s) => !s.hidden); }

  hideSilent() {
    if (!this.options.hideEmptyStaves || this.isFirst) return;
    const [from, to] = [this.model.bars[this.first], this.model.bars[this.last]].map((b, i) => b.start + i * b.beats);
    const lined = (s) => this.model.durations.some((l) => l.staves.includes(s.staff) && l.from < to - EPS && l.to > from + EPS);
    const plays = (s) => lined(s) || this.bars.some((b) => !s.staff.bars[b.bi].empty || s.staff.bars[b.bi].markers.some((m) => m.el.text !== undefined));
    const braces = this.model.groups.filter((g) => g.type === 'brace');
    const keep = this.staves.map(plays);
    for (const g of braces) {
      const idx = this.staves.map((s, i) => (s.staff.voices.some((v) => g.voiceIds.includes(v.id)) ? i : -1)).filter((i) => i >= 0);
      if (idx.some((i) => keep[i])) idx.forEach((i) => { keep[i] = true; });
    }
    if (keep.some(Boolean)) this.staves.forEach((s, i) => { s.hidden = !keep[i]; });
  }

  assemble() {
    const barlines = this.drawBarlines();
    const brackets = this.drawBrackets();
    const staves = this.shown().map((s) => `<g class="staff" data-staff-id="${esc(s.staff.key)}" transform="translate(0 ${r1(s.y)})${s.k === 1 ? '' : ` scale(${s.k})`}">${s.out.join('')}${[...s.voices].map(([id, out]) => `<g class="voice" data-voice-id="${esc(id)}">${out.join('')}</g>`).join('')}${s.late.join('')}</g>`);
    return {
      svg: brackets + staves.join('') + barlines + this.overlay.join(''), top: this.top, bottom: this.bottom, right: this.endX, firstBar: this.first, lastBar: this.last,
    };
  }
}

const NAVIGATION = {
  fine: 'Fine', dc: 'D.C.', ds: 'D.S.', 'dc-al-fine': 'D.C. al Fine', 'dc-al-coda': 'D.C. al Coda', 'ds-al-fine': 'D.S. al Fine', 'ds-al-coda': 'D.S. al Coda', 'to-coda': 'To Coda',
};

const STRING_MARKS = [
  ['snapPizzicato', 'snapPizzicato'], ['upBow', 'upBow'], ['downBow', 'downBow'], ['harmonic', 'harmonic'], ['open', 'harmonic'], ['stopped', 'stopped'],
];
// Fermata shapes by their MusicXML names.
const FERMATAS = {
  angled: 'Short', square: 'Long', 'double-angled': 'VeryShort', 'double-square': 'VeryLong',
};
// Symbols that turn up inside text, by SMuFL name.
const TEXT_GLYPHS = {
  accidentalFlat: 'flat', accidentalSharp: 'sharp', accidentalNatural: 'natural', noteheadDiamondHalfWide: 'noteheadDiamondWhite', noteheadParenthesisLeft: 'accidentalParensLeft', noteheadParenthesisRight: 'accidentalParensRight', articStaccatoAbove: 'staccatoAbove', articTenutoAbove: 'tenutoAbove',
};
const box_has = (name) => Boolean(GLYPHS[name]); // eslint-disable-line camelcase
