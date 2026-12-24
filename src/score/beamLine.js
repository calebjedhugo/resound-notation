/**
 * Slanted beams inside the staff: [outer end, rise], in staff spaces past the
 * middle line. Their ends sit on a line, straddle it or hang from it, so that
 * no sliver of white is left between beam and line.
 */
const INSIDE = {
  climbsLeft: [[0.5, 0.25], [1.5, 0.25], [2.5, 0.25]],
  climbsRight: [[0.25, 0.25], [1.25, 0.25], [2.5, 0.5]],
  sinksLeft: [[0.5, 0.25], [1.5, 0.25], [2.5, 0.5]],
  sinksRight: [[0.25, 0.25], [1.25, 0.25], [2.25, 0.25]],
};
const OUTSIDE = 3; // from here on every half space will do, with the full rise
const RISE = 0.5;

const STEM = 3.5;
const SHORTEST = 3.25;
const SHORTEST_INWARD = 2.75; // for stems that point to the middle line from well outside it
const INWARD = -1.5;
const EPS = 0.02; // glyphs are not measured finer
const LEVEL = 0.75; // the third beam and every further one lengthen the stems

/** The next half space outward. */
const halfSpace = (y) => Math.ceil((y - EPS) * 2) / 2;

/**
 * Where the outer edge of a beam runs. All lengths are staff spaces, counted
 * from the middle line toward the beam's side.
 * @param {number[]} heads  each note's head nearest to the beam
 * @param {number[]} xs  the stems' places, in any unit
 * @param {{ down: boolean, levels: number, scale: number, least?: number[] }} look
 *   `least`: how far out the edge must at least be at each stem
 * @returns {[number, number]} the edge at the first and at the last stem
 */
export function beamLine(heads, xs, { down, levels, scale, least = [] }) {
  const first = heads[0];
  const last = heads[heads.length - 1];
  const right = last > first; // the end whose note lies nearer to the beam
  const outer = Math.max(first, last);
  const inner = Math.max(...heads.slice(1, -1), -Infinity);
  const extra = Math.max(0, levels - 2) * LEVEL * scale;
  const slanted = (end, rise) => (right ? [end - rise, end] : [end, end - rise]);
  const span = xs[xs.length - 1] - xs[0] || 1;
  const lag = (i) => (right ? xs[xs.length - 1] - xs[i] : xs[i] - xs[0]) / span; // 0 at the nearer end, 1 at the other
  /** Where the nearer end must be for a beam with this rise to go past them all. */
  const past = (list, rise) => Math.max(...list.map((y, i) => y + rise * lag(i)));

  if (first === last || inner === outer || (inner > outer && outer < 0)) {
    // A beam reaches the middle line, however far away its notes are.
    const level = Math.max(0, Math.max(outer, inner) + STEM * scale + extra, halfSpace(Math.max(...least)));
    return [level, level];
  }
  if (inner > outer) {
    return slanted(Math.max(past(heads, RISE) + STEM * scale + extra, past(least, RISE)), RISE);
  }
  const nearest = outer + (outer > INWARD ? SHORTEST : SHORTEST_INWARD) * scale;
  const from = (rise) => Math.max(nearest, past(least, rise) - extra);
  const places = INSIDE[`${down ? 'sinks' : 'climbs'}${right ? 'Right' : 'Left'}`];
  const [end, rise] = places.find(([e, r]) => e >= from(r) - EPS) || [Math.max(OUTSIDE, halfSpace(from(RISE))), RISE];
  return slanted(end + extra, rise);
}

/**
 * Where a stem without a beam ends, in the same terms.
 * @param {number} head  the head nearest to the tip
 */
export function stemReach(head, { flags, scale }) {
  const length = !flags && head > 0 ? 2.5 : STEM; // short where it leaves the staff
  const extra = flags > 2 ? 0.7 : 0; // longer flags carry their own stem
  return Math.max(0, head + (length + extra) * scale);
}

const STAVES = 3; // how far apart the slope of a beam between two staves takes them to be

/**
 * How far a beam between two staves climbs to the right, in staff spaces. As
 * on one staff it is level where an inner note is as near to it as the nearer
 * end, or nearer.
 * @param {{ y: number, hangs: boolean }[]} heads  each note's head nearest to the beam, in spaces down its own staff
 * @param {boolean} down  the side the beam would take for its own hand
 */
export function crossBeamRise(heads, down) {
  const near = heads.map(({ y, hangs }) => (down ? 1 : -1) * (y + (hangs ? 0 : STAVES)));
  const [first, last] = [near[0], near[near.length - 1]];
  if (first === last || Math.max(...near.slice(1, -1), -Infinity) >= Math.max(first, last)) return 0;
  const rise = heads[heads.length - 1].hangs === down ? RISE : RISE / 2;
  return (last > first) === down ? -rise : rise;
}
