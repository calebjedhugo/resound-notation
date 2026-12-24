/**
 * Horizontal layout: each bar's columns with their minimum and ideal
 * distances, then line breaking, then the final x of every column.
 *
 * A column's x is the left edge of its noteheads. Bars are measured once per
 * song; a width change only re-runs breaking and stretching.
 */
import {
  SP, GLYPHS, box, width, textWidth,
} from './metrics.js';
import { clefParts, stemDownFor } from './model.js';
import { tremoloSign, PAIR_ROOM } from './tremolo.js';
import { getKeySignature } from '../lib/keySignatures.js';

const EPS = 1e-4;
export const HEAD_W = width('noteheadBlack');
export const GRACE = 0.62;
// Room around barlines and signatures, measured from Finale engravings.
const LEAD = 28; // barline to a notehead or rest
const LEAD_INK = 20; // barline to an accidental, grace note or arpeggio
const TAIL = 14; // last note to the barline
// Grace notes: from one's ink to the next ink of any kind, and what a flag or
// a ledger line adds to the ink of its notehead.
const GRACE_GAP = 11;
const GRACE_FLAG = 17;
const GRACE_LEDGER = 4;
// Breath marks and caesuras: room to the ink on the left, to a fermata or
// ledger line there, to the next ink, and to the barline.
const SIGN_GAP = 10;
const SIGN_MARK = 12;
const SIGNS = {
  breath: { glyph: 'breathMarkComma', next: 12, bar: 20 },
  caesura: { glyph: 'caesura', next: 12, bar: 12 },
};
const FLAG_W = 20; // how far an up-stem's flag reaches past its notehead
const TRILL_W = 62; // a trill sign and one wave of its line, from the notehead's left edge
const MARK = 8; // barline to a ledger line, dynamic or fermata
const BEAM_END = 20; // how much of a beam shows after the note where a line break divides it
export const SIG_GAP = 20; // before every clef, key and time signature
export const SIG_PAD = 12; // after the last of them, on top of the lead
export const REPEAT_START = 30; // an opening repeat's lines and dots
const PARENS = 0.85; // round a notehead: 1.7 spaces tall
const headGlyph = (shape) => ({
  long: 'noteheadBreve', breve: 'noteheadBreve', whole: 'noteheadWhole', half: 'noteheadHalf', black: 'noteheadBlack',
}[shape]);

/** A head's shape follows the written value, unless the note itself says filled or hollow. */
function headShape(note, value) {
  const { filled } = note.src;
  if (filled === true) return 'black';
  return filled === false && value.head === 'black' ? 'half' : value.head;
}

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
  const shape = headShape(note, value);
  const open = shape !== 'black';
  switch (note.head) {
    case 'x': case 'cross': return { glyph: { black: 'noteheadX', half: 'noteheadXHalf' }[shape] || 'noteheadXWhole' };
    case 'circle-x': return { glyph: 'noteheadCircleX', round: true };
    case 'diamond': case 'triangle': return { glyph: open ? 'noteheadDiamondWhite' : 'noteheadDiamondBlack' };
    case 'slash': return { glyph: 'noteheadSlashHorizontalEnds' };
    case 'none': return { glyph: 'noteheadBlack', invisible: true };
    default: return { glyph: headGlyph(shape) };
  }
}

export const yOf = (pos) => 40 - pos * (SP / 2);

/** The parts of a list that lie on each staff, the upper staff first. */
function byStaff(list, noteOf) {
  const staves = [...new Set(list.map((x) => noteOf(x).staff))].sort((a, b) => a.index - b.index);
  return staves.length > 1 ? staves.map((staff) => list.filter((x) => noteOf(x).staff === staff)) : [list];
}

/**
 * Heads of one chord, from the foot of its stem to the tip. Seconds sit on
 * opposite sides of the stem, on each staff by itself.
 */
function placeHeads(entry, notes, scale = 1) {
  const parts = byStaff(notes, (n) => n);
  // Without a stem the parts on two staves are two chords, unless a second voice fixes the side.
  const apart = parts.length > 1 && !entry.value.stem && !(entry.forced && !entry.alone);
  const place = (part) => {
    const down = apart ? stemDownFor(part.map((n) => n.pos)) : entry.stemDown;
    let prev = null;
    let displaced = false;
    return [...part].sort((a, b) => (down ? b.pos - a.pos : a.pos - b.pos)).map((n) => {
      const h = headFor(n, entry.value);
      const w = width(h.glyph) * scale;
      displaced = prev !== null && Math.abs(n.pos - prev) <= 1 && !displaced;
      prev = n.pos;
      return {
        note: n, shape: headShape(n, entry.value), ...h, w, r: h.round ? w / 2 : 10, dx: displaced ? (down ? -w + 2 : w - 2) : 0, y: yOf(n.pos),
      };
    });
  };
  return (entry.stemDown ? parts : parts.reverse()).flatMap(place);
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
    const staff = it.note && it.note.staff;
    let right = startX - 4;
    for (let tries = 0; tries < 12; tries += 1) {
      const hit = placed.find((p) => p.staff === staff && right > p.x0 - 3 && right - w < p.x1 + 1
        && it.y + b.y0 * it.scale < p.y1 - 1 && it.y + b.y1 * it.scale > p.y0 + 1); // eslint-disable-line no-loop-func
      if (!hit) break;
      right = hit.x0 - 3;
    }
    placed.push({ staff, x0: right - w, x1: right, y0: it.y + b.y0 * it.scale, y1: it.y + b.y1 * it.scale });
    it.dx = right - (it.parens ? 7 : 0) - b.x1 * it.scale;
  }
  return placed.length ? Math.min(...placed.map((p) => p.x0)) : startX;
}

/**
 * Parentheses round noteheads. One pair stands outside everything at its own
 * height: accidentals, dots, ledger lines, the other voice, a flag. Heads too
 * close for a pair each share a taller one. `ink` is that ink, around x = 0.
 */
function placeParens(entry, ink, scale) {
  const list = entry.heads.filter((h) => h.note.src.headParens && !h.invisible).sort((a, b) => a.y - b.y);
  const glyph = box('accidentalParensLeft');
  const half = glyph.y1 * PARENS * scale;
  const pairs = [];
  for (const h of list) {
    const last = pairs[pairs.length - 1];
    if (last && last.staff === h.note.staff && h.y - last.y1 < 2 * half) last.y1 = h.y;
    else { h.parens = { staff: h.note.staff, y0: h.y, y1: h.y }; pairs.push(h.parens); }
  }
  for (const p of pairs) {
    p.scale = PARENS * scale + (p.y1 - p.y0) / (glyph.y1 - glyph.y0);
    p.w = (glyph.x1 - glyph.x0) * p.scale;
    p.y0 -= half;
    p.y1 += half;
    const inside = ink.filter((k) => k.staff === p.staff && k.y0 < p.y1 - 1 && k.y1 > p.y0 + 1);
    p.x0 = Math.min(...inside.map((k) => k.x0)) - 4 * scale - p.w;
    p.x1 = Math.max(...inside.map((k) => k.x1)) + 4 * scale + p.w;
    ink.push(p);
  }
  return pairs;
}

/** The ink of an entry's heads, with their accidentals, dots, ledger lines and flag. */
function headInk(entry, scale, flagged, dx = 0) {
  const ink = [];
  for (const h of entry.heads) {
    const { staff, pos } = h.note;
    const x = dx + h.dx;
    const over = Math.abs(pos) >= 6 && staff.lines === 5 ? 7 * scale : 0;
    ink.push({ staff, x0: x - over, x1: x + h.w + over, y0: h.y - (h.round ? h.r : 10 * scale), y1: h.y + (h.round ? h.r : 10 * scale) });
    if (flagged && !entry.stemDown) ink.push({ staff, x0: x, x1: dx + (HEAD_W + 21) * scale, y0: h.y - 70 * scale, y1: h.y - 5 * scale });
    const a = h.accidental;
    if (a) {
      const b = box(a.glyph);
      const own = a.parens ? 7 : 0;
      ink.push({ staff, x0: dx + a.dx + b.x0 * a.scale - own, x1: dx + a.dx + b.x1 * a.scale + own, y0: a.y + b.y0 * a.scale, y1: a.y + b.y1 * a.scale });
    }
  }
  const x = dx + entry.dotX;
  if (entry.dots) entry.dotsAt.forEach(({ staff, y }) => ink.push({ staff, x0: x, x1: x + 8 * scale + (entry.dots - 1) * 11 * scale, y0: y - 4, y1: y + 4 }));
  return ink;
}

const hasFlag = (e) => e.value.flags > 0 && !e.beam && e.value.stem && e.el.stem !== 'none';

/** Whether a note's beam goes on in the next bar, which may stand in the next line. */
const leavesBar = (e) => {
  const next = e.beam && e.beam.entries[e.beam.entries.indexOf(e) + 1];
  return Boolean(next) && next.bar > e.bar;
};

/** Lay a run of grace notes out from x = 0. The width ends where the next ink may start. */
function graceRun(list, stemDown) {
  let x = 0;
  list.forEach((g) => {
    g.stemDown = g.src.stem === 'up' || g.src.stem === 'down' ? g.src.stem === 'down' : stemDown;
    g.heads = placeHeads({ stemDown: g.stemDown, value: g.value }, g.notes, GRACE);
    const accs = g.heads.filter((h) => h.note.accidental).map((h) => { h.accidental = { glyph: h.note.accidental, y: h.y, scale: GRACE, parens: h.note.accidentalParens }; return h.accidental; });
    const ledger = g.heads.some((h) => Math.abs(h.note.pos) >= 6) ? GRACE_LEDGER : 0;
    const flag = g.value.flags && !g.beam && !g.stemDown ? GRACE_FLAG : 0;
    const accLeft = accs.length ? placeAccidentals(accs, 0) : 0;
    const pairs = placeParens(g, headInk(g, GRACE, flag > 0), GRACE);
    x += Math.max(ledger, -accLeft, ...pairs.map((p) => -p.x0));
    g.x = x;
    const heads = HEAD_W * GRACE * (g.heads.some((h) => h.dx) ? 2 : 1);
    x += Math.max(heads + ledger, heads + flag, ...pairs.map((p) => p.x1)) + GRACE_GAP + (g.gliss ? 2 * GLISS_GAP : 0);
  });
  return x;
}

const graceStemDown = (e) => e.forced === 'down' && !e.alone;

/** Everything of one staff that sounds at one beat, laid out around x = 0. */
function layoutStack(entries) {
  let left = 0;
  let right = 0;
  const sounding = entries.filter((e) => !e.rest && !e.hidden);
  sounding.forEach((e) => {
    e.scale = e.cue ? 0.75 : 1;
    e.heads = placeHeads(e, e.notes.filter((n) => !n.hidden), e.scale);
    // What the stem and the marks line up with: an ordinary head, or a round one.
    e.headW = Math.max(HEAD_W * e.scale, ...e.heads.filter((h) => h.round).map((h) => h.w));
    e.dx = 0;
  });
  // Two voices on one beat: share a unison head, else step the stem-down one aside.
  sounding.sort((a, b) => Number(a.stemDown) - Number(b.stemDown));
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
      const alike = e.heads.every((a) => o.heads.every((b) => a.note.pos !== b.note.pos || (a.shape === 'black') === (b.shape === 'black')));
      const sameHead = e.value.head === o.value.head || (e.value.stem && o.value.stem && e.value.head === 'black' && o.value.head === 'black');
      const allShared = e.heads.every((a) => o.heads.every((b) => a.note.pos === b.note.pos || Math.abs(a.note.pos - b.note.pos) > 1));
      if (sameHead && alike && allShared && !crossing && e.dots === o.dots && e.stemDown !== o.stemDown) continue; // eslint-disable-line no-continue
      const shiftRight = Math.max(...o.heads.map((h) => h.dx + h.w)) + o.dx + (crossing && !clash ? 2 : 1);
      e.dx = Math.max(e.dx, shiftRight - Math.min(...e.heads.map((h) => h.dx)));
    }
  }
  const accidentals = [];
  const lefts = new Map(); // where the heads on each staff begin
  for (const e of sounding) {
    for (const h of e.heads) {
      left = Math.min(left, e.dx + h.dx);
      lefts.set(h.note.staff, Math.min(lefts.get(h.note.staff) || 0, e.dx + h.dx));
      right = Math.max(right, e.dx + h.dx + h.w);
      if (h.note.accidental) {
        const it = { glyph: h.note.accidental, y: h.y, scale: e.scale, parens: h.note.accidentalParens, entry: e, note: h.note };
        h.accidental = it;
        accidentals.push(it);
      }
    }
  }
  const headLeft = left;
  // Marks that hang over the heads and must stay on their side of a barline.
  let markR = 0;
  let ledgerL = 0;
  for (const e of sounding) {
    for (const h of e.heads) {
      if (Math.abs(h.note.pos) < 6) continue; // eslint-disable-line no-continue
      markR = Math.max(markR, e.dx + h.dx + h.w + 7 * e.scale);
      ledgerL = Math.min(ledgerL, e.dx + h.dx - 7 * e.scale);
    }
  }
  for (const e of sounding) if (leavesBar(e)) markR = Math.max(markR, e.dx + HEAD_W * e.scale + BEAM_END);
  const fermata = entries.some((e) => !e.hidden && e.articulations.includes('fermata'));
  if (fermata) markR = Math.max(markR, (HEAD_W + width('fermataAbove')) / 2);
  if (accidentals.length) left = Math.min(left, ...byStaff(accidentals, (it) => it.note).map((part) => placeAccidentals(part, lefts.get(part[0].note.staff))));
  for (const it of accidentals) it.dx -= it.entry.dx;
  for (const e of sounding) {
    if (!e.dots) continue; // eslint-disable-line no-continue
    const flag = e.value.flags && !e.beam && !e.stemDown && e.value.stem && e.el.stem !== 'none';
    e.dotX = Math.max(right - e.dx, flag ? e.headW + FLAG_W * e.scale : 0) + 7;
    e.dotsAt = byStaff(e.heads, (h) => h.note).flatMap((part) => {
      const taken = new Set();
      return [...part].sort((a, b) => b.note.pos - a.note.pos).map((h) => {
        let p = h.note.pos % 2 === 0 ? h.note.pos + (e.forced === 'down' && !e.alone ? -1 : 1) : h.note.pos;
        if (taken.has(p)) p -= 2;
        taken.add(p);
        return { staff: h.note.staff, y: yOf(p) };
      });
    });
  }
  right = Math.max(right, ...sounding.filter((e) => e.dots).map((e) => e.dx + e.dotX + e.dots * 11));
  right = Math.max(right, ...sounding.filter((e) => [].concat(e.el.trillLine).includes('start')).map((e) => e.dx + TRILL_W));
  if (sounding.some((e) => e.heads.some((h) => h.note.src.headParens))) {
    const ink = sounding.flatMap((e) => headInk(e, e.scale, hasFlag(e), e.dx));
    for (const e of sounding) {
      const pairs = placeParens(e, ink, e.scale);
      left = Math.min(left, ...pairs.map((p) => p.x0));
      right = Math.max(right, ...pairs.map((p) => p.x1));
    }
  }
  for (const e of sounding) {
    if (hasFlag(e)) right = Math.max(right, e.dx + (e.stemDown ? 0 : Math.max(HEAD_W, e.headW)) + 22 * e.scale);
    const tied = e.notes.filter((n) => n.tie === 'start' || n.tie === 'continue' || n.src.letRing);
    // Beside its note goes a tie on the stem's side, within a chord, or to nothing.
    const beside = tied.some((n) => n.src.letRing) || e.heads.length > 1 || (Boolean(e.forced) && !e.alone);
    if (tied.length) right += beside ? TIE_ROOM_BESIDE : TIE_ROOM;
  }
  // A wave across staves stands clear of the chord on each; see measureBar.
  for (const roll of new Set(entries.flatMap((e) => e.rolls || []))) {
    const { size } = entries[0].staff;
    roll.left = Math.min(left * size, roll.left === undefined ? Infinity : roll.left);
    roll.x = roll.left - ROLL_X;
    left = (roll.left - ROLL_ROOM) / size;
  }
  // Grace notes stand in a run just before their note or rest. Those that close
  // a note, or hang on something invisible, are placed by measureBar.
  let graced = false;
  for (const e of entries) {
    const before = e.hidden ? [] : e.graces.filter((g) => !g.after && !g.hidden);
    if (!before.length) continue; // eslint-disable-line no-continue
    const from = Math.min(left, ledgerL) - graceRun(before, graceStemDown(e));
    before.forEach((g) => { g.x += from - (e.dx || 0); });
    left = from;
    graced = true;
  }
  for (const e of entries) {
    if (e.rest && !e.hidden && !e.fullMeasure) {
      e.dx = 0;
      const g = restGlyph(e.value);
      right = Math.max(right, width(g) + e.value.flags * 1 + (e.dots ? 7 + e.dots * 11 : 0));
    }
  }
  for (const e of sounding) {
    const sign = e.value.stem && e.el.stem !== 'none' && tremoloSign(e);
    if (sign && e.stemDown) left = Math.min(left, e.dx - sign.wide);
    else if (sign) right = Math.max(right, e.dx + e.headW + sign.wide);
  }
  for (const e of sounding) if (e.pair) e.room = [left, right];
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
  return {
    left, right, textL, textR, headLeft, markR, ledgerL, graced, fermata,
  };
}

/**
 * Notes printed on another staff take their room there too: for each staff they
 * visit, a list of its own stacks and theirs together. On a beat that both
 * share, the visitors' accidentals stand left of the staff's own ink.
 */
function visitedStacks(stacks, entries) {
  const visitors = entries.filter((e) => e.crossStaff && e.heads);
  const lists = new Map();
  for (const home of visitors.length ? stacks : []) {
    const heads = visitors.filter((e) => e.staff === home.staff && Math.round(e.beat * 4096) === home.key)
      .flatMap((e) => e.heads.filter((h) => h.note.staff !== e.staff).map((h) => ({ ...h, x: e.dx + h.dx, e })));
    for (const staff of new Set(heads.map((h) => h.note.staff))) {
      if (!lists.has(staff)) lists.set(staff, stacks.filter((s) => s.staff === staff).map((s) => ({ ...s })));
      const list = lists.get(staff);
      const own = list.find((s) => s.key === home.key);
      const here = heads.filter((h) => h.note.staff === staff);
      const signs = here.filter((h) => h.accidental);
      let left = Math.min(...here.map((h) => h.x));
      if (own && signs.length) {
        left = placeAccidentals(signs.map((h) => h.accidental), Math.min(left, own.left));
        signs.forEach((h) => { h.accidental.dx -= h.e.dx; });
      } else for (const { e, accidental: a } of signs) left = Math.min(left, e.dx + a.dx + box(a.glyph).x0 * a.scale - (a.parens ? 7 : 0));
      if (own) Object.assign(own, { left: Math.min(own.left, left), right: Math.max(own.right, home.right) });
      else list.push({ ...home, staff, left, textL: 0, textR: 0, graced: false, signed: false });
    }
  }
  lists.forEach((list) => list.sort((a, b) => a.key - b.key));
  return [...lists.values()];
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
  return n ? n * unit + SIG_PAD : 0;
}

/** Room for signatures in a row: each stands clear of whatever is before it. */
export const signatureWidth = (keyW, timeW) => (keyW ? SIG_GAP + keyW : 0) + (timeW ? SIG_GAP + timeW + SIG_PAD : 0);

const dynamicWidth = (text) => {
  const letters = [...text];
  if (!letters.every((c) => GLYPHS[`dyn-${c}`])) return textWidth(text, 32, { bold: true });
  return letters.reduce((a, c) => a + box(`dyn-${c}`).x1, -box(`dyn-${letters[0]}`).x0);
};

/** How far a bar's closing barline reaches back into the bar. */
function barlineWidth(model, bi) {
  const { barline, repeatEnd } = model.bars[bi];
  const next = model.bars[bi + 1];
  if (repeatEnd) return 35;
  const kind = barline && barline !== 'single' ? barline : (next ? next.barlineLeft : !barline && 'final');
  return { none: 0, double: 13, final: 21, heavyLight: 17, heavyHeavy: 25, heavy: 10 }[kind] ?? 3;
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
  const closing = [];
  const glisses = model.glisses.filter((q) => q.from.e.bar === bi);
  for (const { from } of glisses) if (from.g) from.g.gliss = true;
  // Chords rolled together: find the leftmost ink on any staff first.
  for (const staff of model.staves) {
    const rolled = staff.bars[bi].entries.filter((e) => (e.rolls || []).some((r) => r.low.staff !== r.high.staff));
    for (const at of new Set(rolled.map((e) => e.at))) layoutStack(rolled.filter((e) => e.at === at));
  }
  for (const staff of model.staves) {
    const sb = staff.bars[bi];
    const byBeat = new Map();
    for (const e of sb.entries) {
      if (e.fullMeasure && e.rest && e.graces.every((g) => g.after)) continue; // eslint-disable-line no-continue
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
    staffStacks.push(list);
    // Graces that lead to the end of a note's time, or to an invisible one, and
    // the breath marks and caesuras that end it.
    for (const e of sb.entries) {
      const [before, after] = [false, true].map((side) => e.graces.filter((g) => !g.hidden && Boolean(g.after) === side));
      if (before.length && e.hidden) closing.push({ e, list, graces: before, beat: e.beat });
      e.signs = [];
      // Two notes in tremolo are one sound: its breath comes after both.
      const { beat: start, dur } = e.pair && e.pair.to.bar === bi ? e.pair.to : e;
      for (const kind of Object.keys(SIGNS)) {
        const beat = start + dur;
        if (e.hidden || !e.articulations.includes(kind)) continue; // eslint-disable-line no-continue
        // Voices that breathe together share one sign.
        if (closing.some((c) => c.list === list && c.sign === SIGNS[kind] && Math.abs(c.beat - beat) < EPS)) continue; // eslint-disable-line no-continue
        closing.push({ e, list, sign: SIGNS[kind], graces: [], beat });
      }
      if (after.length) closing.push({ e, list, graces: after, beat: e.beat + e.dur });
    }
  }
  if (closing.length && !columns.size) columns.set(0, { beat: 0, virtual: true });
  const cols = [...columns.values()].sort((a, b) => a.beat - b.beat);
  const index = new Map(cols.map((c, i) => [Math.round(c.beat * 4096), i]));
  const n = cols.length;
  index.set(Infinity, n);
  const needs = [];
  // They stand just before the next column, or before the barline: from the right,
  // graces of what follows, then a breath, then the graces that close the note.
  const order = ({ sign, graces }) => (sign ? 1 : graces[0].after ? 2 : 0);
  closing.sort((a, b) => order(a) - order(b));
  for (const { e, list, graces, beat, sign } of closing) {
    const col = cols.findIndex((c) => c.beat * 4096 >= Math.round(beat * 4096) - 1);
    const key = col < 0 ? Infinity : Math.round(cols[col].beat * 4096);
    let next = list.find((s) => s.key === key);
    if (!next) {
      next = {
        key, staff: e.staff, size: e.staff.size, left: col < 0 ? GRACE_GAP - TAIL : 0, right: 0, textL: 0, textR: 0, headLeft: 0, markR: 0, ledgerL: 0,
      };
      list.push(next);
    }
    let from = Math.min(next.left, next.ledgerL);
    if (sign) {
      if (next.fermata) from = Math.min(from, (HEAD_W - width('fermataAbove')) / 2);
      from = (key === Infinity && !next.signed && !next.graced ? -sign.bar : from - sign.next) - width(sign.glyph);
      e.signs.push({ glyph: sign.glyph, x: from, col: col < 0 ? n : col });
      next.signed = true;
    } else {
      from -= graceRun(graces, graceStemDown(e));
      graces.forEach((g) => { g.x += from; g.col = col < 0 ? n : col; });
      next.graced = true;
    }
    next.left = from;
    // A whole-bar rest stands in the middle of the bar.
    if (e.fullMeasure && !e.hidden) needs.push([0, n, 2 * (HEAD_W + (sign ? SIGN_GAP : 0) - from) * next.size, 0]);
  }
  staffStacks.push(...visitedStacks(staffStacks.flat(), model.staves.flatMap((s) => s.bars[bi].entries)));
  staffStacks.forEach((list) => list.sort((a, b) => a.key - b.key));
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
  let lead = LEAD;
  const reach = (i, j) => { let s = 0; for (let k = i; k < j; k += 1) s += min[k]; return s; };
  for (const { from, to } of glisses) {
    const closes = to.g && to.g.col !== undefined && to.e.bar === bi;
    if (!closes && from.n !== to.n && Math.abs(from.e.at - to.e.at) < EPS) continue; // eslint-disable-line no-continue
    if (from.g && from.g.after) continue; // eslint-disable-line no-continue
    const key = ({ e }) => Math.round(e.beat * 4096);
    const stacks = staffStacks.flat();
    const a = stacks.find((s) => s.staff === from.e.staff && s.key === key(from));
    const room = GLISS_GAP + GLISS_MIN;
    if (a && closes) {
      const ink = Math.min(0, ...to.g.heads.map((h) => (h.accidental ? h.accidental.dx : 0)));
      needs.push([index.get(a.key), to.g.col, (a.right - to.g.x - ink) * a.size + room + GLISS_GAP, 0]);
      continue; // eslint-disable-line no-continue
    }
    // A fall ends before whatever its staff plays next.
    const z = from.n === to.n ? stacks.find((s) => s.staff === from.e.staff && s.key > key(from))
      : from.e.bar === to.e.bar && stacks.find((s) => s.staff === to.e.staff && s.key === key(to));
    if (a && z) needs.push([index.get(a.key), index.get(z.key), a.right * a.size - z.left * z.size + room + GLISS_GAP, 0]);
    // Past the end of the bar the next one adds its own lead.
    else if (a) needs.push([index.get(a.key), Math.min(n, index.get(a.key) + 1), a.right * a.size + room, 0]);
  }
  for (const staff of model.staves) {
    for (const e of staff.bars[bi].entries) {
      if (!e.pair || e !== e.pair.from) continue; // eslint-disable-line no-continue
      const { to, floats } = e.pair;
      const stem = (o) => o.dx + (o.stemDown ? 0 : o.headW);
      const [i, j] = [e, to].map((o) => (o.bar === bi ? index.get(Math.round(o.beat * 4096)) : n));
      const next = to.bar !== bi ? 0 : floats ? to.room[0] : stem(to);
      needs.push([i, j, ((floats ? e.room[1] : stem(e)) - next + PAIR_ROOM) * staff.size, 0]);
    }
  }
  for (const list of staffStacks) {
    list.forEach((s, k) => {
      const i = index.get(s.key);
      if (k === 0 && i === 0) lead = Math.max(lead, LEAD - s.headLeft * s.size, LEAD_INK - s.left * s.size, -s.textL * s.size + 2);
      if (i === n) return;
      const next = list[k + 1];
      const clear = next && (next.signed ? Math.max(s.right + SIGN_GAP, s.markR + SIGN_MARK) : next.graced ? Math.max(s.right, s.markR) + GRACE_GAP : s.right + 5 / s.size);
      if (next) needs.push([i, index.get(next.key), (clear - next.left) * s.size, (s.textR - next.textL) * s.size, next.graced]);
      if (!next || next.key === Infinity) needs.push([i, n, Math.max(s.right * s.size + TAIL, s.markR * s.size + MARK), s.textR * s.size]);
    });
  }
  // A dynamic is centred on its note and may be much wider than the head.
  for (const staff of model.staves) {
    const sb = staff.bars[bi];
    const marks = [
      ...sb.markers.filter((m) => m.el.dynamic !== undefined).map((m) => [m.at - bar.start, m.el.dynamic]),
      ...sb.entries.filter((e) => !e.hidden && !e.fullMeasure).flatMap((e) => [].concat(e.el.dynamics || []).map((d) => [e.beat, d])),
    ];
    for (const [beat, text] of marks) {
      const i = n ? index.get(Math.round(beat * 4096)) : 0;
      const w = dynamicWidth(String(text));
      if (i === 0) lead = Math.max(lead, ((w - HEAD_W) / 2) * staff.size + MARK);
      if (n && i === n - 1) needs.push([i, n, ((HEAD_W + w) / 2) * staff.size + MARK, 0]);
    }
  }
  needs.sort((a, b) => a[1] - b[1]);
  for (const [i, j, ink, text, graced] of needs) {
    const short = Math.max(ink, text) - reach(i, j);
    if (short <= 0) continue; // eslint-disable-line no-continue
    if (graced) {
      // Room for grace notes opens every gap under them alike, not one hole.
      const gaps = { min: min.slice(i, j), ideal: ideal.slice(i, j) };
      const f = solveStretch([gaps], ink);
      gaps.ideal.forEach((w, k) => { min[i + k] = Math.max(gaps.min[k], w * f); });
    }
    min[j - 1] += Math.max(0, Math.max(ink, text) - reach(i, j));
  }
  // A first column whose own ink starts later still needs room for the rest.
  for (const list of staffStacks) {
    if (!list.length) continue; // eslint-disable-line no-continue
    const i = index.get(list[0].key);
    if (i > 0) { const short = -list[0].left * list[0].size + LEAD_INK - lead - reach(0, i); if (short > 0) min[i - 1] += short; }
  }
  for (let i = 0; i < n; i += 1) ideal[i] = Math.max(ideal[i], min[i]);
  if (n === 0) { ideal.push(3.2 * SP); min.push(3 * SP); cols.push({ beat: 0, virtual: true }); }
  if (bar.rests) { ideal[0] = 7 * SP; min[0] = 5 * SP; }
  // Changes printed at the head of the bar.
  const keyW = Math.max(0, ...model.staves.map((s) => (s.bars[bi].keyChange ? keyWidth(s.bars[bi].keyChange.to, s.bars[bi].keyChange.from) : 0)));
  const timeW = timeWidth(bar);
  const head = signatureWidth(keyW, timeW) + (bar.repeatStart ? REPEAT_START : 0);
  // A clef change at a barline prints before it, in the bar that ends there.
  const nextClef = bi + 1 < model.bars.length ? Math.max(0, ...model.staves.map((s) => (s.bars[bi + 1].clefBefore ? clefWidth(s.bars[bi + 1].clefBefore) * 0.7 + 12 : 0))) : 0;
  const barlineW = barlineWidth(model, bi);
  const tail = nextClef + barlineW;
  return {
    cols, ideal, min, lead, tail, head, keyW, timeW, barlineW, goesOn: model.staves.some((s) => s.bars[bi].entries.some((e) => e.pair && e.pair.to.bar > bi)), empty: n === 0 && !bar.rests, idealSum: ideal.reduce((a, b) => a + b, 0), minSum: min.reduce((a, b) => a + b, 0),
  };
}

/** A bar of rests is about half as wide as the music around it. */
export function sizeEmptyBars(model, sizes, common) {
  const near = (i, step) => { let k = i + step; while (sizes[k] && sizes[k].empty) k += step; return sizes[k]; };
  sizes.forEach((s, i) => {
    if (!s.empty) return;
    const around = [near(i, -1), near(i, 1)].filter(Boolean).map((b) => b.idealSum + b.lead);
    const half = around.length ? around.reduce((a, b) => a + b, 0) / around.length / 2 : 0;
    // Never less than one long note would take, nor swollen beside a cadenza.
    s.ideal[0] = Math.max(idealWidth(model.bars[i].beats, common), Math.min(12 * SP, half) - s.lead);
    s.idealSum = s.ideal[0];
  });
  return sizes;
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
  const courtesy = (i) => (sizes[i] ? signatureWidth(sizes[i].keyW, sizes[i].timeW) : 0);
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
      if (sizes[j].goesOn) bad += 100; // two notes in tremolo stay in one line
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
