/** The signs left of a system that join its staves: where each one stands, and its outline. */
import { SP } from './metrics.js';

/** From the system line to the far side of the heavy bracket, the thin one and the brace; `x` always grows to the left. */
const HEAVY = 0.625 * SP;
const THIN = SP;
const BRACE = 1.2 * SP;
/** The same from the system line to the near side of the heavy bracket. */
const HEAVY_NEAR = 0.25 * SP;
/** Between a brace and what it encloses; between a thin bracket and one inside it. */
const BRACE_GAP = 0.2 * SP;
const THIN_GAP = 0.4 * SP;

/** What the ends of a heavy bracket cover: right of the system line, and beyond the outer staff line. */
const HOOK = { right: 1.21 * SP, out: SP };
const SHORT_HOOK = { right: 0.5 * SP, out: 0.5 * SP };

/** The first and last staff of every group that has any of these staves. */
export function groupSpans(groups, staves) {
  return groups.map((g) => {
    const on = staves.flatMap((s, i) => (s.voices.some((v) => g.voiceIds.includes(v.id)) ? [i] : []));
    return { g, a: Math.min(...on), z: Math.max(...on) };
  }).filter(({ a, z }) => a <= z);
}

/** Whether the barlines are drawn on from each staff to the one below it. */
export function barlinesJoin(groups, staves) {
  const through = groupSpans(groups, staves).filter(({ g }) => g.barlines !== false && (g.type !== 'square' || g.barlines === true));
  return staves.map((_, i) => through.some(({ a, z }) => i >= a && i < z));
}

/**
 * The staves that share one row of pedalling with this one: those of its
 * instrument, which may also be written as unnamed parts under one name. A brace
 * that joins players, who then have a name each, shares nothing.
 */
export function pedalStaves({ groups, staves }, staff) {
  if (staff.pedalStaves) return staff.pedalStaves;
  const on = (g) => staves.filter((s) => s.voices.some((v) => g.voiceIds.includes(v.id)));
  const named = (list) => list.filter((s) => s.name).length;
  const shared = groups.filter((g) => g.instrument || g.name).map((g) => ({ g, list: on(g) }))
    .find(({ g, list }) => list.includes(staff) && list.length > 1 && named(list) <= (g.instrument ? 1 : 0));
  staff.pedalStaves = shared ? shared.list : [staff];
  return staff.pedalStaves;
}

/**
 * Give every sign its place. Heavy brackets, nested ones too, share one
 * vertical at the system line. Thin brackets and braces stand outside them,
 * the smaller ones nearer; their hooks begin at `near`.
 */
export function placeSigns(groups, staves) {
  const spans = groupSpans(groups, staves).filter(({ g }) => g.type !== 'none');
  const heavy = spans.filter(({ g }) => g.type === 'bracket').map((s) => ({ ...s, x: HEAVY }));
  const reach = staves.map(() => 0);
  const outer = spans.filter(({ g, a, z }) => g.type !== 'bracket' && a < z).sort((p, q) => (p.z - p.a) - (q.z - q.a)).map((s) => {
    const near = Math.max(...reach.slice(s.a, s.z + 1));
    const enclosed = heavy.some((h) => h.a <= s.z && h.z >= s.a) ? Math.max(near, HEAVY) : near;
    const x = s.g.type === 'brace' ? enclosed + BRACE : Math.max(THIN, near + THIN_GAP);
    reach.fill(x, s.a, s.z + 1);
    return { ...s, x, near };
  });
  return { heavy, outer, width: Math.max(0, ...[...heavy, ...outer].map((s) => s.x)) };
}

export const BRACE_WIDTH = BRACE - BRACE_GAP;
/** Between the signs and the names of the instruments. */
export const LABEL_GAP = 0.9 * SP;
/** Type of the names, also beside a small or an enlarged staff, and how far their baseline lies under the middle of the staff. */
export const LABEL_SIZE = 2.33 * SP;
export const LABEL_DROP = 0.4 * SP;

export const hookOf = (short) => (short ? SHORT_HOOK : HOOK);

/**
 * Outline of a heavy bracket from staff line `y0` to `y1`, as Finale draws it:
 * curved hooks, or short straight ones.
 */
export function bracketPath(x0, y0, y1, short) {
  const at = (x, y) => `${Math.round((x0 + x * SP) * 10) / 10} ${Math.round(y * 10) / 10}`;
  const top = (x, out) => at(x, y0 - out * SP);
  const low = (x, out) => at(x, y1 + out * SP);
  const [far, near] = [-HEAVY / SP, -HEAVY_NEAR / SP];
  if (short) return `M${top(far, 0)}L${top(0.5, 0.5)}L${top(near, 0)}L${low(near, 0)}L${low(0.5, 0.5)}L${low(far, 0)}Z`;
  return `M${top(far, 0.5)}C${top(0.625, 0.5)} ${top(0.875, 0.67)} ${top(1.21, 1)}C${top(1, 0.42)} ${top(0.5, 0.25)} ${top(near, 0.25)}`
    + `L${low(near, 0.25)}C${low(0.5, 0.25)} ${low(1, 0.42)} ${low(1.21, 1)}C${low(0.875, 0.67)} ${low(0.625, 0.5)} ${low(far, 0.5)}Z`;
}
