/**
 * Draw one system. Every staff is drawn in its own coordinates (top line at
 * y = 0) while a skyline records its ink; marks outside the staff are placed
 * against that skyline from the notes outward, and only then are the staves
 * set apart, so nothing collides whatever the line breaks are.
 */
import {
  SP, FU, GLYPHS, box, width, textWidth, Skyline, SIGNS, signScale, LETTER_GAP, CAPITAL,
} from './metrics.js';
import {
  GLISS_GAP, HEAD_W, GRACE, yOf, restGlyph, keyRow, timeWidth, timeText, clefWidth, signatureWidth, fitLine, gapWidth, liftAt, ledgerReach, graceTieSide, tiedOn, headInk, hasFlag, LOOSEST, FLAG_NAMES, SIG_GAP, SIG_PAD, REPEAT_START, LINES_BACK, DOT_PITCH, dotsWidth, dotsEnd, signBox, BOX_SIDE, F_LEAN, dynamicAdvance, dynamicSize, typeSize, DYN_APART, DYN_GIVE, DYN_EDGE, HAIRPIN_LEAST, HAIRPIN_AFTER, HAIRPIN_BEFORE, HAIRPIN_APART, HAIRPIN_EDGE, WORD_GAP, nearEnd,
} from './spacing.js';
import {
  groupSpans, placeSigns, pedalStaves, hookOf, bracketPath, BRACE_WIDTH, LABEL_GAP, LABEL_SIZE, LABEL_DROP,
} from './brackets.js';
import { EXTENDER } from './lyrics.js';
import { clefParts, linesOf } from './model.js';
import { beamLine, crossBeamRise, stemReach } from './beamLine.js';
import { tremoloSign, flagDepth, tremoloBack, tremoloStem, tremoloAlone, pairClear, strokeCount, floatRise } from './tremolo.js';
import { keySigns } from '../lib/keySignatures.js';

const EPS = 1e-4;
/** Weights of lines in staff spaces, as Finale's scores have them; `song.lineWidths` may set its own. */
const LINE_WIDTHS = {
  staff: 0.146, stem: 0.146, barline: 0.146, ledger: 0.146, wedge: 0.146, heavyBarline: 0.5,
};
const HAIRLINE = 0.6; // the finest line on screen, in device pixels
const LINE_MAX = 0.25; // but in a tiny score no thicker than this, in staff spaces, or a staff turns black
const DASH = 0.75 * SP; // of a dashed barline, and the gap after it
const BEAM = 10;
const BEAM_GAP = 5;
const REST_CLEAR = 0.4 * SP; // between a rest and the beam that runs over it
const CROSS_CLEAR = 0.5 * SP; // from a beam between two staves down to a dynamic
const CROSS_STEMS = [3 * SP, 2 * SP]; // least length of a stem as far as such a beam; the second if nothing else fits
const CROSS_GAP = 8 * SP; // two staves joined by such a beam stand this far apart, and no farther to keep a dynamic between them
const CROSS_AWAY = 1.5 * SP; // from such a beam to the lines of either staff
const CROSS_INK = 0.5 * SP; // from it to the ink of other voices
const BREAK_AFTER = 1.8 * SP; // how far a beam that goes on in the next line runs past the last note
const BREAK_BEFORE = SP; // and how far before the first note the rest of it starts
const BREAK_CLEAR = 0.4 * SP; // from its end to the barline
const GRACE_BEAM = 0.6; // size of the beams of grace notes
// The slash of a grace note: its ends left and right of the stem, its rise, and where the
// right one lies: so far before the tip of a stem with a flag, or so far past a beam.
const SLASH = { left: 0.26 * SP, right: 0.9 * SP, rise: 0.75 * SP, flag: 0.45 * SP, past: 0.15 * SP, thick: 1.4 };
const STAFF_CLEAR = SP; // between the ink of one staff and that of the next, down and sideways
const CROSS_FLOOR = 0.6 * SP; // the same, straight down only, where a beam runs between the two staves
const MARK_CLEAR = 2 * SP; // as STAFF_CLEAR, between the marks of the two staves (LABEL), so that each is nearer to its own
const FAMILY_GAP = 3 * SP; // what the space beside a family of players has more than the usual one inside
const GAP_ALIKE = 1.5 * SP; // gaps in one family that differ by less become equal
const LABEL = { label: true }; // tags the ink of dynamics, hairpins, words, dashes, pedal signs and lyrics
// Dynamics and hairpins of one staff.
const DYN_LINE = 2.5 * SP; // from the staff down to its middle, with nothing in the way
const DYN_CLEAR = SP; // between them and other ink
const DYN_TIGHT = 0.5 * SP; // the same at the lowest spot, where that keeps other marks higher
const DYN_GESTURE = 8 * SP; // marks closer together than this belong to one gesture, which is level
const DYN_SHARE = 1.5 * SP; // a gesture goes this much farther out than it has to, at most, to be level with others
const DYN_DROP = 2.5 * SP; // a dynamic steps aside to be spared more than this
const DYN_ASIDE = SP; // and by so much at most
const DYN_JOIN = 3; // between two dynamics on one beat
const BESIDE = 4 * SP; // a dynamic goes this far to the left, at most, to stand before a beam between two staves
const HAIRPIN_TRIM = 1.5 * SP; // a hairpin gives up so much at each end for a stem of such a beam
const HAIRPIN = 0.75 * SP; // half of a hairpin's full opening
const HAIRPIN_WIDEST = 2.4 * SP; // and of one with a word or a dynamic in its opening
const INSIDE = { clear: 0.5 * SP, least: 0.3 * SP, end: 0.1 * SP }; // from these to its lines at the open end, and anywhere; how far it runs past a dynamic
const HAIRPIN_STEPS = 6; // the pieces in which the ink of such a one is counted
const HAIRPIN_CRUMB = 0.8 * SP; // what is drawn of one that has no room at all
export { HAIRPIN_LEAST };
const HARMONIC = 'noteheadDiamondWhite';
const TRILL = 'ornamentTrill';
const TRILL_NOTE = 0.65; // size of the accidental beside it
const NAME_GAP = 0.6 * SP; // between a string's letter and the ink next to it
const NAME_DROP = 3.5 * SP; // a letter further below the usual one than a stem is long leaves the row
const NEST = 2.7; // a marcato's open end lies this far off its middle
const SLUR_ROOM = 10 * SP; // ink so far beyond the ends of a slur cannot be in its way
const SLUR_GAP = 11; // from a note's ink to the tip of its slur
const STACK_CLEAR = 0.15 * SP; // between a slur and the marks its end stands under
const MODEST = 1.5; // a bow so many times its plain height, and 6 more, still looks at ease
const STACK_SLOPE = 0.7; // the steepest way out from under them
const STACK_LEFT = 1.5 * SP; // what must be left of a slur that makes way for such marks
const [NEST_NEAR, NEST_FAR] = [0.25 * SP, 0.6 * SP]; // from a tie to a slur that shares a note with it: there, and far from it
const ARC_THICK = 4; // between the control points of the two edges of a slur or tie; the middle has 3/4 of it and the outline
const ARC_EDGE = 0.8; // weight of that outline, all that is left at the tips
const GRACE_FLAG = { left: 8, right: 23, down: 23 }; // a slur's end beside the stem of a grace with a flag: before it, past the flag, short of its tip
const GRACE_HOOK = 2.5 * SP; // a slur at a flagged grace that is shorter than this and too steep stays level
const TIE_MIN = 24; // a shorter tie comes nearer to its notes
const TIE_PAST = 1.8; // a tie whose top would come so far over a staff line goes past it, else it stays short of it
const TIE_CUT = SP / 2; // from its blunt end to the signature that interrupts it
const WORD_AIR = 0.4 * SP; // from words to the ink after them
const RULE_GAP = 0.8 * SP; // between a word and its dashes
const RULE_CLEAR = 0.6 * SP; // between a rule and other ink
const RULE_RISE = 9; // a rule lies this far above the baseline of its word
const HOOK = 12;
const LINE_NUMBER = { size: 1.67 * SP, rise: 1.8 * SP, side: 0.25 * SP, clear: 0.4 * SP }; // the bar number at the start of a line
const BAR_NUMBER = {
  size: 2.67 * SP, rise: 6 * SP, drop: 7 * SP, clear: 0.6 * SP, apart: 2.5 * SP, // and where every bar has one; `apart` keeps the next system farther off than their own
};
const ROW_GAP = 0.8 * SP; // from a row under the staff down to the octave line or the pedal
const DESCENT = 7; // what a line of text keeps free under its baseline
const OTTAVA = 0.8; // size of the figure of an octave line, also where it comes as text
const OTTAVA_GAP = 0.25 * SP; // from that figure to its dashes
const OTTAVA_STEP = 2 * DASH; // a dash of the line and the gap after it
// Boxes round free notes, and the lines that show how long these go on.
const HEAVY = 7;
const BOX_PAST = 2 * SP; // from the staff to the box, at least
const BOX_AIR = 2.5 * SP; // from its notes to its side, at most, beyond the least room
const LINE_GAP = 0.5 * SP; // from such a line to other ink
const STAFF_BACK = SP; // staff lines that come back start so far before the note
const PEDAL = 0.8; // size of the pedal signs
export const PEDAL_GAP = 0.5 * SP; // between two pedal marks side by side
const MULTI_REST = 2.7 * SP; // from a barline or signature to the thick bar of a rest over several bars
/** Words that ask for a gradual change, and "a tempo", which ends one. */
export const CHANGE = /\b(accel|rit|rall|string(endo|\.)|allarg|slarg|calando|morendo|smorz|cresc|decresc|dim|tempo)/i;
/** Words that are one mark with the dynamic after them. */
export const LEADING = /^(sub|subito|pi[uù]|meno|poco)\.?$/i;
export const SUDDEN = /^sub(ito)?\.?$/i; // of these, no word for a hairpin
export const DEGREE = /^molto\.?$/i; // belongs to a hairpin, and may come with the dynamic before it
export const LASTING = /^sempre\.?$/i; // never on the line of the dynamics
/** Words that go on with a pedal sign: how long it lasts, or how freely. */
export const WITH_PEDAL = /^(sempre|simile|sim|ad lib)\.?$/i;
export const PEDALLING = /\bped(\b|al)/i;
const LOUDER = /^((poco|molto|sempre|sub\.?|subito|e|a) )*(cresc|decresc|dim)/i;
/** Words that say how to play, and for how long if a line follows. */
export const PLAYING = /\b(sul|ricochet|spicc|pizz|arco|col legno|(con|senza) sord|mute|trem|flutter|growl)/i;
/** A text mark's words, one string. */
export const wordsOf = (el) => (Array.isArray(el.text) ? el.text.map((r) => r.text || '').join('') : String(el.text ?? el.expression ?? el.tempoChange ?? '')).replace(/\s+/g, ' ').trim();
export const wordsAbove = (el) => (el.placement ? el.placement !== 'below' : el.expression === undefined);
/** The width of a text mark, and how far its ink reaches over and under its baseline, if it is one line of plain words. */
export const plainWords = (el) => {
  const runs = SystemDrawer.prototype.wordRuns(el);
  if (!/[a-z]{2}/i.test(wordsOf(el)) || runs.some((r) => r.glyph || r.enclosure || /\n/.test(r.text.trim()))) return null;
  const size = Math.max(...runs.map((r) => typeSize(r)));
  return {
    w: runs.reduce((w, r) => w + textWidth(r.text.replace(/\s+/g, ' '), typeSize(r), r), 0),
    top: -0.72 * size,
    bottom: /[gjpqy,(]/.test(wordsOf(el)) ? 0.22 * size : 0,
    bold: runs.some((r) => r.bold),
  };
};
const pedalGlyph = ({ pedal }) => (pedal === 'stop' ? 'keyboardPedalUp' : 'keyboardPedalPed');
export const pedalWidth = (el) => width(pedalGlyph(el)) * PEDAL;
/** How long a hairpin has to be to hold such words in its opening. */
export const hairpinFor = ({ w, top, bottom }) => (w + INSIDE.least) / (1 - ((bottom - top) / 2 + INSIDE.least) / HAIRPIN_WIDEST);
/** "cresc." and the like stand on the line of the dynamics. */
export const levelWord = (el) => !el.system && LOUDER.test(wordsOf(el));
/**
 * Joins neighbours in a list of marks into as few groups of one height as it can;
 * of the ways to do that, the one that takes them the least way out. Each goes to
 * where it wants to be or farther, `most` at most. Only the outermost of a group
 * may come nearer to the ink, up to its `need`.
 */
const shareHeights = (list) => {
  const best = [{ groups: [], sunk: 0 }]; // best[n]: for the first n of the list
  list.forEach((_, n) => {
    for (let from = n; from >= 0; from -= 1) {
      const row = list.slice(from, n + 1).sort((p, q) => q.want - p.want);
      const [{ want, need }, next] = row;
      const height = next ? Math.max(need, next.want) : want;
      const most = Math.min(...row.map((g) => g.most));
      if (next && height > most) break;
      const groups = [...best[from].groups, { want: height, need: next ? height : need, most, marks: row.flatMap((g) => g.marks) }];
      const sunk = row.reduce((sum, g) => sum + Math.max(0, height - g.want), best[from].sunk);
      const old = best[n + 1];
      if (!old || groups.length < old.groups.length || (groups.length === old.groups.length && sunk < old.sunk)) best[n + 1] = { groups, sunk };
    }
  });
  return best[list.length].groups;
};
/** One hairpin at a time on one side of a staff: one inside another goes, and one that runs into the next ends there. */
const inTurn = (hairpins) => {
  const kept = [];
  for (const h of [...hairpins].sort((a, b) => a.from - b.from || b.to - a.to)) {
    const before = kept[kept.length - 1];
    if (before && h.to <= before.to + EPS) continue; // eslint-disable-line no-continue
    if (before && h.from < before.to - EPS) { before.to = h.from; before.x1 = Math.min(before.x1, h.x0 - 2); }
    kept.push(h);
  }
  return kept;
};
/** Without the copies of a dynamic on its own beat and side. */
const onceEach = (items) => items.filter((it, i) => !items.slice(0, i).some((o) => o.above === it.above && o.el.dynamic === it.el.dynamic && Math.abs(o.at - it.at) < EPS));
const numberOf = ({ bar, bi }) => bar.number || String((bar.songBar ?? bi) + 1);
const r1 = (v) => Math.round(v * 100) / 100;
const SIGNED = new RegExp(`([${Object.keys(SIGNS).join('')}])`);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const line = (x1, y1, x2, y2, w, extra = '') => `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="currentColor" stroke-width="${r1(w)}"${extra}/>`;
/** Dashes for a line of this length, fitted so that it begins and ends with a whole one. */
const dashes = (length) => {
  const n = Math.max(1, Math.round(length / DASH / 2 + 0.5));
  return ` stroke-dasharray="${r1(length / (2 * n - 1))}"`;
};
// The wave of a rolled chord, and of a wavy glissando: its glyph, and how much it covers.
const WAVE = 'wiggleArpeggiatoUp';
const WAVE_STEP = GLYPHS[WAVE].advance * FU;
const waveLength = (n) => width(WAVE) + (n - 1) * WAVE_STEP;
const wavesFor = (length, round = Math.ceil) => Math.max(1, round((length - width(WAVE)) / WAVE_STEP) + 1);
const ROLL_PAST = 6; // beyond the edge of the outer heads, at least
const GLISS_TEXT = 26;
/** Left edge of some heads and their accidentals. */
const leftOf = (x, heads) => Math.min(...heads.map((h) => x + Math.min(h.dx, h.accidental ? h.accidental.dx : 0)));
const rect = (x, y, w, h) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"/>`;

/** Where the song keeps the marks of a note, or of a grace note. */
const marksOf = (e) => e.el || e.src;

/** How far along a tie, from 0 to 1, the point t of its curve lies: its arms are 0.2 of its length. */
const tieRun = (t) => 0.6 * t + 1.2 * t * t - 0.8 * t ** 3;
/** The control values of the part of a cubic curve between t0 and t1. */
const curvePart = (values, t0, t1) => [[t0, t0, t0], [t0, t0, t1], [t0, t1, t1], [t1, t1, t1]]
  .map((ts) => ts.reduce((v, t) => v.slice(1).map((next, i) => v[i] + (next - v[i]) * t), values)[0]);

/** Is the note printed with a stem? */
const hasStem = (e) => e.value.stem && marksOf(e).stem !== 'none';
/** Has this grace a flag of its own, on a stem that points to this side? */
const graceFlag = (g, up) => g.value.flags > 0 && !g.beam && g.tip !== undefined && g.src.stem !== 'none' && up !== Boolean(g.stemDown);

/** The ink of an accidental in boxes: a flat or a natural leaves a corner free above, a natural one below, a sharp all four beside its two stems. */
const signInk = (glyph, x, y, scale = 1) => {
  const b = box(glyph);
  const at = (x0, x1, y0, y1) => [x + x0 * scale, x + x1 * scale, y + y0 * scale, y + y1 * scale];
  if (glyph === 'flat') return [at(0, 4, b.y0, b.y1), at(4, b.x1, -12, b.y1)];
  if (glyph === 'natural') return [at(0, b.x1 - 4, b.y0, 15), at(b.x1 - 4, b.x1, -15, b.y1)];
  if (glyph === 'sharp') return [at(0, 4, -13, 17), at(4, 13.4, -25, b.y1), at(13.4, 16, b.y0, 25), at(16, b.x1, -17, 13)];
  return [at(0, b.x1, b.y0, b.y1)];
};

/**
 * How far a hairpin is open (half) at its two ends. Broken over lines or by a dynamic, each
 * piece shows its direction, however little of the time it covers: the narrow
 * end at the break is a third open and the wide one full, but a diminuendo
 * goes on two thirds open, so that it does not read as a new one. `open` is
 * the wide end of one that holds something.
 */
const hairpinEnds = ({ hairpin, opens, closes, open = HAIRPIN }) => (hairpin.type === 'crescendo'
  ? [opens ? 0 : HAIRPIN / 3, open]
  : [opens ? open : (HAIRPIN * 2) / 3, closes ? 0 : HAIRPIN / 3]);
/** The ink of a hairpin in boxes, from its middle up and down: one, or several along a wide one, whose narrow end is out of the way of much. */
const hairpinBoxes = (it) => {
  const { x0, x1, open } = it;
  if (!open) return [{ x0, x1, half: HAIRPIN + 1 }];
  const [a, z] = hairpinEnds(it);
  const at = (i) => a + ((z - a) * i) / HAIRPIN_STEPS;
  const x = (i) => x0 + ((x1 - x0) * i) / HAIRPIN_STEPS;
  return Array.from({ length: HAIRPIN_STEPS }, (_, i) => ({ x0: x(i), x1: x(i + 1), half: Math.max(HAIRPIN, at(i), at(i + 1)) + 1 }));
};

const CLEFS = {
  treble: ['gClef', 60], french: ['gClef', 80], bass: ['fClef', 20], baritone: ['fClef', 40], percussion: ['unpitchedPercussionClef1', 40], alto: ['cClef', 40], tenor: ['cClef', 20], soprano: ['cClef', 80], mezzo: ['cClef', 60],
};
// Staff positions of key accidentals in the treble clef, then moved per clef.
const SHARP_POS = [4, 1, 5, 2, -1, 3, 0];
const FLAT_POS = [0, 3, -1, 2, -2, 1, -3];
const KEY_SHIFT = {
  treble: 0, french: -2, bass: -2, baritone: -4, alto: -1, tenor: 1, soprano: 2, mezzo: -3, percussion: 0,
};

const SHORT_LINE = 1.5; // how far a last line too short to reach the margin is stretched

export class SystemDrawer {
  constructor(score, range, options) {
    Object.assign(this, { score, options });
    this.model = score.model;
    [this.first, this.last] = range;
    this.isFirst = this.first === 0;
    this.isLast = this.last === this.model.bars.length - 1;
    this.used = score.used;
    // layoutX gives the bars their places.
    this.bars = this.model.bars.slice(this.first, this.last + 1).map((bar) => ({ bi: bar.index }));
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
    const sizes = this.score.sizes.slice(this.first, this.last + 1);
    const staves = this.shown().map((s) => s.staff);
    this.clefW = this.score.clefColumn(this.first, this.last, staves);
    this.keyW = this.score.keyColumn(this.first, staves);
    this.preludeW = this.score.preludeWidth(this.first, this.last, staves);
    this.nameW = this.score.nameWidth(this.isFirst);
    const x0 = this.nameW;
    this.x0 = x0;
    const courtesy = this.courtesyWidth();
    const fix = sizes.reduce((s, b, k) => s + b.lead + b.tail + (k ? b.head : 0), 0);
    const music = x0 + this.preludeW - (this.score.bareClef(this.first, staves) ? SIG_PAD : 0);
    const room = systemWidth - music - courtesy - fix;
    const { bars, f: full } = fitLine(sizes, room);
    // With given line breaks every line is filled, as the engraver meant it.
    const f = this.isLast && !this.options.lineBreaks && full > LOOSEST ? SHORT_LINE : full;
    this.ledgerReach = ledgerReach(f);
    let x = music;
    this.bars = bars.map((size, k) => {
      const bi = this.first + k;
      const b = { bi, size, bar: model.bars[bi], x0: x };
      if (k) x += size.head;
      b.headX = b.x0;
      x += size.lead;
      const lift = liftAt(size, f);
      b.colX = size.cols.map((c, i) => {
        const at = x;
        x += gapWidth(size, i, f, lift);
        return at;
      });
      b.contentEnd = x;
      x += size.tail;
      b.x1 = x;
      return b;
    });
    this.x1 = x;
    this.endX = x + courtesy;
    this.shrink = Math.min(1, systemWidth / this.endX); // a line that does not fit is drawn smaller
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

  /**
   * Weights of the lines on a staff drawn at size `k`. Where the finest would
   * be too thin for the screen, all the thin ones are raised by the same factor.
   */
  penAt(k) {
    const { heavyBarline, ...thin } = { ...LINE_WIDTHS, ...this.model.song.lineWidths };
    const least = Math.min(LINE_MAX, HAIRLINE / (this.score.pixels * this.shrink * k * SP));
    const raise = Math.max(1, least / Math.min(...Object.values(thin)));
    const pen = { heavyBarline: heavyBarline * SP };
    for (const [name, w] of Object.entries(thin)) pen[name] = r1(w * raise * SP);
    pen.graceStem = Math.max(least * SP, pen.stem * GRACE);
    pen.graceLedger = Math.max(least * SP, pen.ledger * GRACE);
    return pen;
  }

  /** Work in one staff's own units: a cue-size staff is drawn full size, then scaled. */
  useStaff(s) {
    const k = s ? s.k : 1;
    if (!this.views) this.views = new Map();
    if (!this.views.has(1)) this.views.set(1, { x0: this.x0, x1: this.x1, endX: this.endX, preludeW: this.preludeW, bars: this.bars, pen: this.penAt(1) });
    if (!this.views.has(k)) {
      const v = this.views.get(1);
      this.views.set(k, {
        x0: v.x0 / k, x1: v.x1 / k, endX: v.endX / k, preludeW: v.preludeW / k, pen: this.penAt(k),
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

  /** The middle of a bar's music: what a whole-bar rest and the bar number stand on. */
  middleOf(b) { return (b.x0 + (b.bi === this.first ? 0 : b.size.head / this.k) + b.x1 - b.size.tail / this.k) / 2; }

  // ---- the system ------------------------------------------------------

  /** Gives the bars their places, which other lines need to know before this one is drawn. */
  prepare(systemWidth) {
    this.staves = this.model.staves.map((staff) => ({
      staff, k: staff.size, out: [], voices: new Map(), late: [], beams: new Set(), lateRests: [], floating: [], ledgers: [],
    }));
    this.hideSilent();
    this.layoutX(systemWidth);
    return this;
  }

  draw(systemWidth) {
    if (this.spanners) this.prepare(systemWidth); // not the first pass
    this.later = [];
    this.waves = [];
    this.crossBeams = [];
    this.entries = null; // of each staff and of all, once their notes are drawn
    this.spanners = this.score.spannersIn(this.start, this.end);
    this.staves.forEach((s) => {
      s.sky = new Skyline(0, (this.endX + 40) / s.k);
      s.sky.add(this.x0 / s.k, this.endX / s.k, 0, 80);
    });
    this.reserveHooks();
    this.largeTimes = this.largeTimeStaves();
    this.staves.forEach((s) => { this.useStaff(s); this.drawStaff(s); });
    this.entries = new Map();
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
    this.gatherDynamics();
    this.staves.forEach((s) => {
      this.useStaff(s);
      this.drawTuplets(s);
      this.drawOrnaments(s);
      this.drawStringNames(s);
      this.drawCells(s);
      // Between and under keyboard staves the octave line goes outside the dynamics, anywhere else it stays next to the notes.
      const keys = this.instrument(s);
      const outside = (above) => keys.length > 1 && !(above && s === keys[0]);
      if (!outside(true)) this.drawOttavas(s, true);
      this.drawLyrics(s);
      if (!outside(false)) this.drawOttavas(s, false);
      this.drawDynamics(s);
      for (const above of [true, false]) if (outside(above)) this.drawOttavas(s, above);
      this.drawTexts(s);
      this.drawPedals(s);
    });
    const top = this.shown()[0];
    this.useStaff(top);
    this.drawEndings(top);
    this.drawSystemMarks(top);
    this.drawBarNumbers();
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
    s.openings = [];
    // The number of lines may change along the way (improvised bars, say).
    const changes = [{ x: this.x0, lines: this.linesAt(staff, this.start) }];
    for (const b of this.bars) {
      const stop = b.size.linesStop.get(staff);
      if (!stop) continue; // eslint-disable-line no-continue
      changes.push({ x: b.colX[stop.col] + stop.x, lines: 1 });
      if (this.goesOn(staff, b)) changes.push({ x: b.x1, lines: this.linesAt(staff, b.bar.start + b.bar.beats) });
    }
    for (const c of staff.lineChanges || []) if (c.at > this.start + EPS && c.at < this.end - EPS) {
      const bar = this.bars.find((b) => Math.abs(b.bar.start - c.at) < EPS);
      // Lines that return for a note start well before it, clear of its accidental.
      const from = this.bars.find((b) => c.at < b.bar.start + b.bar.beats - EPS);
      const clef = staff.bars[from.bi].clefChanges.find((q) => q.back && q.dx !== undefined && Math.abs(from.bar.start + q.beat - c.at) < EPS);
      changes.push({ x: bar ? bar.x0 : Math.max(from.x0, this.xAt(c.at) + Math.min(c.forNotes ? -LINES_BACK : -6, clef ? clef.dx - SIG_GAP : 0)), lines: c.lines });
    }
    changes.sort((p, q) => p.x - q.x); // at one place the file's own change holds
    s.runs = changes.map((c, i) => ({ x0: c.x, x1: i + 1 < changes.length ? changes[i + 1].x : this.endX, lines: c.lines }));
    // Prelude: clef, key, time.
    const sb0 = staff.bars[this.first];
    const gap = SIG_GAP / this.k;
    let x = this.x0 + gap;
    const clef0 = this.score.lineClef(staff, this.first, this.last);
    if (clef0) this.drawClef(s, clef0, x, 1);
    x = this.x0 + this.clefW / this.k;
    this.drawKey(s, keySigns(sb0.keyShown), clef0 || sb0.clef, x + gap);
    if (this.keyW) x += this.keyW / this.k + gap;
    if (sb0.timeShown) this.drawTime(s, sb0.timeShown, x + gap);
    for (const b of this.bars) {
      const sb = staff.bars[b.bi];
      if (b.bi !== this.first) {
        let hx = b.headX + gap + (b.bar.repeatStart ? REPEAT_START / this.k : 0);
        if (sb.clefBack) this.drawClef(s, sb.clefBack, hx, 1);
        if (b.size.clefW) hx += b.size.clefW / this.k + gap;
        const key = sb.keyChange && this.drawKey(s, sb.keyChange.signs, sb.clef, hx);
        if (b.size.keyW) hx += b.size.keyW / this.k + gap;
        const time = sb.timeShown && this.drawTime(s, sb.timeShown, hx);
        s.openings.push([key, time].filter(Boolean));
      }
      // The clef for the next bar prints before this bar's closing barline.
      const next = staff.bars[b.bi + 1];
      if (next && next.clefBefore) this.drawClef(s, next.clefBefore, b.x1 - clefWidth(next.clefBefore) * 0.7 - 7 - b.size.barlineW, 0.7);
      for (const c of sb.clefChanges) if (c.owner !== undefined) this.drawClef(s, c.clef, this.xAt(b.bar.start + c.owner / 4096) + c.dx, c.scale);
      this.drawBarContent(s, sb, b);
    }
    // After every bar: a beam may cross a barline.
    for (const beam of s.beams) this.drawBeam(s, beam);
    // These rests give way to stems and beams, so they come last.
    for (const args of s.lateRests) this.drawRest(s, ...args);
    for (const args of s.floating) this.drawFloating(s, ...args);
    // Courtesy key and time for a change that opens the next line.
    const next = this.model.bars[this.last + 1];
    if (next) {
      let cx = this.x1 + gap;
      const size = this.score.sizes[this.last + 1];
      const sb = staff.bars[this.last + 1];
      if (sb.keyChange) this.drawKey(s, sb.keyChange.signs, sb.clef, cx);
      if (size.keyW) cx += size.keyW / this.k + gap;
      if (sb.timeShown && this.linesAt(staff, this.end - 2 * EPS) > 0) this.drawTime(s, sb.timeShown, cx);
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
    if (d) s.out.unshift(`<path class="staff-lines" d="${d}" stroke="currentColor" stroke-width="${this.pen.staff}" fill="none"/>`);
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

  /** Returns the box round all its signs, if it has any. */
  drawKey(s, signs, clef, x) {
    const { base } = clefParts(clef);
    if (base === 'percussion') return null;
    const boxes = [];
    for (const { type, of, index, x: dx } of keyRow(signs).row) {
      let pos = (of === 'sharp' ? SHARP_POS : FLAT_POS)[index] + KEY_SHIFT[base];
      // Tenor sharps climb from the lower F so the signature stays on the staff.
      if (base === 'tenor' && of === 'sharp') pos = [-2, 2, -1, 3, 0, 4, 1][index];
      if (pos > 5) pos -= 7;
      if (pos < -4) pos += 7;
      const y = yOf(pos);
      s.out.push(this.glyph(type, x + dx, y, 1, ' class="key-accidental"'));
      const b = box(type);
      s.sky.add(x + dx, x + dx + b.x1, y + b.y0, y + b.y1);
      boxes.push({ x0: x + dx, x1: x + dx + b.x1, y0: y + b.y0, y1: y + b.y1 });
    }
    return boxes.length ? {
      x0: x, x1: boxes[boxes.length - 1].x1, y0: Math.min(...boxes.map((b) => b.y0)), y1: Math.max(...boxes.map((b) => b.y1)),
    } : null;
  }

  /** Returns its box, but not that of a large signature. */
  drawTime(s, meter, x) {
    if (meter.timeScale) {
      // Centred on the staff that carries it; its size does not follow the staff's.
      if (!this.largeTimes.includes(s)) return null;
      const k = meter.timeScale / this.k;
      const pen = { out: [] };
      this.drawTime(pen, { ...meter, timeScale: 0 }, 0);
      s.out.push(`<g class="time-large" transform="translate(${r1(x)} ${r1(40 - 40 * k)}) scale(${r1(k)})">${pen.out.join('')}</g>`);
      s.sky.add(x, x + timeWidth(meter) / this.k, 40 - 40 * k, 40 + 40 * k);
      return null;
    }
    const w = timeWidth(meter);
    const space = { x0: x, x1: x + w, y0: 0, y1: 80 };
    if (s.times) s.times.push(space);
    if (meter.timeSymbol) {
      const name = meter.timeSymbol === 'cut' ? 'timeSigCutCommon' : 'timeSigCommon';
      s.out.push(this.glyph(name, x, 40));
      const { y0, y1 } = box(name);
      return { ...space, y0: 40 + y0, y1: 40 + y1 };
    }
    const row = (digits, y) => {
      const wd = digits.map((d) => width(`time-${d === '+' ? 'plus' : d}`) + 2);
      let cx = x + (w - wd.reduce((a, b) => a + b, 0)) / 2;
      digits.forEach((d, i) => {
        const name = `time-${d === '+' ? 'plus' : d}`;
        s.out.push(this.glyph(name, cx - box(name).x0, y, 1, ' class="time-digit"'));
        cx += wd[i];
      });
    };
    row(timeText(meter), 20);
    row(String(meter.time[1]).split(''), 60);
    return space;
  }

  linesAt(staff, at) { return linesOf(staff, at); }

  /** Whether the staff goes on after a bar with the lines of the next one: at the end of a line only where these had stopped and a new key needs them. */
  goesOn(staff, b) {
    const next = staff.bars[b.bi + 1];
    return b.bi < this.last || Boolean(next && next.keyChange && b.size.linesStop.has(staff));
  }

  voiceOut(s, voice) {
    if (!s.voices.has(voice.id)) s.voices.set(voice.id, []);
    return s.voices.get(voice.id);
  }

  drawBarContent(s, sb, b) {
    if (b.bar.rests) { this.drawMultiRest(s, b); return; }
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
      const inset = e.heads.some((h) => h.round) ? 0 : e.heads.some((h) => h.shape === 'half') ? 1.2 : 0.6;
      e.stemX = e.stemDown ? x + this.pen.stem / 2 : x + e.headW - this.pen.stem / 2 - inset;
      if (!e.beam) this.drawStem(s, parts, e);
      this.drawGraces(s, parts, e, b);
      for (const roll of e.rolls || []) this.drawArpeggio(s, parts, roll);
      out.push(`<g class="note" data-beat="${r1(e.at)}" data-dur="${r1(e.dur)}">${parts.join('')}</g>`);
      if (e.beam) s.beams.add(e.beam);
    }
  }

  /** Several bars of rest in one: a thick bar on the middle line, their number above. */
  drawMultiRest(s, b) {
    if (!this.linesAt(s.staff, b.bar.start)) return;
    const from = b.colX[0] + (MULTI_REST - b.size.lead) / this.k;
    const to = b.contentEnd - MULTI_REST / this.k;
    const end = (x) => rect(x - this.pen.staff / 2, 20, this.pen.staff, 40);
    const digits = String(b.bar.rests).split('');
    const w = digits.reduce((a, d) => a + width(`time-${d}`) + 2, -2);
    const start = (from + to - w) / 2;
    let x = start;
    const number = digits.map((d) => {
      const glyph = this.glyph(`time-${d}`, x - box(`time-${d}`).x0, -26);
      x += width(`time-${d}`) + 2;
      return glyph;
    });
    s.out.push(`<g class="multi-rest">${rect(from, 35, to - from, 10)}${end(from)}${end(to)}${number.join('')}</g>`);
    s.sky.add(from, to, 20, 60);
    s.sky.add(start - 0.6 * SP, start + w + 0.6 * SP, -48, -6);
  }

  drawRest(s, out, sb, e, b, late = false) {
    if (e.fullMeasure) {
      if (sb.polyphonic && e.rank > 0) return;
      const mid = this.middleOf(b);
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
    if ((g === 'rest-whole' || g === 'rest-half') && (y < 0 || y > 80)) out.push(line(x - 6, y, x + width(g) + 6, y, this.pen.ledger));
    const bx = box(g);
    s.sky.add(x, x + bx.x1, y + bx.y0, y + bx.y1);
    for (let i = 0; i < e.dots; i += 1) out.push(this.glyph('dot', x + bx.x1 + 7 + i * DOT_PITCH, y + (g === 'rest-whole' ? 10 : -10)));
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
          piece.push(this.accidental(h.accidental, x));
          const b = signBox(h.accidental);
          (target ? this.staves[target.index] : s).sky.add(x + b.x0, x + b.x1, b.y0, b.y1, { accidentalOf: e });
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
      if (target) this.onStaff(target.index, piece.join(''), hx - 4, hx + h.w + 4, h.y - h.r, h.y + h.r);
      else { parts.push(...piece); s.sky.add(hx, hx + h.w, h.y - h.r, h.y + h.r, { noteOf: e }); }
    }
    for (const [key, [a, b]] of ledger) {
      const [si, p] = key.split('|');
      const over = this.ledgerReach * sc;
      if (si === '-') s.ledgers.push({ x0: a - over, x1: b + over, y: yOf(Number(p)) });
      const mark = line(a - over, yOf(Number(p)), b + over, yOf(Number(p)), this.pen.ledger);
      if (si === '-') parts.push(mark); else this.onStaff(Number(si), mark, a, b, yOf(Number(p)), yOf(Number(p)));
    }
    if (e.dots) {
      e.dotsAt.forEach(({ staff, y }) => {
        for (let i = 0; i < e.dots; i += 1) {
          const dot = this.glyph('dot', x + e.dotX + i * DOT_PITCH * sc, y, sc, ' class="augmentation-dot"');
          if (staff !== e.staff) this.onStaff(staff.index, dot, x, x, y, y); else parts.push(dot);
        }
      });
    }
    const own = e.heads.filter((h) => h.note.staff === e.staff);
    const near = own.length ? own : e.heads;
    e.top = Math.min(...near.map((h) => h.y - h.r));
    e.bottom = Math.max(...near.map((h) => h.y + h.r));
  }

  /** An accidental and its parentheses; `x` is the left edge of its column. */
  accidental(a, x) {
    const sign = this.glyph(a.glyph, x + a.dx, a.y, a.scale, ' class="accidental"');
    if (!a.parens) return sign;
    const { x0, x1 } = signBox(a);
    return sign + this.glyph('accidentalParensLeft', x + x0, a.y, a.scale) + this.glyph('accidentalParensRight', x + x1 - width('accidentalParensRight') * a.scale, a.y, a.scale);
  }

  /** Parentheses round a head; `x` is the left edge of its column. */
  headParens(p, x) {
    const y = (p.y0 + p.y1) / 2;
    return this.glyph('noteheadParensLeft', x + p.x0, y, p.scale, ' class="head-parenthesis"') + this.glyph('noteheadParensRight', x + p.x1 - p.w, y, p.scale, ' class="head-parenthesis"');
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

  /** Where a stem would end on its own, in the coordinates of its heads. */
  stemEnd(e, ys = e.heads.map((h) => h.y)) {
    const dir = e.stemDown ? 1 : -1;
    const head = Math.max(...ys.map((y) => (dir * (y - 40)) / SP));
    const sign = tremoloSign(e);
    const least = sign ? head + tremoloStem(e, sign, flagDepth(e, sign)) / SP : 0;
    return 40 + dir * SP * Math.max(least, stemReach(head, { flags: e.value.flags, scale: e.scale }));
  }

  drawStem(s, parts, e) {
    if (!e.heads.length) return;
    if (!e.value.stem || e.el.stem === 'none') { this.drawTremoloAlone(s, parts, e); return; }
    const [upper, lower] = this.stavesOf([e]);
    if (upper !== lower) { this.crossBeams.push({ split: true, notes: [e], upper, lower }); return; }
    const { svg, y0 } = this.stemInk(e);
    const [top, bottom] = [Math.min(y0, e.stemTip), Math.max(y0, e.stemTip)];
    if (e.crossStaff) {
      this.onStaff(e.notes[0].staff.index, svg, e.stemX - 1, e.stemX + (e.value.flags ? 22 : 1), top, bottom);
      if (e.tremoloInk) this.staves[e.notes[0].staff.index].sky.add(...e.tremoloInk);
      return;
    }
    parts.push(svg);
    if (e.tremoloInk) s.sky.add(...e.tremoloInk);
    s.sky.add(e.stemX - 1, e.stemX + (e.value.flags ? 20 : 1), top, bottom, { noteOf: e });
  }

  /** The highest and the lowest staff these notes are printed on. */
  stavesOf(notes) {
    const on = notes.flatMap((e) => e.heads.map((h) => h.note.staff.index));
    return [Math.min(...on), Math.max(...on)];
  }

  /** The stem of a note alone, with its flag and tremolo, for heads at `ys`. */
  stemInk(e, ys = e.heads.map((h) => h.y)) {
    const y0 = e.stemDown ? Math.min(...ys) + 2 : Math.max(...ys) - 2;
    const tip = this.stemEnd(e, ys);
    const sign = tremoloSign(e);
    e.stemTip = tip;
    const svg = [line(e.stemX, y0, e.stemX, tip, this.pen.stem, ' class="note-stem"')];
    if (e.value.flags) svg.push(this.glyph(`flag${FLAG_NAMES[Math.min(8, e.value.flags) - 1]}${e.stemDown ? 'Down' : 'Up'}`, e.stemX - this.pen.stem / 2, tip, e.scale, ' class="flag"'));
    if (sign) svg.push(this.drawTremolo(e, sign, e.stemX, tip + (e.stemDown ? -1 : 1) * tremoloBack(e, sign, flagDepth(e, sign))));
    return { svg: svg.join(''), y0 };
  }

  /** Tremolo strokes, or the z of a buzz roll, with their middle at x, y, and the room they take. */
  drawTremolo(e, { glyph, scale, wide, half, buzz }, x, y) {
    const b = box(glyph);
    e.tremoloInk = [x - wide, x + wide, y - half, y + half];
    return this.glyph(glyph, x - ((b.x0 + b.x1) / 2) * scale, y - ((b.y0 + b.y1) / 2) * scale, scale, ` class="${buzz ? 'buzz-roll' : 'tremolo'}"`);
  }

  /** The same without a stem: where it would stand on one, centred on the head. */
  drawTremoloAlone(s, parts, e) {
    const sign = tremoloSign(e);
    if (!sign) return;
    const dir = e.stemDown ? 1 : -1;
    const index = this.stavesOf([e])[e.stemDown ? 1 : 0];
    const outer = e.heads.filter((h) => h.note.staff.index === index).reduce((a, h) => (dir * (h.y - a.y) > 0 ? h : a));
    const svg = this.drawTremolo(e, sign, e.x + outer.dx + outer.w / 2, outer.y + dir * tremoloAlone(e, sign));
    if (index === s.staff.index) { parts.push(svg); s.sky.add(...e.tremoloInk); } else this.onStaff(index, svg, ...e.tremoloInk);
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
      const half = this.pen.graceStem / 2;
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
          if (h.accidental) parts.push(this.accidental(h.accidental, gx));
          parts.push(this.glyph(h.glyph, gx + h.dx, h.y, GRACE, ' class="note-head grace"'));
          if (h.parens) { parts.push(this.headParens(h.parens, gx)); s.sky.add(gx + h.parens.x0, gx + h.parens.x1, h.parens.y0, h.parens.y1); }
          for (let p = 6; p <= h.note.pos; p += 2) this.ledger(led, null, p, gx + h.dx, h.w);
          for (let p = -6; p >= h.note.pos; p -= 2) this.ledger(led, null, p, gx + h.dx, h.w);
          s.sky.add(gx + h.dx, gx + h.dx + h.w, h.y - 7, h.y + 7);
        }
        for (const [k, [l, r]] of led) parts.push(line(l - 4, yOf(Number(k.split('|')[1])), r + 4, yOf(Number(k.split('|')[1])), this.pen.graceLedger));
        g.top = Math.min(...g.heads.map((h) => h.y)) - 7;
        g.bottom = Math.max(...g.heads.map((h) => h.y)) + 7;
        if (!g.value.stem) return;
        const sx = dir > 0 ? gx + half : gx + HEAD_W * GRACE - half - 0.35;
        const tip = beamed ? a + (z - a) * along(i) : tips[i];
        g.stemX = sx;
        g.tip = tip;
        if (g.src.stem === 'none') return;
        parts.push(line(sx, dir > 0 ? Math.min(...g.heads.map((h) => h.y)) : Math.max(...g.heads.map((h) => h.y)), sx, tip, this.pen.graceStem));
        const slashed = !beamed && g.value.flags > 0 && g.type === 'acciaccatura';
        s.sky.add(sx - 1, sx + (slashed ? SLASH.right : !beamed && g.value.flags ? 15 : 1), Math.min(tip, g.top), Math.max(tip, g.bottom));
        if (!beamed && g.value.flags) {
          parts.push(this.glyph(`flag${['', '8th', '16th', '32nd'][Math.min(3, g.value.flags)]}${dir > 0 ? 'Down' : 'Up'}`, sx - half, tip, GRACE));
          if (slashed) parts.push(this.graceSlash(sx, tip - dir * (SLASH.flag + SLASH.rise), tip - dir * SLASH.flag));
        }
      });
      if (beamed) {
        const xs = list.map((g) => g.stemX);
        const yAt = (x) => a + ((z - a) * (x - xs[0])) / (xs[xs.length - 1] - xs[0]);
        parts.push(this.beamStrokes(list, xs, yAt, dir, { small: GRACE_BEAM, stem: this.pen.graceStem }));
        if (list[0].type === 'acciaccatura') {
          const from = a - dir * (SLASH.rise - SLASH.past + (list[0].value.flags - 1) * (BEAM + BEAM_GAP) * GRACE_BEAM);
          const to = (dir > 0 ? Math.max : Math.min)(a, yAt(xs[0] + SLASH.right)) + dir * SLASH.past;
          parts.push(this.graceSlash(xs[0], from, to));
          s.sky.add(xs[0] - 1, xs[0] + SLASH.right, Math.min(from, to), Math.max(from, to));
        }
      }
      if (s !== home) s.late.push(parts.join(''));
    }
  }

  /**
   * The slash through a grace's stem and its flag or beam. Going right it leaves the
   * heads: it rises on a stem up and falls on a stem down.
   */
  graceSlash(stemX, from, to) {
    return line(stemX - SLASH.left, from, stemX + SLASH.right, to, SLASH.thick, ' class="grace-slash"');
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
    const ends = this.brokenEnds(beam);
    if (notes.length < 2 && !(notes.length && (ends.before || ends.after))) { notes.forEach((e) => { const p = []; this.drawStem(s, p, e); this.voiceOut(s, e.voice).push(...p); }); return; }
    if (beam.cross) {
      const [upper, lower] = this.stavesOf(notes);
      if (upper !== lower) {
        if (beam.floats && beam.split) { s.floating.push([beam, notes, ends]); return; }
        const c = { beam, ends, split: beam.split, notes, upper, lower };
        this.crossBeams.push(c);
        if (c.split) return;
        c.hang = notes.filter((e) => e.notes[0].staff.index === upper);
        c.hang.forEach((e) => this.staves[upper].sky.add(e.stemX - 2, e.stemX + 2, e.top, e.bottom + 1.6 * SP, { hangsFrom: c }));
        this.later.push(() => this.drawCrossBeam(c));
        return;
      }
    }
    if (beam.floats) { s.floating.push([beam, notes, ends]); return; }
    const home = notes[0].notes[0].staff;
    const t = this.staves[home.index];
    const dir = notes[0].stemDown ? 1 : -1; // not the beam's: one between staves may have only one staff's notes in this line
    // A rest with another voice beyond it has nowhere to go: the beam clears it.
    const rests = home === s.staff ? beam.entries.filter((e) => e.rest && !e.hidden && !e.alone && e.restPos === undefined && e.top !== undefined && e.bar >= this.first && e.bar <= this.last) : [];
    const out = this.beamInk(notes, dir, (e, y) => y, ends, rests);
    if (home === s.staff) beam.strokes = out.strokes;
    const target = home === s.staff ? this.voiceOut(s, beam.voice) : t.late;
    target.push(out.svg);
    // A note may hang on the beam without a stem: then there is no ink between the two.
    notes.filter((e) => e.el.stem !== 'none').forEach((e) => t.sky.add(e.stemX - 2, e.stemX + 2, Math.min(e.stemTip, e.top), Math.max(e.stemTip, e.bottom), { noteOf: e }));
    notes.forEach((e) => { if (e.tremoloInk) t.sky.add(...e.tremoloInk); });
    this.beamSky(t, out);
  }

  /**
   * The strokes between two chords in tremolo without stems: where the beam of
   * stems without length would be, level with the outermost head on their
   * side, or as near to that as other ink allows.
   */
  drawFloating(s, beam, notes, ends) {
    const dir = notes[0].stemDown ? 1 : -1;
    const index = this.stavesOf(notes)[dir > 0 ? 1 : 0];
    const t = this.staves[index];
    const small = notes.every((e) => e.cue) ? 0.75 : 1;
    const outer = notes.map((e) => e.heads.filter((h) => h.note.staff.index === index).map((h) => dir * h.y)).filter((ys) => ys.length).map((ys) => Math.max(...ys));
    const runs = this.beamRuns(notes, notes.map((e) => e.stemX), { small, ends });
    const { xa, xb } = runs[0];
    const rise = dir * Math.sign(outer[outer.length - 1] - outer[0]) * floatRise(xb - xa);
    const tall = beamDepth(runs.length, small) + Math.abs(rise);
    const clear = 0.5 * SP * small;
    const beside = t.sky.boxes.filter((k) => k.x1 > xa && k.x0 < xb);
    const wanted = dir * Math.max(...outer) + (dir * (0.5 * SP * small + Math.abs(rise)) - dir * tall) / 2;
    const free = (y) => !beside.some((k) => k.y1 > y - tall / 2 - clear && k.y0 < y + tall / 2 + clear);
    let middle = wanted;
    for (let k = 1; k < 40 && !free(middle); k += 1) middle = wanted + (k % 2 ? dir : -dir) * Math.ceil(k / 2) * (SP / 2);
    const yAt = (x) => middle + (dir * beamDepth(runs.length, small)) / 2 + rise * ((x - xa) / (xb - xa) - 0.5);
    const svg = this.beamStrokes(notes, notes.map((e) => e.stemX), yAt, dir, { small, ends });
    (t === s ? this.voiceOut(s, beam.voice) : t.late).push(svg);
    t.sky.add(xa, xb, middle - tall / 2, middle + tall / 2, { floatsFrom: beam.entries[0].at });
  }

  /**
   * Where a beam goes on in the line before or after this one: the note it goes
   * on to, and how far its strokes reach toward that line.
   */
  brokenEnds(beam) {
    const shown = beam.entries.filter((e) => !e.hidden);
    const here = shown.filter((e) => e.bar >= this.first && e.bar <= this.last);
    const before = shown.filter((e) => !e.rest && e.bar < this.first).pop();
    const after = shown.find((e) => !e.rest && e.bar > this.last);
    const last = here[here.length - 1];
    const right = () => this.entryX(last) + (last.rest ? width(restGlyph(last.value)) : HEAD_W * last.scale);
    return {
      before: before && { e: before, x: this.entryX(here[0]) - BREAK_BEFORE },
      after: after && { e: after, x: Math.min(right() + BREAK_AFTER, this.bars[this.bars.length - 1].contentEnd - BREAK_CLEAR) },
    };
  }

  /** The main beam as an edge of its staff's ink. */
  beamSky(t, { along, yAt }) {
    for (let i = 1; i < along.length; i += 1) {
      const ys = [yAt(along[i - 1]), yAt(along[i])];
      t.sky.add(along[i - 1], along[i], Math.min(...ys), Math.max(...ys));
    }
  }

  /** The stems of a beam, and where it leaves the line. */
  beamAlong(xs, { before, after }) {
    return [...(before ? [before.x] : []), ...xs, ...(after ? [after.x] : [])];
  }

  /** The beam's slope and height, then its stems and strokes. */
  beamInk(notes, dir, toY, ends, rests = []) {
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
    const maxFlags = Math.max(...notes.map(strokeCount));
    const small = notes.every((e) => e.cue) ? 0.75 : 1;
    const heads = near.map((y) => (dir * (y - 40)) / SP);
    const signs = notes.map(tremoloSign);
    const least = notes.map((e, i) => (signs[i] ? heads[i] + tremoloStem(e, signs[i], beamDepth(e.value.flags, small)) / SP : -Infinity));
    const [start, end] = beamLine(heads, xs, {
      down: dir > 0, levels: maxFlags, scale: small, least,
    }).map((v) => 40 + dir * v * SP);
    const rise = end - start;
    const at = (x) => rise * ((x - xs[0]) / span);
    const stack = (maxFlags - 1) * (BEAM + BEAM_GAP) * small;
    let y0 = start;
    for (const e of rests) {
      const gap = REST_CLEAR + stack + BEAM * small - dir * at(e.x);
      y0 = dir > 0 ? Math.max(y0, e.bottom + gap) : Math.min(y0, e.top - gap);
    }
    const yAt = (x) => y0 + at(x);
    const svg = [];
    notes.forEach((e, i) => {
      const tip = yAt(xs[i]);
      if (e.el.stem !== 'none') svg.push(line(xs[i], far[i] + (dir > 0 ? 2 : -2), xs[i], tip, this.pen.stem, ' class="note-stem"'));
      e.stemTip = tip;
      if (signs[i]) svg.push(this.drawTremolo(e, signs[i], xs[i], tip - dir * tremoloBack(e, signs[i], beamDepth(e.value.flags, small))));
    });
    const strokes = [];
    svg.push(this.beamStrokes(notes, xs, yAt, dir, { small, ends }, strokes));
    return { svg: `<g class="beam-group">${svg.join('')}</g>`, strokes, yAt, along: this.beamAlong(xs, ends) };
  }

  beamStrokes(notes, xs, yAt, dir, look, strokes = []) {
    const { small } = look;
    const th = BEAM * small;
    return this.beamRuns(notes, xs, look).map(({ xa, xb, level, tremolo }) => {
      const o = -dir * level * (BEAM + BEAM_GAP) * small;
      strokes.push({ dir, xa, xb, edge: (x) => yAt(x) + o - dir * th }); // the side toward the notes
      return this.beamStroke(xa, xb, (x) => yAt(x) + o, -dir * th, tremolo);
    }).join('');
  }

  beamStroke(xa, xb, edge, thick, tremolo) {
    return `<path class="${tremolo ? 'tremolo' : 'beam'}" d="M${r1(xa)} ${r1(edge(xa))}L${r1(xb)} ${r1(edge(xb))}v${r1(thick)}L${r1(xa)} ${r1(edge(xa) + thick)}Z"/>`;
  }

  /** What the strokes of a beam join: notes `from` to `to`, the main beam (level 0) first. */
  beamRuns(notes, stems, { small = 1, stem = this.pen.stem, ends = {} } = {}) {
    const { before, after } = ends;
    const list = [...(before ? [before.e] : []), ...notes, ...(after ? [after.e] : [])];
    const xs = this.beamAlong(stems, ends);
    const n = list.length;
    const [first, last] = [before ? 1 : 0, after ? n - 2 : n - 1]; // those in this line
    const runs = [];
    const levels = Math.max(...list.map((e) => e.value.flags));
    for (let level = 0; level < levels; level += 1) {
      let i = 0;
      while (i < n) {
        if (list[i].value.flags <= level) { i += 1; continue; } // eslint-disable-line no-continue
        let j = i;
        while (j + 1 < n && list[j + 1].value.flags > level && !(level >= 1 && this.beamSplits(list[j], list[j + 1], level))) j += 1;
        let [xa, xb] = [xs[i] - (i < first ? 0 : stem / 2), xs[j] + (j > last ? 0 : stem / 2)];
        if (j === i) {
          const back = i === n - 1 || (i > 0 && this.hooksBack(list[i - 1], list[i]));
          const room = back ? xs[i] - xs[i - 1] : xs[i + 1] - xs[i];
          const len = Math.min(23 * small, room * 0.5); // the stem included, whatever its weight
          if (back) xa = xb - len; else xb = xa + len;
        }
        const [from, to] = [Math.max(i, first) - first, Math.min(j, last) - first];
        if (from <= to) runs.push({ from, to, xa, xb, level });
        i = j + 1;
      }
    }
    for (let i = 1; i < n; i += 1) {
      const { pair, value } = list[i];
      if (!pair || pair.from !== list[i - 1]) continue; // eslint-disable-line no-continue
      const [xa, xb] = this.pairSpan(pair, i > first ? null : xs[i - 1], i <= last ? null : xs[i], stem);
      for (let k = 0; k < pair.strokes; k += 1) runs.push({ from: Math.max(i - 1, first) - first, to: Math.min(i, last) - first, xa, xb, level: value.flags + k, tremolo: true });
    }
    return runs;
  }

  /**
   * Where the strokes between two notes in tremolo begin and end: at the stems
   * of half notes, else clear of both notes. `start` and `end` are given where
   * the line breaks between them.
   */
  pairSpan({ from, to, joined, floats }, start, end, stem) {
    if (joined) return [start ?? from.stemX - stem / 2, end ?? to.stemX + stem / 2];
    const edge = (e, side) => (floats ? e.x - e.dx + e.room[side] : e.stemX);
    if (start !== null) { const x = edge(to, 0) - pairClear(0); return [Math.min(start, x - SP), x]; }
    if (end !== null) { const x = edge(from, 1) + pairClear(0); return [x, Math.max(end, x + SP)]; }
    const [a, b] = [edge(from, 1), edge(to, 0)];
    const clear = pairClear(b - a);
    return [a + clear, b - clear];
  }

  /** The side of a lone short note's stub: as the song says, else toward the note it shares a beat with. */
  hooksBack(prev, e) {
    const { beamHook } = marksOf(e);
    if (beamHook) return beamHook === 'backward';
    return prev.dots > 0 || (e.at - prev.at > e.dur + EPS && Math.floor(prev.beat + EPS) === Math.floor(e.beat + EPS));
  }

  beamSplits(a, b, level) {
    // Only the main beam runs on over a rest.
    if (b.at > a.at + a.dur + EPS) return true;
    const { beamBreak } = marksOf(b);
    return beamBreak !== undefined && beamBreak <= level + 1 && a.dur !== 0;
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
    c.apart = Math.max(this.floorBetween(up, low), c.split ? 0 : this.crossApart(c, up, low), this.apart.get(key) || 0);
    this.apart.set(key, c.apart);
    c.ink = [];
    if (c.split) { this.drawSplit(c); return; }
    const { yAt, stems } = this.crossBeamShape(c, 0, c.apart);
    const { along } = c;
    const pitch = BEAM + BEAM_GAP;
    const wide = (e) => (tremoloSign(e) || { wide: 2 }).wide;
    stems.forEach(([x, y0, y1], i) => c.ink.push({ x0: x - wide(c.notes[i]), x1: x + wide(c.notes[i]), y0: Math.min(y0, y1), y1: Math.max(y0, y1), stands: !c.hang.includes(c.notes[i]) }));
    for (let i = 1; i < along.length; i += 1) c.ink.push({ x0: along[i - 1], x1: along[i], y0: Math.min(yAt(along[i - 1]), yAt(along[i])) - BEAM - c.over * pitch, y1: Math.max(yAt(along[i - 1]), yAt(along[i])) + c.under * pitch });
  }

  /** Slope and height of a beam between two staves, and the distance the staves need for it. */
  crossApart(c, up, low) {
    const { notes, hang } = c;
    const nearest = (e) => (hang.includes(e) ? Math.max : Math.min)(...e.heads.map((h) => h.y));
    c.slope = -SP * crossBeamRise(notes.map((e) => ({ y: nearest(e) / SP, hangs: hang.includes(e) })), c.beam.stemDown);
    c.along = this.beamAlong(notes.map((e) => e.stemX), c.ends);
    this.crossStrokes(c);
    c.tall = BEAM + (c.over + c.under) * (BEAM + BEAM_GAP) + Math.abs(c.slope);
    const beside = (s) => s.sky.boxes.filter((k) => k.hangsFrom !== c && k.x1 > c.along[0] && k.x0 < c.along[c.along.length - 1]);
    const stand = notes.filter((e) => !hang.includes(e));
    const heads = (list) => list.flatMap((e) => e.heads.map((h) => h.y));
    const room = (e, further) => { // for a tremolo between head and beam
      const sign = tremoloSign(e);
      return sign ? tremoloStem(e, sign, beamDepth(1 + further)) - beamDepth(1 + further) : 0;
    };
    c.above = { ink: Math.max(80 + CROSS_AWAY, ...beside(up).map((k) => k.y1 + CROSS_INK), ...hang.map((e) => nearest(e) + room(e, c.over))), head: Math.max(...heads(hang)) };
    c.below = { ink: Math.min(-CROSS_AWAY, ...beside(low).map((k) => k.y0 - CROSS_INK), ...stand.map((e) => nearest(e) - room(e, c.under))), head: Math.min(...heads(stand)) };
    const [, stem] = CROSS_STEMS;
    const held = this.crossRoom.get(c.beam); // a dynamic under the beam
    return Math.max(
      80 * up.k + CROSS_GAP,
      this.crossTop(c, stem) + c.tall - this.crossBottom(c, stem),
      held ? this.crossTop(c, held.stem) + c.tall - held.room : 0,
    );
  }

  /**
   * On which side of the main beam the others lie, and how many there are. One
   * whose notes all come from one staff lies on that side; one that joins both
   * staves where it would for its own hand: under a beam with stems up.
   */
  crossStrokes(c) {
    c.strokes = [];
    for (const { from, to, xa, xb, level, tremolo } of this.beamRuns(c.notes, c.notes.map((e) => e.stemX), { ends: c.ends })) {
      const hanging = c.notes.slice(from, to + 1).filter((e) => c.hang.includes(e)).length;
      const over = hanging && hanging <= to - from ? c.beam.stemDown : hanging > 0;
      const side = level && (over ? -1 : 1);
      const before = c.strokes.filter((k) => k.side === side && k.from <= to && k.to >= from).map((k) => k.row * side);
      c.strokes.push({ from, to, xa, xb, tremolo, side, row: level && side * (1 + Math.max(0, ...before)) });
    }
    const rows = c.strokes.map((k) => k.row);
    c.over = -Math.min(...rows);
    c.under = Math.max(...rows);
  }

  /** The highest place for the beam's upper edge, in the units of the upper staff, with stems of at least `stem`. */
  crossTop({ above }, stem) { return Math.max(above.ink, above.head + stem); }

  /** The lowest place for its lower edge, in those of the lower staff. */
  crossBottom({ below }, stem) { return Math.min(below.ink, below.head - stem); }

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

  /** The main beam's lower edge and the stems of a beam between staves whose top lines lie at `top` and `bottom`. */
  crossBeamShape(c, top, bottom) {
    const { notes, hang, slope, tall } = c;
    const yOfHead = (h) => (h.note.staff.index === c.upper ? top : h.note.staff.index === c.lower ? bottom : this.staves[h.note.staff.index].y) + h.y;
    const xs = notes.map((e) => e.stemX);
    // Midway between the staves, unless that leaves too little room on one side.
    let low = (top + 80 + bottom + tall) / 2;
    for (const stem of CROSS_STEMS) {
      const [from, to] = [top + this.crossTop(c, stem) + tall, bottom + this.crossBottom(c, stem)];
      low = from > to ? (from + to) / 2 : Math.max(from, Math.min(to, low));
    }
    if (this.crossRoom.has(c.beam)) low = Math.min(low, bottom + this.crossRoom.get(c.beam).room);
    const mid = low - Math.abs(slope) / 2 - c.under * (BEAM + BEAM_GAP);
    const yAt = (x) => mid + slope * ((x - xs[0]) / (xs[xs.length - 1] - xs[0] || 1) - 0.5);
    const stems = notes.map((e, i) => {
      const abs = e.heads.map(yOfHead);
      return [xs[i], hang.includes(e) ? Math.min(...abs) : Math.max(...abs), yAt(xs[i]) - (hang.includes(e) ? 0 : BEAM)];
    });
    return { xs, yAt, stems };
  }

  /** A beam whose notes sit on two staves, drawn once the staves are placed. */
  drawCrossBeam(c) {
    const { xs, yAt, stems } = this.crossBeamShape(c, this.staves[c.upper].y, this.staves[c.lower].y);
    stems.forEach(([x, y0, y1], i) => {
      const e = c.notes[i];
      if (!c.beam.floats && e.el.stem !== 'none') this.overlay.push(line(x, y0, x, y1, this.pen.stem));
      // For the marks there, the tip is the far side of all strokes that pass the stem.
      const rows = c.strokes.filter((k) => k.from <= i && k.to >= i).map((k) => k.row);
      const hangs = c.hang.includes(e);
      const beyond = hangs ? Math.max(...rows) : Math.min(...rows);
      const sign = tremoloSign(e);
      if (sign) this.overlay.push(this.drawTremolo(e, sign, x, y1 + (hangs ? -1 : 1) * tremoloBack(e, sign, beamDepth(1 + Math.max(0, ...rows.map((n) => (hangs ? -n : n)))))));
      e.stemTip = y1 + beyond * (BEAM + BEAM_GAP) - this.staves[e.notes[0].staff.index].y;
    });
    for (const { xa, xb, row, tremolo } of c.strokes) this.overlay.push(this.beamStroke(xa, xb, (x) => yAt(x) + row * (BEAM + BEAM_GAP), -BEAM, tremolo));
  }

  /**
   * A chord on both staves has one stem through all its heads, and the stem or
   * its beam ends outside them, like that of a chord on the staff there.
   */
  drawSplit(c) {
    const down = c.notes[0].stemDown;
    const index = down ? c.lower : c.upper;
    const t = this.staves[index];
    const shift = (staff) => (staff.index === index ? 0 : down ? -c.apart : c.apart);
    const heads = (e) => e.heads.map((h) => h.y + shift(h.note.staff));
    const out = c.beam ? this.beamInk(c.notes, down ? 1 : -1, (e, y, h) => y + shift(h.note.staff), c.ends) : this.stemInk(c.notes[0], heads(c.notes[0]));
    t.late.push(out.svg);
    if (c.beam) this.beamSky(t, out);
    c.notes.forEach((e) => {
      const [y0, y1] = [Math.min(e.stemTip, ...heads(e)), Math.max(e.stemTip, ...heads(e))];
      // Between the staves the stem is no edge of either: there it is an obstacle of its own.
      t.sky.add(e.stemX - 2, e.stemX + (e.value.flags && !c.beam ? 22 : 2), down ? Math.max(0, y0) : y0, down ? y1 : Math.min(80, y1));
      if (e.tremoloInk) t.sky.add(...e.tremoloInk);
      const toUpper = down ? c.apart : 0;
      c.ink.push({ x0: e.stemX - 2, x1: e.stemX + 2, y0: y0 + toUpper, y1: y1 + toUpper, stands: true });
    });
    c.notes.forEach((e) => { e.outerTip = e.stemTip; e.stemTip -= shift(e.notes[0].staff); });
  }

  /**
   * Room between the staves for a dynamic or hairpin beside or under a beam that
   * joins them. A dynamic moves up to 2.5 spaces left, or a little right (more if it `begins` a hairpin that stays), to clear
   * stems and barlines, and farther only to stand before the whole beam (`before`:
   * nowhere else). A hairpin gives up a little of its ends. Under a beam a mark sits
   * close, and the beam gives way upward. Null if there is no room, else where the
   * mark goes, and how high and how low its middle may lie if a beam limits that.
   */
  roomBetween(s, it, others, before = false) {
    const beams = this.crossBeams.filter((c) => c.upper === s.staff.index);
    const meets = (x0, x1, pad) => (o) => o.x1 > x0 - pad && o.x0 < x1 + pad;
    const inks = beams.flatMap((c) => c.ink.map((k) => ({ ...k, c })));
    const lean = it.size ? it.size.lean : 0;
    if (!before && !inks.some(meets(it.x0, it.x1 + lean, 4))) return { x0: it.x0, x1: it.x1 };
    const [top] = this.levelInk(it);
    const low = this.staves[beams[0].lower];
    const waves = this.waves.filter((w) => w.up <= s.staff.index && s.staff.index < w.low).map((w) => ({ x0: w.x / s.k - 6, x1: w.x / s.k + 6 }));
    const walls = it.hairpin ? [] : [...others, ...waves, ...[this.x0, ...this.bars.map((b) => b.x1)].map((x) => ({ x0: x - 2, x1: x + 2 }))];
    for (const [x0, x1] of it.hairpin ? this.trimHairpin(it, inks.filter((k) => k.stands)) : this.besideBeams(it, lean, beams, before)) {
      const over = inks.filter(meets(x0, x1 + lean, 4));
      if (walls.some(meets(x0, x1 + lean, 4)) || over.some((k) => k.stands)) continue; // eslint-disable-line no-continue
      const { apart } = beams[0];
      const lowest = this.lowestBetween(s, { ...it, x0, x1 });
      const floor = lowest + top - apart; // of the mark's top, from the lower staff
      const under = s.sky.bottomIn(x0, x1 + lean);
      const need = (stem) => (over.length ? Math.max(...over.map((k) => this.crossTop(k.c, stem) + k.c.tall)) + CROSS_CLEAR : Math.max(80, under) + 7);
      const stem = CROSS_STEMS.find((v) => need(v) - floor <= 80 + CROSS_GAP);
      if (!stem) continue; // eslint-disable-line no-continue
      if (over.length) {
        const beamLow = Math.max(...over.map((k) => k.y1));
        const room = floor - CROSS_CLEAR;
        // Where the beam will be: a place farther down would push the staves apart for nothing.
        const mid = Math.max(Math.min(beamLow, apart + room), under) + CROSS_CLEAR - top;
        return { x0, x1, mid, lowest: Math.max(mid, lowest), lift: { beams: over.map((k) => k.c), beamLow, room, stem } };
      }
      // Beside the beam: toward the middle of the space, up to 1.75 spaces lower than it has to be.
      const high = Math.max(80, under) + 7;
      const mid = high + Math.max(0, Math.min(1.75 * SP, (apart + floor - high) / 2)) - top;
      return { x0, x1, mid, lowest: Math.max(mid, lowest) };
    }
    return null;
  }

  /** How low the middle of a mark may lie without pushing two staves apart that a beam joins. */
  lowestBetween(s, it) {
    const { apart, lower } = this.crossBeams.find((c) => c.upper === s.staff.index);
    return apart + Math.min(0, this.staves[lower].sky.topIn(it.x0, it.x1 + (it.size ? F_LEAN : 0))) - CROSS_FLOOR - this.levelInk(it)[1];
  }

  /** The places where a dynamic may find room at a beam between staves, nearest first. */
  besideBeams({ x0, x1, at, begins }, lean, beams, before) {
    const near = before ? [] : [0, -4, 4, -8, 8, -12, -16, -20, -24, -28, -32, -36, -40, -44, -50, ...(begins ? [12, 16, 20, 24, 28, 32, 36, 40] : [])];
    const own = beams.find((c) => at > c.notes[0].at - EPS && at < c.notes[c.notes.length - 1].at + EPS);
    const edge = own ? Math.min(...own.ink.map((k) => k.x0)) - lean - 8 : -Infinity;
    const far = x1 - edge;
    return [...near.map((by) => [x0 + by, x1 + by]), ...(far > 0 && far <= BESIDE ? [[x0 - far, x1 - far]] : [])];
  }

  /** What is left of a hairpin between the stems at its two ends. */
  trimHairpin({ x0, x1 }, stems) {
    const from = Math.max(x0, ...stems.filter((k) => k.x1 > x0 - 4 && k.x1 < x0 + HAIRPIN_TRIM).map((k) => k.x1 + 6));
    const to = Math.min(x1, ...stems.filter((k) => k.x0 < x1 + 4 && k.x0 > x1 - HAIRPIN_TRIM).map((k) => k.x0 - 6));
    return to - from < Math.min(HAIRPIN_LEAST, x1 - x0) ? [] : [[from, to]];
  }

  /** Put a mark where `roomBetween` found room, and have the beam make way. */
  takeRoom(it, { x0, x1, mid, lowest, lift }) {
    Object.assign(it, { x0, x1 });
    if (mid === undefined) return;
    it.held = { mid, lowest };
    if (!lift) return;
    const { beams, beamLow, room, stem } = lift;
    for (const c of beams) {
      if (beamLow <= c.apart + room + 0.5) continue; // eslint-disable-line no-continue
      const old = this.crossRoom.get(c.beam) || { room, stem };
      this.crossRoom.set(c.beam, { room: Math.min(room, old.room), stem: Math.min(stem, old.stem) });
      c.retry = true;
    }
  }

  /**
   * The dynamics and hairpins of every staff, on the side where they are drawn.
   * The space between two staves of one instrument is one place: what stands there
   * for the lower staff is drawn as if it were the upper one's, on the same line.
   */
  gatherDynamics() {
    this.staves.forEach((s) => { this.useStaff(s); s.dynamics = this.dynamicsOf(s); s.hairpins = this.hairpinsOf(s); });
    const shown = this.shown();
    shown.forEach((up, i) => {
      const low = shown[i + 1];
      if (!low) return;
      this.useStaff(up);
      const beams = this.crossBeams.filter((c) => c.upper === up.staff.index && c.lower === low.staff.index);
      const mates = this.instrument(up).includes(low) && up.k === low.k;
      if (beams.length) this.leaveCrossBeams(up, low, beams);
      if (mates) this.shareSpace(up, low);
      // No place there after all.
      for (const it of low.dynamics.filter((q) => q.before && !q.loose)) { low.dynamics.splice(low.dynamics.indexOf(it), 1); up.dynamics.push(it); }
    });
    for (const s of this.staves) for (const it of [...s.dynamics, ...s.hairpins]) if (it.loose) Object.assign(it, { above: false, before: false });
    for (const s of this.staves) s.hairpins = [true, false].flatMap((above) => inTurn(s.hairpins.filter((h) => h.above === above)));
  }

  /**
   * A beam between two staves fills the space between them. A mark placed above the
   * lower staff goes over the upper one, one below the upper staff goes under the
   * lower one, unless it finds room: a hairpin or a dynamic of the upper staff
   * beside or under the beam, a dynamic of the lower staff before its first stem.
   * A dynamic goes along with the hairpin that it starts, ends or continues.
   */
  leaveCrossBeams(up, low, beams) {
    this.left = this.left || new Set(); // of all passes, so that no mark goes to and fro
    const span = (c) => [c.notes[0].at - EPS, c.notes[c.notes.length - 1].at + EPS];
    const beamAt = (at) => beams.find((c) => at > span(c)[0] && at < span(c)[1]);
    const crosses = (h) => beams.some((c) => c.notes.some((e) => e.at >= h.from - EPS && e.at < h.to - EPS));
    const gone = (list, it) => { list.splice(list.indexOf(it), 1); this.left.add(it.mark); };
    // Placed as they will stand side by side.
    const placed = up.dynamics.filter((it) => !it.above).map((it) => ({ ...it }));
    this.spreadDynamics(placed);
    const room = (it, before) => {
      const own = placed.find((o) => o.mark === it.mark) || it;
      return this.left.has(it.mark) ? null : this.roomBetween(up, { ...own, begins: it.begins }, placed.filter((o) => o !== own), before);
    };
    for (const h of low.hairpins.filter((q) => q.above && !q.loose && crosses(q))) { gone(low.hairpins, h); up.hairpins.push(h); }
    const inside = low.dynamics.filter((q) => q.above && beamAt(q.at)).map((it) => ({ it, place: Math.abs(beamAt(it.at).notes[0].at - it.at) < EPS && room(it, true) }));
    // Those with a place before the first stem come last: marks over the staff near it draw them to their line.
    for (const { it, place } of inside.sort((p, q) => Boolean(p.place) - Boolean(q.place))) {
      const near = place && [...up.dynamics, ...up.hairpins].some((o) => o.above && o.x0 < place.x1 + DYN_GESTURE && o.x1 > place.x0 - DYN_GESTURE);
      if (place && !near) { it.before = true; continue; } // eslint-disable-line no-continue
      if (it.loose) continue; // eslint-disable-line no-continue
      gone(low.dynamics, it);
      up.dynamics.push(it);
    }
    const mine = low.hairpins.filter((h) => !h.above);
    const theirs = low.dynamics.filter((it) => !it.above);
    const leave = (list, to, it) => { gone(list, it); to.push(it); };
    const upper = up.dynamics.filter((it) => !it.above);
    const free = (list, from, to) => !list.some((d) => d.at >= from - EPS && d.at <= to + EPS);
    const starts = (h, it) => h.from > it.at - EPS && h.from <= it.at + 1 && free([...theirs, ...upper].filter((d) => d !== it), Math.max(it.at, h.from - 1), h.from);
    const ends = (h, it) => h.to <= it.at + EPS && h.to >= it.at - 0.5 && free([...theirs, ...upper].filter((d) => d !== it), h.to, it.at);
    const hairpins = up.hairpins.filter((h) => !h.above);
    // One that starts a hairpin which stays between the staves may step to the right for it.
    for (const it of upper) it.begins = hairpins.some((h) => starts(h, it) && (!crosses(h) || room(h)));
    const without = new Set(upper.filter((it) => beamAt(it.at) && !room(it)));
    const outside = new Set(hairpins.filter((h) => (crosses(h) && !room(h)) || [...without].some((it) => starts(h, it))));
    for (const it of upper) {
      const c = beamAt(it.at);
      if (!c) continue; // eslint-disable-line no-continue
      const [from] = span(c);
      const follows = theirs.some((d) => d.at > from && d.at < it.at - EPS) && !upper.some((d) => d.at > from && d.at < it.at - EPS)
        && !hairpins.some((h) => !outside.has(h) && h.from > it.at - EPS && h.from <= it.at + 1);
      const joins = [...outside, ...mine].some((h) => ends(h, it)) || [...outside].some((h) => starts(h, it));
      if (follows || joins || without.has(it)) leave(up.dynamics, low.dynamics, it);
      else if (mine.some((h) => h.from > it.at + EPS && starts(h, it))) {
        if (room(it, true)) it.before = true; else leave(up.dynamics, low.dynamics, it);
      }
    }
    for (const h of outside) leave(up.hairpins, low.hairpins, h);
  }

  /**
   * What the lower of two staves has above it joins the marks below the upper one,
   * gesture by gesture. One that would lie on a mark there, or runs under an octave
   * line or beside a "cresc." of its own staff, stays with its staff. A copy of a
   * hairpin that is there already goes.
   */
  shareSpace(up, low) {
    const there = [...up.dynamics, ...up.hairpins].filter((it) => !it.above);
    const copy = (h) => h.hairpin && there.some((o) => o.hairpin && o.hairpin.type === h.hairpin.type && Math.abs(o.from - h.from) < 0.5 && Math.abs(o.to - h.to) < 0.5);
    const lines = low.staff.ottavas.filter((o) => o.type.endsWith('a') && o.first < this.end - EPS && o.last > this.start - EPS).map((o) => this.ottavaSpan(low, o));
    const words = this.markers(low, levelWord).filter((m) => wordsAbove(m.el)).map((m) => ({ x0: this.xAt(m.at) - DYN_GESTURE, x1: this.xAt(m.at) + DYN_GESTURE }));
    const over = (a, b) => a.x0 < b.x1 && a.x1 > b.x0;
    // The ends of a hairpin give way to a dynamic (see drawDynamics), its inside does not.
    const inside = (d, h) => d.x0 >= h.x0 + 14 && d.x1 <= h.x1 - 24;
    const clash = (a, b) => (a.hairpin && b.hairpin ? a.from < b.to - 0.25 && b.from < a.to - 0.25
      : a.hairpin ? inside(b, a) : b.hairpin ? inside(a, b) : Math.abs(a.at - b.at) < EPS && a.el.dynamic !== b.el.dynamic);
    low.hairpins = low.hairpins.filter((h) => !(h.above && copy(h)));
    const gestures = [];
    for (const it of [...low.dynamics, ...low.hairpins].filter((q) => q.above).sort((a, b) => a.x0 - b.x0)) {
      const last = gestures[gestures.length - 1];
      if (last && it.x0 - last.x1 < DYN_GESTURE) { last.marks.push(it); last.x1 = Math.max(last.x1, it.x1); } else gestures.push({ x1: it.x1, marks: [it] });
    }
    // Less than a beat after a dynamic of the upper staff in the same bar, with no hairpin from one to the other, it would read as the next step there.
    const follows = (it) => it.size && !it.before && there.some((o) => o.size && o.bar === it.bar && it.at > o.at + EPS && it.at < o.at + 1 - EPS
      && ![...there, ...low.hairpins].some((h) => h.hairpin && h.from > o.at - EPS && h.from < it.at));
    for (const { marks } of gestures) {
      if (marks.some((it) => [...lines, ...words].some((o) => over(it, o)) || there.some((o) => clash(it, o)) || follows(it))) continue; // eslint-disable-line no-continue
      for (const it of marks) {
        const [from, to] = it.hairpin ? [low.hairpins, up.hairpins] : [low.dynamics, up.dynamics];
        from.splice(from.indexOf(it), 1);
        to.push(Object.assign(it, { above: false, loose: false }));
      }
    }
  }

  // ---- marks attached to notes ------------------------------------------

  staffEntries(s) {
    const known = this.entries && this.entries.get(s);
    if (known) return known;
    const list = [];
    if (this.entries) this.entries.set(s, list);
    for (const b of this.bars) for (const e of s.staff.bars[b.bi].entries) if (!e.hidden && e.x !== undefined && e.sys === this) list.push(e);
    return list;
  }

  /** Those of all staves. */
  allEntries() {
    if (!this.entries.has(this)) this.entries.set(this, this.staves.flatMap((s) => this.staffEntries(s)));
    return this.entries.get(this);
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
      const small = t.g && graceTieSide(t.from, t.g, t.note);
      const shape = (up) => this.tieShape(target, t, { a, z, up, small, origin, src, note, y });
      let tie = shape(small ? small.up : this.tieUp(t));
      if (t.to && !small && a !== z) {
        const other = shape(!tie.up);
        if (this.tieTurns(target, t, a, tie, other)) tie = other;
      }
      const { up, d, xa, xz, ya, h } = tie;
      for (const [e, there] of [[origin, a], [t.to, z]]) if (there) e[up ? 'tieAbove' : 'tieBelow'] = true;
      target.late.push(`<path class="tie" d="${this.tiePath(target, [xa, xz], ya, d * h, d * (h - ARC_THICK))}" stroke="currentColor" stroke-width="${ARC_EDGE}" stroke-linejoin="round"/>`);
      // In eight pieces, so that a slur can follow the tie's curve.
      const at = this.tieCurve(tie);
      for (let i = 0; i < 8; i += 1) {
        const [[x0, y0], [x1, y1]] = [at(i / 8), at((i + 1) / 8)];
        target.sky.add(x0, x1, Math.min(ya, y0, y1), Math.max(ya, y0, y1), { voice: src.voice, at: src.at, tie: t, up, rim: [y0, y1] });
      }
    }
  }

  /** The outer edge of a tie: its point at k, from 0 to 1. */
  tieCurve({ d, xa, xz, ya, h }) { return (k) => [xa + (xz - xa) * tieRun(k), ya + d * 3 * h * k * (1 - k)]; }

  /** A tie, or half of one, on the given side: its two ends, their level and its height. */
  tieShape(target, t, { a, z, up, small, origin, src, note, y }) {
    // Between two notes of a chord it lies in the gap between them, else outside the head. Half a tie looks at the chord on its own line.
    const d = up ? -1 : 1;
    const within = (e) => Boolean(e) && Boolean(e.heads) && e.heads.some((h) => h.note.staff === note.staff && d * (note.pos - h.note.pos) > 0);
    // Also from the left head of a second without a stem, when the chord has marks on that side: they stand under its neighbour.
    const marked = a && t.from.articulations.some((k) => ['accent', 'tenuto', 'portato', 'staccato', 'staccatissimo'].includes(k)) && up === (t.from.forced && !t.from.alone ? t.from.forced === 'up' : Boolean(t.from.stemDown));
    const aside = marked && !(t.from.value.stem && t.from.el.stem !== 'none') && t.from.heads.some((h) => h.note === note && h.dx < 0);
    const inner = small ? small.inner : (within(t.from) && (a || !t.to)) || (within(t.to) && z) || aside;
    const own = src.heads.find((h) => h.note === note);
    const ya = y + d * (inner ? 5 : 15.6 + (own ? own.r - 10 : 0)) * (small ? 1 : src.scale);
    let xa = a ? this.tieEnd(origin, t.note, up, inner, true) : 0;
    let xz = z ? this.tieEnd(t.to, t.toNote, up, inner, false) : this.x1 - 3;
    if (!t.to) xz = this.ringEnd(t.from, note, xa, ya, t.g);
    // From the line before: from just after the signatures, nearer to them when its note is close.
    if (!a) xa = Math.max(this.x0 + this.preludeW - 13, Math.min(this.x0 + this.preludeW, xz - 1.5 * SP));
    // Where the notes stand close it comes nearer to them, but is always there to see.
    const lack = Math.max(0, TIE_MIN - (xz - xa));
    if (a) xa -= Math.min(10, z ? lack / 2 : lack);
    if (z) xz += Math.min(10, a ? lack / 2 : lack);
    return { up, d, y, inner, xa, xz, ya, h: this.tieHeight(target.staff, ya, d, (xz - xa) / SP) };
  }

  /**
   * Does half a tie at a line break leave the side of the whole one? It does where a
   * note, a rest or an accidental stands in its way there; and the half that begins a
   * line does so too where its note is that of the other one of two voices in the new
   * bar, or where it would lie across the outer line of the staff. The other side has to be free.
   */
  tieTurns(target, { from, to }, a, own, other) {
    const music = this.x0 + this.preludeW;
    const mine = a ? from : to; // its stem and flag are no obstacle: tieEnd keeps clear of them
    const met = (tie) => {
      const at = this.tieCurve(tie);
      const points = Array.from({ length: 17 }, (_, i) => at(i / 16));
      return target.sky.boxes.some((b) => b.x1 > music && !(b.tie && b.up === tie.up) && !(b.noteOf === mine && b.x0 === mine.stemX - 1) && points.some(([x, y]) => x > b.x0 + 1 && x < b.x1 - 1 && y > b.y0 + 2 && y < b.y1 - 2));
    };
    const voice = a || to.crossed ? null : this.tieRole(to);
    const edge = own.up ? 80 : 0;
    const across = !a && this.tieRole(to) === null && !other.inner && target.staff.lines === 5 && own.d * (edge - own.y) > 0 && Math.abs(edge - own.ya) < 0.35 * SP;
    return ((voice !== null && voice !== own.up) || across || met(own)) && !met(other);
  }

  /**
   * The outline of a tie whose edges have control points `outer` and `inner` off its
   * level. Where it would touch the key or time signature of a new bar it is
   * interrupted for all the signatures there; each part keeps its place on the curve.
   */
  tiePath(s, [xa, xz], y, outer, inner) {
    const timeAt = (x) => {
      let [lo, hi] = [0, 1];
      for (let i = 0; i < 16; i += 1) {
        const mid = (lo + hi) / 2;
        if (xa + (xz - xa) * tieRun(mid) < x) lo = mid; else hi = mid;
      }
      return hi;
    };
    const meets = ({ x0, x1, y0, y1 }) => {
      if (x1 < xa || x0 > xz) return false;
      const [from, to] = [timeAt(x0), timeAt(x1)];
      const bows = [from, to, Math.max(from, Math.min(to, 0.5))].map((t) => 3 * t * (1 - t));
      const ys = [outer, inner].flatMap((v) => bows.map((k) => y + v * k));
      return Math.min(...ys) < y1 && Math.max(...ys) > y0;
    };
    const parts = [];
    let from = xa;
    for (const signs of s.openings) if (signs.some(meets)) {
      parts.push([from, signs[0].x0 - TIE_CUT]);
      from = signs[signs.length - 1].x1 + TIE_CUT;
    }
    parts.push([from, xz]);
    const arm = (xz - xa) * 0.2;
    return parts.filter(([x0, x1]) => x1 - x0 > TIE_CUT / 2).map(([x0, x1]) => {
      const [t0, t1] = [x0 === xa ? 0 : timeAt(x0), x1 === xz ? 1 : timeAt(x1)];
      const xs = curvePart([xa, xa + arm, xz - arm, xz], t0, t1).map(r1);
      const [far, near] = [outer, inner].map((v) => curvePart([y, y + v, y + v, y], t0, t1).map((v1, i) => `${xs[i]} ${r1(v1)}`));
      return `M${far[0]}C${far.slice(1).join(' ')}${t1 < 1 ? `L${near[3]}` : ''}C${near.slice(0, 3).reverse().join(' ')}Z`;
    }).join('');
  }

  /**
   * Which way a tie curves, on both lines if it is broken (but see tieTurns). In a bar with two voices
   * that is the side of its voice, or of the one a single tied note leads into; where
   * the stems divide no voices, the side of its stem. A chord shares its ties out. One
   * tied note of a single voice has its tie away from the stem, above if the stems
   * change. From a note alone it does not run into the chord it reaches.
   */
  tieUp({ from, to, note, toNote }) {
    const divided = (e) => Boolean(e.forced) && !e.alone;
    const role = (e) => this.tieRole(e);
    if (role(from) !== null) return role(from);
    const heads = from.notes.filter((n) => n.staff === note.staff);
    const tied = heads.filter((n) => tiedOn(n) || n === note);
    if (tied.length > 1) return divided(from) ? !from.stemDown : this.chordTieUp(tied, note);
    if (divided(from)) return role(to) ?? !from.stemDown;
    const turns = Boolean(to) && hasStem(from) && hasStem(to) && to.stemDown;
    const up = role(to) ?? (from.stemDown || turns);
    const beyond = (side) => to.notes.some((n) => n.staff === toNote.staff && (side ? n.pos > toNote.pos : n.pos < toNote.pos));
    return to && heads.length === 1 && beyond(up) && !beyond(!up) ? !up : up;
  }

  /** The side of a note's voice where two share the staff: above, or not. Null: they do not. */
  tieRole(e) { return e && e.forced && !e.alone && !e.stemSide ? (e.forced === 'up') !== Boolean(e.crossed) : null; }

  /**
   * Side of a tie among the tied notes of a chord. The outer ones go outward, two on
   * one pitch part, as do the two of a second, the others go away from the middle
   * line; but none goes into a gap that holds one already.
   */
  chordTieUp(chord, note) {
    const list = [...chord].sort((a, b) => b.pos - a.pos);
    let up = true;
    for (let i = 1; i < list.length && list[i - 1] !== note; i += 1) {
      const { pos } = list[i];
      const over = list[i - 1].pos - pos;
      const under = i + 1 < list.length ? pos - list[i + 1].pos : Infinity;
      const outward = (over === 1) === (under === 1) ? pos >= 0 : under === 1;
      up = under === 0 || (up && over > 0 && under < Infinity && outward);
    }
    return up;
  }

  /** Where a tie leaves a note, or reaches it: over the head, or beside it if something stands there. */
  tieEnd(e, note, up, inner, isStart) {
    const own = e.heads.find((h) => h.note === note);
    if (!own) return e.x + (isStart ? HEAD_W : 0);
    const d = up ? -1 : 1;
    const middle = e.x + own.dx + (own.w || HEAD_W) / 2;
    // A stem on the tie's side, with its flag, or the tremolo of a note without one.
    const stem = e.stemDown !== up && (hasStem(e) || tremoloSign(e)) ? (hasStem(e) ? e.stemX : middle) : null;
    // Where voices cross, the other one's stem passes there too.
    const others = e.crossed ? e.staff.bars[e.bar].entries.filter((o) => o !== e && !o.hidden && o.heads && Math.abs(o.at - e.at) < EPS && hasStem(o) && o.stemDown !== up).map((o) => o.stemX) : [];
    // A tenuto in the next space of the staff leaves no way under it, only beside it.
    const mark = own.y + d * SP;
    const beside = !inner && stem === null && mark > 0 && mark < 80 && own.y % SP !== 0 && e.articulations.some((k) => k === 'tenuto' || k === 'portato');
    // Within a chord: the heads on its way, seconds too.
    const near = e.heads.filter((h) => h.note.staff === note.staff && d * (h.y - own.y) >= 0 && d * (h.y - own.y) <= SP);
    if (isStart) {
      let x = middle + (beside ? 17 : 7);
      if (stem !== null && stem > x - 8) x = stem + 16;
      if (stem !== null && e.value.flags && !e.beam) x = Math.max(x, stem + 26 * e.scale);
      x = Math.max(x, ...others.map((v) => v + 16));
      if (inner) x = Math.max(...near.map((h) => e.x + h.dx + h.w + 16), e.dots ? e.x + e.dotX + (e.dots - 1) * DOT_PITCH * e.scale + 24 : 0);
      return x;
    }
    let x = inner ? Math.min(...near.map((h) => e.x + h.dx - 14)) : middle - (beside ? 17 : 6);
    if (stem !== null && stem < x + 8) x = Math.min(x, stem - 15);
    x = Math.min(x, ...others.map((v) => v - 15));
    // An accidental stops it only at its own height.
    const reach = [inner ? 5 : 15.6, 30].map((v) => own.y + d * v);
    const stops = (sign) => { const { y0, y1 } = signBox(sign); return y0 - 4 < Math.max(...reach) && y1 + 4 > Math.min(...reach); };
    for (const h of e.heads) if (h.accidental && h.note.staff === note.staff && Math.abs(h.y + d * 12 - own.y) < 36 && stops(h.accidental)) x = Math.min(x, e.x + h.accidental.dx - 5);
    return x;
  }

  /**
   * A tie that only rings on reaches toward what its staff shows next, or to the
   * barline. It ends well before a note of its own pitch, or it would seem to tie it.
   */
  ringEnd(e, { staff, pos }, xa, y, g) {
    const b = this.bars.find((q) => e.at < q.bar.start + q.bar.beats - EPS);
    const after = staff.bars[b.bi + 1];
    const past = g && !g.after ? e.at : e.at + e.dur;
    const stop = (x, gap = 0.8 * SP, least = 2 * SP) => x - Math.max(5, Math.min(gap, x - xa - least));
    let end = Math.min(...this.staves[staff.index].cells.filter((c) => c.opens && c.x0 > xa).map((c) => stop(c.x0)));
    for (const o of this.staves.flatMap((q) => q.staff.bars[b.bi].entries)) {
      if (o.hidden || o.at < past - EPS || !(o.rest ? o.staff === staff : o.notes.some((n) => n.staff === staff))) continue; // eslint-disable-line no-continue
      const ink = (o.heads || []).flatMap((h) => [h.dx, h.accidental ? h.accidental.dx : 0]);
      const same = (o.heads || []).filter((h) => h.note.staff === staff && h.note.pos === pos).map((h) => stop(this.entryX(o) + h.dx, 1.5 * SP, TIE_MIN));
      end = Math.min(end, stop(this.entryX(o) + Math.min(0, ...ink)), ...same, ...o.graces.map((q) => q.absX).filter((x) => x > xa).map((x) => stop(x)));
    }
    // Also toward the strokes of a tremolo at its height.
    for (const k of this.staves[staff.index].sky.boxes) if (k.floatsFrom >= e.at - EPS && k.y0 < y + SP && k.y1 > y - SP) end = Math.min(end, stop(k.x0));
    if (end < Infinity) return end;
    return b.x1 - Math.max(3, b.size.barlineW / this.k) - (after && after.clefBefore ? clefWidth(after.clefBefore) * 0.7 + 10 : 0);
  }

  /** Height of a tie's control points: more for a long one, and its top never on a staff line. */
  tieHeight(staff, ya, d, len) {
    const h = SP * Math.max(0.75, Math.min(0.75 + (len - 7) * 0.15, 1.5 + (len - 12) * 0.045, 2.08));
    const lines = staff.lines === 5 ? [0, 20, 40, 60, 80] : staff.lines === 1 ? [40] : [];
    const top = ya + d * 0.75 * h;
    const [clear, thick] = [this.pen.staff / 2 + 3, 0.75 * ARC_THICK];
    // The band of ink at the top stands free of the line: short of it, or past it if it is well over it.
    for (const y of lines) {
      const past = d * (top - y);
      if (past > -clear && past < clear + thick) return h + (past < TIE_PAST ? -(past + clear) : clear + thick - past) / 0.75;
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
  slurPath(from, to, up, h1, h2, dashed) {
    const side = (t) => this.bow(from, to, up, h1 - t, h2 - t).map(r1);
    const [a, z] = [from.map(r1).join(' '), to.map(r1).join(' ')];
    const [x1, y1, x2, y2] = side(0);
    const outer = `M${a}C${x1} ${y1} ${x2} ${y2} ${z}`;
    if (dashed) return `<path class="slur" d="${outer}" fill="none" stroke="currentColor" stroke-width="${this.pen.staff}" stroke-dasharray="9 7"/>`;
    const [i1, j1, i2, j2] = side(ARC_THICK);
    return `<path class="slur" d="${outer}C${i2} ${j2} ${i1} ${j1} ${a}Z" stroke="currentColor" stroke-width="${ARC_EDGE}" stroke-linejoin="round"/>`;
  }

  /**
   * All marks of a note in one stack: dot or line nearest, then the accent.
   * Dots and lines alone may sit in a space of the staff; a stack with an
   * accent or a harmonic's diamond stands wholly outside it. The diamond goes
   * over dots and lines, under an accent.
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
      const cx = harmonic ? harmonic.cx : e.x + e.headW / 2;
      const dir = above ? -1 : 1;
      const mx = stemSide && !lifted && !harmonic ? e.stemX : cx;
      let y = above ? e.top : e.bottom;
      if (split) y = above ? Math.min(...near) - 10 : Math.max(...near) + 10;
      const tip = split ? e.outerTip : e.stemTip;
      if (stemSide) y = above ? Math.min(tip, y) : Math.max(tip, y);
      if (strong) {
        // Clear of the staff and of what stands right over the note, not of what is beside it.
        // A diamond is pointed: what is beside its point is not under it.
        const half = Math.max(...list.map((a) => (a === 'harmonic' ? width(HARMONIC) / 4 : width(`${a}Above`) / 2 + 1)));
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
          const foot = y;
          y = mid + dir * b.y1;
          // A little narrower than it is: ties start right beside it.
          t.sky.add(mx - w + 4, mx + w - 4, mid + b.y0, mid + b.y1, { markOf: e });
          if (i === list.length - 1) e.diamond = { above, x: mx, w, foot, edge: y };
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

  /** Where a slur meets a note, on the given side; `under` a harmonic's diamond or over it. */
  slurAnchor(end, up, isStart, under) {
    const { e, g } = end;
    // Into a grace: before its stem, under the flag.
    if (g && !isStart && graceFlag(g, up)) return { x: g.stemX - GRACE_FLAG.left, y: g.tip + (up ? 1 : -1) * GRACE_FLAG.down };
    if (g && g.tip !== undefined && up !== Boolean(g.stemDown)) return { x: g.stemX + (isStart ? 5 : -2), y: g.tip + (up ? -7 : 7) };
    if (g) return { x: g.absX + (HEAD_W * GRACE) / 2, y: this.offLine(up ? g.top - 9 : g.bottom + 9, up) };
    if (e.rest || !e.heads) return { x: e.x + 10, y: up ? (e.top || 0) - 6 : (e.bottom || 80) + 6 };
    const stemTip = e.split ? e.outerTip : e.stemTip;
    const stemThere = e.value.stem && stemTip !== undefined && (up ? !e.stemDown : e.stemDown);
    const d = up ? -1 : 1;
    // A harmonic's diamond is the outermost head on its side.
    const diamond = e.diamond && e.diamond.above === up ? e.diamond : null;
    if (diamond && under && !stemThere) return { x: diamond.x + (isStart ? 8 : -8), y: this.offLine(diamond.foot + d * 8, up), under: diamond };
    const outside = diamond && { x: diamond.x, y: this.offLine(diamond.edge + d * SLUR_GAP, up), diamond };
    if (outside && !under) return outside;
    if (stemThere) {
      const beam = e.beam ? e.beam.entries.filter((o) => o.stemTip !== undefined && !o.hidden) : [];
      const over = beam.length > 1 ? e !== beam[isStart ? beam.length - 1 : 0] : isStart && e.value.flags;
      // Over a beam or a flag; else beside the stem, on the side the slur goes.
      if (over && outside) return outside;
      if (over || (e.beam && e.beam.cross)) return { x: e.stemX + (isStart ? 2 : -2), y: stemTip + d * (e.beam && e.beam.cross ? 7 : SLUR_GAP) };
      const head = diamond ? d * Math.max(...e.heads.map((h) => d * h.y + h.r)) : e.split ? this.noteEdge(e, up) : up ? e.top : e.bottom;
      const y = d * Math.max(d * head + SLUR_GAP, d * stemTip - 18);
      const strokes = e.tremoloInk ? e.tremoloInk[1] - e.stemX + 4 : 0;
      return { x: e.stemX + (isStart ? Math.max(12, strokes) : -Math.max(up ? 9 : 13, strokes)), y, beside: true, under: diamond };
    }
    return { x: e.x + e.headW / 2, y: this.offLine(this.noteEdge(e, up) + d * SLUR_GAP, up), stack: this.stackAt(e, up) };
  }

  /** The stack with an accent under which a slur ends on this note. */
  stackAt(e, up) { return e.stack && e.stack.above === up ? e.stack : null; }

  /** The staff that holds a chord's highest or lowest head. */
  outerStaff(e, up) { return this.staves[e.notes[up ? e.notes.length - 1 : 0].staff.index]; }

  /** How far a note reaches on one side, on its staff there, with its dots and tenutos but not such a stack. */
  noteEdge(e, up) {
    const stack = this.stackAt(e, up);
    if (!e.split) return (stack || { edge: up ? e.top : e.bottom }).edge;
    const t = this.outerStaff(e, up);
    const marks = stack ? [] : t.sky.boxes.filter((b) => b.markOf === e);
    const ink = [...e.heads.filter((h) => h.note.staff === t.staff).map((h) => ({ y0: h.y - h.r, y1: h.y + h.r })), ...marks];
    return up ? Math.min(...ink.map((b) => b.y0)) : Math.max(...ink.map((b) => b.y1));
  }

  /**
   * A slur on notes with an accent, marcato or staccatissimo on its side. It starts
   * under these marks, and ends under them if it climbs to that note: the end moves
   * toward the slur's middle until the marks are clear. Where that leaves no clean
   * way, at an end it comes down to, and over a run with such marks on every note it
   * goes outside them. Null: no such marks.
   */
  underStacks(q, { s, from, to, A, Z, off, bend, ease, climbs }) {
    const { up } = q;
    const d = up ? -1 : 1;
    const ends = [q.from, q.to];
    const all = [A, Z].map((end) => (end && end.stack) || null);
    if (!all[0] && !all[1]) return null;
    const reach = ({ e, g }) => Math.max(...(g ? g.notes : e.notes).map((n) => -d * n.pos));
    const rises = climbs || reach(q.to) > reach(q.from);
    const near = this.allEntries().filter((e) => !e.rest && e.heads);
    // Marks that stand beyond a note of another voice on the same beat do not take the slur with them.
    const beyond = (stack, { e }) => near.some((o) => o.voice !== e.voice && Math.abs(o.at - e.at) < EPS && this.outerStaff(o, up) === this.outerStaff(e, up) && d * ((up ? o.top : o.bottom) - stack.edge) > SP / 4);
    const over = all.map((stack, i) => (stack && !beyond(stack, ends[i]) ? this.offLine(d * Math.max(...stack.marks.flatMap((m) => m.ink.slice(2)).map((v) => d * v)) + d * SLUR_GAP, up) + off(ends[i]) : null));
    // The open end of half a slur keeps level with its note's.
    const outside = ([x, y], i) => [x, over[i] ?? ([A, Z][i] || over[1 - i] === null ? y : d * Math.max(d * y, d * over[1 - i]))];
    const inner = near.filter((e) => e.voice === q.from.e.voice && e.notes.some((n) => n.staff === s.staff) && e.at > q.from.e.at + EPS && e.at < q.to.e.at - EPS);
    const run = inner.length > 0 && inner.every((e) => e.accented === (up ? 'above' : 'below'));
    // The notes of other voices are no obstacle for the fit when they lie beyond the slur.
    const heads = near.filter((e) => !this.ownInk(q, e)).flatMap((e) => e.heads.filter((h) => h.note.staff === s.staff).map((h) => [e.x + h.dx + h.w / 2, h.y + off(ends[0])]));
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
        const [one, other] = ease(tip(0), tip(1));
        if (k && other[0] - one[0] < Math.min(STACK_LEFT, to[0] - from[0])) break;
        // Down to a note far outside the first one it would run steeply along the accent.
        if (stacks[0] && d * (other[1] - one[1]) > STACK_SLOPE * (other[0] - one[0])) break;
        const { shape, ink } = bend(one, other, stacks.filter(Boolean));
        const hit = stacks.map((stack, i) => Boolean(stack) && this.meets(shape, stack, off(ends[i])));
        if (!hit.includes(true)) {
          if (this.slurClean(shape, ink, one, other, this.plainBow(from, to)) && !meetsHead(shape) && !stacks.some((stack, i) => shift[i] && this.meetsOwn(shape, ends[i].e, !i, off(ends[i])))) return shape;
          break;
        }
        hit.forEach((h, i) => { if (h) shift[i] += 2; });
      }
    }
    return bend(outside(from, 0), outside(to, 1), []).shape;
  }

  /** Did a slur find its way with a modest bow, round all voices, its ends by their notes? `plain`: its bow from note to note with nothing in the way. */
  slurClean([a, z, up, h1, h2], ink, from, to, plain) {
    const d = up ? -1 : 1;
    if (!ink || Math.max(h1, h2) > Math.max(plain, this.plainBow(a, z)) * MODEST + 6) return false;
    if (d * (a[1] - from[1]) > 12 || d * (z[1] - to[1]) > 12) return false;
    return !this.slurPoints(a, z, up, h1, h2).some(([x, y]) => {
      const edge = up ? ink.topIn(x - 3, x + 3) : ink.bottomIn(x - 3, x + 3);
      return Number.isFinite(edge) && d * (edge - y) > -2;
    });
  }

  /** Does a slur whose end has moved meet the dots of its first note, or the accidentals of its last? */
  meetsOwn(shape, e, isStart, off) {
    const ink = isStart
      ? (e.dots ? e.dotsAt.filter((d) => d.staff === e.notes[0].staff).map(({ y }) => [e.x + e.dotX, e.x + e.dotX + dotsWidth(e), y - 4, y + 4]) : [])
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

  /**
   * The ends of a slur, no steeper than 45 degrees: the one that lies further
   * in moves out, away from its note, if it is `free` to. `across`: not in the units of one staff.
   */
  ease([xa, ya], [xz, yz], up, free, across) {
    const d = up ? -1 : 1;
    const least = Math.max(d * ya, d * yz) - (xz - xa);
    const out = ([x, y], i) => [x, d * y >= least || !free[i] ? y : across ? d * least : this.offLine(d * least, up)];
    return [[xa, ya], [xz, yz]].map(out);
  }

  /** The tip of a slur never lies on a staff line. */
  offLine(y, up) {
    const line = Math.round(y / SP) * SP;
    return line >= 0 && line <= 80 && Math.abs(y - line) < 3.5 ? line + (up ? -3.5 : 3.5) : y;
  }

  /** Ends of a slur from a grace note to the note it leads to: from head to head, or from the stem tip above. */
  graceAnchors(A, Z, { g }, { e }, up) {
    const mid = e.x + e.headW / 2;
    const head = { x: mid, y: this.offLine(this.noteEdge(e, up) + (up ? -1 : 1) * SLUR_GAP, up), beside: false, stack: this.stackAt(e, up) };
    if (up) {
      // Down to a note whose stem points up too: from stem to stem.
      if (Z.beside && hasStem(e) && !e.beam && Math.min(...g.heads.map((h) => h.y)) < Math.min(...e.heads.map((h) => h.y))) {
        if (graceFlag(g, up)) Object.assign(A, { x: g.stemX + GRACE_FLAG.right, y: g.tip + GRACE_FLAG.down });
        return;
      }
      Object.assign(Z, head);
      if (g.tip === undefined || g.stemDown) return;
      // From the stem's tip, however far that is below the note: the curve rises steeply beside the head.
      if (!g.beam) Object.assign(A, { x: g.stemX + 7, y: g.tip - 5 });
      Z.x = Math.max(g.stemX + 24, mid);
      // Under the note's own beam: it stays below that, and then starts right of the flag.
      Z.under = Boolean(e.beam && !e.beam.cross && !e.stemDown && e.stemTip !== undefined);
      const low = Z.under ? Math.max(...e.beam.entries.filter((o) => o.stemTip !== undefined).map((o) => o.stemTip)) + 16 : A.y;
      if (A.y < low) Object.assign(A, { x: g.stemX + 15, y: low });
      return;
    }
    if (!hasStem(e)) Object.assign(Z, head); // also where it hangs on a beam without a stem of its own
    if (!hasStem(e) || !e.stemDown) return;
    // Left of a stem that points down, close under the two heads and the note's accidental.
    const low = Math.max(this.noteEdge(e, up), ...e.heads.filter((n) => n.accidental).map((n) => n.y + box(n.accidental.glyph).y1));
    Object.assign(Z, { x: e.stemX - 5, y: this.offLine(low + 4, up), beside: false, stack: this.stackAt(e, up) });
    if (g.tip === undefined || !g.stemDown) A.y = this.offLine(g.bottom + 3, up);
    if (graceFlag(g, true)) this.levelHook(A, Z, up);
  }

  /** A flag leaves a short slur no way as steep as it would have to be: it stays level with its start. */
  levelHook(A, Z, up) {
    const len = Z.x - A.x;
    if (len < GRACE_HOOK && (up ? Z.y - A.y : A.y - Z.y) > 1.1 * Math.max(len, 1.5 * SP)) Z.y = A.y;
  }

  /**
   * Does what starts at a beat in a voice belong to the slur? Where it leads to
   * another voice, both are its own, but what one holds or strikes together with
   * the slur's end in the other is not.
   */
  ownInk({ from, to }, { voice, at }) {
    if (from.e.voice === to.e.voice) return voice === from.e.voice;
    if (voice === from.e.voice) return at < to.e.at - EPS || at <= from.e.at + EPS;
    return voice === to.e.voice && (at > from.e.at + EPS || at >= to.e.at - EPS);
  }

  /** Is this ink a note of another voice on the beat of one of the slur's ends? It never pushes the slur off its own note. */
  besideEnd(q, { noteOf, accidentalOf }) {
    const o = noteOf || accidentalOf;
    return Boolean(o) && !this.ownInk(q, o) && [q.from, q.to].some(({ e }) => Math.abs(e.at - o.at) < EPS);
  }

  /**
   * Ink of the notes under a slur between two staves: of one staff in its own
   * units, or of all staves, once they are placed, in those of the system. Given
   * the `stacks` its ends stand under, the other marks of its notes count too.
   */
  crossInk(q, only, step, stacks) {
    const ink = this.slurSky(q, step);
    const list = this.slurNotes(q);
    const top = (staff) => (only ? 0 : this.staves[staff.index].y);
    const lead = q.from.g && !q.from.g.after; // it starts left of its own note's accidentals
    for (const e of list) {
      for (const h of e.heads) {
        if (only && h.note.staff !== only.staff) continue; // eslint-disable-line no-continue
        const y = top(h.note.staff) + h.y;
        ink.add(e.x + h.dx, e.x + h.dx + e.headW, y - h.r, y + h.r);
        if (h.accidental && (e.at > q.from.e.at + EPS || lead)) signInk(h.accidental.glyph, e.x + h.accidental.dx, y, e.scale).forEach((b) => ink.add(...b));
      }
      const foot = e.heads.find((h) => !only || h.note.staff === only.staff);
      if (!foot || e.stemTip === undefined || (!hasStem(e) && this.graceSlur(q)) || (only && e.notes[0].staff !== only.staff)) continue; // eslint-disable-line no-continue
      const [from, to] = [top(foot.note.staff) + foot.y, top(e.notes[0].staff) + e.stemTip];
      ink.add(e.stemX, e.stemX, Math.min(from, to), Math.max(from, to));
    }
    if (stacks) {
      for (const s of only ? [only] : this.staves) for (const b of s.sky.boxes) {
        if (list.includes(b.markOf) && !stacks.includes(b.markOf.stack)) ink.add(b.x0, b.x1, top(s.staff) + b.y0, top(s.staff) + b.y1);
      }
    }
    return ink;
  }

  /** The notes under a slur, on all staves. */
  slurNotes(q) {
    if (!this.entries.has(q)) this.entries.set(q, this.allEntries().filter((e) => e.at >= q.from.e.at - EPS && e.at <= q.to.e.at + EPS && e.heads && this.ownInk(q, e)));
    return this.entries.get(q);
  }

  /** An empty skyline as long as a slur and a little more. */
  slurSky({ from, to }, step) {
    const x = ({ e, g }) => (g && g.sys === this ? g.absX : e.sys === this ? e.x : undefined);
    const [a, z] = [x(from) ?? this.x0, x(to) ?? this.endX];
    return new Skyline(Math.floor((a - SLUR_ROOM) / 20) * 20, z + SLUR_ROOM, step, true);
  }

  /**
   * Ink an ordinary slur has to clear: that of its own voice, and with `others`
   * all else on the staff that does not lie wholly beyond the slur. Never the staff lines.
   * `ties` in it are those that leave its first note or reach its last: it lies closer to them.
   */
  slurInk(q, s, up, [xa, ya], [xz, yz], others, stacks) {
    const ink = this.crossInk(q, s, 2);
    const shares = ({ from, to, g }) => (from === q.from.e && !g === !q.from.g) || (to === q.to.e && !q.to.g);
    // Between a tie and two marks, a tenuto under an accent say, there is no way for a slur.
    const filled = stacks.some((k) => k.marks && k.marks.length > 1);
    const signs = []; // already there, by their real shape
    const graces = [];
    const own = (e) => stacks.find((k) => k === e.stack || k === e.diamond);
    // Near an end it shares with a slur inside it the two may touch.
    const same = (end, o) => end.e === o.e && end.g === o.g;
    const meeting = ({ slur, x0, x1 }) => slur && ((same(slur.from, q.from) && x0 < xa + 3 * SP) || (same(slur.to, q.to) && x1 > xz - 3 * SP));
    for (const e of this.staffEntries(s)) {
      if (!this.ownInk(q, e) || e.at < q.from.e.at - EPS || e.at > q.to.e.at + EPS) continue; // eslint-disable-line no-continue
      const under = own(e); // the slur ends under its marks
      const edge = under && (under.foot ?? under.edge);
      if (e.top !== undefined && !e.crossStaff) ink.add(e.x, e.x + (e.rest ? 20 : e.headW), under && up ? edge : e.top, under && !up ? edge : e.bottom);
      for (const h of e.heads || []) if (h.accidental) signs.push(e.x + h.accidental.dx);
      for (const g of e.graces) {
        if (g.absX === undefined) continue; // eslint-disable-line no-continue
        graces.push(g);
        ink.add(g.absX, g.absX + HEAD_W * GRACE, g.top, g.bottom);
        const beam = g.beam && this.graceSlur(q) ? 3 : 0; // over their beam the inner edge of a small slur too keeps its distance
        if (g.tip !== undefined) ink.add(g.stemX, g.stemX, Math.min(g.top, g.tip - beam), Math.max(g.bottom, g.tip + beam));
        for (const h of g.heads) if (h.accidental) signInk(h.accidental.glyph, g.absX + h.accidental.dx, h.y, GRACE).forEach((b) => ink.add(...b));
      }
    }
    for (const b of s.sky.boxes) {
      if (b.x1 < xa || b.x0 > xz || signs.includes(b.x0) || (b.markOf && own(b.markOf)) || this.besideEnd(q, b)) continue; // eslint-disable-line no-continue
      if (graces.some((g) => b.x0 === g.absX || Math.abs(b.x0 - g.stemX) < 2)) continue; // eslint-disable-line no-continue
      const chord = ya + (yz - ya) * (((b.x0 + b.x1) / 2 - xa) / Math.max(1, xz - xa));
      if (!this.ownInk(q, b.markOf || b) && !(others && (up ? b.y1 > chord : b.y0 < chord))) continue; // eslint-disable-line no-continue
      const give = meeting(b) ? (up ? SP / 2 : -SP / 2) : 0;
      if (!b.tie || filled) { ink.add(b.x0, b.x1, b.y0 + give, b.y1 + give); continue; } // eslint-disable-line no-continue
      if (shares(b.tie)) ink.ties = ink.ties || this.slurSky(q, 2);
      const n = Math.ceil((b.x1 - b.x0) / 4);
      const [x, y] = [(i) => b.x0 + (b.x1 - b.x0) * (i / n), (i) => b.rim[0] + (b.rim[1] - b.rim[0]) * (i / n)];
      for (let i = 0; i < n; i += 1) for (const sky of shares(b.tie) ? [ink, ink.ties] : [ink]) sky.add(x(i), x(i + 1), Math.min(y(i), y(i + 1)), Math.max(y(i), y(i + 1)));
    }
    return ink;
  }

  /**
   * A slur that runs into heads of another voice takes the most similar bow that
   * clears them, up to `top` high, and their stems too if it can. If there is none
   * it stays as it is: its own voice comes first.
   */
  passBy(q, s, shape, from, to, top) {
    if (!top) return shape;
    const [a, z, up, h1, h2] = shape;
    const d = up ? -1 : 1;
    const others = this.staffEntries(s).filter((e) => e.heads && !this.ownInk(q, e) && e.x < z[0] && e.x + 2 * e.headW > a[0]);
    const onBeat = (e) => [q.from, q.to].some((o) => Math.abs(o.e.at - e.at) < EPS);
    const heads = others.flatMap((e) => e.heads.filter((h) => h.note.staff === s.staff).flatMap((h) => [
      [e.x + h.dx, e.x + h.dx + h.w, h.y - 9, h.y + 9, onBeat(e)],
      ...(h.accidental && onBeat(e) ? signInk(h.accidental.glyph, e.x + h.accidental.dx, h.y, e.scale).map((b) => [...b, true]) : []),
    ]));
    const stems = others.filter((e) => e.stemTip !== undefined && !e.crossStaff).map((e) => [e.stemX, e.stemX, Math.min(e.top, e.stemTip), Math.max(e.bottom, e.stemTip)]);
    const inside = ([x, y], [x0, x1, y0, y1]) => x > x0 - 3 && x < x1 + 3 && y > y0 - 3 && y < y1 + 3;
    const points = heads.length ? this.slurPoints(...shape) : [];
    const hit = heads.filter((h) => points.some((p) => inside(p, h)));
    if (!hit.length) return shape;
    // A note wholly beyond the line between the ends stays outside the slur.
    const chord = (x) => a[1] + (z[1] - a[1]) * ((x - a[0]) / Math.max(1, z[0] - a[0]));
    for (const h of heads) {
      const level = chord((h[0] + h[1]) / 2);
      if (up && h[3] < level) h[2] = -Infinity;
      if (!up && h[2] > level) h[3] = Infinity;
    }
    const ink = this.slurInk(q, s, up, a, z, false, []);
    const blocked = ([x, y], boxes) => {
      const near = Math.min(x - a[0], z[0] - x);
      const edge = up ? ink.topIn(x - 4, x + 4) : ink.bottomIn(x - 4, x + 4);
      return (near >= 9 && d * (edge - y) > -Math.min(6, Math.max(4, near * 0.4))) || boxes.some((b) => inside([x, y], b));
    };
    // Where one bow fails the next most likely does too: that point is tried first.
    let sore = 0;
    const free = ([p, r, , ...h], boxes) => {
      const at = this.slurCurve(p, r, up, ...h);
      const n = points.length;
      for (let i = 0; i < n; i += 1) {
        const k = (sore + i) % n;
        if (blocked(at(k / (n - 1)), boxes)) { sore = k; return false; }
      }
      return true;
    };
    const least = 0.6 * Math.min(h1, h2, this.plainBow(a, z));
    const bows = (by) => {
      const steps = Array.from({ length: Math.floor((top - least) / by) + 1 }, (_, i) => least + by * i);
      return steps.flatMap((k1) => steps.filter((k2) => Math.min(k1, k2) >= 0.35 * Math.max(k1, k2)).map((k2) => [k1, k2]));
    };
    const cost = ([p, r, , k1, k2]) => Math.abs(k1 - h1) + Math.abs(k2 - h2) + 3 * d * (p[1] - a[1] + r[1] - z[1]);
    const best = (list, boxes) => {
      const sorted = list.map((it) => [cost(it), it]).sort((p, r) => p[0] - r[0]).map(([, it]) => it);
      return sorted.find((it) => free(it, [...boxes, ...stems])) || sorted.find((it) => free(it, boxes));
    };
    const bow = best(bows(4).map((h) => [a, z, up, ...h]), heads);
    if (bow) return bow;
    // The ends move only if no bow does it, no more than for any other voice, and
    // never round a note on their own beat: the slur would seem to belong to that.
    if (hit.every((h) => h[4])) return shape;
    const moves = ([, y], home) => Array.from({ length: 5 }, (_, i) => 5 * i).filter((v) => !v || v + d * (y - home[1]) <= 2 * SP);
    return best(bows(8).flatMap((h) => moves(a, from).flatMap((da) => moves(z, to).map((dz) => [[a[0], a[1] + d * da], [z[0], z[1] + d * dz], up, ...h]))), heads.filter((h) => !h[4])) || shape;
  }

  /** What a slur runs through of other voices on the beat of one of its ends: 2 a head, 1 a stem, 0 nothing. */
  meetsOther(q, s, shape) {
    const others = this.staffEntries(s).filter((e) => e.heads && !this.ownInk(q, e) && [q.from, q.to].some((o) => Math.abs(o.e.at - e.at) < EPS));
    const heads = others.flatMap((e) => e.heads.filter((h) => h.note.staff === s.staff).map((h) => [e.x + h.dx, e.x + h.dx + h.w, h.y - h.r, h.y + h.r]));
    const stems = others.filter((e) => e.stemTip !== undefined && !e.crossStaff).map((e) => [e.stemX - 3, e.stemX + 3, Math.min(e.top, e.stemTip), Math.max(e.bottom, e.stemTip)]);
    const points = this.slurPoints(...shape);
    const hit = (boxes) => boxes.some(([x0, x1, y0, y1]) => points.some(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1));
    return hit(heads) ? 2 : Number(hit(stems));
  }

  /** The diamond of another voice's harmonic on the beat of a slur's end, through which it would run on its way to the other end. */
  diamondOver({ e: own }, s, up, [x, y], other) {
    const d = up ? -1 : 1;
    const met = this.staffEntries(s).find(({ diamond, voice, at }) => diamond && diamond.above === up && voice !== own.voice && Math.abs(at - own.at) < EPS
      && Math.abs(diamond.x - x) < diamond.w && d * y < d * diamond.edge && d * other[1] > d * diamond.foot);
    return met && met.diamond;
  }

  /** The outer edge of a slur: its point at t, from 0 to 1. */
  slurCurve(from, to, up, h1, h2) {
    const [x1, y1, x2, y2] = this.bow(from, to, up, h1, h2);
    return (t) => {
      const m = 1 - t;
      const [a, b, c, e] = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
      return [a * from[0] + b * x1 + c * x2 + e * to[0], a * from[1] + b * y1 + c * y2 + e * to[1], t];
    };
  }

  /** Points of that edge. */
  slurPoints(from, to, up, h1, h2) {
    const at = this.slurCurve(from, to, up, h1, h2);
    const n = Math.max(12, Math.ceil((to[0] - from[0]) / 5));
    return Array.from({ length: n + 1 }, (_, i) => at(i / n));
  }

  /** Height of the control points of a slur that has nothing in its way. */
  plainBow([xa, ya], [xz, yz], small) {
    const rise = Math.abs(yz - ya);
    const len = Math.hypot(xz - xa, rise);
    return Math.min(56, small ? 7 + len * 0.19 : Math.max(13 + len * 0.08, 6 + len * 0.185) + Math.max(0, rise - (xz - xa) * 0.25) * 0.25);
  }

  /**
   * Bend a slur until it clears the ink under it. Its middle rises first, more so on
   * the side of the obstacle, up to `top`; only then an end moves, as `ends` says
   * by the obstacle's place and by how far the first end lies further in than the last.
   * Far from its ends it keeps a good distance (`pads`) if a modest bow gives it that.
   * Null: an end would have to go beyond `limit`. If no more than `spare` is wanting it stays there.
   * An end at the tip of a stem (`tips`) may go beyond it until it is level with the other end.
   */
  fitSlur(start, stop, up, ink, { pads, top, ends, small, ease, limit = Infinity, spare = 0, tips = [] }) {
    const d = up ? -1 : 1;
    const [from, to] = ease(start, stop);
    const base = Math.min(top, this.plainBow(from, to, small));
    let [a, z, h1, h2] = [from, to, base, base];
    let p = 0;
    const worst = (c1, c2) => {
      let [hit, at] = [0, 0];
      const [x1, y1, x2, y2] = this.bow(a, z, up, c1, c2);
      const n = Math.max(12, Math.ceil((z[0] - a[0]) / 5));
      // As slurPoints, but this runs too often to make a list each time.
      for (let i = 0; i <= n; i += 1) {
        const t = i / n;
        const m = 1 - t;
        const x = m * m * m * a[0] + 3 * m * m * t * x1 + 3 * m * t * t * x2 + t * t * t * z[0];
        const y = m * m * m * a[1] + 3 * m * m * t * y1 + 3 * m * t * t * y2 + t * t * t * z[1];
        const near = Math.min(x - a[0], z[0] - x);
        if (near < 9) continue; // eslint-disable-line no-continue
        const edge = up ? ink.topIn(x - 4, x + 4) : ink.bottomIn(x - 4, x + 4);
        const tied = ink.ties && edge === (up ? ink.ties.topIn(x - 4, x + 4) : ink.ties.bottomIn(x - 4, x + 4));
        const over = tied
          ? d * ((up ? ink.ties.topIn(x, x) : ink.ties.bottomIn(x, x)) - y) + Math.min(pads[p], NEST_FAR, NEST_NEAR + near * 0.1)
          : d * (edge - y) + Math.min(pads[p], Math.max(4, near * 0.4));
        if (over > hit) [hit, at] = [over, t];
      }
      return [hit, at];
    };
    for (let k = 0; k < 90; k += 1) {
      const [hit, at] = worst(h1, h2);
      if (hit < 0.5) {
        // Something near an end lifts the bow in great steps: take back what is more than it needs.
        const bow = (part) => [h1, h2].map((h) => base + (h - base) * part);
        let [least, most] = [0, h1 > base || h2 > base ? 1 : 0];
        for (let i = 0; i < 6 && most > least; i += 1) {
          const mid = (least + most) / 2;
          if (worst(...bow(mid))[0] < 0.5) most = mid; else least = mid;
        }
        [h1, h2] = bow(most);
        break;
      }
      const last = p === pads.length - 1;
      const cap = last ? top : Math.min(top, base * MODEST + 6);
      const fresh = h1 === base && h2 === base && cap > base + 0.5;
      if (fresh && worst(cap, cap)[0] >= 0.5) { // no lower bow will do either
        if (last) [h1, h2] = [cap, cap]; else p += 1;
      } else if (Math.max(h1, h2) < cap - 0.5) {
        const [k1, k2] = [3 * (1 - at) ** 2 * at, 3 * (1 - at) * at ** 2];
        const by = Math.min(12, hit) / (k1 * k1 + k2 * k2);
        [h1, h2] = [h1 + by * k1, h2 + by * k2];
        [h1, h2] = [Math.min(cap, Math.max(h1, h2 * 0.6)), Math.min(cap, Math.max(h2, h1 * 0.6))];
      } else if (Math.min(h1, h2) < cap - 0.5) [h1, h2] = [cap, cap];
      else if (!last) { p += 1; [h1, h2] = [base, base]; }
      else {
        const [first, second] = ends(at, d * (z[1] - a[1]));
        const by = d * Math.min(12, hit);
        if (first) a = [a[0], a[1] + by];
        if (second) z = [z[0], z[1] + by];
        [a, z] = ease(a, z);
        const [da, dz] = [d * (a[1] - from[1]), d * (z[1] - to[1])];
        const most = [tips[0] ? Math.max(limit, d * (z[1] - from[1])) : limit, tips[1] ? Math.max(limit, d * (a[1] - to[1])) : limit];
        if (da > most[0] + spare || dz > most[1] + spare) return null;
        if (da > most[0] || dz > most[1]) return [[a[0], from[1] + d * Math.min(da, most[0])], [z[0], to[1] + d * Math.min(dz, most[1])], up, h1, h2];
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
      const home = ({ e, g }) => (!g && e.heads && e.notes.length ? this.outerStaff(e, q.up) : this.staves[(g?.notes[0]?.staff || e.staff).index]);
      // Half of a slur broken over two lines lies on the staff of its one note.
      const half = a !== z ? (a ? q.from : q.to) : null;
      // A stem that ends in a beam between two staves, on the slur's side.
      const tip = ({ e, g }) => !g && Boolean(e.beam && e.beam.cross) && e.stemDown !== q.up;
      const cross = half ? half.e.crossStaff || tip(half) : a && (q.from.e.crossStaff || q.to.e.crossStaff || tip(q.from) || tip(q.to) || q.from.e.staff !== q.to.e.staff || home(q.from) !== home(q.to));
      const s = half ? home(half) : cross ? home(q.from) : this.staves[q.from.e.staff.index];
      // That tip, and the way to another staff, are known once the staves are placed.
      const outer = ({ e, g }) => !g && e.split && e.value.stem && e.stemDown !== q.up;
      const wait = cross && ((half ? [half] : [q.from, q.to]).some((o) => tip(o) || outer(o)) || (!half && home(q.from) !== home(q.to)));
      const placed = ({ e, g }) => (g ? g.absX !== undefined : e.x !== undefined);
      if ((a && !placed(q.from)) || (z && !placed(q.to))) continue; // eslint-disable-line no-continue
      // `over`: what the way over a harmonic's diamond meets, when that under it is tried; -1 if that was no better.
      const run = (over) => {
        const inner = over >= 0;
        const { up } = q;
        this.useStaff(wait ? null : s);
        const A = a ? this.slurAnchor(q.from, up, true, inner) : null;
        const Z = z ? this.slurAnchor(q.to, up, false, inner) : null;
        // From a grace note to its own note or the next one: to the head, not to the stem's end.
        const small = Boolean(A && Z && this.graceSlur(q));
        if (small) this.graceAnchors(A, Z, q.from, q.to, up);
        const grace = Boolean(q.from.g && (half || small || q.to.g));
        const off = (end) => (wait ? home(end).y : 0);
        if (A) A.y += off(q.from);
        if (Z) Z.y += off(q.to);
        if (A && Z && q.to.g && graceFlag(q.to.g, up)) this.levelHook(A, Z, up);
        // An open end stands at the barline, or just clear of the signatures: nearer
        // to them when the first note is close, but never on them.
        const music = this.x0 + this.preludeW;
        const xz = Z ? Z.x : this.x1 - 3;
        const xa = A ? (Z ? A.x : Math.min(A.x, xz - SP)) : Math.max(music - SP / 2, Math.min(music, Z ? Z.x - 2 * SP : music));
        const reach = (x0, x1) => {
          const sky = new Skyline(0, this.endX + 40);
          for (const b of s.sky.boxes) if (!this.besideEnd(q, b)) sky.add(b.x0, b.x1, b.y0, b.y1);
          return up ? sky.topIn(x0, x1) : sky.bottomIn(x0, x1);
        };
        // Its height is that of the slur's note here, or higher to clear the staff and what is near.
        // A short half keeps its ends level.
        const short = xz - xa < 3 * SP;
        const open = (y, x0, x1) => {
          if (cross) {
            // Level with a note that hangs on a beam between the staves, clear of its neighbours' heads.
            const near = this.allEntries().filter((e) => e.heads && home({ e }) === s && e.x + HEAD_W > xa && e.x < xz);
            return up ? Math.min(y, ...near.map((e) => off({ e }) + this.noteEdge(e, up) - 6)) : Math.max(y, ...near.map((e) => off({ e }) + this.noteEdge(e, up) + 6));
          }
          const ink = short ? 40 : reach(x0, x1);
          return up ? Math.min(y, -6, ink - 6) : Math.max(y, 86, ink + 6);
        };
        const level = A || Z ? null : open(up ? -6 : 86, xa, xz);
        const ya = A ? A.y : level ?? open(Z.y, xa, Math.min(xz, xa + 2 * SP));
        const yz = Z ? Z.y : level ?? open(A.y, Math.max(xa, xz - 2 * SP), xz);
        const span = xz - xa;
        // Over the stem tip of a grace to its own note, and at a line break, a slur may be steep.
        // Between two staves an end at a head stays there: it would come among the notes of the other staff.
        const free = [q.from, q.to].map((end) => home(q.from) === home(q.to) || tip(end));
        const ease = (one, other) => ((small && up && !Z.beside) || half ? [one, other] : this.ease(one, other, up, free, wait));
        let [from, to] = ease([xa, ya], [xz, yz]);
        // It starts or ends outside the diamond of another voice that is in its way, and goes round it.
        const round = A && Z && !cross && !small ? [this.diamondOver(q.from, s, up, from, to), this.diamondOver(q.to, s, up, to, from)] : [];
        if (round[0]) from = [round[0].x - round[0].w - 8, from[1]];
        if (round[1]) to = [round[1].x + round[1].w + 8, to[1]];
        if (round.some(Boolean)) [from, to] = ease(from, to);
        // The end nearer an obstacle moves. Over one in the middle the slur gets level first, then
        // both its ends move. Half a slur moves its open end alone, or both.
        const ends = (at, lag) => {
          const late = at > 0.5;
          if (!half) return cross || grace || Math.abs(at - 0.5) > 0.25 ? [!late, late] : [lag > -3, lag < 3];
          const alone = !short && Boolean(a) === late;
          return [!alone || z, !alone || a];
        };
        const top = Math.min(110, cross ? 24 + span * 0.28 : grace ? 12 + span * 0.45 : 6 + Math.hypot(span, to[1] - from[1]) * 0.5);
        // An end beside a stem gives way to a neighbour's ink.
        const place = ([x, y], end, ink) => {
          if (cross || !end || !end.beside) return [x, y];
          return [x, up ? Math.min(y, ink.topIn(x - 6, x + 6) - 6) : Math.max(y, ink.bottomIn(x - 6, x + 6) + 6)];
        };
        // Under a run of small heads the slur's inner edge too keeps its distance.
        const pads = !grace ? [16, 10, 6] : q.to.g ? [10, 7] : [6, 4];
        const fit = (one, other, ink, how) => this.fitSlur(place(one, A, ink), place(other, Z, ink), up, ink, { pads, top, ends, small: grace, ease, ...how });
        // Between two hands an end stays by its note, even if the arc then meets another voice.
        // On one staff the slur's own notes come first if there is no way round all voices.
        const bend = (one, other, stacks) => {
          // By half spaces first; where that leaves no way between two staves, by the notes' own width.
          for (const others of wait ? [undefined, 2] : cross ? [undefined] : [!(Z && Z.under), false]) {
            const ink = cross ? this.crossInk(q, wait ? null : s, others, stacks) : this.slurInk(q, s, up, one, other, others, stacks);
            for (const m of round) if (m) ink.add(m.x - m.w, m.x + m.w, Math.min(m.foot, m.edge), Math.max(m.foot, m.edge));
            const shape = fit(one, other, ink, cross ? { pads: [6], limit: wait ? 3 * SP : Infinity, spare: others ? 1 : 0, tips: others ? [tip(q.from), tip(q.to)] : [] } : others ? { limit: 2 * SP } : {});
            if (shape) return { shape, ink: cross || others || (Z && Z.under) ? ink : null };
          }
          return { shape: fit(one, other, new Skyline(0, 1)), ink: null };
        };
        const under = this.underStacks(q, { s, from, to, A, Z, off, bend, ease, climbs: small });
        const shape = under || this.passBy(q, s, bend(from, to, [A, Z].flatMap((end) => (end && end.under) || [])).shape, from, to, cross ? 0 : top);
        // Steeper than a slur may be, or through a head of another voice: it goes under the
        // diamond to the note itself, if it does not meet more there.
        if (inner || (over === undefined && !cross && [A, Z].some((end) => end && end.diamond))) {
          const met = this.meetsOther(q, s, shape);
          const steep = A && Z && Math.abs(A.y - Z.y) > xz - xa && (up === (A.y < Z.y) ? A : Z).diamond;
          if (inner ? met > over : steep || met === 2) { run(inner ? -1 : met); return; }
        }
        const svg = this.slurPath(...shape, q.dashed);
        if (wait) { this.overlay.push(svg); return; }
        s.late.push(svg);
        this.slurPoints(...shape).forEach(([x1, y1], i, all) => {
          if (!i) return;
          const [x0, y0] = all[i - 1];
          s.sky.add(x0, x1, Math.min(y0, y1) - 3, Math.max(y0, y1) + 3, { voice: q.from.e.voice, at: q.from.e.at, slur: q });
        });
      };
      if (wait) this.later.push(() => run()); else run();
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
        parts.push(`<path d="M${r1(x0)} ${r1(by + hook)}V${r1(by)}H${r1(cx - w / 2 - 6)}M${r1(cx + w / 2 + 6)} ${r1(by)}H${r1(x1)}V${r1(by + hook)}" fill="none" stroke="currentColor" stroke-width="${this.pen.staff}"/>`);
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
      const cx = e.harmonic ? e.harmonic.cx : e.x + (e.rest ? 12 : e.headW / 2);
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
      const cx = e.harmonic ? e.harmonic.cx : e.x + e.headW / 2;
      const x0 = cx + (box(TRILL).x1 - box(TRILL).x0) / 2 + 4;
      const line_ = lines.find((t) => t.from === e);
      const x1 = line_ ? this.trillLine(all, line_, x0) : null;
      const sign = trillAccidental(e, cx);
      const base = this.putOrnament(s, TRILL, cx, true, Math.min(
        x1 ? s.sky.topIn(x0 + 8, x1) - 4 : Infinity,
        sign ? Math.min(-6, s.sky.topIn(sign.x0, sign.x1) - 4) - sign.y1 : Infinity,
      ));
      if (sign) {
        s.out.push(this.glyph(sign.name, sign.x, base + sign.y, TRILL_NOTE, ' class="ornament"'));
        s.sky.add(sign.x0, sign.x1, base + sign.y0, base + sign.y1);
      }
      if (x1) this.drawTrillLine(s, x0, x1, base - 10);
    }
    for (const t of lines) if (t.from.at < this.end - EPS && t.from.sys !== this) {
      const x0 = this.x0 + this.preludeW - 8;
      const x1 = this.trillLine(all, t, x0);
      if (x1) this.drawTrillLine(s, x0, x1, this.outside(s, x0, x1, true, 14)[0] + 7);
    }
    this.drawBreaths(s);
    for (const g of this.spanners.glisses.get(s.staff) || []) this.drawGliss(s, g);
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
    const next = entries.filter((e) => Math.abs(e.at - onset) < EPS).flatMap((e) => [this.leftInk(e), ...(e.ornaments.length || e.articulations.includes('fermata') ? [trillAccidental(e, e.x + (HEAD_W * e.scale) / 2)?.x0 ?? e.x - 14] : [])]);
    return Math.min(atBarline ? bar.contentEnd - 4 : Math.min(this.xAt(z), ...next) - gap, this.leftOfGraces(last, true) - gap);
  }

  /** Left edge of a note with its accidentals and the graces before it. */
  leftInk(e) { return Math.min(leftOf(e.x, e.heads || []), this.leftOfGraces(e, false)); }

  /** Both edges of a note or rest, with accidentals, ledger lines, dots, flag, graces and the breath after it. */
  inkOf(e) {
    const ink = e.heads ? headInk(e, e.scale, hasFlag(e), e.x) : [{ x0: e.x, x1: e.x + width(restGlyph(e.value)) + (e.dots ? 7 + e.dots * DOT_PITCH : 0) }];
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
    if (right) return x + Math.max(...level.map((h) => h.dx + h.w), !g && e.dots ? dotsEnd(e) : 0);
    const signs = heads.filter((h) => h.accidental && h.note.staff === n.staff && Math.abs(h.y - y) < 1.6 * SP);
    return x + Math.min(...level.map((h) => h.dx), ...signs.map((h) => signBox(h.accidental).x0));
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
      if (q.line !== 'wavy') return line(x0, y0, x1, y1, this.pen.staff, ' class="glissando"');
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
      s.out.push(`<g class="ottava">${label(y1 - 1)}<path d="M${r1(from)} ${r1(ly)}H${r1(x1)}" stroke="currentColor" stroke-width="${this.pen.staff}" stroke-dasharray="${r1((x1 - from) / parts)}" fill="none"/>${closes ? line(x1, ly, x1, ly + (above ? HOOK : -HOOK), this.pen.staff) : ''}</g>`);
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
      const after = this.allEntries().filter((e) => e.at > stop - EPS && e.heads && e.heads.some((h) => h.note.staff === s.staff));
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

  /** How far a dynamic reaches above and below its baseline. */
  dynamicInk(size) {
    if (!size.letters) return [-24, 10];
    if (!size.ink) {
      const boxes = size.letters.map((c) => box(`dyn-${c}`));
      size.ink = [Math.min(...boxes.map((b) => b.y0)), Math.max(...boxes.map((b) => b.y1))];
    }
    return size.ink;
  }

  /**
   * Dynamics close together sit side by side, never on top of each other, and
   * each stays between the barlines of its bar. Those of one beat are one mark,
   * "fmp", in the order of the song, but an accent comes before the level: "sfz p".
   */
  spreadDynamics(items) {
    const bars = this.bars.map((b, i) => [i ? b.x0 + DYN_EDGE : -Infinity, b.x1 - DYN_EDGE]);
    const by = (it, d) => { it.x0 += d; it.x1 += d; };
    for (const side of [true, false]) {
      const joined = (a, b) => Boolean(a && b) && Math.abs(a.at - b.at) < EPS;
      const accent = (it) => /^(s|r|f+z)/.test(it.el.dynamic);
      const row = items.filter((o) => o.above === side).sort((a, b) => (joined(a, b) ? accent(b) - accent(a) : a.at - b.at));
      const gap = (a, b) => (joined(a, b) ? DYN_JOIN : a.size.lean + DYN_APART);
      const push = () => row.forEach((it, i) => { if (i) by(it, Math.max(0, row[i - 1].x1 + gap(row[i - 1], it) - it.x0)); });
      const inkEnd = (it) => it.x1 + it.size.lean;
      row.forEach((it, i) => {
        if (joined(row[i - 1], it)) return;
        // Half of what follows on the same beat goes to the left of it.
        for (let k = i + 1; joined(it, row[k]); k += 1) by(it, -(row[k].x1 - row[k].x0 + DYN_JOIN) / 2);
      });
      for (const it of row) {
        const [lo, hi] = bars[it.bar];
        by(it, Math.min(0, hi - inkEnd(it)));
        by(it, Math.max(0, lo - it.x0));
      }
      // Of two too close together the first makes way, up to DYN_GIVE, then the second.
      for (let i = row.length - 2; i >= 0; i -= 1) {
        const it = row[i];
        const over = it.x1 + gap(it, row[i + 1]) - row[i + 1].x0;
        if (over > 0) by(it, -Math.min(over, DYN_GIVE, Math.max(0, it.x0 - bars[it.bar][0])));
      }
      push();
      for (let i = row.length - 1; i >= 0; i -= 1) {
        const it = row[i];
        const next = row[i + 1];
        const [lo, hi] = bars[it.bar];
        by(it, Math.max(Math.min(0, lo - it.x0), Math.min(0, hi - inkEnd(it), next ? next.x0 - gap(it, next) - it.x1 : 0)));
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
    if (it.hairpin) { const half = Math.max(...hairpinBoxes(it).map((b) => b.half)); return [-half, half]; }
    if (it.rule) return [5 - RULE_RISE, 11 - RULE_RISE];
    if (it.word) return [15 - it.word.h, 15];
    const [top, bottom] = this.dynamicInk(it.size).map((v) => v + 8);
    return it.lead ? [Math.min(top, 15 - it.lead.h), Math.max(bottom, 15)] : [top, bottom];
  }

  /** "sub." is one mark with the dynamic that it stands before, on the same baseline. */
  leadDynamics(s, items) {
    for (const { m, above, at } of s.staff.words.filter((w) => w.leads)) {
      const it = items.find((o) => !o.lead && o.above === above && Math.abs(o.at - at) < EPS);
      if (!it) continue; // eslint-disable-line no-continue
      it.lead = this.textItem(this.wordRuns(m.el));
      it.x0 -= it.lead.w + WORD_GAP;
      s.attached.add(m);
    }
  }

  /** A remark stands beside its dynamic, on the same baseline, if the next mark leaves it room and no ink pushes it out. */
  besideDynamics(s, points) {
    const d = (above) => (above ? -1 : 1);
    const level = (it) => Math.max(it.above ? DYN_LINE : 80 + DYN_LINE, d(it.above) * this.dynamicLevel(s, it, DYN_CLEAR));
    for (const { m, above, at } of s.staff.words.filter((w) => !w.leads)) {
      const same = points.filter((p) => p.above === above);
      const own = same.findLast((p) => p.size && Math.abs(p.at - at) < EPS);
      if (!own || own.held) continue; // eslint-disable-line no-continue
      const word = this.textItem(this.wordRuns(m.el));
      const x0 = Math.max(this.xAt(m.at), own.x1 + own.size.lean + WORD_GAP);
      const it = { x0, x1: x0 + word.w, word, above };
      const next = [...same.filter((p) => p.x0 > own.x0), ...s.hairpins.filter((h) => h.above === above && h.x1 > own.x1).map((h) => ({ x0: h.x0 + SP }))];
      if (it.x1 > Math.min(this.endX, ...next.map((p) => p.x0 - RULE_GAP)) || level(it) > level(own) + SP) continue; // eslint-disable-line no-continue
      points.push(it);
      s.level.set(m, it);
    }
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
      const after = l.head === l && !l.word && points.findLast((p) => p.size && p.above === l.above && p.at < l.from + EPS);
      if (after) r.x = after.x1 + after.size.lean + SP / 2;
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
    if (it.hairpin) {
      const levels = hairpinBoxes(it).map(({ x0, x1, half }) => (it.above ? Math.min(0, s.sky.topIn(x0, x1)) - gap - half : Math.max(80, s.sky.bottomIn(x0, x1)) + gap + half));
      return it.above ? Math.min(...levels) : Math.max(...levels);
    }
    const [top, bottom] = this.levelInk(it);
    const x1 = it.x1 + (it.size ? F_LEAN : 0);
    return it.above ? Math.min(0, s.sky.topIn(it.x0, x1)) - gap - bottom : Math.max(80, s.sky.bottomIn(it.x0, x1)) + gap - top;
  }

  /**
   * The heights of the marks on one side of the staff. Those next to each other
   * are one gesture and always level. Neighbouring gestures are level where that
   * takes none of them more than DYN_SHARE farther out than it has to go; then so
   * are those with others between them.
   */
  dynamicLine(s, items) {
    const { above } = items[0];
    const d = above ? -1 : 1;
    const gestures = [];
    for (const it of items) {
      const last = gestures[gestures.length - 1];
      if (last && it.x0 - last.x1 < DYN_GESTURE) { last.marks.push(it); last.x1 = Math.max(last.x1, it.x1); } else gestures.push({ x1: it.x1, marks: [it] });
    }
    // A hairpin must not reach in between two notes either, so the ink beside it counts.
    const reach = (it) => (it.hairpin ? { ...it, x0: it.x0 - SP, x1: it.x1 + SP } : it);
    const rest = above ? -Infinity : 80 + DYN_LINE;
    const deepest = (g, gap) => Math.max(rest, ...g.marks.map((it) => (it.held ? it.held.mid : d * this.dynamicLevel(s, reach(it), gap))));
    // Marks at a beam between two staves have a lowest place too. A gesture that has to go below it is level without them.
    const lowest = (g) => (g.marks.some((it) => it.held) ? Math.min(...g.marks.map((it) => (it.held ? it.held.lowest : this.lowestBetween(s, it)))) : Infinity);
    const parts = gestures.flatMap((g) => (deepest(g, DYN_CLEAR) <= lowest(g) ? [g]
      : [...g.marks.filter((it) => it.held).map((it) => ({ marks: [it], alone: true })), { marks: g.marks.filter((it) => !it.held) }])).filter((g) => g.marks.length);
    for (const g of parts) {
      g.want = g.alone ? g.marks[0].held.mid : deepest(g, DYN_CLEAR);
      g.need = g.alone ? g.want : deepest(g, DYN_TIGHT);
      g.most = Math.min(g.want + DYN_SHARE, lowest(g));
    }
    for (const g of shareHeights(shareHeights(parts).sort((p, q) => p.want - q.want))) {
      for (const it of g.marks) {
        it.mid = d * g.want;
        it.off = d * (it.mid - this.dynamicLevel(s, it, 0)); // from its own staff's ink
      }
    }
  }

  /**
   * A dynamic that only grazes deep ink beside its note, above all the
   * accidental of a low note after it, steps aside by the little it takes to
   * stand next to it, if that saves it and its gesture a drop of DYN_DROP.
   */
  stepAside(s, row) {
    const { above } = row[0];
    const d = above ? -1 : 1;
    const tries = Array.from({ length: DYN_ASIDE }, (_, i) => i + 1).flatMap((n) => [-n, n]);
    const waves = this.waves.map((w) => w.x / s.k);
    const move = (it, by) => { it.x0 += by; it.x1 += by; };
    const steps = [];
    for (const it of row) {
      if (!it.size || it.held) continue; // eslint-disable-line no-continue
      const bar = this.bars[it.bar];
      const reach = (by) => [it.x0 + Math.min(0, by), it.x1 + F_LEAN + Math.max(0, by)];
      const fits = (by) => {
        const [x0, x1] = reach(by);
        return (by < 0 ? !it.bar || x0 >= bar.x0 + 4 : x1 <= bar.x1 - 4)
          && !row.some((o) => o !== it && (by < 0 ? o.x0 < it.x0 && o.x1 + 7 > x0 : o.x0 > it.x0 && o.x0 < x1 - F_LEAN + 7))
          && !waves.some((w) => w > x0 - 10 && w < x1 + 2);
      };
      const level = (by) => d * this.dynamicLevel(s, { ...it, x0: it.x0 + by, x1: it.x1 + by }, DYN_CLEAR);
      const here = level(0);
      const [top, bottom] = this.levelInk(it);
      const least = DYN_CLEAR + (above ? bottom : 80 - top); // with no ink at all
      const by = here - least > DYN_DROP && tries.find((n) => here - level(n) > DYN_DROP && fits(n));
      if (by) steps.push({ it, by, mid: it.mid });
    }
    if (!steps.length) return;
    steps.forEach(({ it, by }) => move(it, by));
    this.dynamicLine(s, row);
    if (steps.some(({ it, mid }) => d * (mid - it.mid) > DYN_DROP)) return;
    // Something else keeps the gesture down: everything stays under its note.
    steps.forEach(({ it, by }) => move(it, -by));
    this.dynamicLine(s, row);
  }

  /**
   * The height of a dynamic next to its note while a hairpin passes outside it. It
   * stands under the note (or over it), but before a note so far out that this
   * takes DYN_DROP less, so that it does not send the hairpin after it.
   */
  besideNote(s, it, items) {
    const d = it.above ? -1 : 1;
    const level = (o) => Math.max(it.above ? DYN_LINE : 80 + DYN_LINE, d * this.dynamicLevel(s, o, DYN_CLEAR));
    const under = level(it);
    const heads = this.staffEntries(s).filter((e) => !e.rest && Math.abs(e.at - it.at) < EPS);
    if (!it.lead && heads.length) {
      const bar = this.bars[it.bar];
      const left = Math.min(...heads.map((e) => this.inkOf(e)[0])) - it.size.lean;
      for (const gap of [0.4, 0.7, 1]) {
        const x1 = left - gap * SP;
        const o = { ...it, x0: x1 - (it.x1 - it.x0), x1 };
        const free = o.x0 > (it.bar ? bar.x0 + DYN_EDGE : this.x0 + this.preludeW) && !items.some((q) => q.size && q !== it && q.above === it.above && q.x0 < it.x0 && q.x1 + q.size.lean > o.x0 - DYN_JOIN);
        if (free && under - level(o) > DYN_DROP) { Object.assign(it, { x0: o.x0, x1 }); return d * level(o); }
      }
    }
    return d * under;
  }

  /** Which bar of the line a beat lies in; what stands at its very end belongs to the last. */
  barOf(at) {
    const i = this.bars.findIndex((b) => at < b.bar.start + b.bar.beats - EPS);
    return i < 0 ? this.bars.length - 1 : i;
  }

  /** The dynamics of a staff in this system, each centred on its note. One without a side (`loose`) belongs between the staves, if there is another over this one. */
  dynamicsOf(s) {
    const items = [];
    const add = (mark, at, cx, el, above, loose) => {
      const size = dynamicSize(String(el.dynamic), el);
      items.push({ mark, home: cx + size.w / 2, x0: cx - size.w / 2, x1: cx + size.w / 2, size, el, at, above, loose, bar: this.barOf(at) });
    };
    const inner = this.instrument(s).indexOf(s) > 0;
    for (const m of this.markers(s, (el) => el.dynamic !== undefined)) {
      const loose = inner && !m.el.placement;
      add(m, m.at, this.xAt(m.at) + HEAD_W / 2, m.el, loose || m.el.placement === 'above', loose);
    }
    for (const e of this.staffEntries(s)) for (const dynamic of [].concat(e.el.dynamics || [])) add(e, e.at, e.x + HEAD_W / 2, { dynamic }, false, false);
    const once = onceEach(items);
    this.leadDynamics(s, once);
    return once;
  }

  /** Where the piece of a hairpin on this line starts and ends by its beats alone. */
  hairpinSpan(h) {
    const opens = h.from >= this.start - EPS;
    const closes = h.underGraces ? h.to < this.end - EPS : h.to <= this.end + EPS;
    return { x0: opens ? this.xAt(h.from) + 2 : this.x0 + this.preludeW - 10, x1: closes ? this.xAt(h.to, !h.underGraces) : this.x1 };
  }

  /** What the marks beside a hairpin leave of it: the one it starts from, and the one it leads to. */
  betweenMarks({ hairpin, x0, x1 }, marks) {
    const inkEnd = (p) => p.x1 + (p.size ? p.size.lean : 0);
    const span = { x0, x1 };
    const near = nearEnd(hairpin);
    for (const p of marks) {
      const early = p.at <= hairpin.from + near;
      const late = !early && p.at > hairpin.to - near;
      if (!late && inkEnd(p) > span.x0 - HAIRPIN_AFTER.gap && ((early && hairpin.type === 'diminuendo') || p.x0 < span.x0 + 14)) { span.x0 = Math.max(span.x0, inkEnd(p) + HAIRPIN_AFTER.gap); span.head = p; }
      if (!early && p.x0 < span.x1 + HAIRPIN_BEFORE.gap && (late || (p.word && p.x1 > span.x1 - 24 && p.x0 > span.x0 + 10))) { span.x1 = Math.min(span.x1, p.x0 - HAIRPIN_BEFORE.gap); span.tail = p; }
    }
    return span;
  }

  /** How long the piece of a hairpin on this line would be beside the given dynamics. */
  hairpinRoom(hairpin, marks) {
    this.useStaff(this.staves[hairpin.staff.index]);
    const row = marks.filter((m) => m.at > this.start - EPS && m.at < this.end - EPS).sort((a, b) => a.at - b.at).map((m) => {
      const size = dynamicSize([].concat(m.el.dynamic ?? m.el.dynamics).join(''), m.el);
      const cx = this.xAt(m.at) + HEAD_W / 2;
      return { at: m.at, size, x0: cx - size.w / 2, x1: cx + size.w / 2 };
    });
    const { x0, x1, head, tail } = this.betweenMarks({ hairpin, ...this.hairpinSpan(hairpin) }, row);
    return this.offBarline(x1) - x0 + (head ? HAIRPIN_AFTER.gap - HAIRPIN_AFTER.least : 0) + (tail ? HAIRPIN_BEFORE.gap - HAIRPIN_BEFORE.least : 0);
  }

  /** An end of a hairpin that would lie on a barline, or right beside it, moves off it. */
  offBarline(x, side = -1) {
    const b = this.bars.find((q) => x > q.x1 - q.size.barlineW / this.k - HAIRPIN_EDGE && x < q.x1 + HAIRPIN_EDGE);
    if (!b) return x;
    return side < 0 ? b.x1 - b.size.barlineW / this.k - HAIRPIN_EDGE : b.x1 + HAIRPIN_EDGE;
  }

  /**
   * Places the hairpins on one side of a staff, in the order of time, between the
   * marks at their ends and the barlines. Where one would get too short, all of them
   * come closer together and run on past their own ends; then the marks step aside.
   * One that is to hold a word needs more, unless there is no such room.
   */
  fitHairpins(hairpins, marks) {
    const inkEnd = (p) => p.x1 + (p.size ? p.size.lean : 0);
    const row = hairpins.map((h) => {
      const { x0, x1, head, tail } = this.betweenMarks(h, marks);
      const it = { ...h, x0, x1: this.offBarline(x1), least: (this.holdsWord(h) && h.hairpin.least) || HAIRPIN_LEAST };
      if (this.offBarline(x0, 1) < it.x1 - HAIRPIN_LEAST) it.x0 = this.offBarline(x0, 1);
      const first = this.bars.findLast((b, i) => i && b.x0 < x0);
      const last = this.bars.find((b) => b.x1 > it.x1);
      it.walls = [first ? first.x0 + HAIRPIN_EDGE : this.x0 + this.preludeW - 10, this.offBarline(last ? last.x1 : this.x1)];
      it.left = head || marks.findLast((p) => p !== tail && inkEnd(p) <= x0);
      it.right = tail || marks.find((p) => p !== head && p.x0 >= x1);
      return it;
    });
    // The earliest end and the latest start that leave every one its least length.
    const measure = () => {
      row.forEach((it, i) => {
        it.low = Math.max(it.walls[0], i ? row[i - 1].soonest + HAIRPIN_APART : -Infinity, it.left ? inkEnd(it.left) + HAIRPIN_AFTER.least : -Infinity);
        it.soonest = it.low + it.least;
      });
      [...row].reverse().forEach((it, i, all) => {
        it.high = Math.min(it.walls[1], i ? all[i - 1].latest - HAIRPIN_APART : Infinity, it.right ? it.right.x0 - HAIRPIN_BEFORE.least : Infinity);
        it.latest = it.high - it.least;
      });
    };
    measure();
    for (const it of row) {
      for (const [p, d] of [[it.left, -1], [it.right, 1]]) {
        if (it.low <= it.latest || !p || !p.size || p.held) continue; // eslint-disable-line no-continue
        const free = d < 0 ? p.x0 - HAIRPIN_BEFORE.least - Math.max(...row.filter((o) => o.right === p).map((o) => o.soonest)) : Infinity;
        const by = d * Math.max(0, Math.min(it.low - it.latest, free, this.asideRoom(p, d, marks)));
        p.x0 += by;
        p.x1 += by;
        measure();
      }
    }
    if (row.some((it) => it.low > it.latest)) { row.forEach((it) => { it.least = HAIRPIN_LEAST; }); measure(); }
    row.forEach((it, i) => {
      it.x0 = Math.max(it.low, i ? row[i - 1].x1 + HAIRPIN_APART : -Infinity, Math.min(it.x0, it.latest));
      it.x1 = Math.max(it.x0 + HAIRPIN_CRUMB, Math.min(it.high, Math.max(it.x1, it.x0 + it.least)));
    });
    return row;
  }

  /** How far (half) a hairpin has to open for ink at a..z that reaches `half` up and down. */
  openingFor(it, a, z, half) {
    const grows = it.hairpin.type === 'crescendo';
    const [narrow] = hairpinEnds(it).sort((p, q) => p - q);
    const along = grows ? a - it.x0 : it.x1 - z; // from the narrow end to that ink
    if (along <= 0) return Infinity;
    return Math.max(HAIRPIN, half + INSIDE.clear, narrow + ((half + INSIDE.least - narrow) * (it.x1 - it.x0)) / along);
  }

  /** The same for a dynamic in the last third towards the open end; undefined for others, and for a sforzando, which belongs to its note. */
  mouthFor(it, p) {
    const grows = it.hairpin.type === 'crescendo';
    const part = ((p.x0 + p.x1 + p.size.lean) / 2 - it.x0) / (it.x1 - it.x0);
    if ((grows ? part : 1 - part) < 2 / 3 || !(grows || it.opens) || /[sz]/.test(p.el.dynamic)) return undefined;
    return Math.max(...this.letterInk(p).map(({ x0, x1, half }) => this.openingFor(it, x0, x1, half)));
  }

  /** The ink of a dynamic in boxes, from the middle of its line up and down. An f leans: its foot is on the left, its hook on the right. */
  letterInk({ x0, x1, size, lead }) {
    if (!size.letters || lead) return [{ x0, x1: x1 + size.lean, half: Math.max(...this.levelInk({ size, lead }).map(Math.abs)) }];
    let x = x0 - box(`dyn-${size.letters[0]}`).x0;
    return size.letters.flatMap((c) => {
      const b = box(`dyn-${c}`);
      const [left, right, up, down] = [x + b.x0, x + b.x1, Math.abs(b.y0 + 8), Math.abs(b.y1 + 8)];
      x += dynamicAdvance(c);
      const hook = left + ((right - left) * 2) / 3;
      return c === 'f' ? [{ x0: left, x1: hook, half: down }, { x0: hook, x1: right, half: up }] : [{ x0: left, x1: right, half: Math.max(up, down) }];
    });
  }

  /**
   * A hairpin with a dynamic inside. In the last third towards the open end the
   * dynamic stands in the opening. Farther in, or if that would open it too far, it
   * interrupts the hairpin. Where that would leave crumbs, a diminuendo starts
   * from the dynamic near its start, and any other dynamic stands between the
   * notes and the hairpin (`inner`): a crescendo that went no farther than to a
   * dynamic would say something else.
   */
  aroundDynamic(it, items) {
    const inkEnd = (p) => p.x1 + p.size.lean;
    const p = it.held ? null : items.find((o) => o.size && !o.held && o.above === it.above && o.x0 < it.x1 && inkEnd(o) > it.x0);
    if (!p) return [it];
    const past = { ...it, x0: Math.max(it.low, Math.min(it.x0, p.x0 - INSIDE.end)), x1: Math.min(it.high, Math.max(it.x1, inkEnd(p) + INSIDE.end)) };
    const roomy = [past, it].find((q) => this.mouthFor(q, p) <= HAIRPIN_WIDEST);
    if (roomy) { p.within = true; return [{ ...roomy, open: this.mouthFor(roomy, p) }]; }
    const [end, start] = [p.x0 - HAIRPIN_BEFORE.gap, inkEnd(p) + HAIRPIN_AFTER.gap];
    const fits = (q) => q.x1 - q.x0 >= HAIRPIN_LEAST;
    const pieces = [{ ...it, x1: end, closes: false }, { ...it, x0: start, opens: false }];
    if (pieces.every(fits)) return [pieces[0], ...this.aroundDynamic(pieces[1], items)];
    const later = { ...pieces[1], opens: it.opens };
    if (it.hairpin.type === 'diminuendo' && this.mouthFor(it, p) && fits(later)) return this.aroundDynamic(later, items);
    p.inner = true;
    return [it];
  }

  /** Whether this piece of a hairpin is the one with its word, and shows its open end. */
  holdsWord({ hairpin: { type, word }, opens, held }) {
    return Boolean(word) && !held && (type === 'crescendo' || opens) && word.at > this.start - EPS && word.at < this.end - EPS;
  }

  /** The word of a hairpin stands in its opening, clear of the barlines, where the hairpin is long enough for it. */
  holdWord(s, it) {
    const { word: m, type } = it.hairpin;
    if (!this.holdsWord(it) || m.staff !== s.staff || it.open || it.above !== wordsAbove(m.el)) return;
    const { w, top, bottom } = plainWords(m.el);
    const grows = type === 'crescendo';
    let x = grows ? it.x1 - INSIDE.least - w : it.x0 + INSIDE.least;
    const wall = this.bars.filter((b) => b.size.barlineW).map((b) => b.x1).find((bx) => bx > x - INSIDE.least && bx < x + w + INSIDE.least);
    if (wall) x = grows ? wall - INSIDE.least - w : wall + INSIDE.least;
    const open = this.openingFor(it, x, x + w, (bottom - top) / 2);
    if (open > HAIRPIN_WIDEST + EPS) return;
    Object.assign(it, { open, inside: { x, drop: -(top + bottom) / 2, svg: this.textItem(this.wordRuns(m.el)).svg } });
    s.attached.add(m);
  }

  /** How far a dynamic may step to one side: up to DYN_GIVE off its note, not over a barline or another mark. */
  asideRoom(p, d, marks) {
    const bar = this.bars[p.bar];
    const off = d * (p.x1 - p.home);
    const wall = d > 0 ? bar.x1 - DYN_EDGE - p.x1 - p.size.lean : p.x0 - (p.bar ? bar.x0 + DYN_EDGE : -Infinity);
    const others = marks.filter((o) => o !== p && d * (o.x0 - p.x0) > 0).map((o) => (d > 0 ? o.x0 - p.x1 - p.size.lean : p.x0 - o.x1 - (o.size ? o.size.lean : 0)) - DYN_APART);
    return Math.max(0, Math.min(DYN_GIVE - off, wall, ...others));
  }

  /** The hairpins of a staff in this system, as far as their own times take them. */
  hairpinsOf(s) {
    const inner = this.instrument(s).indexOf(s) > 0;
    const list = [];
    for (const h of this.spanners.hairpins.get(s.staff) || []) {
      const [from, to] = [h.shownFrom, h.shownTo];
      const goesOn = to > this.start + EPS || (h.underGraces && to === h.to && to > this.start - EPS);
      if (from >= this.end - EPS || !goesOn) continue; // eslint-disable-line no-continue
      const loose = inner && Boolean(h.loose);
      list.push({
        mark: h, hairpin: h, from: h.from, to, ...this.hairpinSpan(h), opens: from >= this.start - EPS, closes: to <= this.end + EPS, above: h.above || loose, loose,
      });
    }
    return list;
  }

  drawDynamics(s) {
    // The same mark twice at one spot is printed once.
    const items = onceEach(s.dynamics);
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
    // No room at a beam between two staves: the mark goes below the lower one.
    const lower = () => this.staves[this.crossBeams.find((c) => c.upper === s.staff.index).lower];
    for (const it of items.filter((q) => !q.above)) {
      const room = this.roomBetween(s, it, items.filter((o) => o !== it && !o.above), it.before);
      if (room) { this.takeRoom(it, room); continue; } // eslint-disable-line no-continue
      items.splice(items.indexOf(it), 1);
      lower().dynamics.push(it);
    }
    this.levelWords(s, items);
    this.besideDynamics(s, items);
    const points = items.filter((it) => !it.apart);
    const placed = [true, false].flatMap((above) => {
      const beside = (o) => o.above === above;
      return this.fitHairpins(s.hairpins.filter(beside).sort((a, b) => a.from - b.from), points.filter(beside).sort((a, b) => a.x0 - b.x0));
    });
    for (const it of placed) {
      for (const w of waves(it.above)) if (it.closes && it.x1 > w - 10 && it.x1 < w + 40 && it.x0 < w - 26) it.x1 = w - 10;
      const room = it.above ? it : this.roomBetween(s, it, []);
      if (!room) { lower().hairpins.push({ ...it, ...this.hairpinSpan(it.hairpin) }); continue; } // eslint-disable-line no-continue
      this.takeRoom(it, room);
      const pieces = this.aroundDynamic(it, items);
      if (pieces.length === 1) this.holdWord(s, pieces[0]);
      items.push(...pieces);
    }
    // A word inside a hairpin goes outside it, and its dashes with it.
    for (const it of items) if (it.word) it.apart = it.apart || items.some((h) => h.hairpin && h.above === it.above && h.x0 < it.x0 && h.x1 - 14 >= it.x0);
    items.push(...this.levelRules(s, items));
    // A dynamic that does not fit into its hairpin comes first, next to the notes.
    for (const it of items.filter((q) => q.inner)) {
      it.mid = this.besideNote(s, it, items);
      this.drawDynamic(s, it);
      it.done = true;
    }
    // Marks that lie over each other cannot share a line: the later one goes outside.
    items.sort((a, b) => a.x0 - b.x0);
    const rows = [true, false].map((above) => {
      const row = { line: [], over: [] };
      let end = -Infinity;
      for (const it of items) {
        if (it.above !== above || it.mid !== undefined) continue; // eslint-disable-line no-continue
        if (!it.apart && (it.within || it.x0 > end - 14)) { row.line.push(it); end = Math.max(end, it.x1); } else row.over.push(it);
      }
      return row;
    });
    for (const { line: row } of rows) if (row.length) { this.dynamicLine(s, row); this.stepAside(s, row); }
    s.levelMarks = rows[1].line;
    items.filter((it) => it.mid !== undefined && !it.done).forEach((it) => this.drawDynamic(s, it));
    for (const it of rows.flatMap((r) => r.over)) {
      if (it.done) continue; // eslint-disable-line no-continue
      // A word outside the line keeps its dashes.
      const group = it.word ? [it, ...rows.flatMap((r) => r.over).filter((o) => o.rule && o.own === it)] : [it];
      const levels = group.map((o) => (o.held ? o.held.mid : this.dynamicLevel(s, o, o.rule ? RULE_CLEAR : 7)));
      const mid = it.above ? Math.min(...levels) : Math.max(...levels);
      group.forEach((o) => { o.mid = mid; o.done = true; this.drawDynamic(s, o); });
    }
  }

  drawDynamic(s, it) {
    const { mid } = it;
    const ink = { ...LABEL, off: it.off };
    if (it.hairpin) {
      const [a, z] = hairpinEnds(it);
      s.out.push(`<path class="hairpin" d="M${r1(it.x0)} ${r1(mid - a)}L${r1(it.x1)} ${r1(mid - z)}M${r1(it.x0)} ${r1(mid + a)}L${r1(it.x1)} ${r1(mid + z)}" fill="none" stroke="currentColor" stroke-width="${this.pen.wedge}"/>`);
      if (it.inside) s.out.push(`<g class="text" transform="translate(${r1(it.inside.x)} ${r1(mid + it.inside.drop)})">${it.inside.svg}</g>`);
      for (const { x0, x1, half } of hairpinBoxes(it)) s.sky.add(x0, x1, mid - half, mid + half, ink);
      return;
    }
    const y = mid + 8;
    if (it.rule) { this.drawRule(s, { ...this.ruleSpan(it.rule), x: it.x0, x1: it.x1 }, y); return; }
    const write = (word, x) => {
      s.out.push(`<g class="text" transform="translate(${r1(x)} ${r1(y)})">${word.svg}</g>`);
      s.sky.add(x, x + word.w, y + 7 - word.h, y + 7, ink);
    };
    if (it.word) { write(it.word, it.x0); return; }
    if (it.lead) write(it.lead, it.x0);
    const x0 = it.x0 + (it.lead ? it.lead.w + WORD_GAP : 0);
    const { niente } = it.size;
    if (niente) s.out.push(this.letters(it.el.dynamic, x0, mid + niente.half, niente.px, { attrs: ' class="dynamic"', italic: niente.italic, bold: niente.bold }));
    else if (it.size.text) s.out.push(`<text class="dynamic" x="${r1(x0)}" y="${r1(y)}" font-size="32" font-weight="bold" font-style="italic">${esc(it.el.dynamic)}</text>`);
    else {
      let x = x0 - box(`dyn-${it.size.letters[0]}`).x0;
      s.out.push(`<g class="dynamic" data-dynamic="${esc(it.el.dynamic)}">${it.size.letters.map((c) => { const g = this.glyph(`dyn-${c}`, x, y); x += dynamicAdvance(c); return g; }).join('')}</g>`);
    }
    const [top, bottom] = this.dynamicInk(it.size);
    s.sky.add(x0, it.x1, y + top, y + bottom, ink);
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
    return { h: top + 15, side: 8, svg: `${parts.join('')}<rect x="-7" y="${r1(-top - 6)}" width="${r1(w + 14)}" height="${r1(top + 14)}" fill="none" stroke="currentColor" stroke-width="${this.pen.staff}"/>` };
  }

  /**
   * A flat, sharp or natural in a text, its ink from `x` on: half way up the
   * capitals beside it, but no lower than their descenders reach.
   */
  sign(name, x, y, size, letters = size) {
    const k = Math.round(signScale(size) * 1000) / 1000;
    const b = box(name);
    const rise = Math.max((CAPITAL * letters + (b.y0 + b.y1) * k) / 2, b.y1 * k - DESCENT);
    return { svg: this.glyph(name, x - b.x0 * k, y - rise, k), top: rise - b.y0 * k };
  }

  /** Letters from `x` on, with the signs among them. With `end` their right edges keep their places in any face. */
  letters(text, x, y, size, { attrs = '', end = false, ...style } = {}) {
    let at = x;
    return text.split(SIGNED).filter(Boolean).map((part) => {
      const from = at;
      at += textWidth(part, size, style);
      if (SIGNS[part]) return this.sign(SIGNS[part], from + LETTER_GAP * size, y, size).svg;
      return `<text${attrs} x="${r1(end ? at : from)}" y="${r1(y)}" font-size="${r1(size)}"${end ? ' text-anchor="end"' : ''}${style.italic ? ' font-style="italic"' : ''}${style.bold ? ' font-weight="bold"' : ''} xml:space="preserve">${esc(part)}</text>`;
    }).join('');
  }

  textLine(runs) {
    let x = 0;
    const parts = [];
    let top = 0;
    let enclosure = false;
    const nameOf = (r) => TEXT_GLYPHS[r.glyph] || r.glyph.replace(/^note(?=(Whole|Half|Quarter|8th|16th))/, 'metNote');
    const isSign = (r) => Boolean(r && r.glyph) && Object.values(SIGNS).includes(nameOf(r));
    // A sign with a blank of its own before it stands at its letter all the same.
    const inked = runs.filter((r, i) => r.glyph || r.text.trim() || !isSign(runs[i + 1]));
    const words = inked.find((r) => !r.glyph && r.text.trim());
    for (const r of inked) {
      const size = typeSize(r);
      if (isSign(r)) {
        const own = typeSize(r, 4 * SP);
        const from = x && x + LETTER_GAP * own;
        const sign = this.sign(nameOf(r), from, 0, own, words && typeSize(words));
        parts.push(sign.svg);
        x = from + width(nameOf(r)) * signScale(own);
        top = Math.max(top, sign.top);
        continue; // eslint-disable-line no-continue
      }
      top = Math.max(top, size * 0.72);
      if (r.glyph) {
        const name = nameOf(r);
        if (GLYPHS[name]) {
          const k = /^ottava/.test(name) ? OTTAVA : size / 40 * (/^met|segno|coda/.test(name) ? 0.7 : 1);
          const b = box(name);
          const y = /^(accidental|notehead)/.test(name) ? -size * 0.3 : name === 'metAugmentationDot' ? -4 : /segno|coda/.test(name) ? -b.y1 * k : 0;
          const pad = /^arrowhead/.test(name) ? size * 0.156 : 0; // clear on both sides, on top of the space the text has
          parts.push(this.glyph(name, x + pad - b.x0 * k, y, k));
          x += (b.x1 - b.x0) * k + (2 * pad || 4);
          top = Math.max(top, -(b.y0 * k + y));
        }
        continue; // eslint-disable-line no-continue
      }
      const text = r.text.replace(/\s+/g, ' ');
      if (r.enclosure) enclosure = true;
      parts.push(this.letters(text, x, 0, size, { italic: r.italic, bold: r.bold }));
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
    const base = above ? Math.min(...wants) : Math.max(...wants);
    // Words that would run right into the ink of the next note stand clear over it (or under it).
    const beside = row.filter((t) => t.item).flatMap(({ x1, item }) => s.sky.boxes
      .filter((b) => !b.label && b.x0 > x1 - 2 && b.x0 < x1 + WORD_AIR && b.y0 < base + 7 && b.y1 > base + 7 - item.h)
      .map((b) => (above ? b.y0 - pad - 7 : b.y1 + pad + item.h - 7)));
    return above ? Math.min(base, ...beside) : Math.max(base, ...beside);
  }

  drawRule(s, t, base) {
    const y = base - RULE_RISE;
    const weight = this.pen.staff;
    const hooks = this.hooks(t).map(([x, down]) => line(x, y, x, y + (down ? HOOK : -HOOK), weight) + (s.sky.add(x - 2, x + 2, y - (down ? 0 : HOOK), y + (down ? HOOK : 0), LABEL) || ''));
    s.out.push(line(t.x, y, t.x1, y, weight, t.l.dash === 'solid' ? '' : dashes(t.x1 - t.x)) + hooks.join(''));
    s.sky.add(t.x, t.x1, y - 3, y + 3, LABEL);
  }

  drawRow(s, row, name, floor, pad, base = this.placeRow(s, row, floor, pad)) {
    for (const t of row) {
      if (t.item) {
        s.out.push(`<g class="${name}" transform="translate(${r1(t.x)} ${r1(base)})">${t.item.svg}</g>`);
        s.sky.add(t.x - t.item.side, t.x1 + t.item.side, base + 7 - t.item.h, base + 7 + (t.item.side ? 2 : 0), LABEL);
      } else this.drawRule(s, t, base);
    }
  }

  drawTexts(s) {
    const items = [];
    for (const m of this.markers(s, (el) => (el.text !== undefined || el.expression !== undefined || el.tempoChange !== undefined) && !el.system)) {
      if (m.sign || s.attached.has(m) || s.level.has(m)) continue; // eslint-disable-line no-continue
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
    const rules = (this.spanners.lines.get(s.staff) || []).filter((l) => !l.system && !l.level && !l.sign && !this.isPedal(s, l) && l.from < this.end - EPS && l.to > this.start + EPS).map((l) => this.ruleSpan(l));
    // Words about the pedal, with their dashes, wait for its row.
    const staves = this.pedalStaves(s);
    const lowest = staves.length > 1 && staves.filter((t) => !t.hidden).pop() === s;
    const pedalled = (t) => {
      const m = t.item ? t.m : t.l.head.word;
      return lowest && m && !t.above && PEDALLING.test(wordsOf(m.el));
    };
    s.pedalWords = [];
    for (const row of this.textRows(marks, rules)) if (row.some(pedalled)) s.pedalWords.push(row); else this.drawRow(s, row, 'text');
  }

  /** The staves of the instrument that a staff belongs to, hidden ones too. A brace may also join players, who then have a name each. */
  instrument(s) {
    const group = this.model.groups.find((g) => g.instrument && s.staff.voices.some((v) => g.voiceIds.includes(v.id)));
    const staves = group ? this.staves.filter((t) => t.staff.voices.some((v) => group.voiceIds.includes(v.id))) : [s];
    return staves.filter((t) => t.staff.name).length > 1 ? [s] : staves;
  }

  pedalStaves(s) { return pedalStaves(this.model, s.staff).map((t) => this.staves[t.index]); }

  /** A bracket with both hooks up, under a keyboard instrument, is a line of pedalling. */
  isPedal(s, l) {
    return !l.above && !l.system && l.dash === 'solid' && l.begin === 'up' && l.end === 'up' && this.pedalStaves(s).length > 1;
  }

  /**
   * One row of pedalling, signs, brackets and words, under the lowest staff of
   * the instrument. It lies outside all other marks there, and never nearer the
   * staff than the dynamics, which it stands beside where it finds room.
   */
  drawPedals(s) {
    const mine = this.pedalStaves(s);
    if (mine.filter((t) => !t.hidden).pop() !== s) return;
    const signs = mine.flatMap((t) => this.markers(t, (el) => el.pedal === 'start' || el.pedal === 'stop'))
      .map((m) => ({ m, at: m.at, x: this.xAt(m.at), stop: m.el.pedal === 'stop', name: pedalGlyph(m.el), glyphW: pedalWidth(m.el), word: m.word && this.textItem(this.wordRuns(m.word.el)) }))
      .sort((a, b) => (Math.abs(a.at - b.at) < EPS ? b.stop - a.stop : a.at - b.at));
    signs.forEach((g) => { g.w = g.glyphW + (g.word ? PEDAL_GAP + g.word.w : 0); });
    // Signs side by side: a release gives way to the left, then the next sign to the right.
    signs.forEach((g, i) => { const next = signs[i + 1]; if (g.stop && next) g.x = Math.max(g.x - 1.5 * SP, Math.min(g.x, next.x - g.w - PEDAL_GAP)); });
    let end = -Infinity;
    for (const g of signs) { g.x = Math.max(g.x, end); end = g.x + g.w + PEDAL_GAP; }
    end = this.endX + PEDAL_GAP;
    for (const g of [...signs].reverse()) { g.x = Math.min(g.x, end - PEDAL_GAP - g.w); end = g.x; }
    const lines = (pick) => mine.flatMap((t) => (this.spanners.lines.get(t.staff) || []).filter((l) => pick(t, l) && l.from < this.end - EPS && l.to > this.start + EPS))
      .sort((a, b) => a.from - b.from).map((l) => this.ruleSpan(l));
    const spans = lines((t, l) => this.isPedal(t, l));
    const taken = [...spans];
    const held = lines((t, l) => l.sign).map((r) => {
      const own = signs.find((g) => g.m === r.l.sign);
      const x = own ? own.x + own.w + (own.word ? RULE_GAP : PEDAL_GAP) : r.x;
      return [{ ...r, x: own && r.l === r.l.head ? x : Math.max(r.x, x) }];
    });
    const words = [...held.filter((row) => this.fitPedalWords(row, signs, taken)), ...s.pedalWords.filter((row) => this.fitPedalWords(row, signs, taken) || this.drawRow(s, row, 'text'))];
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
      ...signs.map((g) => ({ x0: g.x - PEDAL_GAP, x1: g.x + g.glyphW + PEDAL_GAP, h: -box(g.name).y0 * PEDAL })),
      ...signs.filter((g) => g.word).map((g) => ({ x0: g.x + g.glyphW, x1: g.x + g.w + PEDAL_GAP, h: g.word.h - 7 })),
      ...rules.flatMap((r) => [{ x0: r.x, x1: r.x1, h: 2 }, ...this.hooks(r).map(([x]) => ({ x0: x - PEDAL_GAP, x1: x + PEDAL_GAP, h: HOOK }))]),
    ];
    if (!items.length && !words.length) return;
    // Level with the dynamics beside its marks, or lower.
    const beside = s.levelMarks.filter((it) => items.some((t) => t.x0 < it.x1 + DYN_GESTURE && t.x1 > it.x0 - DYN_GESTURE));
    const y = Math.max(88 + DYN_LINE, ...beside.map((it) => it.mid + 8), ...words.map((row) => this.placeRow(s, row, 0, ROW_GAP)), ...items.map((t) => s.sky.bottomIn(t.x0, t.x1) + ROW_GAP + t.h));
    for (const g of signs) {
      s.out.push(this.glyph(g.name, g.x, y, PEDAL, ' class="pedal"'));
      s.sky.add(g.x, g.x + g.glyphW, y + box(g.name).y0 * PEDAL, y, LABEL);
      if (g.word) this.drawRow(s, [{ x: g.x + g.w - g.word.w, x1: g.x + g.w, item: g.word }], 'text', 0, 0, y);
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
    const here = (e) => e.sys === this;
    const rows = s.staff.syllables.filter((y) => here(y.e) || y.held.some(here));
    if (!rows.length) return;
    const size = this.model.lyricSize;
    const barline = this.x1 - this.bars[this.bars.length - 1].size.barlineW / this.k;
    const base = Math.max(88, s.sky.bottomIn(this.x0, this.endX)) + size * 0.8;
    for (let v = 0; v <= Math.max(...rows.map((y) => y.verse)); v += 1) {
      const y = base + v * size * 1.1;
      const row = rows.filter((a) => a.verse === v);
      row.forEach((syllable, i) => {
        const { e, text, hyphen } = syllable;
        const next = row[i + 1] && row[i + 1].e.x + row[i + 1].x;
        const x = e.x + syllable.x;
        const to = x + syllable.w;
        if (here(e)) {
          const [at, anchor] = syllable.held.length ? [x, 'start'] : [x + syllable.w / 2, 'middle'];
          s.out.push(`<text class="lyric" x="${r1(at)}" y="${r1(y)}" font-size="${r1(size)}" text-anchor="${anchor}">${esc(text)}</text>`);
        }
        if (hyphen) this.drawHyphens(s, to, next === undefined ? barline : next, y - size * 0.23);
        else if (syllable.held.length) this.drawExtender(s, syllable, to, next === undefined ? barline : next, y);
      });
      s.sky.add(this.x0, this.x1, y - size * 0.7, y + size * 0.22, LABEL);
    }
  }

  drawHyphens(s, from, to, y) {
    const half = this.model.lyricSize * 0.12;
    if (to - from < 3 * half) return;
    const n = Math.max(1, Math.floor((to - from) / 130));
    for (let k = 0; k < n; k += 1) {
      const x = from + ((to - from) * (k + 0.5)) / n;
      s.out.push(line(x - half, y, x + half, y, half / 2));
    }
  }

  /** The line after a held syllable, or what this system has of it. `from` is the end of the word, `limit` where the next one or the barline stands. */
  drawExtender(s, { e, held }, from, limit, y) {
    const mine = held.filter((o) => o.sys === this);
    const last = mine[mine.length - 1];
    const starts = e.sys === this;
    const goesOn = held[held.length - 1].at > this.end - EPS;
    const x0 = starts ? from + EXTENDER.gap : mine[0].x - EXTENDER.lead;
    const x1 = Math.min(limit - EXTENDER.clear, goesOn ? Infinity : last.x + Math.max(HEAD_W * last.scale, ...last.heads.map((h) => h.dx + h.w)));
    if (x1 - x0 < (starts && !goesOn ? EXTENDER.least : 1)) return;
    s.out.push(line(x0, y - EXTENDER.rise, x1, y - EXTENDER.rise, Math.max(EXTENDER.weight, this.pen.staff), ' class="extender"'));
  }

  drawEndings(s) {
    let open = null;
    const close = (x1, hook) => {
      const x0 = open.x;
      const [y0, y1] = this.outside(s, x0, x1, true, 40, 6, 20);
      s.out.push(`<path class="ending" d="M${r1(x0 + 1)} ${open.start ? r1(y1) : r1(y0)}${open.start ? `V${r1(y0)}` : ''}H${r1(x1)}${hook ? `V${r1(y1)}` : ''}" fill="none" stroke="currentColor" stroke-width="${this.pen.staff}"/>${open.start ? `<text x="${r1(x0 + 9)}" y="${r1(y0 + 28)}" font-size="28">${esc(open.label)}</text>` : ''}`);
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

  /** The bar number at the start of the line, unless every bar has one. */
  drawLineNumber(top) {
    if (!this.options.measureNumbers || this.model.song.measureNumbers || this.isFirst) return;
    const { size, rise, side, clear } = LINE_NUMBER;
    const n = numberOf(this.bars[0]);
    const x = this.x0 + side;
    const [, y] = this.outside(top, x, x + textWidth(n, size), true, size * CAPITAL, clear, rise);
    top.out.push(`<text class="measure-number" x="${r1(x)}" y="${r1(y)}" font-size="${r1(size)}">${esc(n)}</text>`);
  }

  /**
   * A number for every bar but the first, where the song asks for it: one row
   * along the outside of the system. Bars too short for theirs leave some out.
   */
  drawBarNumbers() {
    const place = this.model.song.measureNumbers;
    if (!this.options.measureNumbers || !place) return;
    const above = place === 'above';
    const s = above ? this.shown()[0] : this.shown().pop();
    this.useStaff(s);
    const { size, rise, drop, clear, apart } = BAR_NUMBER;
    const height = size * CAPITAL;
    const numbers = [];
    let y = above ? -rise : 80 + drop;
    let free = -Infinity;
    for (const b of this.bars) {
      const n = numberOf(b);
      const x = this.middleOf(b);
      const half = textWidth(n, size) / 2;
      if (!b.bi || x - half < free) continue; // eslint-disable-line no-continue
      free = x + half + SP;
      const span = [x - half - clear, x + half + clear];
      y = above ? Math.min(y, s.sky.topIn(...span) - clear) : Math.max(y, s.sky.bottomIn(...span) + clear + height);
      numbers.push({ n, x, half });
    }
    for (const { n, x, half } of numbers) {
      s.out.push(`<text class="measure-number" x="${r1(x)}" y="${r1(y)}" font-size="${r1(size)}" text-anchor="middle">${esc(n)}</text>`);
      s.sky.add(x - half, x + half, y - height - (above ? apart : 0), y + (above ? 0 : apart));
    }
  }

  /** Tempo, rehearsal letters and the number of the line's first bar: once, above the top staff. */
  drawSystemMarks(top) {
    this.drawLineNumber(top);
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

  /** What two neighbours are to each other: parts of one 'instrument', players of one 'family', or 'strangers'; else just 'players'. */
  kinship(up, s) {
    if (this.instrument(up).includes(s)) return 'instrument';
    const holds = ({ a, z }, t) => a <= t.staff.index && t.staff.index <= z;
    const groups = groupSpans(this.model.groups, this.model.staves).filter((g) => holds(g, up) || holds(g, s));
    if (groups.some((g) => holds(g, up) && holds(g, s))) return 'family';
    // A piano or a single bracketed staff is no family.
    return groups.some(({ a, z }) => !this.instrument(this.staves[a]).includes(this.staves[z])) ? 'strangers' : 'players';
  }

  /** The least distance from one staff to the next. */
  floorBetween(up, s) {
    return 80 * up.k + (this.instrument(up).includes(s) ? this.options.braceGap : this.options.staffGap);
  }

  /** The distance that the ink of two neighbours asks for. */
  inkBetween(up, s) {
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
    if (crossed.length) return need;
    const labels = (t) => t.sky.boxes.filter((b) => b.label).map((b) => ({ x0: b.x0 * t.k, x1: b.x1 * t.k, y0: b.y0 * t.k, y1: b.y1 * t.k, off: (b.off || 0) * t.k }));
    const over = labels(up).filter((b) => b.y1 > 80 * up.k);
    const under = labels(s).filter((b) => b.y0 < 0);
    // A mark that stands far from its own ink must not come nearer to that of the next staff.
    for (const a of over) need = Math.max(need, a.y1 + Math.min(a.off, MARK_CLEAR) - s.sky.topIn(a.x0 / s.k, a.x1 / s.k) * s.k);
    for (const a of over) for (const b of under) if (a.x0 - b.x1 < MARK_CLEAR && b.x0 - a.x1 < MARK_CLEAR) need = Math.max(need, a.y1 - b.y0 + MARK_CLEAR);
    return need;
  }

  /**
   * Nearly equal gaps between the players of a family, or inside its
   * instruments, become the widest of them; families stand farther apart.
   */
  evenGaps(gaps) {
    const alike = new Map();
    let family = 0;
    for (const g of gaps) {
      if (g.kin === 'strangers' || g.kin === 'players') family += 1;
      else alike.set(g.kin + family, [...(alike.get(g.kin + family) || []), g]);
    }
    for (const list of alike.values()) {
      let widest = Infinity;
      for (const g of list.sort((p, q) => q.white - p.white)) {
        if (widest - g.white < GAP_ALIKE) g.white = widest;
        else widest = g.white;
      }
    }
    const inside = gaps.filter((g) => g.kin === 'family').map((g) => g.white).sort((p, q) => p - q);
    const usual = inside.length ? inside[inside.length >> 1] : this.options.staffGap;
    for (const g of gaps) if (g.kin === 'strangers') g.white = Math.max(g.white, usual + FAMILY_GAP);
  }

  placeStaves() {
    this.overlay = [];
    const shown = this.shown();
    const gaps = shown.slice(1).map((s, i) => {
      const up = shown[i];
      return { kin: this.kinship(up, s), white: Math.max(this.floorBetween(up, s), this.inkBetween(up, s)) - 80 * up.k };
    });
    this.evenGaps(gaps);
    shown.forEach((s, i) => { s.y = i ? shown[i - 1].y + 80 * shown[i - 1].k + gaps[i - 1].white : 0; });
    let top = Infinity;
    let bottom = -Infinity;
    for (const s of shown) {
      for (const v of s.sky.top) if (v < Infinity) top = Math.min(top, s.y + v * s.k);
      for (const v of s.sky.bottom) if (v > -Infinity) bottom = Math.max(bottom, s.y + v * s.k);
    }
    this.top = top;
    this.bottom = bottom;
  }

  /** `x` is the right edge; two lines keep the same white between them whatever their weights. */
  barline(x, kind, y0, y1) {
    const { barline: thin, heavyBarline: thick } = this.pen;
    const v = (right, w, extra = '') => line(x - right - w / 2, y0, x - right - w / 2, y1, w, extra);
    switch (kind) {
      case 'none': return '';
      case 'double': return v(thin + 4.8, thin) + v(0, thin);
      case 'final': return v(thick + 8, thin) + v(0, thick);
      case 'heavyLight': return v(thin + 7.8, thick) + v(0, thin);
      case 'heavyHeavy': return v(thick + 5, thick) + v(0, thick);
      case 'heavy': return v(0, thick);
      case 'dashed': return v(0, thin, dashes(y1 - y0));
      case 'dotted': return v(0, thin, ' stroke-dasharray="3 6"');
      case 'tick': return line(x, y0 - 10, x, y0 + 10, thin);
      default: return v(0, thin);
    }
  }

  drawBarlines() {
    const out = [];
    const { barline: thin, heavyBarline: thick } = this.pen;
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
    if (n > 1) out.push(line(this.x0 + thin / 2, span(staves[0], single(staves[0], this))[0], this.x0 + thin / 2, span(staves[n - 1], single(staves[n - 1], this))[1], thin, ' class="system-barline"'));
    for (const b of this.bars) {
      const next = this.model.bars[b.bi + 1];
      let kind = b.bar.barline || (b.bi === this.model.bars.length - 1 ? 'final' : 'single');
      if (kind === 'single' && next && next.barlineLeft) kind = next.barlineLeft;
      if (b.bar.repeatEnd) kind = 'final';
      // A part may ask for a look of its own; it breaks the line drawn through.
      const own = (!b.bar.repeatEnd && b.bar.staffBarlines) || {};
      // Where five lines go on after it the barline spans them all.
      const looks = staves.map((s) => {
        const look = own[s.staff.key] || kind;
        return look === 'short' && this.goesOn(s.staff, b) && this.linesAt(s.staff, next.start) > 1 ? 'single' : look;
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
          const left = (b.bi === this.first ? b.x0 - 34 : b.x0) - thin;
          const light = left + thick + 7.6 + thin / 2;
          out.push(line(left + thick / 2, y0, left + thick / 2, y1, thick), line(light, y0, light, y1, thin));
        }
      }
      for (const s of staves) {
        if (b.bar.repeatEnd) for (const y of [30, 50]) out.push(this.glyph('dot', b.x1 - 34, s.y + y * s.k));
        if (b.bar.repeatStart) { const x = b.bi === this.first ? b.x0 - 34 : b.x0; for (const y of [30, 50]) out.push(this.glyph('dot', x + 23, s.y + y * s.k)); }
      }
    }
    return `<g class="barlines">${out.join('')}</g>`;
  }

  /** Room for the hooks of the heavy brackets, so that numbers and texts at the start of the line stay clear. */
  reserveHooks() {
    const shown = this.shown();
    this.signs = placeSigns(this.model.groups, shown.map((s) => s.staff));
    const { right, out } = hookOf(this.score.shortBrackets);
    for (const { a, z, x } of this.signs.heavy) {
      for (const [s, y0, y1] of [[shown[a], -out, 0], [shown[z], 80 * shown[z].k, 80 * shown[z].k + out]]) {
        s.sky.add((this.x0 - x) / s.k, (this.x0 + right) / s.k, y0 / s.k, y1 / s.k);
      }
    }
  }

  drawBrackets() {
    const out = [];
    const staves = this.shown();
    const { heavy, outer } = this.signs;
    const ends = ({ a, z }) => [staves[a].y, staves[z].y + 80 * staves[z].k];
    // One outline for all, or the edges that nested brackets share would come out bolder.
    if (heavy.length) out.push(`<path class="bracket" d="${heavy.map((h) => bracketPath(this.x0, ...ends(h), this.score.shortBrackets)).join('')}" fill="currentColor"/>`);
    for (const sign of outer) {
      const x = this.x0 - sign.x;
      const [y0, y1] = ends(sign);
      if (sign.g.type === 'brace') {
        this.used.add('brace');
        const b = GLYPHS.brace.bbox;
        out.push(`<use href="#rs-brace" transform="translate(${r1(x)} ${r1(y1)}) scale(${r1(BRACE_WIDTH / ((b.xMax - b.xMin) * FU))} ${r1((y1 - y0) / ((b.yMax - b.yMin) * FU))})"/>`);
      } else {
        out.push(`<path class="thin-bracket" d="M${r1(this.x0 - sign.near)} ${r1(y0)}H${r1(x)}V${r1(y1)}H${r1(this.x0 - sign.near)}" fill="none" stroke="currentColor" stroke-width="${this.pen.staff}"/>`);
      }
    }
    // Names, centred on their staff or group.
    const right = this.x0 - this.score.bracketWidth - LABEL_GAP;
    const label = (text, y) => {
      if (!text) return;
      const rows = text.split('\n');
      rows.forEach((row, i) => out.push(this.letters(row, right - textWidth(row, LABEL_SIZE), y + LABEL_DROP + (i - (rows.length - 1) / 2) * LABEL_SIZE, LABEL_SIZE, { attrs: ' class="instrument-name"', end: true })));
    };
    for (const s of staves) label(this.score.nameOf(s.staff, this.isFirst), s.y + 40 * s.k);
    for (const span of groupSpans(this.model.groups, staves.map((s) => s.staff))) {
      if (span.g.type !== 'none' || span.g.instrument) label(this.score.nameOf(span.g, this.isFirst), (ends(span)[0] + ends(span)[1]) / 2);
    }
    return out.join('');
  }

  /**
   * The staves that carry a large time signature: those the song names, else the
   * first of each bracketed family. A hidden one hands it on within its family.
   * Two that only stand next to each other because the staves between them are
   * hidden would read as one column of digits: the upper one speaks for both.
   */
  largeTimeStaves() {
    const families = this.model.groups.filter((g) => g.type === 'bracket')
      .map((g) => this.staves.filter((s) => s.staff.voices.some((v) => g.voiceIds.includes(v.id)))).filter((f) => f.length)
      .filter((f, i, all) => !all.some((o) => o.length > f.length && f.every((s) => o.includes(s))));
    const named = this.staves.filter((s) => s.staff.largeTime);
    const shown = this.shown();
    const heirs = [];
    let last = null;
    for (const s of named.length ? named : families.map((f) => f[0])) {
      const family = families.find((f) => f.includes(s)) || [s];
      const at = family.indexOf(s);
      const heir = [...family.slice(at), ...family.slice(0, at).reverse()].find((o) => !o.hidden);
      if (!heir || heirs.includes(heir)) continue; // eslint-disable-line no-continue
      const pushed = last && last.family === family && shown.indexOf(heir) - shown.indexOf(last.heir) === 1
        && this.staves.indexOf(s) - this.staves.indexOf(last.s) > 1;
      if (pushed) continue; // eslint-disable-line no-continue
      heirs.push(heir);
      last = { s, heir, family };
    }
    return heirs.length ? heirs : shown.slice(0, 1);
  }

  /** The staves this system prints; silent ones may be left out. */
  shown() { return this.staves.filter((s) => !s.hidden); }

  hideSilent() {
    const all = this.options.hideEmptyStaves && !this.isFirst;
    if (!all && !this.staves.some((s) => s.staff.extra)) return;
    const markers = (s) => this.bars.flatMap((b) => s.staff.bars[b.bi].markers);
    const lined = (s) => this.model.durations.some((l) => l.staves.includes(s.staff) && l.from < this.end - EPS && l.to > this.start + EPS);
    const plays = (s) => lined(s) || this.bars.some((b) => !s.staff.bars[b.bi].empty) || markers(s).some((m) => m.el.text !== undefined);
    // An extra staff is there for notes, rests, words and dynamics; a pedal sign finds its place under the staff that is left.
    const needed = (s) => lined(s) || this.staves.some((t) => this.bars.some((b) => t.staff.bars[b.bi].entries.some((e) => !e.hidden && !e.fullMeasure && (e.rest ? t === s : e.notes.some((n) => n.staff === s.staff)))))
      || markers(s).some((m) => m.el.text !== undefined || m.el.dynamic !== undefined);
    const keep = this.staves.map((s) => (s.staff.extra ? needed(s) : !all || plays(s)));
    // The other staves of an instrument stay together.
    for (const { a, z } of groupSpans(this.model.groups.filter((g) => g.instrument), this.model.staves)) {
      if (keep.slice(a, z + 1).some(Boolean)) for (let i = a; i <= z; i += 1) keep[i] = keep[i] || !this.staves[i].staff.extra;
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
  accidentalFlat: 'flat', accidentalSharp: 'sharp', accidentalNatural: 'natural', noteheadDiamondHalfWide: 'noteheadDiamondWhite', noteheadParenthesisLeft: 'noteheadParensLeft', noteheadParenthesisRight: 'noteheadParensRight', articStaccatoAbove: 'staccatoAbove', articTenutoAbove: 'tenutoAbove',
};
/** How far the beams on a note's stem reach from its tip toward the head. */
const beamDepth = (count, scale = 1) => (count * (BEAM + BEAM_GAP) - BEAM_GAP) * scale;
const box_has = (name) => Boolean(GLYPHS[name]); // eslint-disable-line camelcase

/** The accidental of a trill whose sign is centred on cx: small, before the sign and level with its middle. Heights count from the sign's baseline. */
function trillAccidental(e, cx) {
  const name = e.ornaments.includes('trill') && e.el.ornamentAccidental;
  if (!name || !box_has(name)) return null;
  const tr = box(TRILL);
  const b = box(name);
  const x1 = cx - (tr.x1 - tr.x0) / 2 - 0.4 * SP;
  const x = x1 - b.x1 * TRILL_NOTE;
  const y = (tr.y0 + tr.y1 - (b.y0 + b.y1) * TRILL_NOTE) / 2;
  return {
    name, x, y, x0: x + b.x0 * TRILL_NOTE, x1, y0: y + b.y0 * TRILL_NOTE, y1: y + b.y1 * TRILL_NOTE,
  };
}
