/** The strokes, or the z of a buzz roll, that stand on the stem of one note, and those between two. */
import { SP, box, width } from './metrics.js';

const HEAD_HALF = 0.5 * SP; // of a notehead's height
const MIDDLE = 1.5 * SP; // from the stem's tip to the middle of the sign, where there is room
const STEM = 3.5 * SP; // the stem that a note without one is taken to have
const BUZZ = 1.28; // size of the z against that of a dynamic

// How far flags (one, two, more) reach from the tip toward the head, as far
// out from the stem as the strokes or the z come near them.
const FLAGS = {
  strokes: { up: [1.5, 1.75, 1.9], down: [0.7, 1.25, 1.4] },
  buzz: { up: [1.65, 1.9, 2], down: [1.15, 1.6, 1.8] },
};

/**
 * The sign on the stem of note `e`: half its height and width in px, and the
 * air it needs above and below. Null for a note without one; two notes in
 * tremolo have strokes between them instead.
 */
export function tremoloSign(e) {
  const { tremolo } = e.el;
  const buzz = tremolo === 'buzz';
  if (!buzz && !(tremolo >= 1)) return null;
  const glyph = buzz ? 'dyn-z' : `tremolo${Math.min(5, tremolo)}`;
  const scale = (buzz ? BUZZ : 1) * e.scale;
  const { y0, y1 } = box(glyph);
  const half = ((y1 - y0) / 2) * scale;
  const air = (buzz ? 0.3 : 0.25) * SP * e.scale;
  return {
    glyph, scale, half, air, buzz, wide: (width(glyph) / 2) * scale,
  };
}

/** How far the flags of a note alone reach down its stem beside its sign. */
export function flagDepth(e, { buzz }) {
  const reach = FLAGS[buzz ? 'buzz' : 'strokes'][e.stemDown ? 'down' : 'up'];
  return e.value.flags ? reach[Math.min(3, e.value.flags) - 1] * SP * e.scale : 0;
}

/** From the stem's tip to the middle of the sign, past flags or beams that reach `ink` from the tip. */
export const tremoloBack = (e, { half, air }, ink) => Math.max(MIDDLE * e.scale, ink + air + half);

/** The shortest stem, from the head's middle, that holds the sign besides such ink. */
export const tremoloStem = (e, sign, ink) => tremoloBack(e, sign, ink) + sign.half + sign.air + HEAD_HALF * e.scale;

/** From the head's middle to that of the sign on a note without a stem. */
export const tremoloAlone = (e, sign) => Math.max(STEM * e.scale, tremoloStem(e, sign, 0)) - tremoloBack(e, sign, 0);

const PAIR_CLEAR = [0.5 * SP, SP]; // from the strokes between two notes to a stem, or to the ink of a chord without one
/** The shortest of those strokes: longer between half and whole notes, or they look like the strokes of one note. */
const pairStroke = ({ from }) => (from.value.head === 'black' ? 1.5 : 2.5) * SP;

/** The room that a pair needs between its stems or chords. */
export const pairRoom = (pair) => (pair.joined ? 2.5 * SP : pairStroke(pair) + 2 * PAIR_CLEAR[0]);

/** How far the strokes of a pair stay from either side of `room`. */
export const pairClear = (pair, room) => Math.max(PAIR_CLEAR[0], Math.min(PAIR_CLEAR[1], (room - pairStroke(pair)) / 2));

/** How many strokes meet at a note's stem: its beams, and those of a tremolo with its neighbour. */
export const strokeCount = (e) => e.value.flags + (e.pair ? e.pair.strokes : 0);

/** How far strokes that float between two chords rise over a length `long`. */
export const floatRise = (long) => Math.min(0.35 * SP, 0.06 * long);
