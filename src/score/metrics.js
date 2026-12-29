/** Glyph and text measurements, in px at 20 px to a staff space. */
import {
  NOTEHEAD_BLACK_GLYPH, NOTEHEAD_HALF_GLYPH, NOTEHEAD_WHOLE_GLYPH, NOTEHEAD_X_BLACK_GLYPH,
  AUGMENTATION_DOT_GLYPH, ARTICULATION_GLYPHS, ACCIDENTAL_GLYPHS, DYNAMIC_LETTERS, TUPLET_DIGITS,
  CLEF_GLYPHS, REST_GLYPHS, TIME_SIG_DIGITS, FLAG_GLYPHS, BRACE_GLYPH, OTTAVA_GLYPHS,
} from '../assets/glyphs.js';
import { SCORE_GLYPHS, DRAWN_GLYPHS } from '../assets/scoreGlyphs.js';

export const SP = 20;
export const FU = 0.08; // px per font unit
/** Size of cue notes, and of the marks and words that belong to them. */
export const CUE = 0.75;

const prefixed = (prefix, table) => Object.fromEntries(Object.entries(table).map(([k, v]) => [prefix + k, v]));

// Signs that are drawn, not taken from a font: triangles at half the height of 2-space letters.
const SHAPES = {
  arrowheadBlackUp: { d: 'M0 86H312L156 242Z', bbox: { xMin: 0, yMin: 86, xMax: 312, yMax: 242 } },
  arrowheadBlackDown: { d: 'M0 242H312L156 86Z', bbox: { xMin: 0, yMin: 86, xMax: 312, yMax: 242 } },
};
const tenth = (v) => Math.round(v * 10) / 10;
/** A glyph in another width and height, or farther right and up: its outline is made of pairs, an x and a y, but for an x after H and a y after V. */
const resized = ({ d, bbox }, kx, ky, dx = 0, dy = 0) => ({
  d: d.replace(/([HV])(-?[\d.]+)|(-?[\d.]+) (-?[\d.]+)/g, (_, way, v, x, y) => (way ? way + tenth(way === 'H' ? v * kx + dx : v * ky + dy) : `${tenth(x * kx + dx)} ${tenth(y * ky + dy)}`)),
  bbox: {
    xMin: bbox.xMin * kx + dx, yMin: bbox.yMin * ky + dy, xMax: bbox.xMax * kx + dx, yMax: bbox.yMax * ky + dy,
  },
});
/** Two of a sign side by side, the second one `dx` farther right. */
const twice = (g, dx) => {
  const second = resized(g, 1, 1, dx);
  return { ...g, d: g.d + second.d, bbox: { ...g.bbox, xMax: second.bbox.xMax } };
};
const NOTE_TIP = 895;
const FLAG_EDGE = 40.96; // the boxes of the flags are so much too wide
/** Head, stem and flag of the staff in one glyph, 4.08 spaces tall: a note of the music font in a text. (Those of a text font, `metNote...Up`, have a shorter stem to a larger head.) */
const stemmed = (head, flag) => {
  const { xMax: right, yMin } = head.bbox;
  const left = right - 30;
  const stem = `M${left} 42L${right} 42L${right} ${NOTE_TIP}L${left} ${NOTE_TIP}Z`;
  const hung = flag && resized(flag, 1, 1, left, NOTE_TIP);
  return { d: head.d + stem + (hung ? hung.d : ''), bbox: { xMin: 0, yMin, xMax: hung ? hung.bbox.xMax - FLAG_EDGE : right, yMax: NOTE_TIP } };
};
/** Parentheses as Finale prints them round an accidental: 0.35 by 1.7 spaces. */
const signParen = (g) => resized(g, 0.62, 0.86);

/** Marks in the sizes of the composer's engraving, in staff spaces: Bravura's are smaller, but its tenuto is longer and thicker, its staccatissimo higher and narrower. */
const MARK_SIZES = { accent: [1.58, 1.2], tenuto: [1.15, 0.14], staccato: [0.42, 0.42], staccatissimo: [0.5, 0.92] };
const COMMA = [0.73, 1.31]; // the breath mark, as they have it
/** The digit of a tuplet, 1.1 spaces tall there and lighter than Bravura's. */
const tupletDigit = (g) => resized(g, 0.62, 0.733);
const sized = (glyph, [w, h]) => {
  const b = glyph.bbox;
  return resized(glyph, (w * SP) / FU / (b.xMax - b.xMin), (h * SP) / FU / (b.yMax - b.yMin));
};
const marks = Object.fromEntries(Object.entries(MARK_SIZES).flatMap(([mark, size]) => ['Above', 'Below'].map((side) => [mark + side, sized(ARTICULATION_GLYPHS[mark + side] || SCORE_GLYPHS[mark + side], size)])));

export const GLYPHS = {
  noteheadBlack: NOTEHEAD_BLACK_GLYPH,
  noteheadHalf: NOTEHEAD_HALF_GLYPH,
  noteheadWhole: NOTEHEAD_WHOLE_GLYPH,
  noteheadX: NOTEHEAD_X_BLACK_GLYPH,
  dot: AUGMENTATION_DOT_GLYPH,
  brace: BRACE_GLYPH,
  ...ARTICULATION_GLYPHS,
  ...ACCIDENTAL_GLYPHS,
  doubleFlat: twice(ACCIDENTAL_GLYPHS.flat, 224), // the outline in the assets is cut off; at 0.9 of a space the two just touch
  ...CLEF_GLYPHS,
  ...FLAG_GLYPHS,
  ...prefixed('rest-', REST_GLYPHS),
  ...prefixed('dyn-', DYNAMIC_LETTERS),
  ...prefixed('tuplet-', Object.fromEntries(Object.entries(TUPLET_DIGITS).map(([c, g]) => [c, tupletDigit(g)]))),
  ...prefixed('time-', TIME_SIG_DIGITS),
  ...prefixed('', OTTAVA_GLYPHS),
  ...SCORE_GLYPHS,
  ...marks,
  ...DRAWN_GLYPHS,
  ...SHAPES,
  'metNote-whole': NOTEHEAD_WHOLE_GLYPH,
  'metNote-half': stemmed(NOTEHEAD_HALF_GLYPH),
  'metNote-quarter': stemmed(NOTEHEAD_BLACK_GLYPH),
  'metNote-8th': stemmed(NOTEHEAD_BLACK_GLYPH, FLAG_GLYPHS.flag8thUp),
  'metNote-16th': stemmed(NOTEHEAD_BLACK_GLYPH, FLAG_GLYPHS.flag16thUp),
  accidentalParensLeft: signParen(SCORE_GLYPHS.accidentalParensLeft),
  accidentalParensRight: signParen(SCORE_GLYPHS.accidentalParensRight),
  breathMarkComma: sized(SCORE_GLYPHS.breathMarkComma, COMMA),
  keyboardPedalUp: resized(SCORE_GLYPHS.keyboardPedalUp, 1.2, 1.2), // beside the sign Ped as large as Finale prints it
  noteheadParensLeft: SCORE_GLYPHS.accidentalParensLeft,
  noteheadParensRight: SCORE_GLYPHS.accidentalParensRight,
};

/** Ink box of a glyph drawn at the origin, in px, y down. */
export function box(name, scale = 1) {
  const g = GLYPHS[name];
  if (!g) throw new Error(`No glyph "${name}".`);
  const b = g.bbox;
  const k = FU * scale;
  return {
    x0: b.xMin * k, x1: b.xMax * k, y0: -b.yMax * k, y1: -b.yMin * k,
  };
}
export const width = (name, scale = 1) => { const b = box(name, scale); return b.x1 - b.x0; };

// Times advance widths, in em. The renderer sets its text in a Times-like
// face, and a DOM-free layout has to know text widths up front.
const EM = {};
const set = (chars, w, table = EM) => { for (const c of chars) table[c] = w; };
set('bdghknopquvxy0123456789$', 0.5); set('acez', 0.444); set('fr-()[]', 0.333); set('ijlt/\\', 0.278);
set('s?', 0.4); set('m', 0.778); set('w', 0.722); set('ADGHKNOQUVXY', 0.722); set('BCR', 0.667);
set('ELTZ', 0.611); set('FPS', 0.556); set('I', 0.333); set('J', 0.389); set('M', 0.889); set('W', 0.944);
set(' .,', 0.25); set(':;!', 0.29); set("'’‘", 0.25); set('"“”', 0.42); set('=+<>', 0.564); set('–', 0.5); set('—', 1); set('|', 0.2); set('&', 0.778); set('%', 0.833);
const faceOf = (widths) => { const table = {}; widths.forEach(([w, chars]) => set(chars, w, table)); return table; };
const BOLD = faceOf([
  [0.22, '|'], [0.25, ' ,.'], [0.278, "'/\\il"], [0.333, '!()-:;[]fjt’‘'], [0.389, 'Is'], [0.444, 'cerz'], [0.5, '$*0123456789?Jagovxy“”–'], [0.555, '"'], [0.556, 'Sbdhknpqu'],
  [0.57, '+<=>'], [0.611, 'FP'], [0.667, 'BELTZ'], [0.722, 'ACDNRUVXYw'], [0.778, 'GHKOQ'], [0.833, '&m'], [0.944, 'M'], [1, '%W—'],
]);
const ITALIC = faceOf([
  [0.214, "'"], [0.25, ' ,.'], [0.275, '|'], [0.278, '/\\fijlt'], [0.333, '!()-:;I’‘'], [0.389, '[]rsz'], [0.42, '"'], [0.444, 'Jcekvxy'], [0.5, '$*0123456789?Sabdghnopqu–'], [0.556, 'LTYZ“”'],
  [0.611, 'ABEFPRVX'], [0.667, 'CKNw'], [0.675, '+<=>'], [0.722, 'DGHOQUm'], [0.778, '&'], [0.833, '%MW'], [0.889, '—'],
]);
const BOLD_ITALIC = faceOf([
  [0.22, '|'], [0.25, ' ,.'], [0.278, "'/\\ijlt"], [0.333, '()-:;[]f’‘'], [0.389, '!Irsz'], [0.444, 'cevy'], [0.5, '$*0123456789?Jabdgkopqx“”–'], [0.555, '"'], [0.556, 'Shnu'], [0.57, '+<=>'],
  [0.611, 'LPTYZ'], [0.667, 'ABCEFKRVXw'], [0.722, 'DGNOQU'], [0.778, '&Hm'], [0.833, '%'], [0.889, 'MW'], [1, '—'],
]);
/** Flats, sharps and naturals in a text are music signs, drawn as large as the music at four staff spaces of type. */
export const SIGNS = { '♭': 'flat', '♮': 'natural', '♯': 'sharp' };
export const signScale = (size) => size / (4 * SP);
/** Between a letter and the sign after it, and the height of a capital, in em. */
export const LETTER_GAP = 0.06;
export const CAPITAL = 0.66;
for (const [c, glyph] of Object.entries(SIGNS)) EM[c] = LETTER_GAP + width(glyph) * signScale(1);

export function textWidth(text, size, style = {}) {
  const face = style.bold ? (style.italic ? BOLD_ITALIC : BOLD) : style.italic ? ITALIC : EM;
  let w = 0;
  for (const c of text) w += face[c] ?? EM[c] ?? 0.5;
  return w * size;
}

/**
 * Heights a staff's ink reaches, sampled every half space (`step`) along the system.
 * One that is `partial` knows the heights from x0 to x1 only: other ink is left out,
 * and it keeps no list of `boxes`.
 */
export class Skyline {
  constructor(x0, x1, step = 10, partial = false) {
    this.partial = partial;
    this.x1 = x1;
    this.x0 = x0;
    this.step = step;
    const n = Math.max(1, Math.ceil((x1 - x0) / this.step) + 1);
    this.top = new Float64Array(n).fill(Infinity);
    this.bottom = new Float64Array(n).fill(-Infinity);
    this.boxes = [];
  }

  /** The sample that holds x. */
  index(x) { return Math.min(this.top.length - 1, Math.max(0, Math.floor((x - this.x0) / this.step))); }

  /** `tag` says what some ink is: { voice, at } for what belongs to one voice, with { slur } or { tie } if it is one, { markOf: entry } for an articulation, { accidentalOf: entry }, { stemOf: entry }, { beamOf: beam }, { floatsFrom: beat } for the strokes between two chords. */
  add(x0, x1, y0, y1, tag) {
    if (this.partial) { if (x1 < this.x0 || x0 > this.x1) return; } else this.boxes.push({ x0, x1, y0, y1, ...tag });
    const hi = this.index(Math.max(x0, x1));
    for (let i = this.index(Math.min(x0, x1)); i <= hi; i += 1) {
      if (y0 < this.top[i]) this.top[i] = y0;
      if (y1 > this.bottom[i]) this.bottom[i] = y1;
    }
  }

  topIn(x0, x1) {
    const hi = this.index(Math.max(x0, x1));
    let v = Infinity;
    for (let i = this.index(Math.min(x0, x1)); i <= hi; i += 1) if (this.top[i] < v) v = this.top[i];
    return v;
  }

  bottomIn(x0, x1) {
    const hi = this.index(Math.max(x0, x1));
    let v = -Infinity;
    for (let i = this.index(Math.min(x0, x1)); i <= hi; i += 1) if (this.bottom[i] > v) v = this.bottom[i];
    return v;
  }

  /** How far the ink between x0 and x1 reaches up or down, by its own edges and not by half spaces; `skip` tells what does not count. */
  edge(x0, x1, up, skip = () => false) {
    return this.boxes.reduce((v, b) => (b.x0 >= x1 || b.x1 <= x0 || skip(b) ? v : up ? Math.min(v, b.y0) : Math.max(v, b.y1)), up ? Infinity : -Infinity);
  }

  /** What stands over or under x0..x1, seen by note `e`: no ties, nor what is beside the note, see `reach`; but another voice's stem on its beat, right beside the marks. */
  over(x0, x1, e) {
    const beside = ({ stemOf }) => stemOf && stemOf.voice !== e.voice && Math.abs(stemOf.at - e.at) < 1e-3;
    const [from, to] = [x0 - 0.2 * SP, x1 + 0.2 * SP];
    return this.boxes.filter((b) => b.x0 < to && b.x1 > from && ((b.x0 < x1 && b.x1 > x0) || beside(b))
      && b.accidentalOf !== e && !b.tie && !(b.markOf && Math.abs(b.markOf.at - e.at) > 1e-6));
  }

  /**
   * How far the ink standing over (or under) x0..x1 reaches, by its own edges
   * and not by half spaces, for the marks of note `e`. What is beside the note
   * does not count: its own accidental, and the marks of the notes before and
   * after, which would push each other up a stair.
   */
  reach(x0, x1, up, e) {
    return this.over(x0, x1, e).reduce((v, b) => (up ? Math.min(v, b.y0) : Math.max(v, b.y1)), up ? Infinity : -Infinity);
  }

  /** The first height from `from` outward where `tall` stands clear of that ink, also between it. */
  slot(x0, x1, up, e, from, tall) {
    return this.clear(this.over(x0, x1, e), up, from, tall);
  }

  /** Where a stack that ink pushes to `from` comes to lie: beyond the ties of other voices that it meets there. */
  pastTies(x0, x1, up, e, from, tall) {
    return this.clear(this.boxes.filter((b) => b.tie && b.voice !== e.voice && b.x0 < x1 && b.x1 > x0), up, from, tall);
  }

  clear(boxes, up, from, tall) {
    for (let v = from; ;) {
      const hits = boxes.filter((b) => (up ? b.y0 < v && b.y1 > v - tall : b.y1 > v && b.y0 < v + tall)); // eslint-disable-line no-loop-func
      if (!hits.length) return v;
      v = up ? Math.min(...hits.map((b) => b.y0)) : Math.max(...hits.map((b) => b.y1));
    }
  }
}
