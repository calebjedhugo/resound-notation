/**
 * Slur arc renderer.
 * Creates SVG path elements for slur arcs between note groups.
 *
 * Engraver-quality slurs are filled shapes — two cubic Beziers joined into a
 * closed region. The outer curve defines the arc, the inner curve runs back
 * with control points pushed slightly toward the endpoints so the gap between
 * the two curves is widest at the apex (the "middle thickness") and tapers
 * smoothly to zero at the endpoints.
 */

import { createPath } from '../lib/svgHelpers.js';
import { SLUR_MIDPOINT_THICKNESS } from '../lib/engravingDefaults.js';

// Distance (px) from notehead CENTER to where the slur endpoint sits.
// Notehead half-height is ~10 px, so 14 puts the slur 4 px outside the
// head edge — engraver's convention is that slurs HOVER just clear of
// the notehead, never touching it.
const NOTEHEAD_OFFSET = 14;
// Long-slur flattening (SPEC-lyric-spacing.md JOB 3). Same sub-linear
// clamp family as ties, with a slightly larger cap:
//   arcHeight = clamp(BASE_HEIGHT, K * span^ARC_EXPONENT, MAX_ARC_HEIGHT)
// The old formula (min(15 + 0.15 * span, 40)) reached 18 already at a
// 20px span, so its short-span geometry CANNOT be preserved exactly under
// an 18px cap; instead spans <= 40px (~1.7 notehead widths) sit at the
// 15px floor (the old formula's minimum), the power branch rises from
// there, and the cap engages at (18/K)^(1/0.6) ≈ 54px.
const BASE_HEIGHT = 15;
const MAX_ARC_HEIGHT = 18;
const ARC_EXPONENT = 0.6;
const SHORT_SPAN_REF = 40; // px — floor region, mirroring Tie.js
const ARC_K = BASE_HEIGHT / Math.pow(SHORT_SPAN_REF, ARC_EXPONENT);
// Control-point offset between outer and inner Bezier curves. The actual
// rendered apex thickness is ~3/4 of this value (a symmetric cubic Bezier's
// apex sits at 0.75 × control-Y offset), so we derive THICKNESS from the
// Bravura spec value: slurMidpointThickness = 0.22 spaces = 4.4 px →
// THICKNESS = 4.4 / 0.75 ≈ 5.87. That yields a 4.4 px apex, visibly
// heavier than the 2.6 px staff lines.
const THICKNESS = SLUR_MIDPOINT_THICKNESS / 0.75;

/**
 * Create an SVG path element for a slur arc.
 * @param {Object} params
 * @param {number} params.x1 - Start note X
 * @param {number} params.y1 - Start note Y
 * @param {number} params.x2 - End note X
 * @param {number} params.y2 - End note Y
 * @param {string} params.direction - "above" or "below"
 * @param {number} [params.depth] - Nesting depth (0 = outer, 1 = inner)
 * @param {number} [params.startY] - Exact start endpoint y (overrides the head offset)
 * @param {number} [params.endY] - Exact end endpoint y
 * @param {number} [params.minArcHeight] - Lower bound on the control-point height
 * @returns {SVGPathElement}
 */
export function createSlurArc({
  x1, y1, x2, y2, direction, depth = 0, startY: startYIn, endY: endYIn, minArcHeight = 0,
}) {
  const dir = direction === 'below' ? 1 : -1;
  // startY/endY (optional) are the exact endpoint heights a caller has
  // already cleared of the end notes (stem tips, articulations); otherwise
  // the slur hovers NOTEHEAD_OFFSET off the heads.
  const startY = startYIn !== undefined ? startYIn : y1 + NOTEHEAD_OFFSET * dir;
  const endY = endYIn !== undefined ? endYIn : y2 + NOTEHEAD_OFFSET * dir;

  const horizontalDistance = Math.abs(x2 - x1);
  let arcHeight = Math.min(
    MAX_ARC_HEIGHT,
    Math.max(BASE_HEIGHT, ARC_K * Math.pow(horizontalDistance, ARC_EXPONENT))
  );

  // Inner slurs get a tighter curve
  if (depth > 0) {
    arcHeight *= 0.6;
  }
  // A caller that measured the notes under the slur may need more height
  // to clear them (Gould: a slur never cuts through a note, stem or beam).
  arcHeight = Math.max(arcHeight, minArcHeight);

  const cp1x = x1 + (x2 - x1) * 0.33;
  const cp2x = x1 + (x2 - x1) * 0.67;

  // Outer Bezier control points — full arcHeight away from the chord line.
  const outerCp1Y = startY + arcHeight * dir;
  const outerCp2Y = endY + arcHeight * dir;

  // Inner Bezier control points — pushed back toward the chord line by
  // THICKNESS, giving the slur its tapered middle thickness.
  const innerCp1Y = startY + (arcHeight - THICKNESS) * dir;
  const innerCp2Y = endY + (arcHeight - THICKNESS) * dir;

  // Closed filled path: outer curve forward, inner curve reversed back.
  const d =
    `M ${x1} ${startY} ` +
    `C ${cp1x} ${outerCp1Y} ${cp2x} ${outerCp2Y} ${x2} ${endY} ` +
    `C ${cp2x} ${innerCp2Y} ${cp1x} ${innerCp1Y} ${x1} ${startY} Z`;

  const classes = ['slur'];
  if (depth === 0) classes.push('slur-outer');
  if (depth > 0) classes.push('slur-inner');

  return createPath(d, {
    class: classes.join(' '),
    fill: 'currentColor',
    stroke: 'none',
  });
}
