/**
 * Notehead columns for a chord on one stem.
 *
 * Two heads a second apart (adjacent staff positions) cannot share the
 * stem's normal side: they would overlap. The standard engraving rule
 * (Gould, "Behind Bars", Chords; Ross, "The Art of Music Engraving"):
 * walk the heads from the stem's ANCHOR end (the head farthest from the
 * stem tip: the lowest for stem up, the highest for stem down). The first
 * head sits on the normal side; each head a second (or a unison) from the
 * previous one goes to the OTHER side of the stem when the previous one is
 * on the normal side, else back on the normal side. So a run of seconds
 * alternates, and with stem up the lower note of a second is on the left
 * (normal) with the upper on the right; stem down mirrors it.
 *
 * Pure: no DOM. Staff y grows downward (pitchToStaffY), a diatonic step is
 * half a staff space.
 */

import { LINE_SPACING } from './engravingDefaults.js';

const STEP = LINE_SPACING / 2;

/**
 * Which heads of a chord are displaced to the far side of the stem.
 *
 * @param {number[]} ys - staff y of each head (any order)
 * @param {boolean} stemDown
 * @returns {boolean[]} displaced flag per head, in the order of `ys`
 */
export function displacedChordHeads(ys, stemDown) {
  const order = ys.map((y, i) => i);
  // From the anchor end: stem up starts at the bottom (largest y)
  order.sort((a, b) => (stemDown ? ys[a] - ys[b] : ys[b] - ys[a]));
  const displaced = new Array(ys.length).fill(false);
  let prevY = null;
  let prevDisplaced = false;
  for (const i of order) {
    const close = prevY !== null && Math.abs(ys[i] - prevY) <= STEP + 1e-6;
    displaced[i] = close && !prevDisplaced;
    prevY = ys[i];
    prevDisplaced = displaced[i];
  }
  return displaced;
}

/**
 * Horizontal offset of each head from the chord's normal column.
 * A displaced head moves one head width to the stem's far side: right of a
 * stem-up stem, left of a stem-down one, so both columns meet at the stem.
 *
 * @param {number[]} ys - staff y of each head
 * @param {boolean} stemDown
 * @param {number} headWidth - rendered notehead width (px)
 * @returns {{ offsets: number[], minOffset: number, maxOffset: number }}
 *   offsets in the order of `ys`; minOffset <= 0 <= maxOffset
 */
export function chordHeadOffsets(ys, stemDown, headWidth) {
  const displaced = displacedChordHeads(ys, stemDown);
  const shift = stemDown ? -headWidth : headWidth;
  const offsets = displaced.map((d) => (d ? shift : 0));
  return {
    offsets,
    minOffset: Math.min(0, ...offsets),
    maxOffset: Math.max(0, ...offsets),
  };
}

/**
 * Does any pair of heads sit a second (or unison) apart, so the chord
 * needs a second column whatever its stem direction? Clef-independent:
 * it reads letter + octave only.
 *
 * @param {string[]} pitches - scientific pitches ("C5", "F#4", ...)
 * @returns {boolean}
 */
export function chordHasSecond(pitches) {
  const LETTERS = 'CDEFGAB';
  const steps = [];
  for (const p of pitches) {
    const m = typeof p === 'string' ? /^([A-G])[^\d-]*(-?\d+)$/.exec(p) : null;
    if (m) steps.push(Number(m[2]) * 7 + LETTERS.indexOf(m[1]));
  }
  steps.sort((a, b) => a - b);
  for (let i = 1; i < steps.length; i += 1) {
    if (steps[i] - steps[i - 1] <= 1) return true;
  }
  return false;
}
