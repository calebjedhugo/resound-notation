/**
 * Horizontal layout: each bar's columns with their minimum and ideal
 * distances, then line breaking, then the final x of every column.
 *
 * A column's x is the left edge of its noteheads. Bars are measured once per
 * song; a width change only re-runs breaking and stretching.
 */
import { noteRoom } from '../lib/noteRoom.js';
import {
  SP, GLYPHS, box, width, textWidth,
} from './metrics.js';
import { clefParts, stemDownFor } from './model.js';
import { tremoloSign, pairRoom } from './tremolo.js';
import { keySigns } from '../lib/keySignatures.js';
import { barlinesJoin } from './brackets.js';
import { runsWidth, textSize } from './tempoText.js';
import {
  LAYER, layerOf, overTime, isModulation, ON_MARK, standsBeside, isTitle, runsOf, wordsAbove, levelWord, isGliss,
} from './texts.js';

const EPS = 1e-4;
const LATE = 3e-3; // tuplets leave tiny gaps between notes
export const HEAD_W = width('noteheadBlack');
export const GRACE = 0.62;
/** The size of a grace note's glyphs: smaller still before a cue note. */
export const graceScale = (g) => Math.round(GRACE * g.cueScale * 1000) / 1000;
export const GRACE_STEM = 46; // from the head's middle to the tip
export const FERMATA_AIR = 0.2 * SP; // between a fermata and the graces beside it; what comes nearer than half of it is cleared upward
// Room around barlines and signatures, measured from Finale engravings.
export const REST_BESIDE = 0.35 * SP; // from a stem or chord to the rest right of it
const LEAD = 28; // barline to a notehead or rest
const LEAD_INK = 20; // barline to an accidental, grace note or arpeggio
const TAIL = 14; // last note to the barline
const WORDS_AIR = 0.5 * SP; // from a text to the barline
const WORDS_WIDEN = 1.5; // how much wider than on their own account the gaps of a bar may get for its texts
// Beats from a note to a text that belongs to it: hardly any, so long after it, or so long before it.
const ON_NOTE = 0.05;
const AFTER_NOTE = 0.35;
const BEFORE_NOTE = 0.26;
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
const REST_HELD = 0.35 * SP; // from a note to the fermata over the rest after it, at least
const BREATH_AWAY = 2 * SP; // from a breath mark to the next ink, where there is much room

/**
 * Where a breath mark or caesura stands. A breath mark with room to spare stands in
 * the middle between its note and what follows, but no farther than two spaces from
 * the latter, and a full space if its note leaves so much.
 */
export function signX(sign, colX, end) {
  const x = (colX[sign.col] ?? end) + sign.x;
  if (!sign.after) return x;
  const { next } = SIGNS.breath;
  const free = x + next - colX[sign.after.col] - sign.after.x;
  return x + next - Math.min(BREATH_AWAY, Math.max(free / 2, Math.min(SP, free - SIGN_GAP)));
}
const FLAG_W = 20; // how far an up-stem's flag reaches past its notehead, or the stub of a beam
const TRILL_W = 62; // a trill sign and one wave of its line, from the notehead's left edge
// Lines are filled by stretching: how far beyond the natural distances they like to be.
const AIR = 1.3;
// The least a line of several bars is stretched, and the most a last line is.
// One that needs more to reach the margin ends early instead, at a natural density.
const TIGHTEST = 0.9;
export const LOOSEST = 2.5;
// Where one note of a run needs more room, all its gaps open together: up to
// this many times the stretch of the line, but no bar grows by more than a tenth.
const EVEN = 2;
const EVEN_COST = 1.1;
const KEPT = 0.5; // how much a stretched bar keeps of the width that its ink no longer needs there
const LONG_NOTE = 0.6; // a bar with one long note, of the mean bar as long as it is
// How far a ledger line reaches past its head, and at least where a bar hardly fits its line.
const LEDGER = 7;
const LEDGER_LEAST = 3;
// Between five lines and one: where the five stop after a note and come back
// before one, and how far the one line runs at least between there and a barline.
const LINES_STOP = 26;
export const LINES_BACK = 72;
const LINE_RUNS_ON = 44;
const NOTE_AIR = 0.6 * SP; // from a head to the next sign, head, rest or stroke, and from a rest's fermata to the note before, on a line that has room
const DYN_BEFORE = 0.6 * SP; // about a dynamic that stands before its note
const YIELD = 0.2; // the most that a gap gives of its width for that
const MARK_AIR = 5; // between the accents or tenutos of neighbouring notes
const MARK_GIVE = 4; // how much of that a line that is full may take back
const MARK = 8; // barline to a ledger line, dynamic or fermata
const X_HEIGHT = 0.45; // of the type size
export const F_LEAN = 8; // an f leans this far past its width
// Dynamics and hairpins side by side.
export const DYN_APART = 0.8 * SP; // between two dynamics
export const DYN_GIVE = SP; // a dynamic steps this far off its note, at most, to make room beside it
export const DYN_EDGE = 0.2 * SP; // from a dynamic to a barline
export const WORD_EDGE = 0.5 * SP; // from a barline to a word that leads to a dynamic
export const HAIRPIN_LEAST = 2.5 * SP; // the shortest hairpin, and the shortest piece of one at a line break
const HAIRPIN_HOLDS = 4 * SP + 2 * DYN_GIVE; // the same from its point to a dynamic in its opening; for this no dynamic steps aside
export const HAIRPIN_AFTER = { gap: 0.8 * SP, least: 0.5 * SP }; // from a mark to the hairpin that starts there
export const HAIRPIN_BEFORE = { gap: SP, least: 0.6 * SP }; // from a hairpin to the mark that it leads to
export const HAIRPIN_APART = 0.6 * SP; // between two hairpins that follow each other
export const HAIRPIN_EDGE = 0.5 * SP; // from the end of a hairpin to a barline
export const WORD_GAP = 0.6 * SP; // from a dynamic to the word that is one mark with it
const WORD_GIVE = 2 * SP; // after a word at the start of a bar, a dynamic may stand so far to the right of its note
export const STEM_CLEAR = 0.4 * SP; // from a dynamic to the stem of a beam between two staves, and from a hairpin with a word to the next note
/** So near to an end of a hairpin, in beats, a dynamic is the one that it starts from, or leads to. */
export const nearEnd = ({ from, to }) => Math.max(0.25, Math.min(1, (to - from) / 6));
export const BARS_APART = 1.5 * SP; // between marks of the tempo in one line, or they read as one
const EQUATIONS_APART = 2.5 * SP; // from a metric modulation to the metronome mark after it
/** How far a mark of the tempo stands behind another one, where there is room. */
export const headGap = (before, el) => (isModulation(before) && overTime(el) ? EQUATIONS_APART : BARS_APART);
export const PEDAL_GIVE = 1.5 * SP; // a pedal sign gives way so far to what stands beside it
const MARK_SHARE = 0.4; // of the time between two notes: marks closer than that do not open the gap any more
const BEAM_END = 20; // how much of a beam shows after the note where a line break divides it
export const SIG_GAP = 20; // before every clef, key and time signature
export const SIG_PAD = 12; // after the last of them, on top of the lead
export const REPEAT_START = 30; // an opening repeat's lines and dots
const DOT_GAP = 7; // a head, or a flag, to its dot
export const DOT_W = 8;
export const DOT_PITCH = 19; // from one dot of a note to the next
const PARENS = 0.85; // round a notehead: 1.7 spaces tall
const STEM_STEPS = 7; // the usual length of a stem, in half spaces
const SECOND_MEETS = 3.5; // so much the two heads of a second between voices overlap: then both stems make one line
const HEAD_AIR = 4; // from the ink of a head to its parentheses
const PARENS_AIR = 2; // an accidental to its parentheses
const MARK_PARENS = 0.3 * SP; // a breath mark or a dynamic to its parentheses
const SIGN_AIR = 6; // an accidental, or its parentheses, to the head
const headGlyph = (shape) => ({
  long: 'noteheadBreve', breve: 'noteheadBreve', whole: 'noteheadWhole', half: 'noteheadHalf', black: 'noteheadBlack',
}[shape]);

/** A head's shape follows the written value, unless the note itself says filled or hollow. */
function headShape(note, value) {
  const { filled } = note.src;
  if (filled === true) return 'black';
  return filled === false && value.head === 'black' ? 'half' : value.head;
}

// A box round free notes: from their ink to the middle of its side, on to the
// next ink, and the least length of the heavy line that shows how long they go on.
export const BOX_SIDE = 13.5;
const BOX_ROOM = 2 * BOX_SIDE;
const LINE_ROOM = 70;
// A rolled chord's wave: its centre, and the room it takes, left of all other ink.
const ROLL_X = 14;
const ROLL_ROOM = 18;
const ROLL_LEDGER = 4; // so much nearer it may come to a ledger line than to a head
// A glissando: clear of the note on either side, and never shorter than this.
export const GLISS_GAP = 7;
const GLISS_MIN = 30;
export const GLISS_START = 2; // where one that goes on in a new line begins: so far before the end of the signatures' room, half a space after them
export const GLISS_TEXT = 26; // the size of its words
const GLISS_ON = 50; // the least of it there: two waves
// Room after a tied note, so that the tie is long enough to see: over the heads, or between them.
const TIE_ROOM = 14;
const TIE_ROOM_BESIDE = 30;
const GRACE_TIE_GAP = 4; // steps between two heads that a grace note's tie can pass through

/** The glyph (or drawn shape) for one notehead; `tall`: it reaches farther up and down than a space, as the strokes of a breve do. */
export function headFor(note, value) {
  const shape = headShape(note, value);
  const open = shape !== 'black';
  switch (note.head) {
    case 'x': case 'cross': return { glyph: { black: 'noteheadX', half: 'noteheadXHalf' }[shape] || 'noteheadXWhole' };
    case 'circle-x': return { glyph: 'noteheadCircleX', round: true, tall: true };
    case 'diamond': case 'triangle': return { glyph: open ? 'noteheadDiamondWhite' : 'noteheadDiamondBlack' };
    case 'slash': return { glyph: 'noteheadSlashHorizontalEnds' };
    case 'none': return { glyph: 'noteheadBlack', invisible: true };
    default: return { glyph: headGlyph(shape), ...(headGlyph(shape) === 'noteheadBreve' && { tall: true }) };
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
  // Without a stem the parts on two staves are two chords, unless a second voice fixes the side;
  // and pitch decides the side where the stems against the chord do not tell it from them.
  const apart = !entry.value.stem && (entry.likeOthers || (parts.length > 1 && !(entry.forced && !entry.alone)));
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
        note: n, shape: headShape(n, entry.value), ...h, w, r: h.tall ? box(h.glyph).y1 * scale : 10, dx: displaced ? (down ? -w + 2 : w - 2) : 0, y: yOf(n.pos),
      };
    });
  };
  return (entry.stemDown ? parts : parts.reverse()).flatMap(place);
}

/** The ink of an accidental with its parentheses. `dx`, once it has a place, is the left edge of the sign itself. */
export function signBox({
  glyph, scale, parens, y, dx = 0,
}) {
  const b = box(glyph);
  const paren = box('accidentalParensLeft');
  const [reach, half] = parens ? [paren.x1 + PARENS_AIR, paren.y1] : [0, 0];
  return {
    x0: dx + (b.x0 - reach) * scale, x1: dx + (b.x1 + reach) * scale, y0: y + Math.min(b.y0, -half) * scale, y1: y + Math.max(b.y1, half) * scale,
  };
}

/** The heads of one voice in boxes, each with the height of its ledger lines. */
const headBoxes = (entry) => entry.heads.map(({
  note: { staff, pos }, dx, w, y, r, tall,
}) => ({
  entry,
  staff,
  x0: entry.dx + dx,
  x1: entry.dx + dx + w,
  y0: Math.min(y - (tall ? r : 10 * entry.scale), pos <= -6 ? yOf(-6) : y),
  y1: Math.max(y + (tall ? r : 10 * entry.scale), pos >= 6 ? yOf(6) : y),
}));

/**
 * Stack accidentals leftward: nearest free column, outer notes first. `startOf`
 * tells where the heads begin that a sign must clear whatever their height;
 * `heads` are others, which it clears only where they stand in its way.
 */
function placeAccidentals(items, startOf, heads = []) {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const order = [];
  for (let lo = 0, hi = sorted.length - 1; lo <= hi; lo += 1, hi -= 1) {
    order.push(sorted[lo]);
    if (hi !== lo) order.push(sorted[hi]);
  }
  const placed = [];
  for (const it of order) {
    const b = signBox({ ...it, dx: 0 });
    const staff = it.note && it.note.staff;
    const air = SIGN_AIR * it.scale;
    const walls = [...heads.filter((h) => h.entry !== it.entry).map((h) => ({ ...h, air })), ...placed].filter((p) => p.staff === staff && b.y0 < p.y1 - 1 && b.y1 > p.y0 + 1);
    it.dx = startOf(it) - air - b.x1;
    for (let hit = true; hit;) {
      hit = walls.find((p) => it.dx + b.x1 > p.x0 - p.air + EPS && it.dx + b.x0 < p.x1 + 1); // eslint-disable-line no-loop-func
      if (hit) it.dx = hit.x0 - hit.air - b.x1;
    }
    placed.push({ staff, air: 3, ...signBox(it) });
  }
  return Math.min(...placed.map((p) => p.x0));
}

/** Parentheses round a mark so tall: their size, and the room each takes beside it. */
function markParens(tall) {
  const glyph = box('noteheadParensLeft');
  const scale = Math.max(PARENS, tall / (glyph.y1 - glyph.y0));
  const w = (glyph.x1 - glyph.x0) * scale;
  return { scale, w, room: w + MARK_PARENS, half: glyph.y1 * scale };
}

/** Parentheses round a dynamic are as tall as an f, whatever its letters. */
export const DYNAMIC_PARENS = markParens(box('dyn-f').y1 - box('dyn-f').y0);

/**
 * Parentheses round noteheads. One pair stands outside everything at its own
 * height: accidentals, dots, ledger lines, the other voice, a flag. Heads too
 * close for a pair each share a taller one. `ink` is that ink, around x = 0.
 * Of a pair that encloses several notes the first has the left one only, the
 * last the right one.
 */
function placeParens(entry, ink, scale) {
  const list = entry.heads.filter((h) => h.note.src.headParens && !h.invisible).sort((a, b) => a.y - b.y);
  const glyph = box('noteheadParensLeft');
  const half = glyph.y1 * PARENS * scale;
  const pairs = [];
  for (const h of list) {
    const last = pairs[pairs.length - 1];
    const only = h.note.src.headParens;
    if (last && last.only === only && last.staff === h.note.staff && h.y - last.y1 < 2 * half) last.y1 = h.y;
    else { h.parens = { only, staff: h.note.staff, y0: h.y, y1: h.y }; pairs.push(h.parens); }
  }
  for (const p of pairs) {
    p.scale = PARENS * scale + (p.y1 - p.y0) / (glyph.y1 - glyph.y0);
    p.w = (glyph.x1 - glyph.x0) * p.scale;
    p.y0 -= half;
    p.y1 += half;
    const inside = ink.filter((k) => k.staff === p.staff && k.y0 < p.y1 - 1 && k.y1 > p.y0 + 1);
    const room = HEAD_AIR * scale + p.w;
    p.x0 = Math.min(...inside.map((k) => k.x0)) - (p.only === 'right' ? 0 : room);
    p.x1 = Math.max(...inside.map((k) => k.x1)) + (p.only === 'left' ? 0 : room);
    ink.push(p);
  }
  return pairs;
}

/**
 * The places of a chord's dots, one for each space. A head on a line has its
 * dot above, or below in the lower of two voices where its stem goes down.
 * Where that space is taken it goes one down, but no farther than a space from its head.
 */
function dotPlaces(entry) {
  const below = entry.stemDown && entry.forced === 'down' && !entry.alone;
  const places = [];
  for (const { note: { staff, pos } } of [...entry.heads].sort((a, b) => b.note.pos - a.note.pos)) {
    const taken = (p) => places.some((d) => d.staff === staff && d.pos === p);
    const own = pos % 2 === 0 ? pos + (below ? -1 : 1) : pos;
    if (!taken(own)) places.push({ staff, pos: own });
    else if (own >= pos && !taken(own - 2)) places.push({ staff, pos: own - 2 });
  }
  return places;
}

/** Does a head of one entry stand level with a dot of the other? */
const levelWithDot = (head, entry) => entry.dotPlaces.some((d) => d.staff === head.note.staff && Math.abs(d.pos - head.note.pos) <= 1);

/** Two single notes a second apart, both dotted: their dots stand in one column. */
const dottedSecond = (a, b) => a.dots > 0 && b.dots > 0 && a.heads.length === 1 && b.heads.length === 1
  && a.heads[0].note.staff === b.heads[0].note.staff && Math.abs(a.heads[0].note.pos - b.heads[0].note.pos) === 1;

/** Does the stem of one entry pass a dot of the other? */
const stemPassesDot = (o, e) => stemmed(o) && e.dotPlaces.some(({ staff, pos }) => {
  const steps = o.heads.filter((h) => h.note.staff === staff).map((h) => (o.stemDown ? h.note.pos - pos : pos - h.note.pos));
  return steps.length > 0 && Math.max(...steps) > 0 && Math.min(...steps) < STEM_STEPS;
});

/** Does a slur over the notes lead on from here? */
const slurredOver = (e) => [].concat(e.el.slurs || []).some((q) => q.type === 'start' && q.side === 'above');

/** From the left edge of a note's first dot to the right edge of its last. */
export const dotsWidth = (e) => (DOT_W + (e.dots - 1) * DOT_PITCH) * e.scale;

/** Where the ink after a note's dots may start. */
export const dotsEnd = (e) => e.dotX + dotsWidth(e) + 3;

/**
 * The dots stand in one column, right of their own heads and flag and of any other
 * voice's head or stem on their way. Those of two single notes a second apart share it.
 */
function dotColumn(e, sounding) {
  let edge = Math.max(...e.heads.map((h) => h.dx + h.w), hasFlag(e) && !e.stemDown ? e.headW + FLAG_W * e.scale : 0);
  const others = sounding.filter((o) => o !== e).flatMap((o) => {
    const from = o.dx - e.dx;
    const heads = o.heads.filter((h) => !h.invisible && (levelWithDot(h, e) || dottedSecond(o, e))).map((h) => ({ x: from + h.dx, end: from + h.dx + h.w }));
    // Past a stem they stand beyond its heads too.
    return stemPassesDot(o, e) ? [...heads, { x: from + (o.stemDown ? 0 : o.headW), end: from + Math.max(...o.heads.map((h) => h.dx + h.w)) }] : heads;
  });
  for (const { x, end } of others.sort((a, b) => a.x - b.x)) if (x < edge + DOT_GAP + dotsWidth(e)) edge = Math.max(edge, end);
  return edge + DOT_GAP;
}

/** The ink of an entry's heads, with their accidentals, dots, ledger lines and flag. */
export function headInk(entry, scale, flagged, dx = 0) {
  const ink = [];
  for (const h of entry.heads) {
    const { staff, pos } = h.note;
    const x = dx + h.dx;
    const over = Math.abs(pos) >= 6 && staff.lines === 5 ? 7 * scale : 0;
    ink.push({ staff, x0: x - over, x1: x + h.w + over, y0: h.y - (h.tall ? h.r : 10 * scale), y1: h.y + (h.tall ? h.r : 10 * scale) });
    if (flagged && !entry.stemDown) ink.push({ staff, x0: x, x1: dx + (HEAD_W + 21) * scale, y0: h.y - 70 * scale, y1: h.y - 5 * scale });
    const a = h.accidental;
    if (a) ink.push({ staff, ...signBox({ ...a, dx: dx + a.dx }) });
  }
  const x = dx + entry.dotX;
  if (entry.dots) entry.dotsAt.forEach(({ staff, y }) => ink.push({ staff, x0: x, x1: x + dotsWidth(entry), y0: y - 4, y1: y + 4 }));
  return ink;
}

const stemmed = (e) => e.value.stem && e.el.stem !== 'none';
export const hasFlag = (e) => e.value.flags > 0 && !e.beam && stemmed(e);

/** The inner beams break over a rest: a lone note at either end of the beam has a stub toward it, 1 to the right, -1 to the left. */
function stubSide(e) {
  if (!e.beam || e.value.flags < 2) return 0;
  const notes = e.beam.entries.filter((o) => !o.rest);
  const i = notes.indexOf(e);
  const breaks = (a, b) => b.at > a.at + a.dur + EPS;
  if (i === 0 && notes.length > 1 && breaks(e, notes[1])) return 1;
  return i > 0 && i === notes.length - 1 && breaks(notes[i - 1], e) ? -1 : 0;
}
/** Whether a note's beam goes on in the next bar, which may stand in the next line. */
const leavesBar = (e) => {
  const next = e.beam && e.beam.entries[e.beam.entries.indexOf(e) + 1];
  return Boolean(next) && next.bar > e.bar;
};

/** Lay a run of grace notes out from x = 0. The width ends where the next ink may start. */
function graceRun(list, stemDown) {
  let x = 0;
  list.forEach((g) => {
    const scale = graceScale(g);
    g.stemDown = g.src.stem === 'up' || g.src.stem === 'down' ? g.src.stem === 'down' : stemDown;
    g.heads = placeHeads({ stemDown: g.stemDown, value: g.value }, g.notes, scale);
    const accs = g.heads.filter((h) => h.note.accidental).map((h) => { h.accidental = { glyph: h.note.accidental, y: h.y, scale, parens: h.note.accidentalParens }; return h.accidental; });
    const ledger = g.heads.some((h) => Math.abs(h.note.pos) >= 6) ? GRACE_LEDGER * g.cueScale : 0;
    const flag = g.value.flags && !g.beam && !g.stemDown ? GRACE_FLAG * g.cueScale : 0;
    const accLeft = accs.length ? placeAccidentals(accs, () => 0) : 0;
    const pairs = placeParens(g, headInk(g, scale, flag > 0), scale);
    x += Math.max(ledger, -accLeft, ...pairs.map((p) => -p.x0));
    g.x = x;
    const heads = HEAD_W * scale * (g.heads.some((h) => h.dx) ? 2 : 1);
    x += Math.max(heads + ledger, heads + flag, ...pairs.map((p) => p.x1)) + GRACE_GAP + (g.gliss ? 2 * GLISS_GAP : 0);
  });
  return x;
}

/** Does a note's tie lead away from it? */
export const tiedOn = (n) => n.src.tie === 'start' || n.src.tie === 'continue' || Boolean(n.src.letRing);

/**
 * Side of a grace note's tie: away from its stem, or the other one where a mark
 * stands at the grace's head, or a head on the way is too near to pass between.
 * `inner` if that leaves neither: then it lies in the gap beside the heads.
 */
export function graceTieSide(e, g, note) {
  const after = Boolean(g.after);
  const run = e.graces.slice(e.graces.indexOf(g)).filter((o) => !o.hidden && Boolean(o.after) === after);
  const others = [...run, ...(after ? [] : [e])].flatMap((o) => o.notes).filter((n) => n.staff === note.staff);
  const marked = [].concat(g.src.articulation || []).some((a) => ['staccato', 'tenuto', 'portato'].includes(a));
  const free = (up) => !(marked && up === g.stemDown) && !others.some((n) => {
    const past = (n.pos - note.pos) * (up ? 1 : -1);
    return past > 0 && past < GRACE_TIE_GAP;
  });
  const side = [g.stemDown, !g.stemDown].find(free);
  return { up: side ?? g.stemDown, inner: side === undefined };
}

/** Room the ties of graces need before their note: beside a stem, or between heads. */
function graceTieRoom(e, list) {
  return Math.max(0, ...list.flatMap((g) => g.notes.filter(tiedOn).map((n) => {
    const { up, inner } = graceTieSide(e, g, n);
    return inner ? TIE_ROOM_BESIDE : up !== g.stemDown ? TIE_ROOM : 0;
  })));
}

const graceStemDown = (e) => e.forced === 'down' && !e.alone;

/** Where the graces before a note have to end, so that a flag, stem or head that reaches up to its fermata stands beside the arc. */
function besideFermata(e, list) {
  if (!e.articulations.includes('fermata') || e.el.fermataSide === 'below' || e.axis === undefined) return Infinity;
  const top = Math.min(...list.map((g) => Math.min(...g.heads.map((h) => h.y)) - (g.value.stem && !g.stemDown ? GRACE_STEM * g.cueScale : 0)));
  return top < Math.min(0, ...e.heads.map((h) => h.y - 10)) ? e.dx + e.axis - width('fermataAbove', e.scale) / 2 - FERMATA_AIR : Infinity;
}

/** The last note of the bar that a note is held to by ties, or the note itself. */
function heldTo(e) {
  const tied = (o, ...kinds) => o.notes.some((n) => kinds.includes(n.tie));
  let last = e;
  for (const { entry: o } of e.voice.events) {
    if (o.at <= e.at + EPS || o.hidden) continue; // eslint-disable-line no-continue
    if (o.bar !== e.bar || o.rest || !tied(last, 'start', 'continue') || !tied(o, 'stop', 'continue')) break;
    last = o;
  }
  return last;
}

/**
 * Whether a chord hangs with a head left of its stem from a beam between two staves, as all
 * others do that hang from it, and one from above follows on one from below in turn.
 */
function hangsLeft({ beam, stemDown }) {
  if (!stemDown || !beam || !beam.cross) return false;
  const seconds = ({ notes }) => byStaff(notes, (n) => n).some((part) => part.some((a) => part.some((b) => a.pos - b.pos === 1)));
  const notes = beam.entries.filter((e) => !e.rest);
  return notes.some((e, i) => e.stemDown && notes[i + 2] && !notes[i + 1].stemDown && notes[i + 2].stemDown) && notes.every((e) => !e.stemDown || seconds(e));
}

/** Everything of one staff that sounds at one beat, laid out around x = 0. */
function layoutStack(entries) {
  let left = 0;
  let right = 0;
  const sounding = entries.filter((e) => !e.rest && !e.hidden);
  sounding.forEach((e) => {
    e.heads = placeHeads(e, e.notes.filter((n) => !n.hidden), e.scale);
    // What the stem and the marks line up with: an ordinary head, or a round one.
    e.headW = Math.max(HEAD_W * e.scale, ...e.heads.filter((h) => h.round).map((h) => h.w));
    // Marks and slurs stand over the middle of the real head, however wide; of a chord with seconds, of those on the stem's regular side.
    e.axis = Math.max(...e.heads.filter((h) => !h.dx).map((h) => h.w)) / 2;
    e.dx = 0;
    e.dotPlaces = e.dots ? dotPlaces(e) : [];
  });
  // Two voices on one beat: share a unison head, else step the stem-down one aside.
  sounding.sort((a, b) => Number(a.stemDown) - Number(b.stemDown));
  // But a dotted head goes right of an undotted one that would part it from its dot,
  // unless a slur over that one would have to cross its stem.
  if (sounding.length === 2 && sounding[0].dots && !sounding[1].dots && !slurredOver(sounding[1]) && sounding[1].heads.some((h) => levelWithDot(h, sounding[0]))) sounding.reverse();
  for (let i = 1; i < sounding.length; i += 1) {
    const e = sounding[i];
    for (let k = 0; k < i; k += 1) {
      const o = sounding[k];
      // Only heads on the same staff can meet; a voice may visit the next one. Crossed voices meet by their stems.
      const pairs = e.heads.flatMap((a) => o.heads.filter((b) => a.note.staff === b.note.staff).map((b) => [a, b]));
      const clash = pairs.some(([a, b]) => Math.abs(a.note.pos - b.note.pos) <= 1);
      const crossing = e.stemDown !== o.stemDown && (stemmed(e) || stemmed(o)) && pairs.some(([a, b]) => (e.stemDown ? b.note.pos < a.note.pos : a.note.pos < b.note.pos));
      if (!clash && !crossing) continue; // eslint-disable-line no-continue
      const unisons = pairs.filter(([a, b]) => a.note.pos === b.note.pos);
      const alike = unisons.every(([a, b]) => (a.shape === 'black') === (b.shape === 'black'));
      const sameHead = e.value.head === o.value.head || (e.value.stem && o.value.stem && e.value.head === 'black' && o.value.head === 'black');
      const allShared = pairs.every(([a, b]) => a.note.pos === b.note.pos || Math.abs(a.note.pos - b.note.pos) > 1);
      // Opposite stems tell two voices on one head apart. A note stated to have no stem borrows the head of the other.
      const bare = [e, o].some((n) => n.value.stem && n.el.stem === 'none');
      const paired = sameHead && alike && e.value.stem && o.value.stem && e.stemDown !== o.stemDown;
      if (allShared && !crossing && (paired || bare)) {
        const long = e.dur > o.dur ? 0 : 1;
        for (const pair of unisons) { const { glyph, shape, w } = pair[long]; Object.assign(pair[1 - long], { glyph, shape, w }); }
        continue; // eslint-disable-line no-continue
      }
      const second = pairs.some(([a, b]) => Math.abs(a.note.pos - b.note.pos) === 1);
      const shiftRight = Math.max(...pairs.map(([, b]) => b.dx + b.w)) + o.dx + (second ? -SECOND_MEETS : crossing && !clash ? 2 : 1);
      e.dx = Math.max(e.dx, shiftRight - Math.min(...pairs.map(([a]) => a.dx)));
    }
  }
  // In a beam between two staves such chords stand by their left heads: then the stems from above and below are even.
  if (sounding.length === 1 && hangsLeft(sounding[0])) sounding[0].dx = -Math.min(...sounding[0].heads.map((h) => h.dx));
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
  const headRight = right;
  // Marks that hang over the heads and must stay on their side of a barline.
  let markR = 0;
  let ledgerL = 0;
  const ledgers = {}; // from where to where they reach, how much shorter they may be, and how far out they stand, above and below the staff
  for (const e of sounding) {
    for (const h of e.heads) {
      if (Math.abs(h.note.pos) < 6) continue; // eslint-disable-line no-continue
      const x0 = e.dx + h.dx - LEDGER * e.scale;
      const x1 = e.dx + h.dx + h.w + LEDGER * e.scale;
      markR = Math.max(markR, x1);
      ledgerL = Math.min(ledgerL, x0);
      if (h.note.staff !== e.staff) continue; // eslint-disable-line no-continue
      const side = h.note.pos > 0 ? 'above' : 'below';
      const [a, b, give, out] = ledgers[side] || [x0, x1, Infinity, 0];
      ledgers[side] = [Math.min(a, x0), Math.max(b, x1), Math.min(give, (LEDGER - LEDGER_LEAST) * e.scale), Math.max(out, Math.abs(h.note.pos))];
    }
  }
  const marks = sounding.map(wideMark).filter(Boolean);
  for (const e of sounding) if (leavesBar(e)) markR = Math.max(markR, e.dx + HEAD_W * e.scale + BEAM_END);
  const fermata = Math.max(0, ...entries.filter((e) => !e.hidden && e.articulations.includes('fermata')).map((e) => width('fermataAbove', e.scale)));
  if (fermata) markR = Math.max(markR, (HEAD_W + fermata) / 2);
  if (accidentals.length) {
    const chordLeft = ({ entry: e, note }) => Math.min(0, ...e.heads.filter((h) => h.note.staff === note.staff).map((h) => e.dx + h.dx));
    left = Math.min(left, placeAccidentals(accidentals, chordLeft, sounding.flatMap(headBoxes)));
  }
  const signs = accidentals.filter((it) => it.note.staff === it.entry.staff).map(signBox);
  for (const it of accidentals) it.dx -= it.entry.dx;
  for (const e of sounding) {
    if (!e.dots) continue; // eslint-disable-line no-continue
    e.dotX = dotColumn(e, sounding);
    e.dotsAt = e.dotPlaces.map(({ staff, pos }) => ({ staff, y: yOf(pos) }));
  }
  right = Math.max(right, ...sounding.filter((e) => e.dots).map((e) => e.dx + dotsEnd(e)));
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
    const stub = stubSide(e);
    const stem = e.dx + (e.stemDown ? 0 : e.headW);
    if (stub > 0) right = Math.max(right, stem + FLAG_W * e.scale);
    if (stub < 0) left = Math.min(left, stem - FLAG_W * e.scale);
  }
  // The other note of a trill stands close behind the trilled one, a little further under a tie, whose curve is low there.
  for (const e of sounding) {
    const other = e.graces.filter((g) => g.beside && !g.hidden);
    if (!other.length) continue; // eslint-disable-line no-continue
    const arched = startsTie(e) && other.some((g) => g.notes.some((n) => n.pos !== e.notes[0].pos && n.pos > e.notes[0].pos === e.stemDown));
    const from = right + GRACE_GAP + (arched ? TIE_ROOM : 0);
    right = from + graceRun(other, graceStemDown(e)) - GRACE_GAP;
    other.forEach((g) => { g.x += from - e.dx; });
  }
  right = Math.max(right, ...sounding.filter((e) => e.trillLine).map((e) => e.dx + TRILL_W));
  // A wave across staves stands clear of the chord on each; see measureBar.
  for (const roll of new Set(entries.flatMap((e) => e.rolls || []))) {
    const { size } = entries[0].staff;
    roll.left = Math.min(left * size, (ledgerL + ROLL_LEDGER) * size, roll.left === undefined ? Infinity : roll.left);
    roll.x = roll.left - ROLL_X;
    left = (roll.left - ROLL_ROOM) / size;
  }
  // Grace notes stand in a run just before their note or rest. Those that close
  // a note, or hang on something invisible, are placed by measureBar.
  let graced = false;
  for (const e of entries) {
    const before = e.hidden ? [] : e.graces.filter((g) => !g.after && !g.hidden);
    if (!before.length) continue; // eslint-disable-line no-continue
    const run = graceRun(before, graceStemDown(e));
    const from = Math.min(Math.min(left, ledgerL) - graceTieRoom(e, before), besideFermata(e, before) + GRACE_GAP) - run;
    before.forEach((g) => { g.x += from - (e.dx || 0); });
    left = from;
    graced = true;
  }
  for (const e of entries) {
    if (e.rest && !e.hidden && !e.fullMeasure) {
      e.dx = e.restPos === undefined ? 0 : pastChords(e, sounding.map((o) => ({ e: o, heads: o.heads.filter((h) => h.note.staff === e.staff) })));
      right = Math.max(right, e.dx + restRoom(e));
    }
  }
  let struck = false;
  for (const e of sounding) {
    const sign = stemmed(e) && tremoloSign(e);
    if (sign && e.stemDown) { left = Math.min(left, e.dx - sign.wide); struck = true; }
    else if (sign) right = Math.max(right, e.dx + e.headW + sign.wide);
  }
  // Strokes that float between two chords also leave room for a tie at the first one.
  for (const e of sounding) if (e.pair) e.room = [left, right + tieRoom(e)];
  const textL = Math.min(0, ...entries.map((e) => e.lyricL || 0));
  const textR = Math.max(0, ...entries.map((e) => e.lyricR || 0));
  return {
    left, right, textL, textR, headLeft, headRight, markR, ledgerL, ledgers, signs, marks, graced, struck, fermata, rests: entries.filter((e) => e.rest && !e.hidden && !e.fullMeasure),
  };
}

/**
 * The accent or tenuto of a note, as wide as its head or wider: side by side at
 * one height they must not run together. Accents all stand outside the staff,
 * tenutos alone are level only over equal notes.
 */
function wideMark(e) {
  const accent = e.articulations.includes('accent');
  if (!accent && !e.articulations.some((a) => a === 'tenuto' || a === 'portato')) return null;
  const half = (width(accent ? 'accentAbove' : 'tenutoAbove') * e.scale) / 2;
  const cx = e.dx + e.axis;
  return { voice: e.voice, x0: cx - half, x1: cx + half, level: accent ? 'accent' : e.heads.map((h) => h.note.pos).join() };
}

/** Whether a tie of this note lies beside it: on the stem's side, within a chord, or to nothing. */
const tiesBeside = (e) => e.notes.some((n) => n.src.letRing) || e.heads.length > 1 || (Boolean(e.forced) && !e.alone);
const startsTie = (e) => e.notes.some((n) => n.tie === 'start' || n.tie === 'continue' || n.src.letRing);
const tieRoom = (e) => (startsTie(e) ? (tiesBeside(e) ? TIE_ROOM_BESIDE : TIE_ROOM) : 0);

/**
 * Room for the ties that start in a bar, as needs from column to column. A tie
 * over the heads passes dots and accidentals; one beside its note, on the
 * stem's side, within a chord or to nothing, starts and ends clear of them.
 */
function tieNeeds(entries, list, index) {
  const needs = [];
  for (const e of entries.filter((o) => !o.rest && !o.hidden)) {
    if (!startsTie(e)) continue; // eslint-disable-line no-continue
    const rings = e.notes.some((n) => n.src.letRing);
    const { size } = e.staff;
    const beside = tiesBeside(e);
    const key = Math.round(e.beat * 4096);
    const end = Math.round((e.beat + e.dur - LATE) * 4096);
    const next = list.find((s) => (rings ? s.key > key : s.key >= end) && s.key < Infinity);
    const heads = Math.max(...e.heads.map((h) => h.dx + h.w));
    const flag = hasFlag(e) && !e.stemDown ? Math.max(HEAD_W, e.headW) + 22 * e.scale : 0;
    const dots = e.dots ? dotsEnd(e) : 0;
    const from = e.dx + (beside ? Math.max(heads, flag, dots) : heads) + tieRoom(e);
    const room = next ? (from - (beside ? next.left : next.headLeft)) * size + 5 : from * size + TAIL;
    needs.push([index.get(key), index.get(next ? next.key : Infinity), room, 0]);
  }
  return needs;
}

/** Whether a sign stands at the height of one of the ledger lines on a side of the staff, the outermost of them for a note at `out`. */
function crossesLedger({ y0, y1 }, side, out) {
  for (let pos = 6; pos <= out; pos += 2) { const y = yOf(side === 'above' ? pos : -pos); if (y > y0 && y < y1) return true; }
  return false;
}

/** What a rest takes to the right of its left edge, dots included. */
const restRoom = (e) => (width(restGlyph(e.value)) + e.value.flags * 1 + (e.dots ? DOT_GAP + DOT_W + 3 + (e.dots - 1) * DOT_PITCH : 0)) * e.scale;

/** The height the song gives a rest, or the usual one. A whole rest hangs from its line. */
export const restLevel = (e) => (e.restPos !== undefined ? yOf(e.restPos) : e.value.head === 'whole' ? 20 : 40);

/**
 * How far right of its column a rest stands that keeps its height although a
 * chord of its beat is there: past the heads if it lies between them, else past
 * the stem. `chords` come with the heads they have on the staff of the rest.
 */
function pastChords(rest, chords) {
  if (rest.beam || rest.graces.length) return 0;
  const { y0, y1 } = box(restGlyph(rest.value), rest.scale);
  const y = restLevel(rest);
  const meets = (a, b) => y + y0 < Math.max(a, b) && y + y1 > Math.min(a, b);
  return Math.max(0, ...chords.map(({ e, heads }) => {
    if (!heads.length || !e.value.stem || e.el.stem === 'none') return 0;
    const ys = heads.map((h) => h.y);
    const [top, bottom] = [Math.min(...ys) - 10, Math.max(...ys) + 10];
    if (meets(top, bottom)) return e.dx + Math.max(e.headW, e.dots ? dotsEnd(e) : 0, ...heads.map((h) => h.dx + h.w)) + REST_BESIDE;
    const long = heads[0].note.staff === e.staff ? 3 * SP * e.scale : Infinity;
    if (!meets(...(e.stemDown ? [bottom, bottom + long] : [top, top - long])) || (e.value.flags && !e.beam)) return 0;
    return e.dx + (e.stemDown ? 0 : e.headW) + REST_BESIDE;
  }));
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
        left = placeAccidentals(signs.map((h) => h.accidental), () => Math.min(left, own.left));
        signs.forEach((h) => { h.accidental.dx -= h.e.dx; });
      } else for (const { e, accidental: a } of signs) left = Math.min(left, e.dx + signBox(a).x0);
      if (own) {
        Object.assign(own, { left: Math.min(own.left, left), right: Math.max(own.right, home.right) });
        const chords = visitors.filter((e) => here.some((h) => h.e === e)).map((e) => ({ e, heads: here.filter((h) => h.e === e) }));
        for (const e of own.rests) {
          if (e.restPos === undefined && e.staff.bars[e.bar].polyphonic) continue; // eslint-disable-line no-continue
          e.dx = Math.max(e.dx, pastChords(e, chords));
          own.right = Math.max(own.right, e.dx + restRoom(e));
        }
      } else list.push({ ...home, staff, left, textL: 0, textR: 0, graced: false, signed: false, ledgers: {}, signs: [] });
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

/** From one sign of a key signature to the next. */
const KEY_STEP = { sharp: 22.5, flat: 20, natural: 19 };

/** The signs of a key signature with the place each takes from its left end, and their whole width. */
export function keyRow(signs) {
  let x = 0;
  const row = signs.map((sign) => { const at = { ...sign, x }; x += KEY_STEP[sign.type]; return at; });
  return { row, w: row.length && row[row.length - 1].x + SP };
}

const signsWidth = (signs, size) => (signs.length ? keyRow(signs).w * size + SIG_PAD : 0);

const KEY_ROWS = new Map(); // the signs of each key, as the breaking of lines asks for them all the time
/** Room for the key signature at a line start, on a staff of this size. */
export const keyWidth = (key, size = 1) => {
  if (!KEY_ROWS.has(key)) KEY_ROWS.set(key, keySigns(key));
  return signsWidth(KEY_ROWS.get(key), size);
};

/** Room for the new key a bar opens with, the naturals before it included. */
const keyChangeWidth = ({ keyChange, clef, size }) => (keyChange && !clef.startsWith('percussion') ? signsWidth(keyChange.signs, size) : 0);

/** Room for signatures in a row: each stands clear of whatever is before it. */
export const signatureWidth = (keyW, timeW) => (keyW ? SIG_GAP + keyW : 0) + (timeW ? SIG_GAP + timeW + SIG_PAD : 0);

/** An f leans over its neighbour, so its advance is less than its ink. */
export const dynamicAdvance = (c) => box(`dyn-${c}`).x1 - (c === 'f' ? F_LEAN : 0);

/**
 * The width of a dynamic, how far its ink leans out to the right of that, and its
 * letters if it is not plain text, which start at `left` where parentheses enclose
 * them. An n (niente) is set in the type of its text, `half` of its x-height to each
 * side of the line. Over a cue it is smaller (`scale`).
 */
export const dynamicSize = (text, {
  italic = true, bold = false, size = 2.25, parens = false,
} = {}, scale = 1) => {
  const letters = [...text];
  if (text === 'n') {
    const px = textSize(size) * scale;
    return { w: textWidth(text, px, { bold }), lean: 0, left: 0, scale, niente: { italic, bold, px, half: (X_HEIGHT * px) / 2 } };
  }
  const leans = text.endsWith('f') ? F_LEAN : 0;
  // An f leans into the curve of the parenthesis after it.
  const [left, right] = parens ? [DYNAMIC_PARENS.room, DYNAMIC_PARENS.room + leans / 2] : [0, 0];
  const sized = (w, lean, more) => ({ w: (left + w + right) * scale, lean: (parens ? 0 : lean) * scale, left: left * scale, parens, scale, ...more });
  if (!letters.every((c) => GLYPHS[`dyn-${c}`])) return sized(textWidth(text, 32, { bold: true }), 0, { text: true });
  return sized(letters.reduce((a, c) => a + dynamicAdvance(c), -box(`dyn-${letters[0]}`).x0), leans, { letters });
};

/** The first note at or after a point of time, among those of any voices, and the last one at or before it. */
export const nextNote = (entries, at) => entries.filter((e) => !e.rest && !e.hidden && e.at > at - EPS).sort((a, b) => a.at - b.at)[0];
const noteBefore = (entries, at) => entries.filter((e) => !e.rest && !e.hidden && e.at < at + EPS).sort((a, b) => b.at - a.at)[0];

/**
 * The room that the dynamics and hairpins on one side of a staff need side by side
 * in a bar, as clearances between beats: [from, to, width]. Hairpins may move
 * between the dynamics and barlines beside them, and dynamics may step aside a little.
 * `before` a dynamic is the room of the words that lead to it. A hairpin with a
 * `word` starts no earlier than the `note` there, and ends before the `next` one after its stop.
 */
function levelNeeds(dynamics, hairpins, beats) {
  // A dynamic in the half of a hairpin towards its open end needs room for the rest beside it.
  const half = (h) => (h.to - h.from) / 2;
  const inside = hairpins.map((h) => [
    h.from + (h.type === 'diminuendo' ? half(h) : nearEnd(h)),
    h.to - (h.type === 'crescendo' ? half(h) : nearEnd(h)),
  ]);
  const marks = [];
  const all = [...dynamics].sort((a, b) => a.beat - b.beat);
  for (const { beat, size, before } of all) {
    const [left, right] = [size.w / 2 + before, size.w / 2 + size.lean];
    const last = marks[marks.length - 1];
    if (inside.some(([from, to]) => beat > from && beat < to)) continue; // eslint-disable-line no-continue
    if (last && beat - last.beat < EPS) { last.left += left; last.right += right; } else marks.push({ beat, left, right, dynamic: true });
  }
  // Dynamics are centred on the heads that start at their beats.
  const row = [{ beat: 0, right: -HEAD_W / 2 }, ...marks, { beat: beats, left: HEAD_W / 2 }];
  const between = (p, q) => {
    const here = hairpins.filter(({ from, to }) => (from + to) / 2 > p.beat && (from + to) / 2 < q.beat && to < beats + 0.25);
    if (!here.length) return p.dynamic ? (q.dynamic ? DYN_APART : DYN_EDGE) : -Infinity;
    const least = (h) => ((q.dynamic && h.to > q.beat + nearEnd(h)) || (p.dynamic && h.from < p.beat - nearEnd(h)) ? Math.max(h.least, HAIRPIN_HOLDS) : h.least);
    return (p.dynamic ? HAIRPIN_AFTER.least : 0) + here.reduce((sum, h) => sum + least(h) + HAIRPIN_APART, 0) + (q.dynamic ? HAIRPIN_BEFORE.least : HAIRPIN_EDGE);
  };
  // On the first beat the barline is near.
  const give = (p) => (p.dynamic ? Math.min(DYN_GIVE, p.beat < EPS ? Math.max(LEAD + HEAD_W / 2 - p.left, MARK) - DYN_EDGE : DYN_GIVE) : 0);
  const needs = [];
  row.forEach((p, i) => {
    if (p.beat > beats - LATE) return;
    let room = p.right - give(p);
    for (let k = i + 1; k < row.length && room > -Infinity; k += 1) {
      const q = row[k];
      room += between(row[k - 1], q) + q.left;
      if (room > give(q)) needs.push([p.beat, q.beat, room - give(q)]);
      room += q.right;
    }
  });
  // Inside a hairpin a dynamic stands before a note far out of the staff, clear of the one before it.
  all.forEach(({ beat, size, farOut }, i) => {
    const p = all[i - 1];
    if (!farOut || !p || beat - p.beat < EPS || !hairpins.some((h) => beat > h.from + nearEnd(h) && beat < h.to - EPS)) return;
    needs.push([p.beat, beat, p.size.w / 2 + p.size.lean + size.w + size.lean + DYN_BEFORE + HEAD_W / 2]);
  });
  for (const { from, to, least, word, note, next } of hairpins) if (word && note && to < beats + EPS) {
    const p = marks.findLast(({ beat }) => beat < from + EPS);
    const start = p ? p.right - give(p) + HAIRPIN_AFTER.least : -HEAD_W / 2;
    needs.push([p ? p.beat : note.beat, next ? next.beat : beats, start + least + HEAD_W / 2 + (next ? STEM_CLEAR : HAIRPIN_EDGE)]);
  }
  return needs;
}

/** Whether a beam between this staff and another starts at a beat. */
const startsCross = (model, staff, at) => model.voices.some((v) => v.beams.some((b) => {
  const notes = b.cross ? b.entries.filter((e) => !e.rest) : [];
  return notes.length > 0 && Math.abs(notes[0].at - at) < EPS && notes.some((e) => e.notes.some((n) => n.staff === staff));
}));

/**
 * Whether each hand has a dynamic on the first beat of a bar, where a beam between
 * them starts from the lower one: only before its stem there is room for the upper one's.
 */
const twoHands = (model, staff, bi) => {
  const low = model.staves[staff.index + 1];
  if (!low) return false;
  const { entries, markers } = low.bars[bi];
  const first = entries.filter((e) => e.beat < EPS && !e.rest);
  return first.some((e) => e.beam && e.beam.cross && e.beam.entries.find((o) => !o.rest) === e && e.beam.entries.some((o) => !o.rest && o.notes.some((n) => n.staff === staff)))
    && (first.some((e) => e.el.dynamics) || markers.some((m) => m.el.dynamic !== undefined && m.el.placement === 'below' && m.at - model.bars[bi].start < EPS));
};

/** How far a bar's closing barline reaches back into the bar. */
function barlineWidth(model, bi) {
  const { barline, repeatEnd } = model.bars[bi];
  const next = model.bars[bi + 1];
  if (repeatEnd) return 35;
  const kind = barline && barline !== 'single' ? barline : (next ? next.barlineLeft : !barline && 'final');
  return { none: 0, double: 13, final: 21, heavyLight: 17, heavyHeavy: 25, heavy: 10 }[kind] ?? 3;
}

export function timeText(meter) {
  return meter.timeText ? meter.timeText.split('') : String(meter.time[0]).split('');
}
export function timeWidth(meter) {
  if (!meter) return 0;
  if (meter.timeScale) return meter.timeScale * timeWidth({ ...meter, timeScale: 0 });
  if (meter.timeSymbol) return width('timeSigCommon');
  const w = (digits) => digits.reduce((s, d) => s + width(`time-${d === '+' ? 'plus' : d}`) + 2, 0);
  return Math.max(w(timeText(meter)), w(String(meter.time[1]).split('')));
}
export const clefWidth = (clef) => {
  const { base } = clefParts(clef);
  return width({ treble: 'gClef', french: 'gClef', bass: 'fClef', baritone: 'fClef', percussion: 'unpitchedPercussionClef1' }[base] || 'cClef');
};

/** The room a note of this length wants before the next one: each doubling of the length widens it by the same factor. */
const idealWidth = (dur) => noteRoom(dur) * SP;

/** The column a text written `beat` beats into a bar belongs to, if any: files have many texts a little after their note, and a few before it. */
export function columnAt(cols, beat) {
  const after = cols.map((c) => beat - c.beat);
  const places = [
    after.findIndex((d) => Math.abs(d) < ON_NOTE),
    after.reduce((last, d, i) => (d >= 0 && d < AFTER_NOTE ? i : last), -1),
    after.findIndex((d) => d < 0 && d > -BEFORE_NOTE),
  ];
  return places.find((i) => i >= 0);
}

const isText = (el) => [el.text, el.expression, el.tempoChange, el.tempo].some((v) => v !== undefined);

/**
 * The texts of a bar that its closing barline must not cross, each with its
 * column and width: those between two staves that the barline joins, and all of
 * them in a bar without notes, where nothing else makes room.
 */
function textsInside(model, bi, cols, empty) {
  const { start } = model.bars[bi];
  const joins = barlinesJoin(model.groups, model.staves);
  return model.staves.flatMap((staff, i) => staff.bars[bi].markers
    .filter(({ el, placed }) => !placed && isText(el) && !levelWord(el))
    .filter(({ el }) => empty || (!el.system && joins[wordsAbove(el) || el.tempo !== undefined ? i - 1 : i]))
    .map(({ el, at }) => {
      const beat = at - start;
      const last = cols.reduce((k, c, j) => (c.beat <= beat + EPS ? j : k), 0);
      return { col: columnAt(cols, beat) ?? last, w: runsWidth(runsOf(el)) * staff.bars[bi].size + WORDS_AIR, overTime: overTime(el) };
    }));
}

/**
 * The texts of a bar outside the staff, each with its column and width, a mark of the tempo together
 * with the words that stand beside it or come later. Where the bar ends a line they have to end with it.
 */
function textsAtEnd(model, bi, cols) {
  const { start } = model.bars[bi];
  const wide = (staff, { el }) => runsWidth(runsOf(el)) * staff.bars[bi].size;
  return model.staves.flatMap((staff) => {
    const texts = staff.bars[bi].markers.filter(({ el, placed }) => !placed && isText(el) && !levelWord(el));
    const marks = texts.filter(({ el }) => [LAYER.tempo, LAYER.heading].includes(layerOf(el)) && wordsAbove(el));
    return texts.map((m) => {
      const beside = overTime(m.el) ? marks.filter((q) => q !== m && !isTitle(q.el) && (standsBeside(q.el, q.at, m) || q.at > m.at + ON_MARK)) : [];
      return { col: columnAt(cols, m.at - start), overTime: overTime(m.el), w: wide(staff, m) + WORDS_AIR + beside.reduce((w, q) => w + headGap(m.el, q.el) + wide(staff, q), 0) };
    });
  }).filter((t) => t.col !== undefined);
}

/**
 * How many beats of a bar take room. Where a voice is longer than the meter, the
 * others have nothing more to show: the bar closes when the first voice that
 * sounds after the last printed onset ends, but not before the meter is full.
 */
function musicBeats(model, { index, beats, meterBeats }) {
  if (beats < meterBeats + LATE) return beats;
  const shown = model.staves.flatMap((s) => s.bars[index].entries.filter((e) => !e.hidden && !e.fullMeasure));
  const last = Math.max(0, ...shown.map((e) => e.beat));
  const ends = shown.map((e) => e.beat + e.dur).filter((end) => end > last + LATE);
  return Math.min(beats, Math.max(meterBeats, Math.min(...ends)));
}

/** Opens the gaps `min` of a bar until each stretch of columns has the room it needs. */
function meetNeeds(needs, min, ideal) {
  const reach = (i, j) => { let s = 0; for (let k = i; k < j; k += 1) s += min[k]; return s; };
  needs.sort((a, b) => a[1] - b[1]);
  for (const [i, j, ink, text] of needs) {
    const room = Math.max(ink, text);
    if (reach(i, j) >= room) continue; // eslint-disable-line no-continue
    // Every gap on the way opens in proportion, not one hole before the next note.
    if (j - i > 1) {
      const gaps = { min: min.slice(i, j), ideal: ideal.slice(i, j) };
      const f = solveStretch([gaps], room);
      gaps.ideal.forEach((w, k) => { min[i + k] = Math.max(gaps.min[k], w * f); });
    }
    min[j - 1] += Math.max(0, room - reach(i, j));
  }
}

/** Room for the stub of a lone short note between two stems of a beam that stand close, as they come from two sides. */
function stubNeeds(notes, bi, index) {
  const flags = (e) => (e ? e.value.flags : 0);
  return notes.flatMap((e, k) => {
    const o = notes[k + 1];
    if (!o || e.bar !== bi || o.bar !== bi || e.stemDown || !o.stemDown) return [];
    const alone = flags(e) > flags(o) ? flags(notes[k - 1]) < flags(e) : flags(o) > flags(e) && flags(notes[k + 2]) < flags(o);
    return alone ? [[index.get(Math.round(e.beat * 4096)), index.get(Math.round(o.beat * 4096)), (e.dx + e.headW + FLAG_W + NOTE_AIR - o.dx) * e.staff.bars[bi].size, 0]] : [];
  });
}

export function measureBar(model, bi) {
  const bar = model.bars[bi];
  const beats = musicBeats(model, bar);
  const columns = new Map();
  const staffStacks = [];
  const silent = []; // beats of hidden rests
  const closing = [];
  const glisses = model.glisses.filter((q) => q.from.e.bar === bi);
  for (const { from } of glisses) if (from.g) from.g.gliss = true;
  const over = model.durations.filter((l) => l.from < bar.start + bar.beats - EPS && l.to > bar.start + EPS);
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
      // A rest that is hidden under a heavy line still takes its room.
      const lined = entries.every((e) => e.hidden);
      if (lined && !entries.some((e) => over.some((l) => l.staves.includes(staff) && l.from < e.at + e.dur - EPS && l.to > e.at + EPS))) {
        if (entries.some((e) => e.rest)) silent.push(k);
        continue; // eslint-disable-line no-continue
      }
      const s = layoutStack(entries);
      if (lined) s.right = LINE_ROOM;
      s.key = k;
      s.size = sb.size;
      s.staff = staff;
      const clef = sb.clefChanges.filter((c) => Math.round(c.beat * 4096) <= k && !c.owner);
      if (clef.length) { const c = clef[clef.length - 1]; c.owner = k; c.scale = c.back ? 1 : 0.7; const w = clefWidth(c.clef) * c.scale; s.left -= w + 12; c.dx = s.left + 2; s.clefAir = c.back ? 0 : SIG_GAP - 2; }
      list.push(s);
      if (!columns.has(k)) columns.set(k, { beat: k / 4096, staves: [] });
    }
    for (const { entries } of model.boxes.filter((q) => q.staff === staff)) {
      const stackOf = (e) => (e.bar === bi && list.find((s) => s.key === Math.round(e.beat * 4096))) || {};
      const [first, last] = [stackOf(entries[0]), stackOf(entries[entries.length - 1])];
      first.left = Math.min(first.left, first.ledgerL) - BOX_ROOM;
      last.right = Math.max(last.right, last.markR) + BOX_ROOM;
    }
    staffStacks.push(list);
    // Graces that lead to the end of a note's time, or to an invisible one, and
    // the breath marks and caesuras that end it.
    sb.entries.forEach((e) => { e.signs = []; });
    for (const e of sb.entries) {
      const [before, after] = [false, true].map((side) => e.graces.filter((g) => !g.hidden && !g.beside && Boolean(g.after) === side));
      if (before.length && e.hidden) closing.push({ e, list, graces: before, beat: e.beat });
      for (const kind of Object.keys(SIGNS)) {
        if (e.hidden || !e.articulations.includes(kind)) continue; // eslint-disable-line no-continue
        // Two notes in tremolo are one sound, and so are tied ones: the breath comes after all of it.
        const host = heldTo(e);
        const { beat: start, dur } = e.pair && e.pair.to.bar === bi ? e.pair.to : host;
        // It ends the bar if the staff shows nothing more there.
        const beat = sb.entries.some((o) => !o.hidden && o.beat > start + dur - LATE) ? start + dur : bar.beats;
        // Voices that breathe together share one sign.
        if (closing.some((c) => c.list === list && c.sign === SIGNS[kind] && Math.abs(c.beat - beat) < EPS)) continue; // eslint-disable-line no-continue
        const { y0, y1 } = box(SIGNS[kind].glyph);
        // Two fermatas at one note: the second is that of the pause after it.
        const held = [].concat(e.el.articulation).filter((a) => a === 'fermata').length > 1 && e;
        closing.push({ e: host, list, sign: SIGNS[kind], held, graces: [], beat, parens: e.el.signParens && markParens(y1 - y0) });
      }
      if (after.length) closing.push({ e, list, graces: after, beat: e.beat + e.dur });
    }
  }
  if (closing.length && !columns.size) columns.set(0, { beat: 0, virtual: true });
  // A hidden rest takes its time like a printed one, in a bar with something to see.
  if (columns.size) for (const k of silent) if (!columns.has(k) && k / 4096 < Math.min(beats, bar.meterBeats) - LATE) columns.set(k, { beat: k / 4096 });
  const cols = [...columns.values()].sort((a, b) => a.beat - b.beat);
  const index = new Map(cols.map((c, i) => [Math.round(c.beat * 4096), i]));
  const n = cols.length;
  index.set(Infinity, n);
  const needs = [];
  // They stand just before the next column, or before the barline: from the right,
  // graces of what follows, then a breath, then the graces that close the note.
  const order = ({ sign, graces }) => (sign ? 1 : graces[0].after ? 2 : 0);
  closing.sort((a, b) => order(a) - order(b));
  for (const { e, list, graces, beat, sign, held, parens } of closing) {
    const col = cols.findIndex((c) => c.beat * 4096 >= Math.round(beat * 4096) - 1);
    const key = col < 0 ? Infinity : Math.round(cols[col].beat * 4096);
    let next = list.find((s) => s.key === key);
    if (!next) {
      next = {
        key, staff: e.staff, size: e.staff.bars[bi].size, left: col < 0 ? GRACE_GAP - TAIL : 0, right: 0, textL: 0, textR: 0, headLeft: 0, markR: 0, ledgerL: 0,
      };
      list.push(next);
    }
    let from = Math.min(next.left, next.ledgerL);
    if (sign) {
      if (next.fermata) from = Math.min(from, (HEAD_W - next.fermata) / 2);
      const atBarline = key === Infinity && !next.signed && !next.graced;
      const w = width(sign.glyph, e.scale) + (parens ? 2 * parens.room : 0);
      from = (atBarline ? -sign.bar : from - sign.next) - w;
      const mark = { glyph: sign.glyph, scale: e.scale, x: from, w, parens, held, col: col < 0 ? n : col };
      e.signs.push(mark);
      next.breath = sign === SIGNS.breath && !atBarline ? mark : null;
      next.signed = true;
      if (held) from -= Math.max(0, width('fermataAbove', e.scale) - w) / 2;
    } else {
      from -= graceRun(graces, graceStemDown(e));
      graces.forEach((g) => { g.x += from; g.col = col < 0 ? n : col; });
      next.graced = true;
      next.breath = null;
    }
    next.left = from;
    // A whole-bar rest stands in the middle of the bar.
    if (e.fullMeasure && !e.hidden) needs.push([0, n, 2 * (HEAD_W + (sign ? SIGN_GAP : 0) - from) * next.size, 0]);
  }
  staffStacks.forEach((list) => list.sort((a, b) => a.key - b.key));
  model.staves.forEach((staff, i) => needs.push(...tieNeeds(staff.bars[bi].entries, staffStacks[i], index)));
  staffStacks.push(...visitedStacks(staffStacks.flat(), model.staves.flatMap((s) => s.bars[bi].entries)));
  staffStacks.forEach((list) => list.sort((a, b) => a.key - b.key));
  // Shortest value sounding at each column, and whether some note or rest,
  // printed or not, fills the time to the next column exactly.
  const gaps = cols.map((c, i) => (i + 1 < n ? cols[i + 1].beat : beats) - c.beat);
  const shortest = new Array(n).fill(Infinity);
  const filled = new Array(n).fill(false);
  const runs = { within: [], joined: [] };
  const alike = []; // columns of notes with an equal one right before or after them, and nothing between
  const held = []; // columns where one of them ends and the next begins
  const colAt = (beat) => { const i = cols.findIndex((c) => c.beat > beat - LATE); return i < 0 ? n : i; };
  for (const staff of model.staves) {
    const before = new Map();
    for (const e of staff.bars[bi].entries) {
      if (e.fullMeasure || e.dur < EPS) continue; // eslint-disable-line no-continue
      const first = index.get(Math.round(e.beat * 4096));
      const o = before.get(e.voice);
      before.set(e.voice, e);
      if (o && Math.abs(o.dur - e.dur) < LATE && Math.abs(o.beat + o.dur - e.beat) < LATE) {
        const from = colAt(o.beat);
        for (const i of [from, first]) if (Math.abs(e.dur - gaps[i]) < LATE) alike[i] = true;
        held[first] = true;
        for (let i = from; i < first; i += 1) runs.within[i] = true;
        for (let i = from + 1; i < colAt(e.beat + e.dur); i += 1) runs.joined[i] = true;
      }
      if (Math.abs(e.dur - gaps[first]) < 1e-3) filled[first] = true;
      if (e.hidden) continue; // eslint-disable-line no-continue
      for (let i = first; i < n && cols[i].beat < e.beat + e.dur - EPS; i += 1) if (e.dur < shortest[i]) shortest[i] = e.dur;
    }
  }
  const ideal = [];
  const min = [];
  for (let i = 0; i < n; i += 1) {
    // A gap that no value fills, as between a triplet and an eighth, takes its share of the shortest one.
    const s = Math.max(EPS, gaps[i], filled[i] || shortest[i] === Infinity ? 0 : shortest[i]);
    ideal.push(idealWidth(s) * (gaps[i] / s));
    min.push(0);
  }
  // Time that a staff leaves open after its last note takes room, also where the bar does not state it.
  if (n && beats < bar.meterBeats - LATE && model.staves.some((s) => s.bars[bi].linesStop)) {
    ideal[n - 1] += idealWidth(bar.meterBeats - beats);
  }
  // Clearances between two columns, near or far.
  let lead = LEAD;
  const reach = (i, j) => { let s = 0; for (let k = i; k < j; k += 1) s += min[k]; return s; };
  for (const { from, to, text } of glisses) {
    const closes = to.g && to.g.col !== undefined && to.e.bar === bi;
    if (!closes && from.n !== to.n && Math.abs(from.e.at - to.e.at) < EPS) continue; // eslint-disable-line no-continue
    if (from.g && from.g.after) continue; // eslint-disable-line no-continue
    const key = ({ e }) => Math.round(e.beat * 4096);
    const stacks = staffStacks.flat();
    const a = stacks.find((s) => s.staff === from.e.staff && s.key === key(from));
    const room = GLISS_GAP + GLISS_MIN;
    const words = a && text && !isGliss(text) ? textWidth(text, GLISS_TEXT) * a.size : 0;
    // Enough of the line shows before the note that its own is tied on to, too.
    const passed = a && from.n && from.n !== to.n && tiedOn(from.n)
      && stacks.find((s) => s.staff === from.e.staff && s.key === Math.round((from.e.beat + from.e.dur) * 4096));
    if (passed) needs.push([index.get(a.key), index.get(passed.key), a.right * a.size - passed.left * passed.size + room + GLISS_GAP, 0]);
    if (a && closes) {
      const ink = Math.min(0, ...to.g.heads.map((h) => (h.accidental ? h.accidental.dx : 0)));
      needs.push([index.get(a.key), to.g.col, (a.right - to.g.x - ink) * a.size + room + GLISS_GAP, 0]);
      continue; // eslint-disable-line no-continue
    }
    // A fall ends before whatever its staff plays next.
    const z = from.n === to.n ? stacks.find((s) => s.staff === from.e.staff && s.key > key(from))
      : from.e.bar === to.e.bar && stacks.find((s) => s.staff === to.e.staff && s.key === key(to));
    if (a && z) needs.push([index.get(a.key), index.get(z.key), a.right * a.size - z.left * z.size + GLISS_GAP + Math.max(GLISS_MIN, words) + GLISS_GAP, 0]);
    // It runs on to the end of the bar over the notes of other staves; past that the next bar adds its own lead.
    else if (a) needs.push([index.get(a.key), n, a.right * a.size + room, 0]);
  }
  for (const staff of model.staves) {
    for (const e of staff.bars[bi].entries) {
      if (!e.pair || e !== e.pair.from) continue; // eslint-disable-line no-continue
      const { to, floats } = e.pair;
      const stem = (o) => o.dx + (o.stemDown ? 0 : o.headW);
      const [i, j] = [e, to].map((o) => (o.bar === bi ? index.get(Math.round(o.beat * 4096)) : n));
      const next = to.bar !== bi ? 0 : floats ? to.room[0] : stem(to);
      needs.push([i, j, ((floats ? e.room[1] : stem(e)) - next + pairRoom(e.pair)) * staff.bars[bi].size, 0]);
    }
  }
  const wishes = []; // needs that are met only where the gap beside has room to spare
  const apart = []; // gaps that open for them in a run too: before a rest or the strokes of a tremolo
  const linesStop = new Map();
  for (const list of staffStacks) {
    list.forEach((s, k) => {
      const i = index.get(s.key);
      if (k === 0 && i === 0) lead = Math.max(lead, LEAD - s.headLeft * s.size, LEAD_INK - s.left * s.size, -s.textL * s.size + 2);
      if (i === n) return;
      const next = list[k + 1];
      if (next && next.breath) next.breath.after = { col: i, x: Math.max(s.right, s.markR + SIGN_MARK - SIGN_GAP) };
      const rest = next && !next.signed && !next.graced && next.rests.length > 0 && !next.headRight;
      const foot = next && next.fermata ? (HEAD_W - next.fermata) / 2 : Infinity;
      const clear = next && (next.signed ? Math.max(s.right + SIGN_GAP, s.markR + SIGN_MARK) : next.graced ? Math.max(s.right, s.markR) + GRACE_GAP : s.right + Math.max(5 / s.size, next.clefAir || 0));
      if (next) needs.push([i, index.get(next.key), (clear - next.left) * s.size, (s.textR - next.textL) * s.size]);
      if (next && !next.signed && !next.graced) {
        if (rest || next.struck) apart[index.get(next.key) - 1] = true;
        if (rest && next.fermata) needs.push([i, index.get(next.key), (s.right + REST_HELD - foot) * s.size, 0]);
        wishes.push([i, index.get(next.key), ((s.headRight || HEAD_W) + NOTE_AIR - Math.min(next.left, foot)) * s.size, 0]);
      }
      for (const side of ['above', 'below']) {
        const [mine, other] = [s, next].map((o) => o && o.ledgers && o.ledgers[side]);
        if (mine && other) needs.push([i, index.get(next.key), (mine[1] - other[0]) * s.size + 5, 0, (mine[2] + other[2]) * s.size]);
        const sign = mine && next && next.signs && Math.min(...next.signs.filter((q) => crossesLedger(q, side, mine[3])).map((q) => q.x0));
        if (sign < Infinity) needs.push([i, index.get(next.key), (mine[1] - sign) * s.size + 5, 0, mine[2] * s.size]);
      }
      for (const mark of s.marks || []) {
        const other = next && next.marks && next.marks.find((m) => m.voice === mark.voice && m.level === mark.level);
        if (other) needs.push([i, index.get(next.key), (mark.x1 - other.x0 + MARK_AIR) * s.size, 0, MARK_GIVE * s.size]);
      }
      if (!next || next.key === Infinity) needs.push([i, n, Math.max(s.right * s.size + TAIL, s.markR * s.size + MARK), s.textR * s.size]);
      if (!next && s.staff.bars[bi].linesStop) {
        const x = s.right + LINES_STOP;
        linesStop.set(s.staff, { col: i, x });
        needs.push([i, n, (x + LINE_RUNS_ON) * s.size, 0]);
      }
    });
  }
  for (const staff of model.staves) {
    for (const e of staff.bars[bi].entries) if (e.beam && e.beam.cross && e.beam.entries[0] === e) wishes.push(...stubNeeds(e.beam.entries.filter((o) => !o.rest), bi, index));
  }
  for (const staff of model.staves) {
    const back = (staff.lineChanges || []).find((c) => c.forNotes && c.at > bar.start + EPS && c.at < bar.start + bar.beats - EPS);
    const i = back && index.get(Math.round((back.at - bar.start) * 4096));
    const room = (LINES_BACK + LINE_RUNS_ON) * staff.bars[bi].size;
    if (i === 0) lead = Math.max(lead, room); else if (i) needs.push([0, i, room - lead, 0]);
  }
  // Changes printed at the head of the bar.
  const keyW = Math.max(0, ...model.staves.map((s) => keyChangeWidth(s.bars[bi])));
  const timeW = Math.max(0, ...model.staves.map((s) => timeWidth(s.bars[bi].timeShown)));
  // A clef that comes back with the lines stands after the barline, full size.
  const clefW = Math.max(0, ...model.staves.map((s) => (s.bars[bi].clefBack ? clefWidth(s.bars[bi].clefBack) * s.bars[bi].size : 0)));
  const head = (clefW && SIG_GAP + clefW) + (signatureWidth(keyW, timeW) || (clefW && SIG_PAD)) + (bar.repeatStart ? REPEAT_START : 0);
  // A dynamic is centred on its note and may be much wider than the head.
  let marked = 0; // what the marks need in a bar without notes
  const along = (i, part = 0) => ideal.slice(0, i).reduce((a, w) => a + w, part && part * ideal[i]);
  /** The column at a beat or before it, and how much of the way to the next one lies between. */
  const placeOf = (beat) => {
    if (beat > beats - LATE) return [n, 0];
    const i = Math.max(0, cols.findLastIndex((c) => c.beat < beat + LATE));
    const part = n ? (beat - cols[i].beat) / gaps[i] : 0;
    return [i, part * gaps[i] > LATE ? part : 0];
  };
  for (const staff of model.staves) {
    const sb = staff.bars[bi];
    const dynamics = [
      ...sb.markers.filter((m) => m.el.dynamic !== undefined).map((m) => ({ beat: m.at - bar.start, text: m.el.dynamic, font: m.el, scale: m.scale, above: m.el.placement === 'above' })),
      ...sb.entries.filter((e) => !e.hidden && !e.fullMeasure).flatMap((e) => [].concat(e.el.dynamics || []).map((text) => ({ beat: e.beat, text, scale: e.scale, above: false }))),
    ].map((d) => {
      const leading = staff.words.filter((q) => q.leads && q.above === d.above && Math.abs(q.at - bar.start - d.beat) < EPS);
      const size = dynamicSize(String(d.text), d.font, d.scale);
      // Over a beam's first note, with the beam between this staff and the one above, both stand before its stem.
      let past = leading.length && d.above && startsCross(model, staff, bar.start + d.beat) ? (HEAD_W + size.w) / 2 + size.lean + STEM_CLEAR : 0;
      if (!d.above && d.beat < EPS && twoHands(model, staff, bi)) past = (size.w - HEAD_W) / 2 + size.lean + STEM_CLEAR;
      const farOut = sb.entries.some((e) => !e.rest && !e.hidden && Math.abs(e.beat - d.beat) < EPS && e.notes.some(({ pos }) => (d.above ? pos : -pos) >= 8));
      return { ...d, size, farOut, before: leading.reduce((sum, q) => sum + q.w + WORD_GAP, 0) + past, past };
    });
    for (const { beat, size, before, past } of dynamics) {
      const i = n ? index.get(Math.round(beat * 4096)) : 0;
      // Between two staves a mark may stand under the signatures too.
      if (i === 0) lead = Math.max(lead, ((size.w - HEAD_W) / 2 + (past ? before : Math.max(0, before - WORD_GIVE))) * sb.size + (before ? Math.max(MARK, WORD_EDGE) : MARK) - (past && head));
      if (n && i === n - 1) needs.push([i, n, ((HEAD_W + size.w) / 2 + size.lean) * sb.size + MARK, 0]);
    }
    // A sign for the pedal with a word after it, up to the next sign, which gives way a little.
    for (const { at, room, until } of sb.markers.filter((m) => m.room)) {
      const next = until < bar.start + bar.beats - EPS;
      const [i] = placeOf(at - bar.start);
      const [j] = next ? placeOf(until - bar.start) : [n];
      const wide = (room - (next ? PEDAL_GIVE : 0)) * sb.size;
      if (n && j > i) needs.push([i, j, wide, 0]); else marked = Math.max(marked, wide);
    }
    for (const above of [true, false]) {
      const hairpins = sb.hairpins.filter((h) => h.above === above).map((h) => ({ type: h.type, from: h.from - bar.start, to: h.to - bar.start, least: h.least || HAIRPIN_LEAST, word: h.word, note: noteBefore(sb.entries, h.from), next: nextNote(sb.entries, h.to) }));
      for (const [from, to, room] of levelNeeds(dynamics.filter((d) => d.above === above), hairpins, beats)) {
        const [i, a] = placeOf(from);
        const [k, z] = placeOf(to);
        const j = z > 0 ? k + 1 : k;
        // Between two columns the marks have only their share of the gap.
        const share = n ? (along(k, z) - along(i, a)) / (along(j) - along(i)) : (to - from) / beats;
        const whole = (room * sb.size) / Math.max(MARK_SHARE, share);
        if (n) needs.push([i, j, whole, 0]); else marked = Math.max(marked, whole);
      }
    }
  }
  meetNeeds(needs, min, ideal);
  // A first column whose own ink starts later still needs room for the rest.
  for (const list of staffStacks) {
    if (!list.length) continue; // eslint-disable-line no-continue
    const i = index.get(list[0].key);
    if (i > 0) {
      const room = -list[0].left * list[0].size + LEAD_INK - lead;
      min[i - 1] += Math.max(0, room - reach(0, i));
      needs.push([0, i, room, 0]);
    }
  }
  // What a line that begins with this bar needs on top, to go on with a glissando to its first notes.
  const glissRoom = Math.max(0, ...model.glisses.filter(({ from, to }) => from.e.bar < bi && to.e.bar === bi).map(({ to }) => {
    const first = staffStacks.flat().find((s) => s.staff === to.e.staff && s.key === 0);
    return first && to.e.beat < EPS ? GLISS_ON + GLISS_GAP - GLISS_START - lead - first.left * first.size : 0;
  }));
  const least = closest(ideal, needs);
  // Ink that needs more than the natural distances widens the bar as a whole, so that equal notes stay even.
  const law = ideal.reduce((a, w) => a + w, 0);
  const grown = law > 0 ? stretched([{ ideal, min }], 1) / law : 1;
  if (law > 0) {
    ideal.forEach((w, i) => { ideal[i] = w * grown; });
  }
  if (n === 0) { ideal.push(3.2 * SP); min.push(Math.max(3 * SP, marked)); least.push(Math.max(3 * SP, marked)); cols.push({ beat: 0, virtual: true }); }
  // A rest over several bars grows less than music does on a loose line.
  if (bar.rests) { ideal[0] = 7 * SP; min[0] = 12 * SP; least[0] = 12 * SP; }
  const airy = [...min];
  meetNeeds(wishes, airy, ideal);
  airy.forEach((_, i) => { if (!filled[i] || (alike[i] && !apart[i])) airy[i] = min[i]; });
  const empty = n === 0 && !bar.rests;
  // A mark over the time signature begins so much earlier.
  const early = (over) => (timeW && over ? timeW + SIG_PAD + lead : 0);
  const texts = textsInside(model, bi, cols, n === 0).map((t) => ({ ...t, w: t.w - early(t.overTime && !t.col) }));
  const lastTexts = textsAtEnd(model, bi, cols);
  const meterFirst = lastTexts.some((t) => t.overTime && !t.col); // then all of them start there
  lastTexts.forEach((t) => Object.assign(t, { whole: t.w, w: t.w - early(meterFirst && !t.col) }));
  const words = wordRoom({ ideal, min }, texts);
  const { rise, even } = evenRuns({ ideal, min, grown }, runs);
  // A clef change at a barline prints before it, in the bar that ends there.
  const nextClef = bi + 1 < model.bars.length ? Math.max(0, ...model.staves.map((s) => (s.bars[bi + 1].clefBefore ? clefWidth(s.bars[bi + 1].clefBefore) * 0.7 + 12 : 0))) : 0;
  const barlineW = barlineWidth(model, bi);
  const tail = nextClef + barlineW;
  return {
    beats, cols, ideal, min, least, grown, airy, alike, held, rise, even, lead, glissRoom, tail, head, clefW, keyW, timeW, barlineW, linesStop, goesOn: model.staves.some((s) => s.bars[bi].entries.some((e) => e.pair && e.pair.to.bar > bi)), beamGoesOn: model.staves.some((s) => s.bars[bi].entries.some((e) => !e.hidden && leavesBar(e))), empty, texts, lastTexts, words, idealSum: stretched([{ ideal, min, rise, even, words }], 1), minSum: least.reduce((a, b) => a + b, 0),
  };
}

/** How far the gaps of a bar have to open until a text ends before the barline. */
const roomFor = ({ ideal, min }, { col, w }) => solveStretch([{ ideal: ideal.slice(col), min: min.slice(col) }], w);

/**
 * How wide the gaps of a bar should be for its texts: all opened alike, until the
 * text that needs most ends before the barline. For a text over a later note that
 * would be in vain if it took more than the bar may give, `most`.
 */
function wordRoom(bar, texts, most = WORDS_WIDEN) {
  const needs = texts.map((t) => ({ col: t.col, by: roomFor(bar, t) }));
  const by = Math.max(0, ...needs.filter((t) => !t.col || t.by <= most).map((t) => t.by));
  return bar.ideal.map((w) => w * by);
}

/**
 * A bar that ends its line: its texts cannot pass over the next one, so it is as wide as they need. One
 * over a later note, without the room to begin there, has at least the room to begin in its bar.
 */
function atLineEnd(s, most = WORDS_WIDEN) {
  if (!s.lastTexts.length) return s;
  return { ...s, words: wordRoom(s, [...s.texts, ...s.lastTexts.map((t) => (roomFor(s, t) > most ? { ...t, col: 0 } : t))], most) };
}

/** The bars of a line with the last one opened for its texts, on a loose line for those that need more too. */
export function openedAtEnd(bars, room) {
  const last = bars[bars.length - 1];
  const ending = (s) => (s === last ? bars : [...bars.slice(0, -1), s]);
  const needs = last.lastTexts.filter((t) => t.col).map((t) => roomFor(last, t)).filter((by) => by > WORDS_WIDEN);
  for (const by of needs.sort((a, b) => b - a)) {
    const line = ending(atLineEnd(last, by));
    if (by <= ownStretch(last, solveStretch(line, room)) * WORDS_WIDEN) return line;
  }
  return ending(atLineEnd(last));
}

/** A bar of rests is about half as wide as the music around it. */
export function sizeEmptyBars(model, sizes) {
  const near = (i, step) => { let k = i + step; while (sizes[k] && (sizes[k].empty || model.bars[k].rests)) k += step; return sizes[k]; };
  sizes.forEach((s, i) => {
    if (!s.empty) return;
    const around = [near(i, -1), near(i, 1)].filter(Boolean).map((b) => b.idealSum + b.lead);
    const half = around.length ? around.reduce((a, b) => a + b, 0) / around.length / 2 : 0;
    // Never less than one long note would take, nor swollen beside a cadenza.
    s.ideal[0] = Math.max(idealWidth(model.bars[i].beats), Math.min(12 * SP, half) - s.lead);
    s.words = wordRoom(s, s.texts);
    s.idealSum = stretched([s], 1);
  });
  return sizes;
}

/**
 * How far each gap is stretched for the sake of its run, by the pair of equal
 * notes in it that needs most: `runs` tells which gaps lie `within` such a run,
 * and which are `joined` to the one before by a voice whose notes are equal there.
 */
function evenRuns(bar, { within, joined }) {
  const { ideal, min } = bar;
  const rise = ideal.map(() => 0);
  for (let i = 0, j; i < ideal.length; i = j) {
    let most = 0;
    j = i;
    do { if (within[j]) most = Math.max(most, min[j] / ideal[j]); j += 1; } while (joined[j]);
    rise.fill(most, i, j);
  }
  const natural = stretched([bar], AIR);
  let even = EVEN;
  while (even > 1 && stretched([{ ...bar, rise, even }], AIR) > EVEN_COST * natural) even -= 0.05;
  return { rise, even };
}

/**
 * The gaps of a bar whose columns stand as close as its needs allow, for a line
 * that has no room for the even distances. Columns that are free to move keep
 * their time between those that are not.
 */
function closest(ideal, needs) {
  const n = ideal.length;
  const rooms = needs.filter(([i, j]) => i < j).map(([i, j, ink, text, give = 0]) => [i, j, Math.max(ink - give, text)]);
  for (let i = 0; i < n; i += 1) rooms.push([i, i + 1, 0]);
  rooms.sort((a, b) => a[1] - b[1]);
  const first = new Array(n + 1).fill(0);
  for (const [i, j, room] of rooms) first[j] = Math.max(first[j], first[i] + room);
  const last = new Array(n + 1).fill(first[n]);
  for (const [i, j, room] of [...rooms].sort((a, b) => b[0] - a[0])) last[i] = Math.min(last[i], last[j] - room);
  const law = [0];
  ideal.forEach((w, i) => law.push(law[i] + w));
  const x = [0];
  let [a, b, k] = [0, 0, 0]; // the fixed columns on either side
  for (let j = 1; j <= n; j += 1) {
    if (j > b) { a = b; do b += 1; while (last[b] - first[b] > EPS); }
    x[j] = Math.min(last[j], first[a] + ((law[j] - law[a]) / (law[b] - law[a] || 1)) * (first[b] - first[a]));
    for (; k < rooms.length && rooms[k][1] === j; k += 1) x[j] = Math.max(x[j], x[rooms[k][0]] + rooms[k][2]);
  }
  return ideal.map((_, i) => x[i + 1] - x[i]);
}

/**
 * How far a bar is stretched on a line stretched by `f`. The more air there is, the less
 * its ink needs beyond the natural distances: of what it has too much it gives half back.
 */
function ownStretch({ ideal, min, grown }, f) {
  if (!(grown > 1) || f <= 1) return f;
  const needed = ideal.reduce((sum, w, i) => sum + Math.max(min[i], (w / grown) * f), 0) / ideal.reduce((sum, w) => sum + w, 0);
  return needed + KEPT * (f - needed);
}

/** The gap after column `i` of a bar stretched by `f`, in a run that needs it by `lift` at least, and wider for the bar's texts. */
const gapAt = ({
  min, ideal, rise, words,
}, i, f, lift) => Math.max(min[i], ideal[i] * Math.max(f, rise ? Math.min(rise[i], lift) : 0), words ? Math.min(words[i], ideal[i] * f * WORDS_WIDEN) : 0);

/** Width of a bar's columns, all their gaps together. */
const widthAt = (bar, f, lift) => bar.ideal.reduce((s, _, i) => s + gapAt(bar, i, f, lift), 0);

/**
 * How far the gaps of a run may open for its sake on a line stretched by `f`: `even`
 * times that. On a line below TIGHTEST the bar gets no more than a tenth wider by it,
 * for the other bars of the line pay with the last of their air.
 */
export function liftAt(bar, f) {
  if (!bar.rise || f <= 0) return f;
  const full = bar.even * f;
  if (f >= TIGHTEST) return full;
  const most = EVEN_COST * widthAt(bar, f, f);
  if (widthAt(bar, f, full) <= most) return full;
  let [lo, hi] = [f, full];
  for (let k = 0; k < 20; k += 1) {
    const mid = (lo + hi) / 2;
    if (widthAt(bar, f, mid) > most) hi = mid; else lo = mid;
  }
  // The limit sets in over the first tenth, so that a line never jumps.
  return lo + (full - lo) * Math.max(0, 1 - (TIGHTEST - f) / 0.1);
}

/**
 * The distance from column `i` of a bar to the next when it is stretched by `f`.
 * From 0 down to -1 the ink gives way: from even runs to the closest columns.
 */
export const gapWidth = (bar, i, f, lift) => {
  const { min, least = min } = bar;
  return f < 0 ? min[i] + f * (min[i] - least[i]) : gapAt(bar, i, f, lift);
};

/**
 * The gaps of a bar on its line. Where a note stands close to the next ink, the longer of the two
 * gaps beside gives it some air, by a move of the column between them. No column moves where two
 * equal notes meet, no run of them opens for that, and it gives less.
 */
export function gapsOf(bar, f) {
  const own = ownStretch(bar, f);
  const lift = liftAt(bar, own);
  const gaps = bar.ideal.map((_, i) => gapWidth(bar, i, own, lift));
  const {
    airy, alike, held, words,
  } = bar;
  gaps.forEach((w, i) => {
    const wish = airy[i] - w;
    if (wish < EPS) return;
    const after = held[i + 1] ? 0 : gaps[i + 1] || 0;
    const before = held[i] ? 0 : gaps[i - 1] || 0;
    if (!after && !before) return;
    const k = after > before ? i + 1 : i - 1;
    const spare = Math.min(gaps[k] * (alike[k] ? YIELD / 2 : YIELD), gaps[k] - Math.max(airy[k], words[k]));
    const moved = Math.min(wish, Math.max(0, spare));
    gaps[i] += moved;
    gaps[k] -= moved;
  });
  return gaps;
}

/** How far ledger lines reach past the head on a line stretched by `f`. */
export const ledgerReach = (f) => LEDGER + Math.min(0, f) * (LEDGER - LEDGER_LEAST);

/** Width of a run of columns when every spring is scaled by `f`. */
const stretched = (bars, f) => {
  let s = 0;
  for (const b of bars) {
    const own = ownStretch(b, f);
    const lift = liftAt(b, own);
    for (let i = 0; i < b.ideal.length; i += 1) s += gapWidth(b, i, own, lift);
  }
  return s;
};

export function solveStretch(bars, target) {
  const full = stretched(bars, 0) > target;
  let lo = full ? -1 : 0;
  let hi = full ? 0 : 1;
  while (stretched(bars, hi) < target && hi < 64) hi *= 2;
  for (let k = 0; k < 40; k += 1) {
    const mid = (lo + hi) / 2;
    if (stretched(bars, mid) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Stretch the bars of one line to fill `room`. A bar with one long note gets at
 * least a set share of the mean width of the bars as long as it is.
 */
export function fitLine(sizes, room) {
  let bars = sizes;
  let f = solveStretch(bars, room);
  const single = (b) => b.cols.length === 1 && !b.cols[0].virtual;
  if (!sizes.some(single)) return { bars, f };
  // What a long note gains the others lose, so once is not enough on a tight line.
  for (let pass = 0; pass < 3; pass += 1) {
    const widths = bars.map((b) => stretched([b], f)); // eslint-disable-line no-loop-func
    const wider = bars.map((b, i) => { // eslint-disable-line no-loop-func
      if (!single(b)) return b;
      const alike = widths.filter((_, k) => k !== i && !bars[k].cols[0].virtual && Math.abs(bars[k].beats - b.beats) < EPS);
      const least = (LONG_NOTE * alike.reduce((x, w) => x + w, 0)) / (alike.length || 1);
      return least > widths[i] + 1 ? { ...b, grown: 1, ideal: [least / Math.max(f, 0.1)] } : b;
    });
    if (wider.every((b, i) => b === bars[i])) break;
    bars = wider;
    f = solveStretch(bars, room);
  }
  return { bars, f };
}

/** What a line break inside a beam costs: as much as a line stretched 1.7 times. */
const BEAM_CUT = 0.5;
/** And one that leaves a text so little room that it begins over the bar before its own: 2.4 times. */
const HEAD_LOST = 2;
/** One that makes it begin at the note before its own: 1.7 times. */
const NOTE_LOST = 0.5;

/**
 * Break bars into systems: least total squared deviation from ideal. A bar that
 * would squeeze its line below TIGHTEST goes to the next, even if one bar is left alone.
 * No line ends inside a beam that runs over the barline where another way is nearly as good,
 * nor so soon after a text that it has to begin over the bar, or the note, before its own.
 * A bar that `begins` a movement begins a line.
 */
export function breakSystems(sizes, available, begins) {
  const n = sizes.length;
  const fixed = (i, first) => sizes[i].lead + sizes[i].tail + (first ? 0 : sizes[i].head);
  const courtesy = (i) => (sizes[i] ? signatureWidth(sizes[i].keyW, sizes[i].timeW) : 0);
  const airy = sizes.map((b) => stretched([b], AIR));
  const tight = sizes.map((b) => stretched([b], TIGHTEST));
  const ends = sizes.map((b) => atLineEnd(b));
  /** How much wider a bar is as the last of a line stretched by `f`. */
  const more = (j, f, w) => (ends[j] === sizes[j] ? 0 : stretched([ends[j]], f) - w);
  const [airier, tighter] = [airy.map((w, j) => more(j, AIR, w)), tight.map((w, j) => more(j, TIGHTEST, w))];
  const widths = sizes.map((b) => Math.max(0, ...b.lastTexts.map((t) => t.whole)));
  /** How much farther than its bar, stretched by `f`, a text over a later note reaches from there. */
  const past = (b, f) => {
    const later = b.lastTexts.filter((t) => t.col);
    if (!later.length) return 0;
    const own = ownStretch(b, f);
    const lift = liftAt(b, own);
    const rest = (col) => b.ideal.reduce((sum, _, k) => (k < col ? sum : sum + gapWidth(b, k, own, lift)), 0);
    return Math.max(0, ...later.map((t) => t.w - HEAD_W - rest(t.col)));
  };
  const reach = sizes.map((b) => past(b, TIGHTEST));
  const widest = Math.max(...widths, ...reach);
  /** The cost of a line whose texts have not the room to begin at their places, however it is stretched. */
  const lost = (i, j, room) => {
    const most = (width, beyond) => {
      let worst = 0;
      let after = -sizes[j].tail;
      for (let k = j; k >= i && after < widest; k -= 1) {
        if (beyond(k) > after + sizes[k].tail) worst = Math.max(worst, NOTE_LOST);
        after += width(k) + fixed(k, false);
        if (k > i && widths[k] > after) return HEAD_LOST;
      }
      return worst;
    };
    if (!most((k) => tight[k], (k) => reach[k])) return 0;
    const bars = openedAtEnd(sizes.slice(i, j + 1), room);
    const f = solveStretch(bars, room);
    return most((k) => stretched([bars[k - i]], f), (k) => past(bars[k - i], f));
  };
  const cost = new Array(n + 1).fill(Infinity);
  const from = new Array(n + 1).fill(-1);
  cost[0] = 0;
  for (let i = 0; i < n; i += 1) {
    if (cost[i] === Infinity) continue; // eslint-disable-line no-continue
    let ideal = 0;
    let least = 0;
    let fix = 0;
    for (let j = i; j < n && (j === i || !begins(j)); j += 1) {
      ideal += airy[j];
      least += tight[j];
      fix += fixed(j, j === i);
      const room = available(i, j) - fix - courtesy(j + 1);
      const fits = room >= least + (j > i ? tighter[j] : 0);
      // The next bar may need no courtesy signature, so look a little further.
      if (!fits && j > i) { if (room + courtesy(j + 1) < least) break; continue; } // eslint-disable-line no-continue
      const r = room / (ideal + airier[j]);
      let bad = r >= 1 ? (r - 1) ** 2 : 4 * (1 - r) ** 2;
      if (!fits) bad += 50;
      if (sizes[j].goesOn) bad += 100; // two notes in tremolo stay in one line
      if (sizes[j].beamGoesOn) bad += BEAM_CUT;
      bad += lost(i, j, room);
      // A hole at the end is worse than two loose lines, and the wider the worse.
      if (j === n - 1 && stretched(sizes.slice(i), LOOSEST) < room) bad = r;
      const c = cost[i] + bad + 0.02;
      if (c < cost[j + 1]) { cost[j + 1] = c; from[j + 1] = i; }
      if (!fits) break;
    }
  }
  const out = [];
  for (let e = n; e > 0; e = from[e]) out.unshift([from[e], e - 1]);
  return out;
}
