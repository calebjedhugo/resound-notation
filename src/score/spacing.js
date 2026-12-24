/**
 * Horizontal layout: each bar's columns with their minimum and ideal
 * distances, then line breaking, then the final x of every column.
 *
 * A column's x is the left edge of its noteheads. Bars are measured once per
 * song; a width change only re-runs breaking and stretching.
 */
import { SP, box, width, textWidth } from './metrics.js';
import { clefParts } from './model.js';
import { getKeySignature } from '../lib/keySignatures.js';

const EPS = 1e-4;
export const HEAD_W = width('noteheadBlack');
export const GRACE = 0.62;
const headGlyph = (value) => ({
  long: 'noteheadBreve', breve: 'noteheadBreve', whole: 'noteheadWhole', half: 'noteheadHalf', black: 'noteheadBlack',
}[value.head]);

// A rolled chord's wave: its centre, and the room it takes, left of all other ink.
const ROLL_X = 14;
const ROLL_ROOM = 18;
// A glissando: clear of the note on either side, and never shorter than this.
export const GLISS_GAP = 7;
const GLISS_MIN = 30;
// Room after a tied note, so that the tie is long enough to see: over the heads, or between them.
const TIE_ROOM = 14;
const TIE_ROOM_BESIDE = 30;

/** The glyph (or drawn shape) for one notehead. */
export function headFor(note, value) {
  const open = value.head !== 'black';
  switch (note.head) {
    case 'x': case 'cross': return { glyph: { black: 'noteheadX', half: 'noteheadXHalf' }[value.head] || 'noteheadXWhole' };
    case 'circle-x': return { glyph: { black: 'noteheadCircleX', half: 'noteheadCircleXHalf' }[value.head] || 'noteheadCircleXWhole' };
    case 'diamond': case 'triangle': return { glyph: open ? 'noteheadDiamondWhite' : 'noteheadDiamondBlack' };
    case 'slash': return { glyph: 'noteheadSlashHorizontalEnds' };
    case 'none': return { glyph: 'noteheadBlack', invisible: true };
    default: return { glyph: headGlyph(value) };
  }
}

export const yOf = (pos) => 40 - pos * (SP / 2);

/** Heads of one chord: seconds sit on opposite sides of the stem. */
function placeHeads(entry, notes, scale = 1) {
  const down = entry.stemDown;
  const ordered = down ? [...notes].sort((a, b) => b.pos - a.pos) : [...notes].sort((a, b) => a.pos - b.pos);
  let prev = null;
  let displaced = false;
  const heads = ordered.map((n) => {
    const h = headFor(n, entry.value);
    const w = width(h.glyph) * scale;
    displaced = prev !== null && Math.abs(n.pos - prev) <= 1 && !displaced;
    prev = n.pos;
    return {
      note: n, ...h, w, dx: displaced ? (down ? -w + 2 : w - 2) : 0, y: yOf(n.pos),
    };
  });
  return heads;
}

/** Stack accidentals leftward: nearest free column, outer notes first. */
function placeAccidentals(items, startX) {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const order = [];
  for (let lo = 0, hi = sorted.length - 1; lo <= hi; lo += 1, hi -= 1) {
    order.push(sorted[lo]);
    if (hi !== lo) order.push(sorted[hi]);
  }
  const placed = [];
  for (const it of order) {
    const b = box(it.glyph);
    const w = (b.x1 - b.x0) * it.scale + (it.parens ? 14 : 0);
    let right = startX - 4;
    for (let tries = 0; tries < 12; tries += 1) {
      const hit = placed.find((p) => right > p.x0 - 3 && right - w < p.x1 + 1
        && it.y + b.y0 * it.scale < p.y1 - 1 && it.y + b.y1 * it.scale > p.y0 + 1); // eslint-disable-line no-loop-func
      if (!hit) break;
      right = hit.x0 - 3;
    }
    placed.push({ x0: right - w, x1: right, y0: it.y + b.y0 * it.scale, y1: it.y + b.y1 * it.scale });
    it.dx = right - (it.parens ? 7 : 0) - b.x1 * it.scale;
  }
  return placed.length ? Math.min(...placed.map((p) => p.x0)) : startX;
}

/** Everything of one staff that sounds at one beat, laid out around x = 0. */
function layoutStack(entries) {
  let left = 0;
  let right = 0;
  const sounding = entries.filter((e) => !e.rest && !e.hidden);
  sounding.forEach((e) => {
    e.scale = e.cue ? 0.75 : 1;
    e.heads = placeHeads(e, e.notes.filter((n) => !n.hidden), e.scale);
    e.dx = 0;
  });
  // Two voices on one beat: share a unison head, else step the later one aside.
  for (let i = 1; i < sounding.length; i += 1) {
    const e = sounding[i];
    for (let k = 0; k < i; k += 1) {
      const o = sounding[k];
      if (!e.heads.length || !o.heads.length) continue; // eslint-disable-line no-continue
      const clash = e.heads.some((a) => o.heads.some((b) => a.note.staff === b.note.staff && Math.abs(a.note.pos - b.note.pos) <= 1));
      const crossing = e.stemDown !== o.stemDown && (() => {
        const [up, dn] = e.stemDown ? [o, e] : [e, o];
        return Math.min(...up.heads.map((h) => h.note.pos)) < Math.max(...dn.heads.map((h) => h.note.pos));
      })();
      if (!clash && !crossing) continue; // eslint-disable-line no-continue
      const sameHead = e.value.head === o.value.head || (e.value.stem && o.value.stem && e.value.head === 'black' && o.value.head === 'black');
      const allShared = e.heads.every((a) => o.heads.every((b) => a.note.pos === b.note.pos || Math.abs(a.note.pos - b.note.pos) > 1));
      if (sameHead && allShared && !crossing && e.dots === o.dots && e.stemDown !== o.stemDown) continue; // eslint-disable-line no-continue
      const shiftRight = Math.max(...o.heads.map((h) => h.dx + h.w)) + o.dx + (crossing && !clash ? 2 : 1);
      e.dx = Math.max(e.dx, shiftRight - Math.min(...e.heads.map((h) => h.dx)));
    }
  }
  const accidentals = [];
  for (const e of sounding) {
    for (const h of e.heads) {
      left = Math.min(left, e.dx + h.dx);
      right = Math.max(right, e.dx + h.dx + h.w);
      if (h.note.accidental) {
        const it = { glyph: h.note.accidental, y: h.y, scale: e.scale, parens: h.note.accidentalParens, entry: e, note: h.note };
        h.accidental = it;
        accidentals.push(it);
      }
    }
  }
  const headLeft = left;
  if (accidentals.length) left = placeAccidentals(accidentals, headLeft);
  for (const it of accidentals) it.dx -= it.entry.dx;
  for (const e of sounding) {
    if (!e.dots) continue; // eslint-disable-line no-continue
    e.dotX = right - e.dx + 7;
    const taken = new Set();
    e.dotYs = [...e.heads].sort((a, b) => b.note.pos - a.note.pos).map((h) => {
      let p = h.note.pos % 2 === 0 ? h.note.pos + (e.forced === 'down' && !e.alone ? -1 : 1) : h.note.pos;
      if (taken.has(p)) p -= 2;
      taken.add(p);
      return yOf(p);
    });
  }
  const dotted = Math.max(0, ...sounding.map((e) => e.dots));
  if (dotted) right += 7 + dotted * 11;
  for (const e of sounding) {
    if (e.value.flags && !e.beam && e.value.stem && e.el.stem !== 'none') right = Math.max(right, e.dx + (e.stemDown ? 0 : HEAD_W) + 22 * e.scale);
    const tied = e.notes.filter((n) => n.tie === 'start' || n.tie === 'continue' || n.src.letRing);
    // Beside its note goes a tie on the stem's side, within a chord, or to nothing.
    const beside = tied.some((n) => n.src.letRing) || e.heads.length > 1 || (Boolean(e.forced) && !e.alone);
    if (tied.length) right += beside ? TIE_ROOM_BESIDE : TIE_ROOM;
    if (e.articulations.includes('breath') || e.articulations.includes('caesura')) right += 22;
  }
  // A wave across staves stands clear of the chord on each; see measureBar.
  for (const roll of new Set(entries.flatMap((e) => e.rolls || []))) {
    const { size } = entries[0].staff;
    roll.left = Math.min(left * size, roll.left === undefined ? Infinity : roll.left);
    roll.x = roll.left - ROLL_X;
    left = (roll.left - ROLL_ROOM) / size;
  }
  // Grace notes sit in a run before (or after) the main note.
  for (const e of sounding) {
    const before = e.graces.filter((g) => !g.after);
    const after = e.graces.filter((g) => g.after);
    const run = (list, from) => {
      let x = from;
      list.forEach((g) => {
        g.stemDown = e.forced === 'down' && !e.alone;
        g.heads = placeHeads({ stemDown: g.stemDown, value: g.value }, g.notes, GRACE);
        const accs = g.heads.filter((h) => h.note.accidental).map((h) => { h.accidental = { glyph: h.note.accidental, y: h.y, scale: GRACE, parens: false }; return h.accidental; });
        const l = accs.length ? placeAccidentals(accs, 0) : 0;
        x += -l;
        g.x = x;
        x += HEAD_W * GRACE + (g.heads.some((h) => h.dx) ? HEAD_W * GRACE : 0) + (list.length === 1 && g.value.flags ? 13 : 8) + (g.gliss ? 2 * GLISS_GAP : 0);
      });
      return x;
    };
    if (before.length) {
      const w = run(before, 0);
      before.forEach((g) => { g.x += left - w - 2 - e.dx; });
      left -= w + 2;
    }
    if (after.length) { const w = run(after, right + (e.glissAfter ? 2 * GLISS_GAP + GLISS_MIN : 14)); after.forEach((g) => { g.x -= e.dx; }); right = w; }
  }
  for (const e of entries) {
    if (e.rest && !e.hidden && !e.fullMeasure) {
      e.dx = 0;
      const g = restGlyph(e.value);
      right = Math.max(right, width(g) + e.value.flags * 1 + (e.dots ? 7 + e.dots * 11 : 0));
    }
  }
  let textL = 0;
  let textR = 0;
  for (const e of entries) {
    if (e.el.lyric === undefined) continue; // eslint-disable-line no-continue
    for (const t of [].concat(e.el.lyric)) {
      if (!t) continue; // eslint-disable-line no-continue
      const w = textWidth(t, 34);
      textL = Math.min(textL, HEAD_W / 2 - w / 2);
      textR = Math.max(textR, HEAD_W / 2 + w / 2 + 9);
    }
  }
  return { left, right, textL, textR };
}

/** Written values with one flag, two, and so on. */
export const FLAG_NAMES = ['8th', '16th', '32nd', '64th', '128th', '256th', '512th', '1024th'];

export function restGlyph(value) {
  if (value.head !== 'black') return `rest-${value.head}`;
  return `rest-${['quarter', ...FLAG_NAMES][Math.min(8, value.flags)]}`;
}

export function keyWidth(key, from) {
  const k = getKeySignature(key);
  const n = k.count || (from ? getKeySignature(from).count : 0);
  const unit = (k.count ? k.type : from ? 'natural' : 'none') === 'flat' ? 17.5 : 20;
  return n ? n * unit + 12 : 0;
}

export function timeText(bar) {
  return bar.timeText ? bar.timeText.split('') : String(bar.time[0]).split('');
}
export function timeWidth(bar) {
  if (!bar.time || bar.timeHidden) return 0;
  if (bar.timeScale) return bar.timeScale * timeWidth({ ...bar, timeScale: 0 });
  if (bar.timeSymbol) return width('timeSigCommon');
  const w = (digits) => digits.reduce((s, d) => s + width(`time-${d === '+' ? 'plus' : d}`) + 2, 0);
  return Math.max(w(timeText(bar)), w(String(bar.time[1]).split('')));
}
export const clefWidth = (clef) => {
  const { base } = clefParts(clef);
  return width({ treble: 'gClef', french: 'gClef', bass: 'fClef', baritone: 'fClef', percussion: 'unpitchedPercussionClef1' }[base] || 'cClef');
};

/** How long a note of this length wants to be, given the piece's common value. */
function idealWidth(dur, common) {
  if (dur <= 0) return 0;
  const lead = HEAD_W;
  if (dur < common) return lead + 1.5 * SP * (dur / common);
  return lead + SP * (1.5 + 1.15 * Math.log2(dur / common));
}

/** The short value most bars turn on: bars vote with their shortest note. */
export function commonValue(model) {
  const votes = new Map();
  model.bars.forEach((b, i) => {
    let m = Infinity;
    for (const s of model.staves) for (const e of s.bars[i].entries) if (!e.hidden && !e.rest && e.dur > EPS) m = Math.min(m, e.dur);
    if (m < Infinity) { const k = Math.min(1, Math.max(0.125, m)); votes.set(k, (votes.get(k) || 0) + 1); }
  });
  let best = 0.5;
  let most = 0;
  for (const [k, v] of votes) if (v > most) { best = k; most = v; }
  return Math.min(0.5, best);
}

export function measureBar(model, bi, common) {
  const bar = model.bars[bi];
  const columns = new Map();
  const staffStacks = [];
  const glisses = model.glisses.filter((q) => q.from.e.bar === bi);
  for (const { from, to } of glisses) {
    if (from.g) from.g.gliss = true;
    else if (to.g && to.g.after && to.e === from.e) from.e.glissAfter = true;
  }
  // Chords rolled together: find the leftmost ink on any staff first.
  for (const staff of model.staves) {
    const rolled = staff.bars[bi].entries.filter((e) => (e.rolls || []).some((r) => r.low.staff !== r.high.staff));
    for (const at of new Set(rolled.map((e) => e.at))) layoutStack(rolled.filter((e) => e.at === at));
  }
  for (const staff of model.staves) {
    const sb = staff.bars[bi];
    const byBeat = new Map();
    for (const e of sb.entries) {
      if (e.fullMeasure && e.rest) continue; // eslint-disable-line no-continue
      const k = Math.round(e.beat * 4096);
      if (!byBeat.has(k)) byBeat.set(k, []);
      byBeat.get(k).push(e);
    }
    const list = [];
    for (const [k, entries] of byBeat) {
      if (entries.every((e) => e.hidden)) continue; // eslint-disable-line no-continue
      const s = layoutStack(entries);
      s.key = k;
      s.size = staff.size;
      s.staff = staff;
      const clef = sb.clefChanges.filter((c) => Math.round(c.beat * 4096) <= k && !c.owner);
      if (clef.length) { const c = clef[clef.length - 1]; c.owner = k; c.scale = 0.7; const w = clefWidth(c.clef) * 0.7; s.left -= w + 12; c.dx = s.left + 2; }
      list.push(s);
      if (!columns.has(k)) columns.set(k, { beat: k / 4096, staves: [] });
    }
    list.sort((a, b) => a.key - b.key);
    if (list.length) staffStacks.push(list);
  }
  const cols = [...columns.values()].sort((a, b) => a.beat - b.beat);
  const index = new Map(cols.map((c, i) => [Math.round(c.beat * 4096), i]));
  const n = cols.length;
  // Shortest value sounding at each column.
  const shortest = new Array(n).fill(Infinity);
  for (const staff of model.staves) {
    for (const e of staff.bars[bi].entries) {
      if (e.hidden || e.fullMeasure || e.dur < EPS) continue; // eslint-disable-line no-continue
      for (let i = index.get(Math.round(e.beat * 4096)); i < n && cols[i].beat < e.beat + e.dur - EPS; i += 1) if (e.dur < shortest[i]) shortest[i] = e.dur;
    }
  }
  const ideal = [];
  const min = [];
  for (let i = 0; i < n; i += 1) {
    const gap = (i + 1 < n ? cols[i + 1].beat : bar.beats) - cols[i].beat;
    const s = shortest[i] === Infinity ? gap : Math.max(gap, Math.min(shortest[i], 16));
    ideal.push(idealWidth(s, common) * Math.min(1, gap / s));
    min.push(0);
  }
  // Clearances, folded onto the last gap of any longer stretch.
  let lead = 8;
  let tail = 0;
  const reach = (i, j) => { let s = 0; for (let k = i; k < j; k += 1) s += min[k]; return s; };
  const needs = [];
  for (const { from, to } of glisses) {
    if (from.n !== to.n && Math.abs(from.e.at - to.e.at) < EPS) continue; // eslint-disable-line no-continue
    const key = ({ e }) => Math.round(e.beat * 4096);
    const stacks = staffStacks.flat();
    const a = stacks.find((s) => s.staff === from.e.staff && s.key === key(from));
    // A fall ends before whatever its staff plays next.
    const z = from.n === to.n ? stacks.find((s) => s.staff === from.e.staff && s.key > key(from))
      : from.e.bar === to.e.bar && stacks.find((s) => s.staff === to.e.staff && s.key === key(to));
    const room = GLISS_GAP + GLISS_MIN;
    if (a && z) needs.push([index.get(a.key), index.get(z.key), a.right * a.size - z.left * z.size + room + GLISS_GAP, 0]);
    // Past the end of the bar the next one adds its own lead.
    else if (a) needs.push([index.get(a.key), Math.min(n, index.get(a.key) + 1), a.right * a.size + room, 0]);
  }
  for (const list of staffStacks) {
    list.forEach((s, k) => {
      const i = index.get(s.key);
      if (k === 0 && i === 0) lead = Math.max(lead, -s.left * s.size + 8, -s.textL * s.size + 2);
      const next = list[k + 1];
      if (next) needs.push([i, index.get(next.key), (s.right - next.left) * s.size + 5, (s.textR - next.textL) * s.size]);
      else needs.push([i, n, s.right * s.size + 6, s.textR * s.size]);
    });
  }
  needs.sort((a, b) => a[1] - b[1]);
  for (const [i, j, ink, text] of needs) {
    const short = Math.max(ink, text) - reach(i, j);
    if (short > 0) min[j - 1] += short;
  }
  // A first column whose own ink starts later still needs room for the rest.
  for (const list of staffStacks) {
    const i = index.get(list[0].key);
    if (i > 0) { const short = -list[0].left * list[0].size + 8 - lead - reach(0, i); if (short > 0) min[i - 1] += short; }
  }
  for (let i = 0; i < n; i += 1) ideal[i] = Math.max(ideal[i], min[i]);
  if (n === 0) { ideal.push(3.2 * SP); min.push(3 * SP); cols.push({ beat: 0, virtual: true }); tail = 0; }
  if (bar.rests) { ideal[0] = 7 * SP; min[0] = 5 * SP; }
  // Changes printed at the head of the bar.
  const keyW = Math.max(0, ...model.staves.map((s) => (s.bars[bi].keyChange ? keyWidth(s.bars[bi].keyChange.to, s.bars[bi].keyChange.from) : 0)));
  const timeW = timeWidth(bar);
  const head = (keyW ? keyW + 8 : 0) + (timeW ? timeW + 18 : 0) + (bar.repeatStart ? 22 : 0);
  // A clef change at a barline prints before it, in the bar that ends there.
  const nextClef = bi + 1 < model.bars.length ? Math.max(0, ...model.staves.map((s) => (s.bars[bi + 1].clefBefore ? clefWidth(s.bars[bi + 1].clefBefore) * 0.7 + 12 : 0))) : 0;
  tail += nextClef + (bar.repeatEnd ? 20 : 0) + (bar.barline === 'final' ? 10 : 0);
  return {
    cols, ideal, min, lead, tail, head, keyW, timeW, nextClef, idealSum: ideal.reduce((a, b) => a + b, 0), minSum: min.reduce((a, b) => a + b, 0),
  };
}

/** Width of a run of columns when every spring is scaled by `f`. */
const stretched = (bars, f) => {
  let s = 0;
  for (const b of bars) for (let i = 0; i < b.ideal.length; i += 1) s += Math.max(b.min[i], b.ideal[i] * f);
  return s;
};

export function solveStretch(bars, target) {
  let lo = 0;
  let hi = 1;
  while (stretched(bars, hi) < target && hi < 64) hi *= 2;
  for (let k = 0; k < 40; k += 1) {
    const mid = (lo + hi) / 2;
    if (stretched(bars, mid) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Break bars into systems: least total squared deviation from ideal. */
export function breakSystems(sizes, available) {
  const n = sizes.length;
  const fixed = (i, first) => sizes[i].lead + sizes[i].tail + (first ? 0 : sizes[i].head);
  const courtesy = (i) => (sizes[i] ? (sizes[i].keyW ? sizes[i].keyW + 10 : 0) + (sizes[i].timeW ? sizes[i].timeW + 18 : 0) : 0);
  const cost = new Array(n + 1).fill(Infinity);
  const from = new Array(n + 1).fill(-1);
  cost[0] = 0;
  for (let i = 0; i < n; i += 1) {
    if (cost[i] === Infinity) continue; // eslint-disable-line no-continue
    let ideal = 0;
    let min = 0;
    let fix = 0;
    for (let j = i; j < n; j += 1) {
      ideal += sizes[j].idealSum;
      min += sizes[j].minSum;
      fix += fixed(j, j === i);
      const room = available(i) - fix - courtesy(j + 1);
      const fits = room >= min && room >= ideal * 0.72;
      // The next bar may need no courtesy signature, so look a little further.
      if (!fits && j > i) { if (room + courtesy(j + 1) < min) break; continue; } // eslint-disable-line no-continue
      const last = j === n - 1;
      const r = room / ideal;
      let bad = r >= 1 ? (last ? 0.02 * (r - 1) : (r - 1) ** 2) : 4 * (1 - r) ** 2;
      if (!fits) bad += 50;
      if (last && j === i && n > 2 && r > 2) bad += 0.6; // a lone bar on the last line
      const c = cost[i] + bad + 0.02;
      if (c < cost[j + 1]) { cost[j + 1] = c; from[j + 1] = i; }
      if (!fits) break;
    }
  }
  const out = [];
  for (let e = n; e > 0; e = from[e]) out.unshift([from[e], e - 1]);
  return out;
}
