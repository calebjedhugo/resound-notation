/**
 * Draw one system. Every staff is drawn in its own coordinates (top line at
 * y = 0) while a skyline records its ink; marks outside the staff are placed
 * against that skyline from the notes outward, and only then are the staves
 * set apart, so nothing collides whatever the line breaks are.
 */
import {
  LAYER, layerOf, overTime, runsOf, wordsOf, isHeading, wordsAbove, levelWord, isSeconds, isMode, isGliss, isAsterisk, isPauseLength, isTitle, isReturn, isModulation, ON_MARK, standsBeside, plainWords, PEDALLING,
} from './texts.js';
import { TYPE, NOTE_AIR, NOTE_APART, textSize, measureRuns } from './tempoText.js';
import {
  SP, FU, CUE, GLYPHS, box, width, textWidth, Skyline, SIGNS, signScale, LETTER_GAP, CAPITAL,
} from './metrics.js';
import {
  columnAt, GLISS_GAP, GLISS_START, GLISS_TEXT, HEAD_W, GRACE, graceScale, GRACE_STEM, FERMATA_AIR, yOf, restGlyph, restLevel, REST_BESIDE, keyRow, timeWidth, timeText, clefWidth, signatureWidth, openedAtEnd, fitLine, gapsOf, ledgerReach, graceTieSide, tiedOn, headInk, hasFlag, LOOSEST, FLAG_NAMES, SIG_GAP, SIG_PAD, REPEAT_START, LINES_BACK, DOT_PITCH, DOT_W, dotsWidth, dotsEnd, signBox, BOX_SIDE, signX, DYNAMIC_PARENS, F_LEAN, dynamicAdvance, dynamicSize, DYN_APART, DYN_GIVE, DYN_EDGE, WORD_EDGE, HAIRPIN_LEAST, HAIRPIN_AFTER, HAIRPIN_BEFORE, HAIRPIN_APART, HAIRPIN_EDGE, WORD_GAP, nearEnd, nextNote, PEDAL_GIVE, BARS_APART, headGap, STEM_CLEAR,
} from './spacing.js';
import {
  groupSpans, barlinesJoin, placeSigns, pedalStaves, hookOf, bracketPath, BRACE_WIDTH, LABEL_GAP, LABEL_SIZE, LABEL_DROP,
} from './brackets.js';
import { EXTENDER } from './lyrics.js';
import { clefParts, linesOf, sizeOn } from './model.js';
import { beamLine, crossBeamRise, stemReach } from './beamLine.js';
import { tremoloSign, flagDepth, tremoloBack, tremoloStem, tremoloAlone, pairClear, strokeCount, floatRise } from './tremolo.js';
import { keySigns } from '../lib/keySignatures.js';
import { noteMarkOf } from '../lib/noteMarks.js';

const EPS = 1e-4;
export const SAME_BEAT = 0.01; // the copies of a mark on several staves are no farther apart
/** Weights of lines in staff spaces, as Finale's scores have them; `song.lineWidths` may set its own. */
const LINE_WIDTHS = {
  staff: 0.146, stem: 0.146, barline: 0.146, ledger: 0.146, wedge: 0.146, heavyBarline: 0.5,
};
const HAIRLINE = 0.6; // the finest line on screen, in device pixels
const LINE_MAX = 0.25; // but in a tiny score no thicker than this, in staff spaces, or a staff turns black
const DASH = 0.75 * SP; // of a dashed barline, and the gap after it
const BEAM = 10;
const BEAM_GAP = 5;
const STUB = 23; // the stub of a lone short note in a beam
const REST_CLEAR = 0.4 * SP; // between a rest and the beam that runs over it
const GRACE_CLEAR = 0.15 * SP; // between a grace note and the beam over it, at least
const REST_LIFT = 3 * SP; // how far the rests of two voices stand from the usual height, one up and one down
const REST_AIR = 0.1 * SP; // between a rest and the ink of another voice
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
const MARK_CLEAR = 2 * SP; // as STAFF_CLEAR, between the marks of the two staves (LABEL, OCTAVE), or between their slurs, ties, articulations and numbers, so that each is nearer to its own
const NEXT_LINES = 4 * SP; // from the marks of a player to the lines of the next one's staff, or as far as from their own if that is less; from marks of the tempo always
const NEXT_INK = 1.5 * SP; // and to its ink, from marks of the tempo MARK_CLEAR
const FAMILY_GAP = 3 * SP; // what the space beside a family of players has more than the usual one inside
const GAP_ALIKE = 1.9 * SP; // gaps in one family that differ by less become equal
const GAP_KIND = 4 * SP; // one more size of gap in a family has to spare more than this in steps from gap to gap
const GAP_ROOM = 0.4; // what a space of height counts for against a space of such steps
const LABEL = { label: true }; // tags the ink of dynamics, hairpins, words, dashes, pedal signs and lyrics
const ROW = { label: true, row: true }; // and that of the rows of texts
const OCTAVE = { octave: true }; // that of octave lines, which stand between notes and marks
const RULE = { ...ROW, rule: true }; // among them dashes and brackets
const HEADING = { ...ROW, heading: true }; // among them the marks of the tempo and what heads the music
// Dynamics and hairpins of one staff.
const DYN_LINE = 2.5 * SP; // from the staff down to its middle, with nothing in the way
const DYN_CLEAR = SP; // between them and other ink
const DYN_TIGHT = 0.5 * SP; // the same at the lowest spot, where that keeps other marks higher
const DYN_GESTURE = 8 * SP; // marks closer together than this belong to one gesture, which is level
const DYN_SHARE = 1.5 * SP; // a gesture goes this much farther out than it has to, at most, to be level with others
const DYN_REST = SP; // but only this much with one before or after a whole bar of rest
const DYN_NEAR = { gap: 12 * SP, share: 3 * SP }; // or this much, with one in the same bar or closer than the gap
const DYN_DROP = 2.5 * SP; // a dynamic steps aside to be spared more than this
const DYN_ASIDE = SP; // and by so much at most
const BESIDE_INK = 0.4 * SP; // and this much more, to leave some white beside that ink
const DYN_JOIN = 3; // between two dynamics on one beat
const BESIDE = 4 * SP; // a dynamic goes this far to the left, at most, to stand before a beam between two staves
const HAIRPIN_TRIM = 1.5 * SP; // a hairpin gives up so much at each end for a stem of such a beam
const HAIRPIN = 0.75 * SP; // half of a hairpin's full opening
const HAIRPIN_WIDEST = 2.4 * SP; // and of one with a word or a dynamic in its opening
const INSIDE = { clear: 0.5 * SP, least: 0.3 * SP, end: 0.1 * SP }; // from these to its lines at the open end, and anywhere; how far it runs past a dynamic
const HAIRPIN_STEPS = 6; // the pieces in which the ink of such a one is counted
const HAIRPIN_SNAP = 0.1; // in beats: a dynamic so soon after the start is where a crescendo starts
const HAIRPIN_CRUMB = 0.8 * SP; // what is drawn of one that has no room at all
export { HAIRPIN_LEAST };
const HARMONIC = 'noteheadDiamondWhite';
const TRILL = 'ornamentTrill';
const TRILL_NOTE = 0.65; // size of the accidental beside it
const HELD_AIR = 0.9 * SP; // between a fermata or trill sign and the head or stem of its own note
const NAME_GAP = 0.6 * SP; // between a string's letter or a finger's number and the ink next to it
const BREATH_RISE = 0.45 * SP; // from the staff up to a breath mark
const BREATH_CLEAR = 0.3 * SP; // white over and under it, beneath a slur
const NAME_DROP = 3.5 * SP; // a letter further below the usual one than a stem is long leaves the row
const MARKS = {
  staccato: 'staccato', accent: 'accent', tenuto: 'tenuto', marcato: 'marcato', portato: ['tenuto', 'staccato'], staccatissimo: 'staccatissimo',
};
const stackOf = (e) => e.articulations.flatMap((a) => MARKS[a] || []);
/** Marcato and dot as two signs, not the one with the dot inside: they go to the notehead's side, the dot next to the head. */
const dotApart = (e) => Boolean(e.el.dotApart) && ['marcato', 'staccato'].every((a) => e.articulations.includes(a));
const MARK_ROOM = 3.5 * SP; // from a head out to another voice, or the marks go to the stem's side
const MARK_SPACE = 2 * SP; // from the middle of a head to a rest, for a dot or tenuto in the space between them
const MARK_LOST = 4 * SP; // a mark so far from its note, past a note another voice holds, would be read as that note's
const MARK_ACROSS = 4 * SP; // from a head across the staff to its other edge
const MARK_FAR = { space: 3.5 * SP, out: 4.5 * SP }; // from the staff's edge to a head in its far space, and to one wholly beyond the staff
const isStrong = (list) => list.some((a) => a !== 'staccato' && a !== 'tenuto');
const MARK_GAP = 0.4 * SP; // from a note or the staff to a stack with an accent
const BETWEEN = 0.15 * SP; // between the marks of such a stack
/** What such a stack needs outside the staff, with the air on both sides of it. */
const stackRoom = (list) => MARK_GAP + list.map((a) => box(a === 'harmonic' ? HARMONIC : `${a}Above`)).reduce((h, b) => h + b.y1 - b.y0 + BETWEEN, 0) + BETWEEN;
/** The same to a dot or tenuto alone outside the staff: at the head, at a head that touches the staff's edge, and at a stem or beam. */
const LONE_GAP = {
  staccato: { head: 0.6 * SP, edge: 0.6 * SP, stem: 0.75 * SP, beam: 0.6 * SP },
  tenuto: { head: 0.45 * SP, edge: 0.55 * SP, stem: 0.75 * SP, beam: 0.65 * SP },
};
const LONE_TIED = 0.2 * SP; // more, where a tie begins under a tenuto
const LATE = 1e-3; // tuplets leave tiny gaps between voices
/** A marcato with a dot in it is larger, the dot smaller than alone; the open end lies `off` its middle. */
const NESTED = { marcato: 1.21, staccato: 0.65, off: 3.2 };
/** Draws a glyph in another size, about its middle at x, y. */
const resizedAt = (x, y, k) => ` transform="translate(${r1(x * (1 - k))} ${r1(y * (1 - k))}) scale(${k})"`;
const SLUR_ROOM = 10 * SP; // ink so far beyond the ends of a slur cannot be in its way
const SLUR_GAP = 11; // from a note's ink to the tip of its slur
const STACK_CLEAR = 0.15 * SP; // between a slur and the marks its end stands under
const END_NEAR = 1.75 * SP; // so near its end a slur may pass closer to ink, rather than bow deeply for it
const BOW_INNER = 0.28 * SP; // the most that a slur between notes far apart bows out more at the end nearer the staff
const MODEST = 1.5; // a bow so many times its plain height, and 6 more, still looks at ease
const STACK_SLOPE = 0.7; // the steepest way out from under them
const SHORT_SLUR = 6 * SP; // so short a slur does not dip round an accidental to keep under them
const ASIDE_SLOPE = 0.6; // and goes outside them instead if it is no steeper there
const STACK_LEFT = 1.5 * SP; // what must be left of a slur that makes way for such marks
const LIKE_LEFT = 1.1 * SP; // of one that is shorter than others of its figure, which leave enough
const GRACE_LEFT = 1.25 * SP; // the same for the small slur of a grace note, and for a short half at the start of a line
const [NEST_NEAR, NEST_FAR] = [0.25 * SP, 0.6 * SP]; // from a tie to a slur over it: near the slur's end, and far from it
const LONG_SLUR = 30 * SP; // over ties a longer one arches higher, so that it is not taken for one more tie
const OVER_MARK = 0.35 * SP; // from a dot or tenuto on a beam to the tip of a slur
const ARC_THICK = 4; // between the control points of the two edges of a slur or tie; the middle has 3/4 of it and the outline
const ARC_EDGE = 0.8; // weight of that outline, all that is left at the tips
const PAST_FLAG = 23; // from the stem of a note with a flag to the start of its slur
const FLAG_LEFT = 1.2 * SP; // the shortest slur that starts there: less looks like a hook that belongs to no note
const GRACE_FLAG = { left: 8, right: 23, down: 23 }; // a slur's end beside the stem of a grace with a flag: before it, past the flag, short of its tip
const GRACE_HOOK = 2.5 * SP; // a slur at a flagged grace that is shorter than this and too steep stays level
const GRACE_MEET = 0.35; // and the steepest that one climbs to a note from which another slur starts
const TIE_MIN = 24; // a shorter tie comes nearer to its notes
const OUTER_TIE = 4; // steps from a head to the next one over which a tie still has its place outside the first
const TIE_PAST = 1.8; // a tie whose top would come so far over a staff line goes past it, else it stays short of it
const TIE_NEAR = ARC_EDGE / 2 + 0.05 * SP; // from the middle of a tie's outline to a signature it would touch
const TIE_LIFT = 0.1 * SP; // so much higher its control points may go to pass clear of one
const STUB_AIR = 0.35 * SP; // from a signature at the start of a line to half a tie at its height
const TIE_CUT = SP / 2; // from its blunt end to the signature that interrupts it
/** How far a tie that rings on into the next bar has to reach to show behind the signatures there. A large one does not interrupt it. */
const behindSigns = (signs) => Math.max(...signs.map((b) => b.x1 + (b.largeTime ? 0.4 * SP : TIE_CUT + 0.8 * SP)));
const ASTERISK = { top: 0.68, bottom: 0.26 }; // its ink over the baseline, in sizes of the type
const ASTERISK_AIR = 0.25 * SP; // between it and any other ink
const ASTERISK_LIFT = 8 * SP; // farther from its note it stands with the texts
const WORD_AIR = 0.4 * SP; // from words to the ink after them
const WORD_CLEAR = 0.8 * SP; // from words to the notes and marks under or over them
const WORD_RISE = 1.5 * SP; // from the staff to the baseline of words above it, at least
const WORD_DROP = SP; // and to the top of those below
const WORD_END = 0.5 * SP; // from words to the barline at the end of the line
const LYRIC_AIR = 0.5 * SP; // more from ink under the staff to the words than from the staff itself
const RULE_GAP = 0.8 * SP; // between a word and its dashes
const RULE_CRUMB = 2.5 * SP; // what a line break leaves of a rule, without its word, is at least so long
export const SNAP = 0.15; // boxes and heavy lines are set by hand: their ends miss each other, their notes and names by up to so many beats
export const LINE_LEAST = 0.25; // a solid line without hooks that lasts less, in beats, is no line
const RULE_CLEAR = 0.6 * SP; // between a rule and other ink
const RULE_WORDS = SP; // from dashes to the words that they pass over
const RULES_APART = 2 * SP; // between two dashed lines, or they look like one sign
const RULE_RISE = 9; // a rule lies this far above the baseline of its word
const HOOK = 12;
// Numbers and brackets of tuplets.
const NUMBER_BEAM = 0.45 * SP; // from a beam to the number that counts its notes
const NUMBER_CLEAR = 0.5 * SP; // from a number to the staff and to other ink
const NUMBER_TALL = 1.1 * SP;
const NUMBER_ASIDE = SP; // between a number and a dynamic beside it
const CORNER = 0.3 * SP; // and between the corners of other ink and of a dynamic
const NUMBER_ROOM = NUMBER_BEAM + NUMBER_TALL + NUMBER_CLEAR; // what it takes between a beam and a staff
const UNDER_SLUR = { length: 4 * SP, tip: 1.75 * SP, over: 2.5 }; // the shortest slur that goes round a number, how far its tip is from it; and round a bracket: how many times as long
const BRACKET_CLEAR = 0.6 * SP; // from the line of a bracket to the ink it goes round
const BRACKET_STAFF = SP; // and to the staff
const BRACKET_HOOK = 0.5 * SP;
const BRACKET_GAP = 0.35 * SP; // on both sides of the number
const BRACKET_SLOPE = Math.tan(Math.PI / 18); // the steepest: 10 degrees
const BRACKET_RISE = 1.5 * SP; // and the most it climbs, however long
const LINE_NUMBER = { size: 1.67 * SP, rise: 1.8 * SP, side: 0.25 * SP, clear: 0.4 * SP }; // the bar number at the start of a line
const BAR_NUMBER = {
  size: 2.67 * SP, rise: 6 * SP, drop: 7 * SP, clear: 0.6 * SP, music: 1.6 * SP, past: 2.8 * SP, apart: 2.5 * SP, // and where every bar has one; `music` is the white over one under the notes, their ties and their marks, `past` is how far the row goes out for dynamics beside a number, `apart` keeps the next system farther off than their own
};
const ROW_GAP = 0.8 * SP; // from a row under the staff down to the octave line or the pedal
const TEXT_APART = 0.6 * SP; // between two texts on one line
const GIVE_WAY = 2 * SP; // how far a text moves to the right of its place in the file to stay on its line, at most
const NEXT_TO = 2 * SP; // marks of the tempo in two bars, no farther apart, stand on one line, but no nearer than BARS_APART
const LEVEL = SP; // other texts of a bar that would stand so nearly level do so too
const LEVEL_TEMPO = 2 * SP; // and marks of the tempo in two bars that follow each other
export const COPY_APART = 1.1; // between the copies of a mark on several staves, at most
const OWN_NOTE = 0.5; // beats from the start of a text to that of one over another note
const DESCENT = 7; // what a line of text keeps free under its baseline
const DESCENDER = 0.25; // and so much more, in sizes of type, where that is larger than 2 spaces
const SYMBOL_MOST = 2.6; // the largest type, in staff spaces, for which a symbol in a text still grows
const STEM_IN = SP; // from the left edge of a note in a text to its stem, at least, at the size of the music
const DOT_AIR = 0.25 * SP; // from a note in a text to its dot, at the size of the music
const BOX_TEXT_AIR = 0.5 * SP; // round other words in a box
const LETTER_AIR = { least: SP, share: 0.28 }; // round a rehearsal letter, `share` in sizes of its type
const LEADING = 2 / TYPE.usual; // from line to line of a text, times its size
const DIGITS_APART = 3; // the figures of a large time signature, which no staff line keeps apart
const OTTAVA = 0.8; // size of the figure of an octave line, also where it comes as text
const OTTAVA_PARENS = { size: 0.9, air: 2.5, drop: 2.5 }; // as tall as the figure, a little apart from it and lower
const OTTAVA_RISE = 23; // its dashes lie this far above the foot of the figure
const OTTAVA_GAP = 0.25 * SP; // from that figure to its dashes
const OTTAVA_STEP = 2 * DASH; // a dash of the line and the gap after it
// Boxes round free notes, and the lines that show how long these go on.
const HEAVY = 7;
const BOX_PAST = 2 * SP; // from the staff to the box, at least
const BOX_AIR = 2.5 * SP; // from its notes to its side, at most, beyond the least room
const LINE_GAP = 0.5 * SP; // from such a line to other ink
const LINE_NAMED = 2.5 * SP; // what a name leaves of the line before it is at least so long
const STAFF_BACK = SP; // staff lines that come back start so far before the note
const PEDAL = 0.8; // size of the pedal signs
const PEDAL_LINE = 88 + DYN_LINE; // their baseline, with nothing in the way
export const PEDAL_GAP = 0.5 * SP; // between two pedal marks side by side
const MULTI_REST = 2.7 * SP; // from a barline or signature to the thick bar of a rest over several bars
/** What a heading says, in whatever type. */
const headingName = ({ tempo, rehearsal, navigation, text }) => {
  if (tempo !== undefined) return typeof tempo === 'object' ? [tempo.text, tempo.beat, tempo.dotted, tempo.equals, tempo.bpm].join() : tempo;
  return rehearsal ?? navigation ?? (Array.isArray(text) ? text.map((r) => r.text || r.glyph).join('') : text).trim();
};
const pedalGlyph = ({ pedal }) => (pedal === 'stop' ? 'keyboardPedalUp' : 'keyboardPedalPed');
export const pedalWidth = (el) => width(pedalGlyph(el)) * PEDAL;
/** How long a hairpin has to be to hold such words in its opening. */
export const hairpinFor = ({ w, top, bottom }) => (w + INSIDE.least) / (1 - ((bottom - top) / 2 + INSIDE.least) / HAIRPIN_WIDEST);
/** How far words on the line of the dynamics reach above and below its middle. */
const wordInk = ({ h, low }) => [8 + low - h, 8 + low];
/** The one height of a row: where its outermost needs to be, which may come nearer to the ink for the others, up to its `need`. */
const heightOf = (row) => {
  const [{ want, need }, next] = [...row].sort((p, q) => q.want - p.want);
  return next ? Math.max(need, next.want) : want;
};

const samePhrase = (row) => row.every((g) => g.phrase === row[0].phrase);

/**
 * The height for a row of gestures, if there is one. Each may go DYN_SHARE farther
 * out than its `own` place, or as far as DYN_NEAR.share where those next to it
 * (`near` the one before them) send it there, but never past its `lowest`. For
 * one of another `phrase`, with a whole bar of rest between, it goes DYN_REST at most.
 */
const heightFor = (row) => {
  const runs = [];
  row.forEach((g, i) => { if (i && g.near) runs[runs.length - 1].push(g); else runs.push([g]); });
  const heights = runs.map(heightOf);
  const height = heightOf(runs.map(([g, next], i) => ({ want: heights[i], need: next ? heights[i] : g.need })));
  const share = samePhrase(row) ? DYN_SHARE : DYN_REST;
  const most = runs.flatMap((run, i) => run.map((g) => Math.max(g.want, Math.min(g.lowest, g.own + Math.max(share, Math.min(DYN_NEAR.share, heights[i] - g.own))))));
  return row.length === 1 || height <= Math.min(...most) ? height : undefined;
};

/**
 * Joins neighbours in a list of gestures into as few groups of one height as it
 * can. Of the ways to do that it takes the one with the fewest steps where two are
 * `bound` (in one bar, or a hairpin before its dynamic), then the one that goes the
 * least way out.
 */
const shareHeights = (list) => {
  const best = [{ groups: [], cost: [0, 0, 0] }]; // best[n]: for the first n of the list
  list.forEach((_, n) => {
    for (let from = n; from >= 0; from -= 1) {
      const row = list.slice(from, n + 1);
      const height = heightFor(row);
      if (height === undefined) continue; // eslint-disable-line no-continue
      const [own, lowest] = ['own', 'lowest'].map((key) => Math.min(...row.map((g) => g[key])));
      const groups = [...best[from].groups, { want: height, need: row.length > 1 ? height : row[0].need, own, lowest, phrase: samePhrase(row) ? row[0].phrase : NaN, marks: row.flatMap((g) => g.marks) }];
      const [, steps, sunk] = best[from].cost;
      const cost = [groups.length, steps + (from && row[0].bound ? 1 : 0), row.reduce((sum, g) => sum + Math.max(0, height - g.want), sunk)];
      const old = best[n + 1];
      const i = old ? cost.findIndex((c, k) => c !== old.cost[k]) : 0;
      if (!old || (i >= 0 && cost[i] < old.cost[i])) best[n + 1] = { groups, cost };
    }
  });
  return best[list.length].groups;
};
/** Widens each of a row of gaps to one of `sizes`, by less than GAP_ALIKE, with the smallest steps from gap to gap. */
const widenTo = (gaps, sizes) => {
  let best = [{ cost: sizes.length * GAP_KIND, row: [] }]; // the best row so far for each size of its last gap
  for (const gap of gaps) {
    best = sizes.filter((size) => size >= gap && size - gap < GAP_ALIKE).map((size) => {
      const ways = best.map(({ cost, row }) => ({ cost: cost + (row.length ? Math.abs(size - row[row.length - 1]) : 0) + GAP_ROOM * (size - gap), row }));
      const { cost, row } = ways.reduce((a, b) => (b.cost < a.cost ? b : a));
      return { cost, row: [...row, size] };
    });
    if (!best.length) return { cost: Infinity };
  }
  return best.reduce((a, b) => (b.cost < a.cost ? b : a));
};

/**
 * Gaps that differ by less than GAP_ALIKE become equal to the widest of them. In a
 * chain, where the widest and the narrowest differ by more but others lie between,
 * these go with those that leave few sizes and small steps from one gap to the next.
 */
const evenOut = (gaps) => {
  const chains = [];
  for (const gap of [...new Set(gaps)].sort((p, q) => q - p)) {
    const chain = chains[chains.length - 1];
    if (chain && chain[chain.length - 1] - gap < GAP_ALIKE) chain.push(gap); else chains.push([gap]);
  }
  let sizes = chains.flatMap((chain) => (chain[0] - chain[chain.length - 1] < GAP_ALIKE ? chain.slice(0, 1) : chain));
  let best = widenTo(gaps, sizes);
  for (;;) {
    const fewer = sizes.map((size) => sizes.filter((other) => other !== size)).map((kept) => ({ kept, ...widenTo(gaps, kept) }));
    const next = fewer.reduce((a, b) => (b.cost < a.cost ? b : a));
    if (next.cost >= best.cost) return best.row;
    best = next;
    sizes = next.kept;
  }
};

/** Whether a part of a row of texts is a solid line without hooks: with no word in its row it stands for a bend. */
const isPlainLine = ({ l }) => Boolean(l) && l.dash === 'solid' && !l.begin && !l.end;
/** Whether it is a bracket under the staff with both hooks up, which is the pedalling of a vibraphone too. */
const isBracket = ({ l }) => Boolean(l) && !l.above && l.dash === 'solid' && l.begin === 'up' && l.end === 'up';
/** How far a rule lies above the baseline of its row. */
const riseOf = ({ l }) => (l.octave ? OTTAVA_RISE : RULE_RISE);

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
const mean = ([a, b]) => (a + b) / 2;
/** Height of the control points of an even slur of this length. */
const evenBow = (len) => Math.max(13 + len * 0.08, 6 + len * 0.185);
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
const GLISS_LIFT = 1.5 * SP; // it goes at most so much higher for what is in its way
/** Left edge of some heads and their accidentals. */
const leftOf = (x, heads) => Math.min(...heads.map((h) => x + Math.min(h.dx, h.accidental ? h.accidental.dx : 0)));
const rect = (x, y, w, h) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"/>`;

/** Where the song keeps the marks of a note, or of a grace note. */
const marksOf = (e) => e.el || e.src;

/** How far along a tie, from 0 to 1, the point t of its curve lies: its arms are 0.2 of its length. */
const tieRun = (t) => 0.6 * t + 1.2 * t * t - 0.8 * t ** 3;
/** Where on a tie from xa to xz it stands at x: from 0 to 1. */
const tieTime = (xa, xz, x) => {
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 16; i += 1) {
    const mid = (lo + hi) / 2;
    if (xa + (xz - xa) * tieRun(mid) < x) lo = mid; else hi = mid;
  }
  return hi;
};
/** The control values of the part of a cubic curve between t0 and t1. */
const curvePart = ([p, q, r, s], t0, t1) => {
  const between = (a, b, t) => a + (b - a) * t;
  const at = (t, u, v) => {
    const middle = between(q, r, t);
    return between(between(between(p, q, t), middle, u), between(middle, between(r, s, t), u), v);
  };
  return [at(t0, t0, t0), at(t0, t0, t1), at(t0, t1, t1), at(t1, t1, t1)];
};

/** Is the note printed with a stem? */
const hasStem = (e) => e.value.stem && marksOf(e).stem !== 'none';
/** Steps from a note to the nearest head beyond it, above or below, of all that sound with it on its staff. */
const stepsBeyond = (e, note, up) => {
  const sounding = e.staff.bars[e.bar].entries.filter((o) => o.heads && !o.rest && !o.hidden && o.at < e.at + EPS && o.at + o.dur > e.at + EPS);
  const away = sounding.flatMap((o) => o.notes.filter((n) => n.staff === note.staff).map((n) => (up ? n.pos - note.pos : note.pos - n.pos)));
  return Math.min(Infinity, ...away.filter((v) => v > 0));
};
/** A note under or over a beam that no stem joins it to: what stands at its head comes between the two. */
const isBare = (e) => e.beam && !e.beam.cross && !hasStem(e);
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
 * How far a hairpin is open (half) at its two ends. Broken over lines, each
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

const BEZIER = new Map();
/** The weights of a curve's four points at n + 1 places along it, and these places: worked out once for each n, as slurs ask for them all the time. */
const bezier = (n) => {
  if (!BEZIER.has(n)) {
    BEZIER.set(n, Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const m = 1 - t;
      return [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t, t];
    }));
  }
  return BEZIER.get(n);
};

/** Whether two rows of text share some of their width. */
const meet = (p, q, apart = 0) => {
  const side = (t) => (t.item ? t.item.side : 0);
  return p.some((a) => q.some((b) => a.x - side(a) < b.x1 + side(b) + apart && b.x - side(b) < a.x1 + side(a) + apart));
};

export class SystemDrawer {
  // What it finds out by and by. Every drawer has all of it from the start, in one order: objects of one shape are read much faster.
  staves; clefW; keyW; preludeW; nameW; x0; ledgerReach; x1; endX; shrink; start; end; views; k; pen;

  spanners; rings; later; waves; crossBeams; entries; signs; largeTimes; apart; crossRoom; left; headingMarks; overlay; top; bottom; passes;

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
    this.keyW = this.score.keyColumn(this.first, this.last, staves);
    this.preludeW = this.score.preludeWidth(this.first, this.last, staves);
    this.nameW = this.score.nameWidth(this.isFirst);
    const x0 = this.nameW;
    this.x0 = x0;
    const courtesy = this.courtesyWidth();
    const fix = sizes.reduce((s, b, k) => s + b.lead + b.tail + (k ? b.head : 0), 0);
    const music = x0 + this.preludeW - (this.score.bareClef(this.first, staves) ? SIG_PAD : 0);
    const room = systemWidth - music - courtesy - fix;
    const { bars, f: full } = fitLine(openedAtEnd(sizes, room), room);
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
      const gaps = gapsOf(size, f);
      b.colX = size.cols.map((c, i) => {
        const at = x;
        x += gaps[i];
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

  /** x of a beat in the piece, between columns when nothing sounds there. The bar ends at its barline, or before the clef that stands there. */
  xAt(at, atEnd = false, underClef = false) {
    let b = this.bars[this.bars.length - 1];
    for (const c of this.bars) if (at < c.bar.start + c.bar.beats - (atEnd ? -EPS : EPS)) { b = c; break; }
    const beat = at - b.bar.start;
    const { cols } = b.size;
    const end = underClef ? b.x1 - b.size.barlineW / this.k : b.contentEnd;
    if (cols[0].virtual) return b.colX[0] + (beat / b.bar.beats) * (end - b.colX[0]);
    let px = b.colX[0];
    let pb = 0;
    for (let i = 0; i < cols.length; i += 1) {
      if (Math.abs(cols[i].beat - beat) < EPS) return b.colX[i];
      if (cols[i].beat > beat) return px + ((beat - pb) / (cols[i].beat - pb || 1)) * (b.colX[i] - px);
      px = b.colX[i];
      pb = cols[i].beat;
    }
    return px + Math.min(1, (beat - pb) / (b.size.beats - pb || 1)) * (end - px);
  }

  entryX(e) { return this.xAt(e.at) + (e.dx || 0); }

  /** The middle of a bar's music: what a whole-bar rest and the bar number stand on. */
  middleOf(b) { return (b.x0 + (b.bi === this.first ? 0 : b.size.head / this.k) + b.x1 - b.size.tail / this.k) / 2; }

  /** Where words have to end: before the barline that closes the line. */
  get wordEnd() { return this.x1 - this.bars[this.bars.length - 1].size.barlineW / this.k - WORD_END; }

  // ---- the system ------------------------------------------------------

  /** Gives the bars their places, which other lines need to know before this one is drawn. */
  prepare(systemWidth) {
    this.staves = this.model.staves.map((staff) => ({
      staff, k: sizeOn(staff, this.first, this.last), out: [], voices: new Map(), late: [], beams: new Set(), lateRests: [], loose: [], floating: [], ledgers: [], dots: [], ties: [],
    }));
    this.hideSilent();
    this.layoutX(systemWidth);
    return this;
  }

  draw(systemWidth) {
    if (this.later) this.prepare(systemWidth); // not the first pass
    this.later = [];
    this.waves = [];
    this.crossBeams = [];
    this.entries = null; // of each staff and of all, once their notes are drawn
    this.staves.forEach((s) => {
      s.sky = new Skyline(0, (this.endX + 40) / s.k);
      s.sky.add(this.x0 / s.k, this.endX / s.k, 0, 80);
    });
    this.reserveHooks();
    this.largeTimes = this.largeTimeStaves();
    this.staves.forEach((s) => { this.useStaff(s); this.drawStaff(s); });
    this.entries = new Map();
    this.staves.forEach((s) => { this.useStaff(s); this.placeCells(s); });
    this.staves.forEach((s) => { this.useStaff(s); this.findTuplets(s); });
    this.crossBeams.forEach((c) => this.shapeCrossBeam(c));
    this.staves.forEach((s) => this.attachMarks(s));
    this.staves.forEach((s) => {
      this.useStaff(s);
      this.drawTies(s);
      this.sideMarks(s);
      this.drawArticulations(s, false);
    });
    this.staves.forEach((s) => { this.useStaff(s); this.drawGraceMarks(s); });
    this.staves.forEach((s) => { this.useStaff(s); this.drawTuplets(s, false); });
    this.drawSlurs();
    this.staves.forEach((s) => { this.useStaff(s); this.leaveSlurs(s); this.drawArticulations(s, true); });
    this.gatherDynamics();
    this.staves.forEach((s) => {
      this.useStaff(s);
      this.drawOrnaments(s);
      this.drawTuplets(s, true);
      this.drawNoteTexts(s);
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
    this.drawLineNumber(top);
    this.shown().forEach((s) => { this.useStaff(s); s.outerTexts.forEach((row) => this.drawRow(s, row)); });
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
    // At the end of a line the staff goes on after the barline only if it has lines there, or a new key.
    const after = staff.bars[this.last + 1];
    if (after && !after.keyChange && this.linesAt(staff, this.end) === 0) changes.push({ x: this.x1, lines: 0 });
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
    if (sb0.timeShown) this.drawTime(s, sb0.timeShown, this.timeX(this.bars[0]));
    for (const b of this.bars) {
      const sb = staff.bars[b.bi];
      if (b.bi !== this.first) {
        let hx = b.headX + gap + (b.bar.repeatStart ? REPEAT_START / this.k : 0);
        if (sb.clefBack) this.drawClef(s, sb.clefBack, hx, 1);
        if (b.size.clefW) hx += b.size.clefW / this.k + gap;
        const key = sb.keyChange && this.drawKey(s, sb.keyChange.signs, sb.clef, hx);
        const time = sb.timeShown && this.drawTime(s, sb.timeShown, this.timeX(b));
        s.openings.push([key, time].filter(Boolean));
      }
      // The clef for the next bar prints before this bar's closing barline.
      const next = staff.bars[b.bi + 1];
      if (next && next.clefBefore) this.drawClef(s, next.clefBefore, b.x1 - clefWidth(next.clefBefore) * 0.7 - 7 - b.size.barlineW, 0.7);
      for (const c of sb.clefChanges) if (c.owner !== undefined) this.drawClef(s, c.clef, this.xAt(b.bar.start + c.owner / 4096) + c.dx, c.scale);
      this.drawBarContent(s, sb, b);
    }
    // After every bar: a beam may cross a barline. Rests come after the stems and beams they give way to,
    // but before their own beam where another voice leaves it to the beam to clear them.
    const held = s.lateRests.filter(([, , e]) => e.beam && !e.alone);
    const holding = new Set(held.map(([, , e]) => e.beam));
    for (const beam of s.beams) if (!holding.has(beam)) this.drawBeam(s, beam);
    for (const args of held) this.drawRest(s, ...args);
    for (const beam of holding) if (s.beams.has(beam)) this.drawBeam(s, beam);
    for (const args of s.lateRests) if (!held.includes(args)) this.drawRest(s, ...args);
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

  /** Where the time signature of a bar is printed. */
  timeX(b) {
    const gap = SIG_GAP / this.k;
    const wide = (w) => (w ? w / this.k + gap : 0);
    return b.bi === this.first ? this.x0 + this.clefW / this.k + wide(this.keyW) + gap
      : b.headX + gap + (b.bar.repeatStart ? REPEAT_START / this.k : 0) + wide(b.size.clefW) + wide(b.size.keyW);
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
      this.drawTime(pen, { ...meter, timeScale: 0, apart: DIGITS_APART / meter.timeScale }, 0);
      s.out.push(`<g class="time-large" transform="translate(${r1(x)} ${r1(40 - 40 * k)}) scale(${r1(k)})">${pen.out.join('')}</g>`);
      s.sky.add(x, x + timeWidth(meter) / this.k, 40 - 40 * k, 40 + 40 * k, { largeTime: true });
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
    const [upper, lower] = [timeText(meter), String(meter.time[1]).split('')];
    const ink = (digits, edge) => Math.max(...digits.map((d) => Math.abs(box(`time-${d === '+' ? 'plus' : d}`)[edge])));
    const aside = meter.apart ? (ink(upper, 'y1') + ink(lower, 'y0') - 40 + meter.apart) / 2 : 0;
    row(upper, 20 - aside);
    row(lower, 60 + aside);
    const edge = this.pen.staff / 2; // the outer lines of the staff, on which the figures stand
    return { ...space, y0: -edge, y1: 80 + edge };
  }

  linesAt(staff, at) { return linesOf(staff, at); }

  /** The outer lines of the staff at x, as far as it shows any: one line is both. */
  staffEdges(s, x) {
    const run = s.runs.find((q) => x < q.x1) || s.runs[s.runs.length - 1];
    return run.lines === 1 ? [40, 40] : [0, 80];
  }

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
      (e.signs || []).forEach((q) => { q.absX = signX(q, b.colX, b.contentEnd); });
      if (e.graces.length && (e.hidden || e.rest)) this.drawGraces(s, this.voiceOut(s, e.voice), e, b);
      if (e.hidden) continue; // eslint-disable-line no-continue
      const out = this.voiceOut(s, e.voice);
      if (e.rest) {
        if (sb.polyphonic || e.beam) s.lateRests.push([out, sb, e, b]); else this.drawRest(s, out, sb, e, b);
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

  drawRest(s, out, sb, e, b) {
    const g = restGlyph(e.value);
    // A cue's rest is not printed beside the same rest of the staff, nor a second whole-bar rest.
    const twin = (o) => o !== e && o.rest && !o.hidden && Math.abs(o.at - e.at) < EPS && Math.abs(o.dur - e.dur) < EPS && o.restPos === undefined;
    if (e.restPos === undefined && sb.entries.some((o) => twin(o) && ((e.cue && !o.cue) || (e.fullMeasure && o.fullMeasure && o.rank < e.rank)))) return;
    const bx = box(g, e.scale);
    let x = e.fullMeasure ? this.middleOf(b) - width(g, e.scale) / 2 : this.entryX(e);
    let y = this.restHeight(sb, e);
    if (sb.polyphonic || e.beam) [x, y] = this.clearRest(s, e, x, y, bx);
    e.x = x;
    s.rests.push(e);
    const at = out.push(this.restInk(e, x, y)) - 1;
    s.sky.add(x, x + bx.x1, y + bx.y0, y + bx.y1);
    if (sb.polyphonic && !e.beam) s.loose.push({ e, y, out, at, ink: s.sky.boxes[s.sky.boxes.length - 1] });
    if (e.fullMeasure) return;
    e.top = y + bx.y0;
    e.bottom = y + bx.y1;
  }

  restInk(e, x, y) {
    const g = restGlyph(e.value);
    const { x1 } = box(g, e.scale);
    const parts = [this.glyph(g, x, y, e.scale, ` class="rest" data-beat="${r1(e.at)}"`)];
    if ((g === 'rest-whole' || g === 'rest-half') && (y < 0 || y > 80)) parts.push(line(x - 6, y, x + width(g, e.scale) + 6, y, this.pen.ledger));
    for (let i = 0; i < e.dots; i += 1) parts.push(this.glyph('dot', x + x1 + (7 + i * DOT_PITCH) * e.scale, y + (g === 'rest-whole' ? 10 : -10), e.scale));
    return parts.join('');
  }

  /** Rests of several voices that a slur or tie runs into step farther away from it, if there is room, else out to their voice's side. */
  leaveSlurs(s) {
    for (const { e, y, out, at, ink } of s.loose) {
      const beside = s.sky.boxes.filter((k) => k !== ink && k.x0 < ink.x1 && k.x1 > ink.x0);
      const hits = (d) => beside.filter((k) => k.y0 < ink.y1 + d - 1 && k.y1 > ink.y0 + d + 1);
      const met = hits(0);
      if (!met.length) continue; // eslint-disable-line no-continue
      const dir = Math.min(...met.map((k) => k.y0)) + Math.max(...met.map((k) => k.y1)) > ink.y0 + ink.y1 ? -SP : SP;
      const own = this.restSide(e.staff.bars[e.bar], e) * SP;
      const d = [dir, 2 * dir, 3 * dir, own, 2 * own, 3 * own].find((v) => v && !hits(v).length);
      if (!d) continue; // eslint-disable-line no-continue
      out[at] = this.restInk(e, e.x, y + d);
      s.sky.add(ink.x0, ink.x1, ink.y0 + d, ink.y1 + d);
      s.sky.boxes.splice(s.sky.boxes.indexOf(ink), 1);
      if (!e.fullMeasure) { e.top += d; e.bottom += d; }
    }
  }

  /**
   * The side a rest goes to in a bar with several voices: -1 up, 1 down. A
   * third voice, a cue and a rest inside a beam keep to the usual height, and
   * so do voices that all rest for the whole bar.
   */
  restSide(sb, e) {
    if (!sb.polyphonic || e.cue || e.beam || sb.entries.every((o) => o.hidden || o.fullMeasure)) return 0;
    return [-1, 1][e.rank] || 0;
  }

  /** Where a rest stands if nothing is in its way: as the song says, else by its voice. */
  restHeight(sb, e) {
    if (e.restPos !== undefined) return restLevel(e);
    return (this.linesAt(e.staff, e.at) === 1 ? 40 : restLevel(e)) + this.restSide(sb, e) * REST_LIFT;
  }

  /**
   * Step a rest, by whole spaces, clear of the ink in its own column and of the
   * beam that runs over it. Beside a stem alone it moves right instead.
   */
  clearRest(s, e, x0, y0, bx) {
    const sb = e.staff.bars[e.bar];
    let x = x0;
    let y = y0;
    const meets = (k, at = y, air = REST_AIR) => at + bx.y0 < k.y1 + air && at + bx.y1 > k.y0 - air;
    for (const o of sb.entries) {
      if (o.voice === e.voice || o.rest || o.hidden || o.sys !== this || o.stemTip === undefined || o.crossStaff || (o.beam && o.beam.cross)) continue; // eslint-disable-line no-continue
      const inHeads = o.heads.some((h) => o.x + h.dx < x + bx.x1 && o.x + h.dx + h.w > x) && meets({ y0: o.top, y1: o.bottom });
      const inStem = o.stemX > x - 3 && o.stemX < x + bx.x1 + 3 && meets({ y0: Math.min(o.stemTip, o.top), y1: Math.max(o.stemTip, o.bottom) });
      if (o.stemDown && (o.beam || !o.value.flags) && inStem && !inHeads) x = Math.max(x, o.stemX + REST_BESIDE);
    }
    const beside = (k, air = REST_AIR) => k.x0 < x + bx.x1 + air && k.x1 > x - air;
    const strokes = [...s.beams].flatMap((beam) => (beam.strokes || []).map((stroke) => ({ ...stroke, beam }))).filter(({ xa, xb }) => beside({ x0: xa, x1: xb }));
    const ink = [
      ...s.sky.boxes.filter((k) => beside(k) && !(k.beamOf && s.beams.has(k.beamOf))),
      ...strokes.filter((k) => k.beam !== e.beam).map(({ dir, edge, thick }) => {
        const ys = [edge(x), edge(x + bx.x1)];
        return { x0: x, x1: x + bx.x1, y0: Math.min(...ys) - (dir < 0 ? thick : 0), y1: Math.max(...ys) + (dir < 0 ? 0 : thick) };
      }),
    ];
    const middle = y + (bx.y0 + bx.y1) / 2;
    const side = e.restPos === undefined ? this.restSide(sb, e)
      : ink.every((k) => middle < k.y0) ? -1 : ink.every((k) => middle > k.y1) ? 1 : [-1, 1][e.rank] || 0;
    const free = (at) => !ink.some((k) => meets(k, at, beside(k, 0) ? REST_AIR : -1)); // two corners may be close
    for (let k = 0; !free(y) && k < 40; k += 1) {
      const step = Math.floor(k / 2 + 1) * SP;
      y = side ? y0 + side * (k + 1) * SP : y0 + (k % 2 ? step : -step);
    }
    for (const { dir, edge } of strokes.filter((k) => k.beam === e.beam)) {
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
          piece.push(this.parens(p, px));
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
          const at = x + e.dotX + i * DOT_PITCH * sc;
          const dot = this.glyph('dot', at, y, sc, ' class="augmentation-dot"');
          this.staves[staff.index].dots.push({ x0: at, x1: at + DOT_W * sc, y0: y - (DOT_W / 2) * sc, y1: y + (DOT_W / 2) * sc });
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

  /** Parentheses round a head or another mark, or `only` one of them; `x` is the left edge of its column. */
  parens(p, x, of = 'head') {
    const y = (p.y0 + p.y1) / 2;
    const one = (name, at) => this.glyph(name, x + at, y, p.scale, ` class="${of}-parenthesis"`);
    return (p.only === 'right' ? '' : one('noteheadParensLeft', p.x0)) + (p.only === 'left' ? '' : one('noteheadParensRight', p.x1 - p.w));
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
    if (upper !== lower) { this.crossBeams.push({ split: true, notes: [e], upper, lower, numbers: [] }); return; }
    const { svg, y0 } = this.stemInk(e);
    const [top, bottom] = [Math.min(y0, e.stemTip), Math.max(y0, e.stemTip)];
    if (e.crossStaff) {
      this.onStaff(e.notes[0].staff.index, svg, e.stemX - 1, e.stemX + (e.value.flags ? 22 : 1), top, bottom);
      if (e.tremoloInk) this.staves[e.notes[0].staff.index].sky.add(...e.tremoloInk);
      return;
    }
    parts.push(svg);
    if (e.tremoloInk) s.sky.add(...e.tremoloInk);
    s.sky.add(e.stemX - 1, e.stemX + (e.value.flags ? 20 : 1), top, bottom, { noteOf: e, ...(e.forced && { stemOf: e }) });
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

  /**
   * The same without a stem: where it would stand on one, but past the ledger lines between
   * head and staff; centred on the head, in a chord with seconds on the column of its marks.
   */
  drawTremoloAlone(s, parts, e) {
    const sign = tremoloSign(e);
    if (!sign) return;
    const dir = e.stemDown ? 1 : -1;
    const index = this.stavesOf([e])[e.stemDown ? 1 : 0];
    const outer = dir * Math.max(...e.heads.filter((h) => h.note.staff.index === index).map((h) => dir * h.y));
    const ledger = this.staves[index].staff.lines === 1 ? -Infinity : dir * ((dir > 0 ? -SP : 80 + SP) - outer);
    const svg = this.drawTremolo(e, sign, e.x + e.axis, outer + dir * Math.max(tremoloAlone(e, sign), ledger + sign.air + sign.half));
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
      const small = list[0].cueScale;
      const scale = graceScale(list[0]);
      const slash = Object.fromEntries(Object.entries(SLASH).map(([part, v]) => [part, v * small]));
      const tips = list.map((g) => {
        const ys = g.heads.map((h) => h.y);
        return dir > 0 ? Math.max(...ys) + GRACE_STEM * small : Math.min(...ys) - GRACE_STEM * small;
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
          parts.push(this.glyph(h.glyph, gx + h.dx, h.y, scale, ' class="note-head grace"'));
          if (h.parens) { parts.push(this.parens(h.parens, gx)); s.sky.add(gx + h.parens.x0, gx + h.parens.x1, h.parens.y0, h.parens.y1); }
          for (let p = 6; p <= h.note.pos; p += 2) this.ledger(led, null, p, gx + h.dx, h.w);
          for (let p = -6; p >= h.note.pos; p -= 2) this.ledger(led, null, p, gx + h.dx, h.w);
          s.sky.add(gx + h.dx, gx + h.dx + h.w, h.y - 7, h.y + 7);
        }
        for (const [k, [l, r]] of led) parts.push(line(l - 4, yOf(Number(k.split('|')[1])), r + 4, yOf(Number(k.split('|')[1])), this.pen.graceLedger));
        g.top = Math.min(...g.heads.map((h) => h.y)) - 7;
        g.bottom = Math.max(...g.heads.map((h) => h.y)) + 7;
        if (!g.value.stem) return;
        const sx = dir > 0 ? gx + half : gx + HEAD_W * scale - half - 0.35;
        const tip = beamed ? a + (z - a) * along(i) : tips[i];
        g.stemX = sx;
        g.tip = tip;
        if (g.src.stem === 'none') return;
        parts.push(line(sx, dir > 0 ? Math.min(...g.heads.map((h) => h.y)) : Math.max(...g.heads.map((h) => h.y)), sx, tip, this.pen.graceStem));
        const slashed = !beamed && g.value.flags > 0 && g.type === 'acciaccatura';
        s.sky.add(sx - 1, sx + (slashed ? slash.right : !beamed && g.value.flags ? 15 : 1), Math.min(tip, g.top), Math.max(tip, g.bottom));
        if (!beamed && g.value.flags) {
          parts.push(this.glyph(`flag${['', '8th', '16th', '32nd'][Math.min(3, g.value.flags)]}${dir > 0 ? 'Down' : 'Up'}`, sx - half, tip, scale));
          if (slashed) parts.push(this.graceSlash(sx, tip - dir * (slash.flag + slash.rise), tip - dir * slash.flag, slash));
        }
      });
      if (beamed) {
        const xs = list.map((g) => g.stemX);
        const yAt = (x) => a + ((z - a) * (x - xs[0])) / (xs[xs.length - 1] - xs[0]);
        parts.push(this.beamStrokes(list, xs, yAt, dir, { small: GRACE_BEAM * small, stem: this.pen.graceStem }));
        if (list[0].type === 'acciaccatura') {
          const from = a - dir * (slash.rise - slash.past + (list[0].value.flags - 1) * (BEAM + BEAM_GAP) * GRACE_BEAM * small);
          const to = (dir > 0 ? Math.max : Math.min)(a, yAt(xs[0] + slash.right)) + dir * slash.past;
          parts.push(this.graceSlash(xs[0], from, to, slash));
          s.sky.add(xs[0] - 1, xs[0] + slash.right, Math.min(from, to), Math.max(from, to));
        }
      }
      if (s !== home) s.late.push(parts.join(''));
    }
  }

  /**
   * The slash through a grace's stem and its flag or beam. Going right it leaves the
   * heads: it rises on a stem up and falls on a stem down.
   */
  graceSlash(stemX, from, to, slash) {
    return line(stemX - slash.left, from, stemX + slash.right, to, slash.thick, ' class="grace-slash"');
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
    beam.edge = null;
    beam.outer = null;
    const ends = this.brokenEnds(beam);
    if (notes.length < 2 && !(notes.length && (ends.before || ends.after))) { notes.forEach((e) => { const p = []; this.drawStem(s, p, e); this.voiceOut(s, e.voice).push(...p); }); return; }
    if (beam.cross) {
      const [upper, lower] = this.stavesOf(notes);
      if (upper !== lower) {
        if (beam.floats && beam.split) { s.floating.push([beam, notes, ends]); return; }
        const c = { beam, ends, split: beam.split, notes, upper, lower, numbers: [] };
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
    const stems = notes.map((e) => e.stemX);
    const graces = notes.flatMap((e) => e.graces).filter((g) => g.sys === this && g.tip !== undefined && g.notes[0].staff === home && Boolean(g.stemDown) === dir > 0 && g.stemX > stems[0] && g.stemX < stems[stems.length - 1]);
    const out = this.beamInk(notes, dir, (e, y) => y, ends, { rests, graces });
    if (home === s.staff) Object.assign(beam, { strokes: out.strokes, edge: out.yAt });
    const target = home === s.staff ? this.voiceOut(s, beam.voice) : t.late;
    target.push(out.svg);
    // A note may hang on the beam without a stem: then there is no ink between the two.
    notes.filter((e) => e.el.stem !== 'none').forEach((e) => t.sky.add(e.stemX - 2, e.stemX + 2, Math.min(e.stemTip, e.top), Math.max(e.stemTip, e.bottom), { noteOf: e }));
    notes.forEach((e) => { if (e.tremoloInk) t.sky.add(...e.tremoloInk); });
    this.beamSky(t, beam, dir, out);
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
    const small = notes.every((e) => e.cue) ? CUE : 1;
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
    const right = () => this.entryX(last) + (last.rest ? width(restGlyph(last.value), last.scale) : HEAD_W * last.scale);
    return {
      before: before && { e: before, x: this.entryX(here[0]) - BREAK_BEFORE },
      after: after && { e: after, x: Math.min(right() + BREAK_AFTER, this.bars[this.bars.length - 1].contentEnd - BREAK_CLEAR) },
    };
  }

  /** The main beam as an edge of its staff's ink. */
  beamSky(t, beam, dir, { along, yAt }) {
    beam.outer = { t, dir, yAt };
    for (let i = 1; i < along.length; i += 1) {
      const ys = [yAt(along[i - 1]), yAt(along[i])];
      t.sky.add(along[i - 1], along[i], Math.min(...ys), Math.max(...ys), { beamOf: beam });
    }
  }

  /** The stems of a beam, and where it leaves the line. */
  beamAlong(xs, { before, after }) {
    return [...(before ? [before.x] : []), ...xs, ...(after ? [after.x] : [])];
  }

  /** The beam's slope and height, then its stems and strokes. */
  beamInk(notes, dir, toY, ends, { rests = [], graces = [] } = {}) {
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
    const small = notes.every((e) => e.cue) ? CUE : 1;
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
    // Nor do graces under it run into it: it moves out by half spaces.
    if (graces.length) {
      const runs = this.beamRuns(notes, xs, { small, ends });
      const pierced = Math.max(...graces.map(({ stemX, tip }) => {
        const level = Math.max(...runs.filter(({ xa, xb }) => xa < stemX + SP / 2 && xb > stemX).map((run) => run.level));
        return GRACE_CLEAR + (level * (BEAM + BEAM_GAP) + BEAM) * small - dir * (y0 + at(stemX) - tip);
      }));
      y0 += dir * Math.max(0, Math.ceil(pierced / (SP / 2))) * (SP / 2);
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
      strokes.push({ dir, xa, xb, thick: th, edge: (x) => yAt(x) + o - dir * th }); // the side toward the notes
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
        const run = {
          from: Math.max(i, first) - first, to: Math.min(j, last) - first, xa: xs[i] - (i < first ? 0 : stem / 2), xb: xs[j] + (j > last ? 0 : stem / 2), level,
        };
        if (j === i) {
          run.hook = i === n - 1 || (i > 0 && this.hooksBack(list[i - 1], list[i])) ? -1 : 1;
          this.setHook(run, Math.min(STUB * small, Math.abs(xs[i + run.hook] - xs[i]) / 2));
        }
        if (run.from <= run.to) runs.push(run);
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

  /** Give a lone note's stub its length, the stem included, whatever its weight. */
  setHook(run, long) {
    if (run.hook < 0) run.xa = run.xb - long; else run.xb = run.xa + long;
  }

  /**
   * Where the strokes between two notes in tremolo begin and end: at the stems
   * of half notes, else clear of both notes. `start` and `end` are given where
   * the line breaks between them.
   */
  pairSpan(pair, start, end, stem) {
    const { from, to, joined, floats } = pair;
    if (joined) return [start ?? from.stemX - stem / 2, end ?? to.stemX + stem / 2];
    const edge = (e, side) => (floats ? e.x - e.dx + e.room[side] : e.stemX);
    if (start !== null) { const x = edge(to, 0) - pairClear(pair, 0); return [Math.min(start, x - SP), x]; }
    if (end !== null) { const x = edge(from, 1) + pairClear(pair, 0); return [x, Math.max(end, x + SP)]; }
    const [a, b] = [edge(from, 1), edge(to, 0)];
    const clear = pairClear(pair, b - a);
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
    for (const g of c.numbers) {
      const k = this.crossNumber(c, g, yAt);
      c.ink.push({ ...k, x0: k.x0 - NUMBER_ASIDE, x1: k.x1 + NUMBER_ASIDE, stands: true });
    }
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
    for (const g of c.numbers) {
      const near = beside(g.above ? up : low).filter((k) => k.x1 > g.x - g.w / 2 && k.x0 < g.x + g.w / 2);
      if (g.above) c.above.ink = Math.max(c.above.ink, 80 + NUMBER_ROOM, ...near.map((k) => k.y1 + NUMBER_ROOM));
      else c.below.ink = Math.min(c.below.ink, -NUMBER_ROOM, ...near.map((k) => k.y0 - NUMBER_ROOM));
    }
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
    const xs = c.notes.map((e) => e.stemX);
    for (const { from, to, xa, xb, level, tremolo, hook } of this.beamRuns(c.notes, xs, { ends: c.ends })) {
      const hanging = c.notes.slice(from, to + 1).filter((e) => c.hang.includes(e)).length;
      const over = hanging && hanging <= to - from ? c.beam.stemDown : hanging > 0;
      const side = level && (over ? -1 : 1);
      const before = c.strokes.filter((k) => k.side === side && k.from <= to && k.to >= from).map((k) => k.row * side);
      c.strokes.push({ from, to, xa, xb, tremolo, hook, side, row: level && side * (1 + Math.max(0, ...before)) });
    }
    // A stub is cut short only by a stem that crosses its row: one from the other staff may end at a beam before it.
    const crosses = (i, { row, side }) => (c.hang.includes(c.notes[i]) ? side < 0 : side > 0)
      || c.strokes.some((k) => k.side === side && k.from <= i && k.to >= i && k.row * side >= row * side);
    for (const k of c.strokes.filter((o) => o.hook)) {
      let i = k.from + k.hook;
      while (c.notes[i] && !crosses(i, k)) i += k.hook;
      const room = c.notes[i] ? Math.abs(xs[i] - xs[k.from]) / 2 : Math.abs(xs[k.hook < 0 ? 0 : xs.length - 1] - xs[k.from]);
      if (i !== k.from + k.hook) this.setHook(k, Math.min(STUB, room));
    }
    const rows = c.strokes.map((k) => k.row);
    c.over = -Math.min(...rows);
    c.under = Math.max(...rows);
  }

  /** The ink of a number beside such a beam: at the outermost stroke there. */
  crossNumber(c, g, yAt) {
    const [x0, x1] = [g.x - g.w / 2, g.x + g.w / 2];
    const rows = c.strokes.filter((k) => k.xa < x1 && k.xb > x0).map((k) => k.row);
    const beyond = (g.above ? Math.min : Math.max)(0, ...rows) * (BEAM + BEAM_GAP);
    const y0 = yAt(g.x) + beyond + (g.above ? -BEAM - NUMBER_BEAM - g.tall : NUMBER_BEAM);
    return { x0, x1, y0, y1: y0 + g.tall };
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
      const passing = c.strokes.filter((k) => k.from <= i && k.to >= i);
      const rows = passing.map((k) => k.row);
      const hangs = c.hang.includes(e);
      const beyond = (list) => (hangs ? Math.max : Math.min)(0, ...list.map((k) => k.row)) * (BEAM + BEAM_GAP);
      // The stem runs through all beams of its note, but not on to the strokes of a tremolo.
      if (!c.beam.floats && e.el.stem !== 'none') this.overlay.push(line(x, y0, x, y1 + beyond(passing.filter((k) => !k.tremolo)), this.pen.stem));
      const sign = tremoloSign(e);
      if (sign) this.overlay.push(this.drawTremolo(e, sign, x, y1 + (hangs ? -1 : 1) * tremoloBack(e, sign, beamDepth(1 + Math.max(0, ...rows.map((n) => (hangs ? -n : n)))))));
      e.stemTip = y1 + beyond(passing) - this.staves[e.notes[0].staff.index].y; // for the marks there: past all strokes
    });
    for (const { xa, xb, row, tremolo } of c.strokes) this.overlay.push(this.beamStroke(xa, xb, (x) => yAt(x) + row * (BEAM + BEAM_GAP), -BEAM, tremolo));
    for (const g of c.numbers) {
      g.box = this.crossNumber(c, g, yAt);
      this.overlay.push(`<g class="tuplet">${this.tupletNumber(g, (g.box.y0 + g.box.y1) / 2)}</g>`);
    }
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
    if (c.beam) this.beamSky(t, c.beam, down ? 1 : -1, out);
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
   * joins them. A dynamic moves up to 2.5 spaces left, or a little right, to clear
   * stems and barlines, and farther only to stand before the whole beam (`before`:
   * nowhere else). A hairpin gives up a little of its ends. Under a beam a mark sits
   * close, and the beam gives way upward; a hairpin to a dynamic between the staves
   * or to the next line (`leads`) may also lie over it, past the notes that hang from it. Null if there
   * is no room, else where the mark goes, and how high and how low its middle may
   * lie if a beam limits that.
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
    const walls = it.hairpin ? [] : [...others, ...waves];
    const barlines = it.hairpin ? [] : [this.x0, ...this.bars.map((b) => b.x1)].map((x) => ({ x0: x, x1: x }));
    for (const [x0, x1] of it.hairpin ? this.trimHairpin(it, inks.filter((k) => k.stands)) : this.besideBeams(it, lean, beams, before)) {
      const over = inks.filter(meets(x0, x1 + lean, 4));
      if (walls.some(meets(x0, x1 + lean, 4)) || barlines.some(meets(x0, x1 + lean, DYN_EDGE)) || over.some((k) => k.stands)) continue; // eslint-disable-line no-continue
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
    return it.leads ? this.roomOverBeam(s, it, inks) : null;
  }

  /** Room for a hairpin between the upper staff and such a beam. */
  roomOverBeam(s, it, inks) {
    const [top, bottom] = this.levelInk(it);
    for (const [x0, x1] of this.trimHairpin(it, inks.filter((k) => k.stands === false))) {
      const mid = Math.max(80, s.sky.bottomIn(x0, x1)) + CROSS_CLEAR - top;
      const lowest = Math.min(...inks.filter((k) => k.x1 > x0 - 4 && k.x0 < x1 + 4).map((k) => k.y0)) - CROSS_CLEAR - bottom;
      if (mid <= lowest) return { x0, x1, mid, lowest };
    }
    return null;
  }

  /** How low the middle of a mark may lie without pushing two staves apart that a beam joins. */
  lowestBetween(s, it) {
    const { apart, lower } = this.crossBeams.find((c) => c.upper === s.staff.index);
    return apart + Math.min(0, this.staves[lower].sky.topIn(it.x0, it.x1 + (it.size ? F_LEAN : 0))) - CROSS_FLOOR - this.levelInk(it)[1];
  }

  /** The places where a dynamic may find room at a beam between staves, nearest first. */
  besideBeams({ x0, x1, at }, lean, beams, before) {
    const near = before ? [] : [0, -4, 4, -8, 8, -12, -16, -20, -24, -28, -32, -36, -40, -44, -50];
    const own = beams.find((c) => at > c.notes[0].at - EPS && at < c.notes[c.notes.length - 1].at + EPS);
    const edge = own ? Math.min(...own.ink.map((k) => k.x0)) - lean : -Infinity;
    const far = [8, 5].map((gap) => edge - gap - x1).filter((by) => by < 0 && by >= -BESIDE);
    return [...near, ...far].map((by) => [x0 + by, x1 + by]);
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
   * A dynamic goes along with the hairpin that it starts, ends or continues, a
   * hairpin with the one it meets. What hairpins of the lower staff and marks over
   * the upper one ask for does not depend on where the line is broken.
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
      return this.left.has(it.mark) ? null : this.roomBetween(up, own, placed.filter((o) => o !== own), before);
    };
    for (const h of low.hairpins.filter((q) => q.above && !q.loose && crosses(q))) { gone(low.hairpins, h); up.hairpins.push(h); }
    const inside = low.dynamics.filter((q) => q.above && beamAt(q.at)).map((it) => ({ it, place: Math.abs(beamAt(it.at).notes[0].at - it.at) < EPS && room(it, true) }));
    // Those with a place before the first stem come last: marks over the staff near it draw them to their line.
    for (const { it, place } of inside.sort((p, q) => Boolean(p.place) - Boolean(q.place))) {
      const near = place && [...up.dynamics, ...up.hairpins].some((o) => o.above && o.x0 < place.x1 + DYN_GESTURE && o.x1 > place.x0 - DYN_GESTURE);
      if (place && !near && !this.marksOver(up, low, it.at)) { it.before = true; continue; } // eslint-disable-line no-continue
      if (it.loose) continue; // eslint-disable-line no-continue
      gone(low.dynamics, it);
      up.dynamics.push(it);
    }
    const mine = [...low.hairpins.filter((h) => !h.above), ...this.hairpinsBeside(low).filter((h) => !h.above)];
    const theirs = low.dynamics.filter((it) => !it.above);
    const leave = (list, to, it) => { gone(list, it); to.push(it); };
    const upper = up.dynamics.filter((it) => !it.above);
    const free = (list, from, to) => !list.some((d) => d.at >= from - EPS && d.at <= to + EPS);
    const starts = (h, it) => h.from > it.at - EPS && h.from <= it.at + 1 && free([...theirs, ...upper].filter((d) => d !== it), Math.max(it.at, h.from - 1), h.from);
    const ends = (h, it) => h.to <= it.at + EPS && h.to >= it.at - 0.5 && free([...theirs, ...upper].filter((d) => d !== it), h.to, it.at);
    const hairpins = up.hairpins.filter((h) => !h.above);
    const without = new Set(upper.filter((it) => beamAt(it.at) && !room(it)));
    for (const h of hairpins) h.leads = h.to > this.end - EPS || upper.some((it) => !without.has(it) && ends(h, it));
    const outside = new Set(hairpins.filter((h) => (crosses(h) && !room(h)) || [...without].some((it) => starts(h, it))));
    const meets = (h, o) => o.from > h.to - EPS && o.from < h.to + 0.5 + EPS && free([...theirs, ...upper], h.to, o.from);
    for (const h of outside) for (const o of hairpins) if (meets(h, o) || meets(o, h)) outside.add(o); // also those added on the way
    for (const it of upper) {
      const c = beamAt(it.at);
      if (!c) continue; // eslint-disable-line no-continue
      const [from] = span(c);
      const follows = theirs.some((d) => d.at > from && d.at < it.at - EPS) && !upper.some((d) => d.at > from && d.at < it.at - EPS)
        && !hairpins.some((h) => !outside.has(h) && h.from > it.at - EPS && h.from <= it.at + 1);
      const joins = [...outside, ...mine].some((h) => ends(h, it)) || [...outside].some((h) => starts(h, it));
      if (follows || joins || without.has(it)) leave(up.dynamics, low.dynamics, it);
      else if (mine.some((h) => h.from > it.at + EPS && starts(h, it) && !theirs.some((d) => d.el.dynamic === it.el.dynamic && d.at > h.from - 1 && d.at <= h.from + EPS))) {
        if (room(it, true)) it.before = true; else leave(up.dynamics, low.dynamics, it);
      }
    }
    for (const h of outside) leave(up.hairpins, low.hairpins, h);
  }

  /** The hairpins of a staff that end just before this line or start just after it, at most a beat away. */
  hairpinsBeside(s) {
    return (this.spanners.hairpins.get(s.staff) || [])
      .filter((h) => (h.shownTo > this.start - 1 && h.shownTo < this.start + EPS) || (h.shownFrom > this.end - EPS && h.shownFrom < this.end + 1))
      .map((h) => ({ from: h.from, to: h.shownTo, above: h.above || Boolean(h.loose) }));
  }

  /** Whether marks stand over the upper of two staves at the end of the line before, less than a beat before `at`. */
  marksOver(up, low, at) {
    const bi = this.bars[0].bi - 1;
    if (bi < 0 || at > this.start + 1) return false;
    const near = (when) => when < this.start + EPS && when > at - 1 - EPS;
    const beamed = [up, low].flatMap((s) => s.staff.bars[bi].entries).filter((e) => e.beam && e.beam.cross);
    const inBeam = (when) => beamed.some(({ beam: { entries } }) => entries[0].at < when - EPS && entries[entries.length - 1].at > when - EPS);
    const crosses = (h) => beamed.some((e) => e.at > h.from - EPS && e.at < h.to - EPS);
    return [up, low].some((s) => s.staff.bars[bi].markers.some((m) => m.el.dynamic !== undefined && m.el.placement === 'above' && near(m.at) && (s === up || inBeam(m.at)))
      || this.hairpinsBeside(s).some((h) => h.above && near(h.to) && (s === up || crosses(h))));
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
   * Harmonic diamonds, letters of strings and numbers of fingers come as text at
   * a beat, but belong to the note there. With a stated side it is the outermost
   * note on it. Without one the mark stands above the highest; but one written in
   * another voice than the staff's first, which carries what names no voice, goes
   * with its own voice, and below if that is not the highest on the beat. The rest
   * of the text is left to drawTexts, with a letter that a line leads to.
   */
  attachMarks(s) {
    const outer = (e, below) => e.heads.reduce((a, b) => ((below ? b.y > a.y : b.y < a.y) ? b : a));
    s.attached = new Set();
    s.noteTexts = new Map();
    s.centred = new Map(); // texts with a middle of their own
    const entries = this.staffEntries(s).filter((e) => !e.rest && e.heads.length);
    const lines = (this.spanners.lines.get(s.staff) || []).filter((l) => l.next && l.from < this.end - EPS && l.to > this.start + EPS);
    entries.forEach((e) => { e.harmonic = null; });
    for (const m of this.markers(s, (el) => !el.system && noteMarkOf(el))) {
      const here = entries.filter((e) => Math.abs(e.at - m.at) < EPS);
      if (!here.length) continue; // eslint-disable-line no-continue
      const own = !m.el.placement && m.voice !== s.staff.voices[0] && here.find((e) => e.voice === m.voice);
      const below = own ? here.some((o) => outer(o).y < outer(own).y) : m.el.placement === 'below';
      const height = (e) => outer(e, below).y * (below ? -1 : 1);
      const e = own || here.sort((a, b) => height(a) - height(b))[0];
      const head = outer(e, below);
      const cx = e.x + head.dx + head.w / 2;
      const kind = noteMarkOf(m.el);
      if (kind === 'string' && lines.some((l) => l.next === m)) { s.centred.set(m, cx); continue; } // eslint-disable-line no-continue
      s.attached.add(m);
      if (kind === 'harmonic') e.harmonic = { above: !below, cx, w: head.w }; else s.noteTexts.set(m, { e, cx, kind, above: !below });
    }
  }

  /**
   * Numbers of fingers, then letters of strings, before the dynamics so that
   * these stay outside: centred on their note, each close to it, but the letters
   * below the staff in one row. Two of one note stand in a column.
   */
  drawNoteTexts(s) {
    for (const kind of ['finger', 'string']) {
      const columns = new Map();
      for (const [m, { e, cx, above }] of [...s.noteTexts].filter(([, t]) => t.kind === kind)) {
        const key = `${above}${e.at}`;
        if (!columns.has(key)) columns.set(key, { above, cx, items: [] });
        const [run] = runsOf(m.el);
        const rows = run.text.trim().split(/\s+/).map((text) => this.textItem([{ ...run, text }]));
        columns.get(key).items.push(...(above ? rows.reverse() : rows).map((item) => ({ ...item, h: item.h - item.low })));
      }
      const all = [...columns.values()];
      for (const c of all) {
        const w = Math.max(...c.items.map((i) => i.w)) / 2;
        c.y = c.above ? Math.min(0, s.sky.topIn(c.cx - w, c.cx + w)) - NAME_GAP : Math.max(80, s.sky.bottomIn(c.cx - w, c.cx + w)) + NAME_GAP;
      }
      const low = kind === 'string' ? all.filter((c) => !c.above).sort((a, b) => a.y - b.y) : [];
      if (low.length) {
        const usual = low[Math.floor((low.length - 1) / 2)].y;
        const row = Math.max(...low.filter((c) => c.y <= usual + NAME_DROP).map((c) => c.y));
        low.forEach((c) => { c.y = Math.max(c.y, row); });
      }
      for (const { cx, items, above, y } of all) {
        let at = y;
        for (const { w, h, svg } of items) {
          const base = above ? at : at + h;
          s.out.push(`<g class="${kind}-name" transform="translate(${r1(cx - w / 2)} ${r1(base)})">${svg}</g>`);
          s.sky.add(cx - w / 2, cx + w / 2, base - h, base);
          at = above ? base - h - NAME_GAP : base + NAME_GAP;
        }
      }
    }
  }

  /** A grace note as `drawTies` sees a note. */
  tiedGrace(e, g) {
    return { ...e, sys: g.sys, x: g.absX, heads: g.heads, stemX: g.stemX, stemDown: g.stemDown, value: g.value, el: g.src, beam: g.beam, dots: 0, articulations: [], scale: graceScale(g) };
  }

  /** A tie on this line: `a` and `z` tell which of its ends are here, `shape` gives it on either side, `up` is the side it takes by itself. */
  tieHere(s, t) {
    const a = t.from.at >= this.start - EPS && t.from.at < this.end - EPS;
    const z = Boolean(t.to) && t.to.at >= this.start - EPS && t.to.at < this.end - EPS;
    if (!a && !z) return null;
    const origin = t.g ? this.tiedGrace(t.from, t.g) : t.from;
    const src = a ? origin : t.to;
    const note = a ? t.note : t.toNote;
    if (src.sys !== this || !src.heads) return null;
    const target = note.staff === s.staff ? s : this.staves[note.staff.index];
    const y = yOf(note.pos);
    const small = t.g && graceTieSide(t.from, t.g, t.note);
    const shape = (up, end) => this.tieShape(target, t, { a, z, up, small, origin, src, note, y, end });
    return { a, z, origin, src, target, small, shape, up: small ? small.up : this.tieUp(t, z) };
  }

  drawTies(s) {
    const hands = this.instrument(s).filter((q) => q.k === s.k);
    if (s === hands[0]) this.rings = this.ringsOf(hands);
    for (const t of this.spanners.ties.get(s.staff) || []) {
      const here = this.tieHere(s, t);
      if (!here) continue; // eslint-disable-line no-continue
      const { a, z, origin, src, target, small, shape } = here;
      let tie = shape(here.up, this.rings.get(t.g || t.from));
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
      target.ties.push({ x0: xa, x1: xz, up, points: () => Array.from({ length: 41 }, (_, i) => at(i / 40)) });
    }
  }

  /**
   * Where the ties end that only ring on, on the staves of one instrument. Those of one
   * chord end together; so do those of both hands if they strike and last to the end of
   * a bar as one, except where a signature of the next bar would leave too little of one.
   */
  ringsOf(staves) {
    const ends = new Map();
    const chords = new Map();
    for (const s of staves) for (const t of this.spanners.ties.get(s.staff) || []) if (!t.to) {
      const here = this.tieHere(s, t);
      if (!here) continue; // eslint-disable-line no-continue
      const chord = t.g || t.from;
      ends.set(chord, Math.min(ends.get(chord) ?? Infinity, here.shape(here.up).xz));
      const i = this.bars.findIndex((b) => Math.abs(chord.at + chord.dur - b.bar.start - b.bar.beats) < EPS);
      if (t.g || i < 0) continue; // eslint-disable-line no-continue
      const as = `${i} ${Math.round(chord.at / EPS)}`;
      if (!chords.has(as)) chords.set(as, new Map());
      chords.get(as).set(chord, { i, signs: this.signsAfter(here.target, i) });
    }
    for (const as of chords.values()) if (as.size > 1) {
      const end = Math.min(...[...as.keys()].map((e) => ends.get(e)));
      const fits = ({ i, signs }) => end <= this.bars[i].x1 || end >= behindSigns(signs);
      if ([...as.values()].every(fits)) for (const e of as.keys()) ends.set(e, end);
    }
    return ends;
  }

  /** The signatures on a staff at the start of the bar after the i-th one of this line. */
  signsAfter(s, i) {
    if (!this.bars[i + 1]) return [];
    return [...s.openings[i], ...s.sky.boxes.filter((k) => k.largeTime && k.x0 > this.bars[i].x1 && k.x0 < this.bars[i + 1].x1)];
  }

  /** The outer edge of a tie: its point at k, from 0 to 1. */
  tieCurve({ d, xa, xz, ya, h }) { return (k) => [xa + (xz - xa) * tieRun(k), ya + d * 3 * h * k * (1 - k)]; }

  /** A tie, or half of one, on the given side: its two ends, their level and its height. */
  tieShape(target, t, { a, z, up, small, origin, src, note, y, end }) {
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
    let xz = z ? this.tieEnd(t.to, t.toNote, up, inner, false) : this.lineEnd;
    if (!t.to) xz = end ?? this.ringEnd(t, { target, xa, ya, d });
    // From the line before: from just after the signatures, nearer to them when its note is close, but free of a sign beside it.
    if (!a) {
      const music = this.x0 + this.preludeW;
      const beside = [...target.sky.boxes, ...target.times].filter((b) => b.x1 < music && b.y0 < ya + 0.2 * SP && b.y1 > ya - 0.2 * SP);
      xa = Math.min(music, Math.max(music - 13, xz - 1.5 * SP, ...beside.map((b) => b.x1 + STUB_AIR)));
    }
    // Where the notes stand close it comes nearer to them, but is always there to see.
    const lack = Math.max(0, TIE_MIN - (xz - xa));
    if (a) xa -= Math.min(10, z ? lack / 2 : lack);
    if (z) xz += Math.min(10, a ? lack / 2 : lack);
    const tie = { up, d, y, inner, xa, xz, ya, h: this.tieHeight(target.staff, ya, d, (xz - xa) / SP) };
    // It stays whole if a hair more height keeps it clear of a signature.
    const over = { ...tie, h: tie.h + TIE_LIFT };
    return this.signsMet(target, tie).length && !this.signsMet(target, over).length ? over : tie;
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

  /** The signatures of new bars that a tie touches, for each barline all that stand there. */
  signsMet(s, { xa, xz, ya, d, h }) {
    const meets = ({ x0, x1, y0, y1 }) => {
      if (x1 < xa || x0 > xz) return false;
      const [from, to] = [tieTime(xa, xz, x0), tieTime(xa, xz, x1)];
      const bows = [from, to, Math.max(from, Math.min(to, 0.5))].map((t) => 3 * t * (1 - t));
      const ys = [h, h - ARC_THICK].flatMap((v) => bows.map((k) => ya + d * v * k));
      return Math.min(...ys) - TIE_NEAR < y1 && Math.max(...ys) + TIE_NEAR > y0;
    };
    return s.openings.filter((signs) => signs.some(meets));
  }

  /**
   * The outline of a tie whose edges have control points `outer` and `inner` off its
   * level. Where it would touch the key or time signature of a new bar it is
   * interrupted for all the signatures there; each part keeps its place on the curve.
   */
  tiePath(s, [xa, xz], y, outer, inner) {
    const parts = [];
    let from = xa;
    for (const signs of this.signsMet(s, { xa, xz, ya: y, d: Math.sign(outer), h: Math.abs(outer) })) {
      parts.push([from, signs[0].x0 - TIE_CUT]);
      from = signs[signs.length - 1].x1 + TIE_CUT;
    }
    parts.push([from, xz]);
    const arm = (xz - xa) * 0.2;
    return parts.filter(([x0, x1]) => x1 - x0 > TIE_CUT / 2).map(([x0, x1]) => {
      const [t0, t1] = [x0 === xa ? 0 : tieTime(xa, xz, x0), x1 === xz ? 1 : tieTime(xa, xz, x1)];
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
   * change; but the half that ends a line (`lands` is false) knows only the stem it
   * leaves. From a note alone it does not run into the chord it reaches, nor from a
   * chord into the glissando of another note to the same one, nor, where the two voices
   * change places on the way, against the head now beyond it if the other side has more room.
   */
  tieUp({ from, to, note, toNote }, lands) {
    const divided = (e) => Boolean(e.forced) && !e.alone;
    const role = (e) => this.tieRole(e);
    const own = role(from);
    if (own !== null) return own !== (role(to) === !own && stepsBeyond(to, toNote, own) < Math.min(OUTER_TIE, stepsBeyond(from, note, !own)));
    const heads = from.notes.filter((n) => n.staff === note.staff);
    const tied = heads.filter((n) => tiedOn(n) || n === note);
    if (tied.length > 1) return divided(from) ? !from.stemDown : this.chordTieUp(tied, note);
    const slide = (this.spanners.glisses.get(from.staff) || []).find((q) => q.from.e === from && q.from.n !== note && q.to.n === toNote);
    if (slide) return slide.from.n.pos < note.pos;
    if (divided(from)) return role(to) ?? !from.stemDown;
    const turns = lands && hasStem(from) && hasStem(to) && to.stemDown;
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
   * A tie that only rings on reaches toward what follows it, or over the barline toward
   * the next bar. Another voice's rests do not follow it, nor, where two voices share the
   * staff, notes struck later than its own ends: they stop it only where they are in its way.
   * It ends well before a note of its own pitch, or it would seem to tie it.
   */
  ringEnd({ from: e, note: { staff, pos }, g }, { target, xa, ya, d }) {
    const i = this.bars.findIndex((q) => e.at < q.bar.start + q.bar.beats - EPS);
    const b = this.bars[i];
    const past = g && !g.after ? e.at : e.at + e.dur;
    const stop = (x, gap = 0.8 * SP, least = 2 * SP) => x - Math.max(5, Math.min(gap, x - xa - least));
    let end = Math.min(this.ringOver(target, i, stop), ...target.cells.filter((c) => c.opens && c.x0 > xa).map((c) => stop(c.x0)));
    const follows = (o) => o.at > past - EPS && (o.voice === e.voice || g || (!o.rest && (o.at < past + EPS || this.tieRole(e) === null)));
    for (const o of this.staves.flatMap((q) => q.staff.bars[b.bi].entries)) {
      if (o.hidden || !follows(o) || !(o.rest ? o.staff === staff : o.notes.some((n) => n.staff === staff))) continue; // eslint-disable-line no-continue
      const ink = (o.heads || []).flatMap((h) => [h.dx, h.accidental ? h.accidental.dx : 0]);
      const same = (o.heads || []).filter((h) => h.note.staff === staff && h.note.pos === pos).map((h) => stop(this.entryX(o) + h.dx, 1.5 * SP, TIE_MIN));
      end = Math.min(end, stop(this.entryX(o) + Math.min(0, ...ink)), ...same, ...o.graces.map((q) => q.absX).filter((x) => x > xa).map((x) => stop(x)));
    }
    // Also toward the strokes of a tremolo at its height.
    for (const k of target.sky.boxes) if (k.floatsFrom >= e.at - EPS && k.y0 < ya + SP && k.y1 > ya - SP) end = Math.min(end, stop(k.x0));
    const ahead = target.sky.boxes.filter((k) => !k.tie && k.x0 > xa + SP / 2 && k.x0 < b.x1).sort((p, q) => p.x0 - q.x0).map((box) => ({ box, to: stop(box.x0) }));
    // Past the signatures of the next bar only if enough of it shows after them.
    const signs = this.signsAfter(target, i);
    if (end < behindSigns(signs)) ahead.push(...signs.map((box) => ({ box, to: this.barlineOf(b) })));
    for (let met = true; met;) {
      const at = this.tieCurve({ d, xa, xz: end, ya, h: this.tieHeight(staff, ya, d, (end - xa) / SP) });
      const points = Array.from({ length: 33 }, (_, k) => at(k / 32));
      met = ahead.find((k) => k.to < end - 1 && points.some(([x, y]) => x > k.box.x0 - 2 && x < k.box.x1 + 2 && y > k.box.y0 - 4 && y < k.box.y1 + 4));
      if (met) end = met.to;
    }
    return end;
  }

  /** The first line of the barline that ends a bar. */
  barlineOf(b) { return b.x1 - Math.max(3, b.size.barlineW / this.k); }

  /** Where a tie or a slur ends that goes on in the next line. */
  get lineEnd() { return this.barlineOf(this.bars[this.bars.length - 1]); }

  /**
   * Where a tie ends that rings to the end of a bar: a little inside the next one, before
   * the first ink there. At the barline if the line ends there, at a repeat, and where
   * that leaves no room to show it; before a clef at the barline.
   */
  ringOver(target, i, stop) {
    const [b, next] = [this.bars[i], this.bars[i + 1]];
    const after = target.staff.bars[b.bi + 1];
    const barline = this.barlineOf(b);
    if (after && after.clefBefore) return barline - clefWidth(after.clefBefore) * 0.7 - 10;
    if (!next || b.bar.repeatEnd) return barline;
    const from = Math.max(b.x1, ...this.signsAfter(target, i).map((k) => k.x1));
    const end = stop(Math.min(next.colX[0], ...target.sky.boxes.filter((k) => !k.tie && k.x0 >= from).map((k) => k.x0)));
    return end < from + 0.4 * SP ? barline : end;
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
   * the line between its ends; what a high bow has over that stands upright, and so
   * does what a lopsided one has over an even one. `thick`: so much inside it.
   */
  bow([xa, ya], [xz, yz], up, h1, h2, thick = 0) {
    const slope = (yz - ya) / Math.max(1, xz - xa);
    const ux = 1 / Math.hypot(1, slope);
    const uy = slope * ux;
    const len = Math.hypot(xz - xa, yz - ya);
    const arm = Math.min(len * 0.3, 10 + len * 0.2, 130);
    const d = up ? -1 : 1;
    const lean = Math.min(h1, h2, 28, h1 === h2 ? 28 : evenBow(len)) - thick;
    const steep = Math.abs(slope) > 1.05; // only then may the curve reach out past an end
    const [x1, x2] = [-1, 1].map((k) => (arm + k * d * lean * slope) * ux).map((x) => (steep ? x : Math.max(0, Math.min((xz - xa) * 0.6, x))));
    const rise = (h) => d * (h - thick - lean + lean * ux);
    return [xa + x1, ya + arm * uy + rise(h1), xz - x2, yz - arm * uy + rise(h2)];
  }

  /** A slur with the two heights of its bow, tapered to its ends. */
  slurPath(from, to, up, h1, h2, dashed) {
    const side = (thick) => this.bow(from, to, up, h1, h2, thick).map(r1);
    const [a, z] = [from.map(r1).join(' '), to.map(r1).join(' ')];
    const [x1, y1, x2, y2] = side(0);
    const outer = `M${a}C${x1} ${y1} ${x2} ${y2} ${z}`;
    if (dashed) return `<path class="slur" d="${outer}" fill="none" stroke="currentColor" stroke-width="${this.pen.staff}" stroke-dasharray="9 7"/>`;
    const [i1, j1, i2, j2] = side(ARC_THICK);
    return `<path class="slur" d="${outer}C${i2} ${j2} ${i1} ${j1} ${a}Z" stroke="currentColor" stroke-width="${ARC_EDGE}" stroke-linejoin="round"/>`;
  }

  /**
   * The side of each note's marks, `marksUp`: at the head, a marcato above; an accent
   * over the stem where the staff would part them (marksAcross). Among
   * several voices they go over the stem where markPlace says so, all marks under
   * one beam together, and where two notes of a voice must, or one amid the others,
   * all its marks in the bar, or where the mark would be lost among another voice's
   * notes (markLost).
   * A note without a stem keeps its voice's side, unless a rest stands close there.
   * Two notes of one beat never share a side. `marksNear`: see nearMarks.
   */
  sideMarks(s) {
    for (const b of this.bars) {
      const all = s.staff.bars[b.bi].entries.filter((e) => !e.hidden && e.x !== undefined);
      const shared = [];
      const moved = [];
      const lost = [];
      for (const e of all) {
        if (e.rest) continue; // eslint-disable-line no-continue
        // A beam between two staves leaves only the notehead side free.
        const cross = Boolean(e.beam && e.beam.cross);
        const marcato = e.articulations.includes('marcato') && !dotApart(e);
        e.marksUp = Boolean(e.stemDown) || (marcato && !cross);
        e.marksBetween = false;
        e.marksNear = false;
        if (cross || !stackOf(e).length) continue; // eslint-disable-line no-continue
        if (!e.forced || (e.alone && e.rank < 2)) { // one voice
          if (!marcato && this.marksAcross(s, e)) e.marksUp = !e.stemDown;
          continue; // eslint-disable-line no-continue
        }
        const bare = !e.value.stem && !e.alone;
        if (bare) e.marksUp = e.forced === 'up';
        const place = this.markPlace(e, all, this.staffEdges(s, e.x));
        const follows = Boolean(e.value.stem) && !marcato;
        shared.push({ e, follows });
        if (bare) e.marksUp = e.marksUp !== place.shut;
        else if (follows && (place.near || place.off)) moved.push(e);
        else if (place.near || (place.blocked && !marcato)) e.marksUp = !e.marksUp;
        else {
          e.marksBetween = place.between;
          if (follows && this.markLost(s, e, all)) lost.push(e);
        }
      }
      // Such a mark goes too, unless others under its beam stay at their heads.
      moved.push(...lost.filter((e) => !e.beam || shared.every(({ e: o }) => o.beam !== e.beam || lost.includes(o) || moved.includes(o))));
      const together = (o, e) => o === e || Boolean(o.beam && o.beam === e.beam);
      const row = (o, e) => o.voice === e.voice && o.stemDown === e.stemDown;
      const amid = (o) => {
        const rest = shared.filter(({ e, follows }) => follows && row(o, e) && !together(o, e));
        return rest.some(({ e }) => e.at < o.at) && rest.some(({ e }) => e.at > o.at);
      };
      const must = (e) => moved.some((o) => together(o, e) || (row(o, e) && amid(o)))
        || moved.filter((o) => row(o, e)).length > 1;
      for (const { e, follows } of shared) if (follows && must(e)) e.marksUp = !e.stemDown;
      shared.forEach(({ e }, i) => shared.slice(i + 1).forEach(({ e: o }) => {
        if (o.voice === e.voice || Math.abs(o.at - e.at) > LATE || o.marksUp !== e.marksUp) return;
        e.marksUp = e.stemDown === o.stemDown ? e.notes[0].pos > o.notes[0].pos : o.stemDown;
        o.marksUp = !e.marksUp;
      }));
      this.nearMarks(s, all, b.bi);
    }
  }

  /**
   * Whether the whole staff would lie between a note and its stack with an accent,
   * wholly outside the staff at the head's side: the note stands on the far line or
   * beyond it, and its single stem points away from the staff. With a slur at the
   * head they stay over that.
   */
  marksAcross(s, e) {
    if (e.beam || !e.value.stem || !isStrong(stackOf(e)) || this.slursAt(e, Boolean(e.stemDown)).length) return false;
    const [top, bottom] = this.staffEdges(s, e.x);
    return (e.stemDown ? yOf(e.notes[e.notes.length - 1].pos) - top : bottom - yOf(e.notes[0].pos)) >= MARK_ACROSS;
  }

  /**
   * Under a beam between two staves accents stand at the heads (`marksNear`), not
   * outside the staff, where that would leave most of the staff between them and
   * their notes: if at least half of those in the bar, on one staff and side, belong
   * to notes in its far space or beyond, or one to a note wholly beyond the staff.
   * Else they stay outside, in one row; also if one of them stands with a tenuto over
   * the start of a slur, for at the head there is no room for all three. An accent
   * with a tenuto that goes on with such a figure from the bar before, or leads to
   * one in the next, stays outside like it.
   */
  nearMarks(s, all, bi) {
    const rows = new Map();
    for (const e of all) {
      const mark = this.crossAccent(e);
      if (mark && mark.inner > SP) rows.set(mark.row, [...(rows.get(mark.row) || []), mark]);
    }
    for (const [row, marks] of rows) {
      const far = marks.filter(({ inner }) => inner >= MARK_FAR.space).length;
      if (marks.some(({ stays }) => stays) || !(far * 2 >= marks.length || marks.some(({ inner }) => inner >= MARK_FAR.out))) continue; // eslint-disable-line no-continue
      const beside = () => [bi - 1, bi + 1].flatMap((i) => (s.staff.bars[i] ? s.staff.bars[i].entries : [])).map((e) => this.crossAccent(e));
      if (marks.some(({ stack }) => stack) && beside().some((o) => o && o.row === row && o.stays && o.inner >= MARK_FAR.space)) continue; // eslint-disable-line no-continue
      marks.forEach(({ e }) => { e.marksNear = true; });
    }
  }

  /**
   * An accent at the head's side of a note under a beam between two staves: the
   * `row` it belongs to, one for each staff and side, how far its head lies `inner`
   * from the staff's edge there, whether it is a `stack` with a tenuto, and whether
   * that `stays` outside, over the start of a slur.
   */
  crossAccent(e) {
    const list = stackOf(e);
    if (e.rest || e.hidden || !(e.beam && e.beam.cross) || e.harmonic || !list.includes('accent')) return undefined;
    const up = Boolean(e.stemDown);
    const { pos, staff } = e.notes[up ? e.notes.length - 1 : 0];
    const [top, bottom] = e.x === undefined ? [0, 80] : this.staffEdges(this.staves[staff.index], e.x);
    const stack = list.length > 1;
    return { e, row: `${staff.index} ${up}`, inner: up ? yOf(pos) - top : bottom - yOf(pos), stack, stays: stack && this.score.slurs.some((q) => q.up === up && q.from.e === e && !q.from.g) };
  }

  /**
   * What the other voices leave of the place for a note's marks on the side
   * `marksUp`. `near`: a head or a rest of theirs on this beat is close, and not
   * closer on the other side, or it has marks too. `blocked`: it stands where a
   * stack with an accent would, outside the staff; `between`: that stack finds
   * room before a rest, and would not stand beyond a slur of the note. `off`: the
   * note stands a ledger line or more beyond the other edge of the staff, or a slur
   * that starts under it is in the way of an accent. `shut`: a rest of theirs leaves
   * no room for any mark there.
   */
  markPlace(e, all, [top, bottom]) {
    const others = all.filter((o) => o.voice !== e.voice && Math.abs(o.at - e.at) < LATE && !o.fullMeasure);
    const edge = (up) => (up ? e.notes[e.notes.length - 1] : e.notes[0]);
    // `gap`: from the head's middle to theirs or to the edge of a rest. `air`: how far out a stack may reach.
    const room = (up) => {
      const own = edge(up);
      const from = (y) => (up ? -1 : 1) * (y - yOf(own.pos));
      let [gap, air, rest, marked] = [Infinity, Infinity, Infinity, false];
      for (const o of others) {
        const ys = (o.rest ? [o.top, o.bottom] : o.notes.filter((n) => n.staff === own.staff).map((n) => yOf(n.pos))).filter((y) => from(y) > -1);
        gap = Math.min(gap, ...ys.map(from));
        // Before a head the staff's edge and its ledger lines leave none.
        air = Math.min(air, ...ys.map((y) => (o.rest ? from(y) : 0)));
        if (o.rest) rest = Math.min(rest, ...ys.map(from));
        marked = marked || (ys.length > 0 && stackOf(o).length > 0);
      }
      return { gap, air, rest, marked };
    };
    const [here, there] = [room(e.marksUp), room(!e.marksUp)];
    const y = yOf(edge(e.marksUp).pos);
    const strong = isStrong(stackOf(e));
    const free = there.gap >= here.gap;
    const inner = e.marksUp ? y - top : bottom - y;
    // Two spaces inside the staff the stack stands beyond a slur of its note, and would come out behind the rest.
    const beyond = here.air < Infinity && inner - SP / 2 >= 2 * SP && this.slursAt(e, e.marksUp).length > 0;
    const fits = !beyond && here.air - Math.max(SP / 2, inner) >= stackRoom(stackOf(e));
    return {
      near: free && (here.gap <= MARK_ROOM || here.marked),
      blocked: free && strong && !fits,
      between: strong && fits && here.air < Infinity,
      shut: free && here.rest < (strong ? SP / 2 + stackRoom(stackOf(e)) : MARK_SPACE),
      off: e.marksUp ? y >= bottom + SP : (y <= top - SP || (strong && this.slursAt(e, false).some((q) => q.from.e === e))),
    };
  }

  /**
   * Whether a stack with an accent would end up on the side `marksUp` far from its
   * note and past one that another voice holds there: beyond the whole staff, or
   * beyond that voice's stem, beam or tie; or nearly as far and in one row with
   * the marks of a chord that lies wholly outside the staff.
   */
  markLost(s, e, all) {
    if (!isStrong(stackOf(e))) return false;
    const up = e.marksUp;
    const dir = up ? -1 : 1;
    const head = yOf((up ? e.notes[e.notes.length - 1] : e.notes[0]).pos);
    const held = all.filter((o) => o.voice !== e.voice && !o.rest && o.at < e.at - LATE && o.at + o.dur > e.at + LATE && o.heads && o.heads.some((h) => dir * (h.y - head) > 1));
    if (!held.length) return false;
    const mx = e.x + e.axis;
    const [top, bottom] = this.staffEdges(s, mx);
    const edge = up ? top : bottom;
    const ink = [mx - SP / 2, mx + SP / 2, up, e];
    const from = (up ? Math.min : Math.max)(edge, s.sky.reach(...ink));
    const away = dir * (s.sky.pastTies(...ink, from, stackRoom(stackOf(e))) - head);
    return away >= MARK_LOST || (away >= MARK_LOST - SP && held.some((o) => stackOf(o).length > 0 && o.heads.every((h) => dir * (h.y - edge) > 1)));
  }

  /**
   * All marks of a note in one stack: dot or line nearest, then the accent.
   * Dots and lines alone may sit in a space of the staff; a stack with an
   * accent or a harmonic's diamond stands wholly outside it. The diamond goes
   * over dots and lines, under an accent. It steps over a tie only as far as that
   * would cross it. An accent that is `marksNear` stands at the head all the same.
   * A dot that is no part of its marcato (dotApart) sits as if it were alone.
   * A slur that ends on the note stays there, under a stack with an accent. With
   * two spaces free in the staff the stack is drawn after it (`afterSlurs`); with
   * less it keeps its place, and drawSlurs moves the slur's end clear of `e.stack`.
   * The small slur of a grace note makes way too, if enough is left of it: else
   * the stack is drawn after it.
   */
  drawArticulations(s, afterSlurs) {
    const order = ['staccato', 'staccatissimo', 'tenuto', 'harmonic', 'accent', 'marcato'];
    for (const e of this.staffEntries(s)) {
      const list = stackOf(e);
      const { harmonic } = e;
      if (!afterSlurs) { e.stack = null; e.accented = null; e.diamond = null; }
      if (harmonic) list.push('harmonic');
      if (!list.length || e.rest) continue; // eslint-disable-line no-continue
      list.sort((a, b) => order.indexOf(a) - order.indexOf(b));
      const marcato = list.includes('marcato');
      const above = harmonic && !(e.beam && e.beam.cross) ? harmonic.above : e.marksUp;
      const bare = harmonic && isBare(e);
      const stemSide = !bare && e.stemDown !== above && e.value.stem && e.stemTip !== undefined && !(e.beam && e.beam.cross);
      const dotted = marcato && !harmonic && list.includes('staccato') && !dotApart(e);
      const sizeOf = (a) => e.scale * ((dotted && NESTED[a]) || 1); // marks are as small as their note
      const dotAtHead = dotApart(e) && !harmonic && !stemSide;
      const strong = list.some((a) => a === 'harmonic' || a === 'accent' || a === 'marcato' || a === 'staccatissimo') && !(dotted && above && !stemSide);
      // A chord on two staves carries its marks on the staff at that end.
      const t = e.crossStaff ? this.staves[e.notes[above ? e.notes.length - 1 : 0].staff.index] : s;
      const mx = harmonic ? harmonic.cx : e.x + e.axis;
      const [top, bottom] = this.staffEdges(t, mx);
      const room = stemSide || (!dotAtHead && !e.marksNear && (above ? e.top - top : bottom - e.bottom) >= 2 * SP);
      if (strong || dotted) e.accented = above ? 'above' : 'below';
      const slurs = (strong || (dotted && !stemSide)) && !harmonic ? this.slursAt(e, above) : [];
      const small = slurs.length > 0 && slurs.every((q) => this.graceSlur(q));
      const late = strong && slurs.length > 0 && (room || small);
      const tries = late && small && !stemSide;
      if (afterSlurs ? !late : late && !tries) continue; // eslint-disable-line no-continue
      if (afterSlurs && tries && this.madeWay(t, e, slurs)) { this.showStack(t, e, e.stack.marks); continue; } // eslint-disable-line no-continue
      const near = e.heads.filter((h) => h.note.staff === t.staff).map((h) => h.y);
      const split = near.length && near.length < e.heads.length;
      const dir = above ? -1 : 1;
      let y = above ? e.top : e.bottom;
      if (split) y = above ? Math.min(...near) - 10 : Math.max(...near) + 10;
      const tip = split ? e.outerTip : e.stemTip;
      if (stemSide) y = above ? Math.min(tip, y) : Math.max(tip, y);
      // The middle of the head lies beside the stem: over a rising beam that may be nearer.
      if (stemSide && !split && e.beam && e.beam.edge) y = dir * Math.max(dir * y, dir * e.beam.edge(mx));
      const stepOut = () => {
        // Clear of the staff and of what stands right over the note, not of what is beside it, even if a sign's tip just touches that.
        // A diamond is pointed: what is beside its point is not under it.
        const half = (a) => (a === 'harmonic' ? width(HARMONIC) / 4 : (width(`${a}Above`) / 2) * sizeOf(a) - 1);
        const widest = Math.max(...list.map(half));
        const [from, ink] = [above ? Math.min(y, top) : Math.max(y, bottom), [mx - widest, mx + widest, above, e]];
        if (e.marksNear) {
          // Past the ledger lines, but for the one the note itself stands on or over.
          const ledger = (above ? bottom : top) - dir * (SP + MARK_GAP - BETWEEN);
          y = t.sky.slot(...ink, dir * Math.max(dir * y, dir * ledger), stackRoom(list) + (list.length > 1 ? SP / 2 : 0));
        } else if (e.marksBetween || bare) y = t.sky.slot(...ink, from, stackRoom(list));
        else if (harmonic || marcato) y = dir * Math.max(dir * from, dir * t.sky.reach(...ink));
        else {
          // Each mark clears what stands over its own width: a dot comes nearer than an accent to a slur that rises beside it.
          let depth = 0;
          y = dir * Math.max(dir * from, ...list.map((a) => {
            const reach = dir * t.sky.reach(mx - half(a), mx + half(a), above, e) - depth;
            depth += (box(`${a}Above`).y1 - box(`${a}Above`).y0) * sizeOf(a) + BETWEEN;
            return reach;
          }));
        }
      };
      if (strong && !dotAtHead) stepOut();
      const tied = above ? e.tieAbove : e.tieBelow;
      const lone = (i) => !i && (dotAtHead || (e.marksNear && list.length > 1)); // a dot or tenuto as if it were alone
      let gap = (strong && !lone(0)) || dotted ? MARK_GAP : SP / 4;
      const marks = list.map((a, i) => {
        if (a === 'harmonic') {
          const b = box(HARMONIC);
          const w = (b.x1 - b.x0) / 2;
          const mid = y + dir * (MARK_GAP + b.y1);
          const foot = y;
          y = mid + dir * b.y1;
          gap = MARK_GAP;
          // A little narrower than it is: ties start right beside it.
          return { name: a, foot, glyph: HARMONIC, size: 1, x: mx - w, y: mid, ink: [mx - w + 4, mx + w - 4, mid + b.y0, mid + b.y1] };
        }
        const glyph = `${a}${above ? 'Above' : 'Below'}`;
        const b = box(glyph);
        const size = sizeOf(a);
        const h = (b.y1 - b.y0) * size;
        if (dotAtHead && i === 1) {
          y -= dir * (MARK_GAP - BETWEEN);
          stepOut();
          gap = MARK_GAP;
        }
        let at = y + dir * gap;
        let cx = mx;
        if (dotted && a === 'staccato') cx += dir * NESTED.off * e.scale; // it sits in the marcato's open end
        else if (dotted && a === 'marcato') at = y - dir * (box('staccatoAbove').y1 - box('staccatoAbove').y0) * sizeOf('staccato');
        // Small marks between the note and the far side of the staff sit in a space, never on
        // a line of the staff or a ledger line: from C4 up in the space over the lowest line,
        // from any note below that at the nearest in the space under it.
        else if (!strong || lone(i)) {
          const inside = at > top - 4 && at < bottom + 4;
          if (inside || (above ? at >= bottom + 4 : at <= top - 4)) {
            let c = at + dir * (h / 2);
            c = dir < 0 ? Math.floor((c - 10) / SP) * SP + 10 : Math.ceil((c - 10) / SP) * SP + 10;
            c = dir * Math.max(dir * c, dir * ((above ? bottom : top) - (dir * SP) / 2)); // between two ledger lines it would pass for a third
            at = dir * Math.max(dir * (c - dir * (h / 2)), tied && !inside ? dir * at + 6 : -Infinity); // over the end of a tie
          } else if (!i) {
            const gaps = LONE_GAP[a];
            const atEdge = Math.abs(y - (above ? top : bottom)) < 1;
            at = y + dir * (stemSide ? (e.beam ? gaps.beam : gaps.stem) : tied && a === 'tenuto' ? gaps.head + LONE_TIED : atEdge ? gaps.edge : gaps.head);
          }
        }
        y = at + dir * h;
        if (strong) gap = BETWEEN;
        const half = ((b.x1 - b.x0) / 2) * size;
        return { name: a, glyph, size, x: cx - (b.x0 + b.x1) / 2, y: (at + y - b.y0 - b.y1) / 2, ink: [mx - half, mx + half, Math.min(at, y), Math.max(at, y)] };
      });
      const ties = strong || !(y > top - 4 && y < bottom + 4) ? t.ties.filter((k) => k.x0 < mx + SP && k.x1 > mx - SP) : [];
      const out = ties.length ? dir * this.wayOut(ties.flatMap((k) => k.points()), { above, marks }) : 0;
      for (const m of marks) {
        m.y += out;
        m.ink[2] += out;
        m.ink[3] += out;
      }
      if (tries && !afterSlurs) {
        e.stack = { above, edge: above ? e.top : e.bottom, marks, cleared: new Set(), seen: t.sky.boxes.length };
        continue; // eslint-disable-line no-continue
      }
      this.showStack(t, e, marks);
      if (afterSlurs) continue; // eslint-disable-line no-continue
      const last = marks[marks.length - 1];
      if (last.name === 'harmonic') e.diamond = { above, x: mx, w: mx - last.x, foot: last.foot, edge: y + out };
      if (slurs.length) e.stack = { above, edge: above ? e.top : e.bottom, marks };
      if (above) e.top = Math.min(e.top, y + out); else e.bottom = Math.max(e.bottom, y + out);
    }
  }

  showStack(t, e, marks) {
    for (const m of marks) {
      const b = box(m.glyph);
      const look = m.size !== 1 ? resizedAt(m.x + (b.x0 + b.x1) / 2, m.y + (b.y0 + b.y1) / 2, m.size) : '';
      t.late.push(this.glyph(m.glyph, m.x, m.y, 1, ` class="${m.name === 'harmonic' ? 'harmonic' : 'articulation'}"${look}`));
      t.sky.add(...m.ink, { markOf: e });
    }
  }

  /** Did these slurs all make way for the note's stack, and has nothing else come where it stands? */
  madeWay(t, { stack }, slurs) {
    const meets = (b) => stack.marks.some(({ ink: [x0, x1, y0, y1] }) => b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0);
    return slurs.every((q) => stack.cleared.has(q)) && !t.sky.boxes.slice(stack.seen).some((b) => !slurs.includes(b.slur) && meets(b));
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
      const scale = graceScale(g);
      const cx = g.absX + (HEAD_W * scale) / 2;
      const outside = strong || (g.value.stem && above !== g.stemDown);
      let y = above ? g.top : g.bottom;
      const [top, bottom] = this.staffEdges(s, cx);
      if (outside) y = above ? Math.min(y, top, s.sky.reach(cx - 9, cx + 9, true, e)) : Math.max(y, bottom, s.sky.reach(cx - 9, cx + 9, false, e));
      let gap = outside ? 0.4 * SP : 3;
      for (const a of marks) {
        const name = `${a}${above ? 'Above' : 'Below'}`;
        const m = box(name);
        const h = (m.y1 - m.y0) * scale;
        const w = (m.x1 - m.x0) * scale;
        let at = y + dir * gap;
        // Beside the head: the middle of the nearest free space, never on a staff or ledger line.
        const mid = y + dir * (h / 2 + 1.5);
        if (!outside && (above ? mid > top : mid < bottom)) at = (above ? Math.floor : Math.ceil)((mid - 10) / SP) * SP + 10 - dir * (h / 2);
        s.late.push(this.glyph(name, cx - w / 2 - m.x0 * scale, at - (above ? m.y1 : m.y0) * scale, scale, ' class="articulation"'));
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

  /** Where a slur meets a note, on the given side, `atStem` or at its head; `under` a harmonic's diamond or over it. */
  slurAnchor(end, up, isStart, under) {
    const { e, g } = end;
    // Into a grace: before its stem, under the flag.
    if (g && !isStart && graceFlag(g, up)) return { x: g.stemX - GRACE_FLAG.left, y: g.tip + (up ? 1 : -1) * GRACE_FLAG.down, atStem: true };
    if (g && g.tip !== undefined && up !== Boolean(g.stemDown)) return { x: g.stemX + (isStart ? 5 : -2), y: g.tip + (up ? -7 : 7), atStem: true };
    if (g) return { x: g.absX + (HEAD_W * graceScale(g)) / 2, y: this.offLine(up ? g.top - 9 : g.bottom + 9, up) };
    if (e.rest || !e.heads) return { x: e.x + 10, y: up ? (e.top || 0) - 6 : (e.bottom || 80) + 6 };
    const stemTip = e.split ? e.outerTip : e.stemTip;
    const stemThere = e.value.stem && stemTip !== undefined && (up ? !e.stemDown : e.stemDown);
    const d = up ? -1 : 1;
    // A harmonic's diamond is the outermost head on its side.
    const diamond = e.diamond && e.diamond.above === up ? e.diamond : null;
    if (diamond && under && !stemThere) return { x: diamond.x + (isStart ? 8 : -8), y: this.offLine(diamond.foot + d * 8, up), under: diamond };
    // With the beam over it there is no way up from its middle: the slur goes round the beam's end from beside it.
    const aside = diamond && isBare(e) && stemThere && d * diamond.edge < d * stemTip ? (isStart ? -1 : 1) * (diamond.w + 8) : 0;
    const outside = diamond && { x: diamond.x + aside, y: this.offLine(diamond.edge + d * SLUR_GAP, up), diamond };
    if (outside && !under) return outside;
    if (stemThere) {
      const beam = e.beam ? e.beam.entries.filter((o) => o.stemTip !== undefined && !o.hidden) : [];
      const over = beam.length > 1 && e !== beam[isStart ? beam.length - 1 : 0];
      // Over a beam; else beside the stem and its flag, on the side the slur goes.
      if (over && outside) return outside;
      if (e.beam && e.beam.cross) return { x: e.stemX + (isStart ? 2 : -2), y: stemTip + d * 7, atStem: true };
      const head = diamond ? d * Math.max(...e.heads.map((h) => d * h.y + h.r)) : e.split ? this.noteEdge(e, up) : up ? e.top : e.bottom;
      const marked = d * head > d * stemTip;
      const overTip = { x: marked ? e.x + e.axis : e.stemX + (isStart ? 2 : -2), y: d * Math.max(d * stemTip + SLUR_GAP, d * head + OVER_MARK), atStem: true };
      const y = d * Math.max(d * head + SLUR_GAP, d * stemTip - 18);
      const flagged = isStart && !e.beam && e.value.flags;
      if (over || (flagged && d * y > d * stemTip)) return overTip;
      const strokes = e.tremoloInk ? e.tremoloInk[1] - e.stemX + 4 : 0;
      return { x: e.stemX + (isStart ? Math.max(12, strokes, flagged ? PAST_FLAG * e.scale : 0) : -Math.max(up ? 9 : 13, strokes)), y, atStem: true, beside: true, under: diamond, ...(flagged && { overTip, tip: stemTip }) };
    }
    return { x: e.x + e.axis, y: this.offLine(this.noteEdge(e, up) + d * SLUR_GAP, up), stack: this.stackAt(e, up) };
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
   * under these marks, and ends under them if it climbs to that note or is but its
   * short half at the start of a line (`stub` tells how high that opens), and below
   * the staff under two marks on a higher note: the end
   * moves toward the slur's middle until the marks are clear. The start may pass over
   * the accidental of the last note on its way. Where that leaves no
   * clean way, at an end it comes down to, and over a run with such marks on every
   * note it goes outside them. How long and how steep it is there is judged by the
   * usual slur of its figure (`spare`, see ScoreRenderer.likeSlurs). The small slur of a
   * grace note either clears them so or leaves it to them to go outside. Null: no such marks, or left to them.
   */
  underStacks(q, { s, from: start, to: stop, A, Z, off, plain, bend, ease, climbs, stub, wait }) {
    const { up } = q;
    const d = up ? -1 : 1;
    const ends = [q.from, q.to];
    const all = [A, Z].map((end) => (end && end.stack) || null);
    if (!all[0] && !all[1]) return null;
    const cleared = all[1] && all[1].cleared;
    const spare = this.spare.get(q) || 0;
    if (cleared && (!climbs || wait)) return null;
    const reach = ({ e, g }) => Math.max(...(g ? g.notes : e.notes).map((n) => -d * n.pos));
    // Below the staff it also ends under an accent with a tenuto or a dot, on a higher note: outside both it would be far from that.
    const nests = !up && all[1] && all[1].marks.length > 1 && reach(q.to) < reach(q.from);
    const rises = climbs || stub || nests || reach(q.to) > reach(q.from);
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
    // An end nearer to the note before than to its own would seem to belong to that.
    const mids = near.filter((e) => this.outerStaff(e, up).staff === s.staff).map((e) => e.x + e.axis);
    const ties = ends.map(({ e }, i) => (e[up ? 'tieAbove' : 'tieBelow'] ? s.ties.filter((k) => k.up === up && Math.abs((i ? k.x1 : k.x0) - e.x - e.axis) < SP) : []));
    // Beside a flag there may be no room for a slur that ends under the marks: then it starts over the stem.
    const over0 = A && A.overTip && start[0] !== A.overTip.x ? ease([A.overTip.x, A.overTip.y + off(ends[0])], stop) : null;
    const signs = all[0] && q.to.e.heads ? this.accidentalInk(q.to.e) : [];
    const ways = [[all[0], rises ? all[1] : null], [all[0], null]].flatMap((stacks) => [[stacks, start, stop], ...(over0 && stacks[1] ? [[stacks, ...over0]] : [])])
      .flatMap((way) => (signs.length ? [way, [...way, signs]] : [way]));
    const around = () => bend(outside(start, 0), outside(stop, 1), []).shape;
    // Below the staff a short slur does not dip round an accidental to start under two marks, if it is a plain arc outside them.
    const bends = ([one, other, , ...h], by) => mean(h) > by * mean(plain(one, other));
    const aside = !up && signs.length && all[0].marks.length > 1 && !cleared && stop[0] - start[0] + spare < SHORT_SLUR ? around() : null;
    const plainer = aside && !bends(aside, 1.05) && Math.abs(aside[1][1] - aside[0][1]) < ASIDE_SLOPE * (aside[1][0] - aside[0][0] + spare);
    for (const [stacks, from, to, ahead = []] of run ? [] : ways) {
      const shift = [0, 0];
      const tip = (i) => {
        const [x, y] = i ? to : from;
        if (!i && stub && stacks[1]) return [x, stub(tip(1)[1])];
        if (!stacks[i]) return stacks[1 - i] && ![A, Z][i] ? [x, y] : outside([x, y], i);
        if (!shift[i]) return [x, y];
        const by = x + (i ? -shift[i] : shift[i]);
        // Beside the middle of the head it may stand a little closer to it, but over a tie of the note it goes along with that.
        const tie = ties[i].flatMap((k) => k.points()).filter((p) => Math.abs(p[0] - by) < SP / 4).map((p) => d * p[1] + NEST_NEAR);
        const least = SLUR_GAP - (ties[i].length ? 0 : 5 * Math.min(1, shift[i] / 10));
        const dots = i ? [] : this.dotInk(ends[i].e).filter(([x0]) => by > x0 - 5).map((b) => Math.max(d * b[2], d * b[3]) + 5);
        const past = i ? [] : ahead.filter(([x0, x1]) => by > x0 - 9 && by < x1 + 5).map((b) => Math.max(d * b[2], d * b[3]) + 5);
        const near = this.offLine(d * Math.max(d * stacks[i].edge + least, ...tie, ...dots, ...past), up) + off(ends[i]);
        return [by, tie.length || past.length ? near : d * Math.min(d * y, d * near)];
      };
      for (let k = 0; k < 24 && (stacks[0] || stacks[1]); k += 1) {
        const [one, other] = ease(tip(0), tip(1));
        const left = other[0] - one[0];
        const most = to[0] - from[0];
        if (k && (left < Math.min(LIKE_LEFT, most) || left + spare < Math.min(cleared || stub ? GRACE_LEFT : STACK_LEFT, most))) break;
        if (shift[1] && mids.some((mid) => Math.abs(mid - other[0]) < Math.abs(to[0] - other[0]) - 1)) break;
        // Down to a note far outside the first one it would run steeply along the accent.
        if (stacks[0] && d * (other[1] - one[1]) > STACK_SLOPE * (left + spare)) break;
        const { shape, ink } = bend(one, other, stacks.filter(Boolean));
        const own = stacks.map((stack, i) => Boolean(stack && shift[i]) && this.meetsOwn(shape, ends[i].e, !i, off(ends[i])));
        const points = this.slurPoints(...shape, 1);
        const hit = stacks.map((stack, i) => Boolean(stack) && ((!i && own[0]) || this.meets(points, stack, off(ends[i]))));
        if (!hit.includes(true)) {
          if (!this.slurClean(shape, ink, one, other, Math.max(mean(plain(from, to)), mean(plain(shape[0], shape[1], ink && ink.ties)))) || meetsHead(shape) || own[1]) break;
          if (cleared) cleared.add(q);
          return plainer && shift[0] && bends(shape, 1.1) ? aside : shape;
        }
        hit.forEach((h, i) => { if (h) shift[i] += 2; });
      }
    }
    return cleared ? null : around();
  }

  /** Did a slur find its way with a modest bow, round all voices, its ends by their notes? `plain`: how high it is with nothing in the way. */
  slurClean([a, z, up, h1, h2], ink, from, to, plain) {
    const d = up ? -1 : 1;
    if (!ink || mean([h1, h2]) > plain * MODEST + 6) return false;
    if (d * (a[1] - from[1]) > 12 || d * (z[1] - to[1]) > 12) return false;
    return !this.slurPoints(a, z, up, h1, h2).some(([x, y]) => {
      const edge = up ? ink.topIn(x - 3, x + 3) : ink.bottomIn(x - 3, x + 3);
      return Number.isFinite(edge) && d * (edge - y) > -2;
    });
  }

  /** The dots of a note, on its own staff. */
  dotInk(e) {
    return e.dots ? e.dotsAt.filter((d) => d.staff === e.notes[0].staff).map(({ y }) => [e.x + e.dotX, e.x + e.dotX + dotsWidth(e), y - 4, y + 4]) : [];
  }

  /** The accidentals of a note, by their real shape. */
  accidentalInk(e) {
    return e.heads.filter((h) => h.accidental).flatMap((h) => signInk(h.accidental.glyph, e.x + h.accidental.dx, h.y, e.scale));
  }

  /** Does a slur whose end has moved meet the dots of its first note, or the accidentals of its last? */
  meetsOwn(shape, e, isStart, off) {
    const ink = isStart ? this.dotInk(e) : this.accidentalInk(e);
    return this.slurPoints(...shape).some(([x, y]) => ink.some(([x0, x1, y0, y1]) => x > x0 - 5 && x < x1 + 5 && y - off > y0 - 5 && y - off < y1 + 5));
  }

  /** Does a curve meet these marks, moved out by `out`? Under an accent's closed end there is room, and beside a diamond's points. */
  meets(points, { above, marks }, off = 0, out = 0) {
    const d = above ? -1 : 1;
    return marks.some(({ name, ink: [x0, x1, y0, y1] }) => points.some(([x, y]) => {
      if (x < x0 - STACK_CLEAR || x > x1 + STACK_CLEAR) return false;
      const slant = name === 'accent' ? Math.max(0, Math.min(1, (x - x0) / (x1 - x0))) * 0.4 * (y1 - y0) : 0;
      const point = name === 'harmonic' ? Math.min(1, Math.abs(2 * x - x0 - x1) / (x1 - x0)) * 0.5 * (y1 - y0) : 0;
      const [near, far] = above ? [y1 - slant - point, y0 + point] : [y0 + slant + point, y1 - point];
      return d * (y - off - near) > out - STACK_CLEAR && d * (y - off - far) < out + STACK_CLEAR;
    }));
  }

  /** How far these marks move out to clear the ties there. Far only over the tie of another voice. */
  wayOut(points, stack) {
    for (let out = 0; out < 5 * SP; out += 1) if (!this.meets(points, stack, 0, out)) return out;
    return 0;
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
    const mid = e.x + e.axis;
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
    if (!only) for (const g of this.crossBeams.flatMap((c) => c.numbers)) if (g.box && this.ownInk(q, { voice: g.voice, at: g.from })) ink.add(g.box.x0, g.box.x1, g.box.y0, g.box.y1);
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
   * all else on the staff that does not lie wholly beyond the slur, a large time
   * signature only if `others` is 'all'. Never the staff lines.
   * `ties` in it are those under it: it lies closer to them.
   */
  slurInk(q, s, up, [xa, ya], [xz, yz], others, stacks) {
    const ink = this.crossInk(q, s, 2);
    const signs = []; // already there, by their real shape
    const graces = [];
    const own = (e) => stacks.find((k) => k === e.stack || k === e.diamond);
    // Between two marks of a note, a tenuto under an accent say, and its tie there is no way for a slur.
    const filled = ({ from, to }) => [[from, q.from.e], [to, q.to.e]].some(([e, end]) => e === end && own(e)?.marks?.length > 1);
    // Near an end it shares with a slur inside it the two may touch.
    const same = (end, o) => end.e === o.e && end.g === o.g;
    const meeting = ({ slur, x0, x1 }) => slur && ((same(slur.from, q.from) && x0 < xa + 3 * SP) || (same(slur.to, q.to) && x1 > xz - 3 * SP));
    // One that ends where this one starts, or starts where it ends, lies beside it.
    const next = ({ slur }) => slur && (same(slur.to, q.from) || same(slur.from, q.to));
    // From a head under a beam it has to go round that, on whichever side of its line it lies.
    const round = [q.from.e, q.to.e].filter((e) => e.diamond && isBare(e)).map((e) => e.beam);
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
        const air = up !== Boolean(g.stemDown) && (g.beam || !this.graceSlur(q)) ? 3 : 0; // over their beam or stem the inner edge of a slur too keeps its distance, and beside its corner
        if (g.tip !== undefined) ink.add(g.stemX - air, g.stemX + air, Math.min(g.top, g.tip - air), Math.max(g.bottom, g.tip + air));
        for (const h of g.heads) if (h.accidental) signInk(h.accidental.glyph, g.absX + h.accidental.dx, h.y, GRACE).forEach((b) => ink.add(...b));
      }
    }
    for (const b of s.sky.boxes) {
      if (b.x1 < xa || b.x0 > xz || signs.includes(b.x0) || (b.markOf && own(b.markOf)) || next(b) || this.besideEnd(q, b) || (b.largeTime && others !== 'all')) continue; // eslint-disable-line no-continue
      if (graces.some((g) => b.x0 === g.absX || Math.abs(b.x0 - g.stemX) < 2)) continue; // eslint-disable-line no-continue
      if (b.atBeam && this.graceSlur(q)) continue; // it lies at the heads, inside the beam
      const chord = ya + (yz - ya) * (((b.x0 + b.x1) / 2 - xa) / Math.max(1, xz - xa));
      if (!this.ownInk(q, b.markOf || b) && !(b.beamOf && round.includes(b.beamOf)) && !(others && (up ? b.y1 > chord : b.y0 < chord))) continue; // eslint-disable-line no-continue
      const give = meeting(b) ? (up ? SP / 2 : -SP / 2) : 0;
      if (!b.tie || filled(b.tie)) { ink.add(b.x0, b.x1, b.y0 + give, b.y1 + give); continue; } // eslint-disable-line no-continue
      ink.ties = ink.ties || this.slurSky(q, 2);
      const n = Math.ceil((b.x1 - b.x0) / 4);
      const [x, y] = [(i) => b.x0 + (b.x1 - b.x0) * (i / n), (i) => b.rim[0] + (b.rim[1] - b.rim[0]) * (i / n)];
      for (let i = 0; i < n; i += 1) for (const sky of [ink, ink.ties]) sky.add(x(i), x(i + 1), Math.min(y(i), y(i + 1)), Math.max(y(i), y(i + 1)));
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
    const least = 0.6 * Math.min(h1, h2, ...this.plainBow(a, z, up));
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

  /**
   * Half a slur whose notes all have those of another voice beyond them does not
   * cross these to come out of the staff. Its open end stays clear of its own notes
   * at x0..x1, or if they all lie on the far side of the staff at that edge of it.
   * Null: no such voice between xa and xz.
   */
  heldOff(q, s, half, [xa, xz], [x0, x1]) {
    if (!half) return null;
    const { up } = q;
    const d = up ? -1 : 1;
    const inside = this.staffEntries(s).filter((e) => e.heads && !e.rest && e.x + HEAD_W > xa && e.x < xz);
    const own = inside.filter((e) => this.ownInk(q, e));
    const far = Math.max(...own.map((e) => d * this.noteEdge(e, up)));
    const beyond = inside.filter((e) => !this.ownInk(q, e) && Math.abs(e.at - half.e.at) > EPS).map((e) => d * (up ? e.bottom : e.top)).filter((y) => y > far);
    if (!own.length || !beyond.length) return null;
    const edge = up ? -86 : -6;
    const near = own.filter((e) => e.x + HEAD_W > x0 && e.x < x1).map((e) => d * this.noteEdge(e, up) + 6);
    return d * Math.min(Math.min(...beyond) - 6, Math.max(...near, far < edge ? edge : -Infinity));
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

  /** Points of that edge, about `step` apart. */
  slurPoints(from, to, up, h1, h2, step = 5) {
    const [x1, y1, x2, y2] = this.bow(from, to, up, h1, h2);
    const [xa, ya] = from;
    const [xz, yz] = to;
    return bezier(Math.max(12, Math.ceil((xz - xa) / step))).map((k) => [k[0] * xa + k[1] * x1 + k[2] * x2 + k[3] * xz, k[0] * ya + k[1] * y1 + k[2] * y2 + k[3] * yz, k[4]]);
  }

  /**
   * Heights of the two control points of a slur that has nothing in its way, or only
   * ties (`tied`). Between notes far apart in pitch it bows out more, most of all at
   * the end farther out: it leaves that note at a clear angle and climbs straight on
   * to the other. Not if that end is at a stem (`atStem`, for both ends): it is far out
   * for that alone. Half a slur, and the small one of a grace note, stay even.
   */
  plainBow([xa, ya], [xz, yz], up, { small, half, tied, atStem = [] } = {}) {
    const rise = Math.abs(yz - ya);
    const len = Math.hypot(xz - xa, rise);
    const top = 56 + (tied ? Math.min(2 * SP, Math.max(0, len - LONG_SLUR) * 0.04) : 0);
    const outerFirst = up === ya < yz;
    const more = half || (!small && atStem[outerFirst ? 0 : 1]) ? 0 : Math.max(0, rise - (xz - xa) * 0.25) * 0.25;
    const even = small ? 7 + len * 0.19 : evenBow(len);
    const [inner, outer] = small ? [more, more] : [Math.min(more, BOW_INNER), more && Math.max(more, (rise - (xz - xa) * 0.3) * 0.5)];
    return (outerFirst ? [outer, inner] : [inner, outer]).map((by) => Math.min(top, even + by));
  }

  /**
   * Bend a slur until it clears the ink under it. Its middle rises first, more so on
   * the side of the obstacle, up to `top`; only then an end moves, as `ends` says
   * by the obstacle's place and by how far the first end lies further in than the last.
   * Far from its ends it keeps a good distance (`pads`) if a modest bow gives it that.
   * Ink close to an end would take a very deep bow, so once the ends are settled the
   * bow is taken back until it is just clear of that, if `tight`.
   * Null: an end would have to go beyond `limit`. If no more than `spare` is wanting it stays there.
   * An end at the tip of a stem (`tips`) may go beyond it until it is level with the other end.
   */
  fitSlur(start, stop, up, ink, { pads, top, ends, plain, ease, tight = false, limit = Infinity, spare = 0, tips = [] }) {
    const d = up ? -1 : 1;
    const [from, to] = ease(start, stop);
    const base = plain(from, to, ink.ties).map((h) => Math.min(top, h));
    const highest = Math.max(...base);
    const modest = Math.min(top, Math.max(highest, mean(base) * MODEST + 6)); // so high a bow is still at ease
    let [a, z, h1, h2] = [from, to, ...base];
    let p = 0;
    const worst = (c1, c2, back) => {
      let [hit, at] = [0, 0];
      const [x1, y1, x2, y2] = this.bow(a, z, up, c1, c2);
      // As slurPoints, but this runs too often to make a list each time.
      for (const k of bezier(Math.max(12, Math.ceil((z[0] - a[0]) / 5)))) {
        const x = k[0] * a[0] + k[1] * x1 + k[2] * x2 + k[3] * z[0];
        const y = k[0] * a[1] + k[1] * y1 + k[2] * y2 + k[3] * z[1];
        const near = Math.min(x - a[0], z[0] - x);
        if (near < 9) continue; // eslint-disable-line no-continue
        const close = back && tight && near < END_NEAR;
        const wide = close ? 2 : 4;
        const edge = up ? ink.topIn(x - wide, x + wide) : ink.bottomIn(x - wide, x + wide);
        const tied = ink.ties && edge === (up ? ink.ties.topIn(x - 4, x + 4) : ink.ties.bottomIn(x - 4, x + 4));
        const over = tied
          ? d * ((up ? ink.ties.topIn(x, x) : ink.ties.bottomIn(x, x)) - y) + Math.min(NEST_FAR, NEST_NEAR + near * 0.1)
          : d * (edge - y) + (close ? SP / 4 : Math.min(pads[p], Math.max(4, near * 0.4)));
        if (over > hit) { hit = over; at = k[4]; }
      }
      return [hit, at];
    };
    for (let k = 0; k < 90; k += 1) {
      const [hit, at] = worst(h1, h2);
      if (hit < 0.5) {
        // Something near an end lifts the bow in great steps: take back what is more than it needs.
        const lift = [h1 - base[0], h2 - base[1]];
        const bow = (part) => base.map((h, i) => h + lift[i] * part);
        let [least, most] = [0, Math.max(...lift) > 0 ? 1 : 0];
        if (tight && most) { // then a modest bow may do after all, and keep the good distance
          const [last, part] = [p, Math.min(1, (modest - highest) / Math.max(...lift))];
          for (p = 0; p < last && worst(...bow(part), true)[0] >= 0.5;) p += 1;
          if (p < last) most = part;
        }
        for (let i = 0; i < 6 && most > least; i += 1) {
          const mid = (least + most) / 2;
          if (worst(...bow(mid), true)[0] < 0.5) most = mid; else least = mid;
        }
        [h1, h2] = bow(most);
        break;
      }
      const last = p === pads.length - 1;
      const cap = last ? top : modest;
      const fresh = h1 === base[0] && h2 === base[1] && cap > highest + 0.5;
      if (fresh && worst(cap, cap)[0] >= 0.5) { // no lower bow will do either
        if (last) [h1, h2] = [cap, cap]; else p += 1;
      } else if (Math.max(h1, h2) < cap - 0.5) {
        const [k1, k2] = [3 * (1 - at) ** 2 * at, 3 * (1 - at) * at ** 2];
        const by = Math.min(12, hit) / (k1 * k1 + k2 * k2);
        [h1, h2] = [h1 + by * k1, h2 + by * k2];
        [h1, h2] = [Math.min(cap, Math.max(h1, h2 * 0.6)), Math.min(cap, Math.max(h2, h1 * 0.6))];
      } else if (Math.min(h1, h2) < cap - 0.5) [h1, h2] = [cap, cap];
      else if (!last) { p += 1; [h1, h2] = base; }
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
    this.waiting = []; // slurs drawn once the staves are placed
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
      // `far`: how far from an open end ink still lifts it.
      const run = (over, far = SP) => {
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
        const xz = Z ? Z.x : this.lineEnd;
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
          const held = this.heldOff(q, s, half, [xa, xz], [x0, x1]);
          if (held !== null) return up ? Math.min(y, held) : Math.max(y, held);
          const ink = short ? 40 : reach(x0, x1);
          return up ? Math.min(y, -6, ink - 6) : Math.max(y, 86, ink + 6);
        };
        const level = A || Z ? null : open(up ? -6 : 86, xa, xz);
        const ya = A ? A.y : level ?? open(Z.y, xa, Math.min(xz, xa + far));
        const yz = Z ? Z.y : level ?? open(A.y, Math.max(xa, xz - far), xz);
        const span = xz - xa;
        // Over the stem tip of a grace to its own note, and at a line break, a slur may be steep.
        // Between two staves an end at a head stays there: it would come among the notes of the other staff.
        const free = [q.from, q.to].map((end) => home(q.from) === home(q.to) || tip(end));
        // Where another slur starts from the note of a grace, that of the grace comes down to it, or the two would pass for one.
        const meeting = small && this.spanners.slurs.some((o) => o.up === up && o.from.e === q.to.e && !o.from.g);
        const ease = (start, other) => {
          const least = other[1] + (up ? 1 : -1) * GRACE_MEET * (other[0] - start[0]);
          const one = !meeting || (up ? start[1] <= least : start[1] >= least) ? start : [start[0], wait ? least : this.offLine(least, up)];
          if ((small && up && !Z.beside) || half) return [one, other];
          const eased = this.ease(one, other, up, free, wait);
          // Beside a flag it starts only as long as it need not go beyond the stem's tip, and has room there.
          const { overTip, tip: end } = A || {};
          const d = up ? -1 : 1;
          const y0 = off(q.from);
          if (!overTip || one[0] === overTip.x || (d * eased[0][1] <= d * (end + y0) && other[0] - one[0] >= FLAG_LEFT)) return eased;
          return this.ease([overTip.x, d * Math.max(d * one[1], d * (overTip.y + y0))], other, up, free, wait);
        };
        let [from, to] = ease([xa, ya], [xz, yz]);
        // It starts or ends outside the diamond of another voice that is in its way, and goes round it.
        const round = A && Z && !cross && !small ? [this.diamondOver(q.from, s, up, from, to), this.diamondOver(q.to, s, up, to, from)] : [];
        if (round[0]) from = [round[0].x - round[0].w - 8, from[1]];
        if (round[1]) to = [round[1].x + round[1].w + 8, to[1]];
        if (round.some(Boolean)) [from, to] = ease(from, to);
        // Between two staves an end under a fermata, which is drawn already, stays under it: the bow rises instead.
        const kept = [q.from, q.to].map(({ e, g }) => Boolean(wait) && !g && e.fermata === (up ? 'above' : 'below'));
        // The end nearer an obstacle moves. Over one in the middle the slur gets level first, then
        // both its ends move. Half a slur moves its open end alone, or both.
        const ends = (at, lag) => {
          const late = at > 0.5;
          if (kept.includes(true)) return kept.map((k) => !k);
          if (!half) return cross || grace || Math.abs(at - 0.5) > 0.25 ? [!late, late] : [lag > -3, lag < 3];
          const alone = !short && Boolean(a) === late;
          return [!alone || z, !alone || a];
        };
        const top = Math.min(kept.includes(true) ? Infinity : 110, cross ? 24 + span * 0.28 : grace ? 12 + span * 0.45 : 6 + Math.hypot(span, to[1] - from[1]) * 0.5);
        // An end beside a stem gives way to a neighbour's ink.
        const place = ([x, y], end, ink) => {
          if (cross || !end || !end.beside) return [x, y];
          return [x, up ? Math.min(y, ink.topIn(x - 6, x + 6) - 6) : Math.max(y, ink.bottomIn(x - 6, x + 6) + 6)];
        };
        const atStem = [A, Z].map((end) => Boolean(end && end.atStem));
        const plain = (one, other, tied) => this.plainBow(one, other, up, { small: grace, half, tied, atStem });
        // Under a run of small heads the slur's inner edge too keeps its distance.
        const pads = !grace ? [16, 10, 9] : q.to.g ? [10, 7] : [6, 4];
        const fit = (one, other, ink, how) => this.fitSlur(place(one, A, ink), place(other, Z, ink), up, ink, { pads, top, ends, plain, ease, ...how });
        // Between two hands an end stays by its note, even if the arc then meets another voice.
        // On one staff the slur's own notes come first if there is no way round all voices.
        const bend = (one, other, stacks) => {
          // By half spaces first; where that leaves no way between two staves, by the notes' own width.
          // It goes round a large signature only with an easy bow, and its ends at their notes; else it crosses it, as ties do.
          const large = !cross && s.sky.boxes.some((b) => b.largeTime && b.x0 < other[0] && b.x1 > one[0]);
          for (const others of wait ? [undefined, 2] : cross ? [undefined] : [...(large ? ['all'] : []), !(Z && Z.under), false]) {
            const ink = cross ? this.crossInk(q, wait ? null : s, others, stacks) : this.slurInk(q, s, up, one, other, others, stacks);
            for (const m of round) if (m) ink.add(m.x - m.w, m.x + m.w, Math.min(m.foot, m.edge), Math.max(m.foot, m.edge));
            const shape = fit(one, other, ink, cross ? { pads: [6], limit: wait ? 3 * SP : Infinity, spare: others ? 1 : 0, tips: others ? [tip(q.from), tip(q.to)] : [] } : { tight: !grace && !stacks.length, ...(!grace && stacks.length && { pads: [16, 10, 6] }), ...(others && { limit: 2 * SP }), ...(others === 'all' && { limit: 0, top: Math.min(top, mean(plain(one, other)) * MODEST + 6) }) });
            if (shape) return { shape, ink: cross || others || (Z && Z.under) ? ink : null };
          }
          return { shape: fit(one, other, new Skyline(0, 1)), ink: null };
        };
        const under = this.underStacks(q, { s, from, to, A, Z, off, plain, bend, ease, climbs: small, stub: !A && short && ((y) => open(y, xa, xz)), wait });
        const shape = under || this.passBy(q, s, bend(from, to, [A, Z].flatMap((end) => (end && end.under) || [])).shape, from, to, cross ? 0 : top);
        // Steeper than a slur may be, or through a head of another voice: it goes under the
        // diamond to the note itself, if it does not meet more there.
        if (inner || (over === undefined && !cross && [A, Z].some((end) => end && end.diamond))) {
          const met = this.meetsOther(q, s, shape);
          const steep = A && Z && Math.abs(A.y - Z.y) > xz - xa && (up === (A.y < Z.y) ? A : Z).diamond;
          if (inner ? met > over : steep || met === 2) { run(inner ? -1 : met); return; }
        }
        // Ink a little farther from an open end lifts it too where the other end would else leave its note.
        if (half && !cross && far === SP && Math.abs(shape[A ? 0 : 1][1] - (A || Z).y) > SP) { run(over, 2 * SP); return; }
        const svg = this.slurPath(...shape, q.dashed);
        if (wait) { this.overlay.push(svg); return; }
        s.late.push(svg);
        this.slurPoints(...shape).forEach(([x1, y1], i, all) => {
          if (!i) return;
          const [x0, y0] = all[i - 1];
          s.sky.add(Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1) - 3, Math.max(y0, y1) + 3, { voice: q.from.e.voice, at: q.from.e.at, slur: q });
        });
      };
      if (wait) { this.waiting.push(q); this.later.push(() => run()); } else run();
    }
  }

  /**
   * The tuplets of a staff that are printed, inner ones first: number, side, and
   * the beam if one joins all the notes. The number stands over the middle of the
   * heads. Voices that have the same tuplet print it once, where a beam or more
   * notes show it.
   */
  findTuplets(s) {
    s.numbers = [];
    const list = [];
    for (const voice of s.staff.voices) for (const { el, entries, depth } of voice.tuplets) {
      if (!entries.length || el.show === false || el.number === 'none') continue; // eslint-disable-line no-continue
      const vis = entries.map((ev) => ev.entry).filter((e) => !e.hidden && e.x !== undefined && (e.sys === this || (e.rest && e.at >= this.start - EPS && e.at < this.end - EPS)));
      if (!vis.length) continue; // eslint-disable-line no-continue
      const notes = vis.filter((e) => !e.rest);
      const lead = notes[0] || vis[0];
      const beam = lead.beam && vis.every((e) => e.beam === lead.beam) ? lead.beam : null;
      const cross = beam && this.crossBeams.find((c) => c.beam === beam && !c.split);
      const ups = notes.filter((e) => !e.stemDown).length * 2 - notes.length;
      const ofVoice = lead.forced && !lead.alone && !lead.stemSide && (ups || !notes.some((e) => e.beam && e.beam.cross));
      const bracket = !(beam && beam.entries.length === vis.length) && el.bracket !== false;
      // Without a beam or a bracket only a slur over just these notes shows which the number counts: it stands there.
      const arch = !beam && !bracket && this.spanners.slurs.find((q) => q.from.e === vis[0] && q.to.e === vis[vis.length - 1]);
      // Most stems decide; if as many go up as down, the song, else the first of them.
      const above = arch ? arch.up : ofVoice ? lead.forced === 'up' : ups ? ups > 0 : el.side ? el.side === 'above' : !lead.stemDown;
      const scale = notes.length && notes.every((e) => e.cue) ? CUE : 1;
      const text = String(el.tuplet[0]) + (el.number === 'both' ? `:${el.tuplet[1]}` : '');
      const last = vis[vis.length - 1];
      const [x0, x1] = [vis[0].x, last.x + (last.rest ? width(restGlyph(last.value), last.scale) : last.headW)];
      const end = entries[entries.length - 1];
      const g = {
        voice, depth, vis, beam, cross, above, scale, text, x0, x1,
        x: (x0 + x1) / 2,
        w: [...text].reduce((w, c) => w + this.digitWidth(c), 0) * scale,
        tall: NUMBER_TALL * scale,
        bracket,
        from: entries[0].at,
        to: end.at + end.dur,
        shows: notes.length + (beam ? 100 : 0),
      };
      if (cross && !g.bracket) {
        // Beside the stems that leave the beam on its side.
        const stems = cross.notes.filter((e) => cross.hang.includes(e) === above).map((e) => e.stemX);
        const free = (x) => stems.every((at) => Math.abs(at - x) >= g.w / 2 + 0.3 * SP);
        for (let by = 0; by < (x1 - x0) / 2; by += 2) {
          const x = [g.x - by, g.x + by].find(free); // eslint-disable-line no-loop-func
          if (x !== undefined) { g.x = x; break; }
        }
      } else g.cross = null;
      list.push(g);
    }
    const length = (g) => g.to - g.from;
    const same = (g, o) => o.voice !== g.voice && o.text === g.text && Math.abs(length(o) - length(g)) < LATE
      && Math.min(o.to, g.to) - Math.max(o.from, g.from) > length(g) / 2;
    // Two groups of one number over the very same notes, one inside the other, print it once.
    const inside = (g, o) => o.voice === g.voice && o.depth < g.depth && o.text === g.text && o.vis.length === g.vis.length && o.vis.every((e, i) => e === g.vis[i]);
    s.tuplets = list.filter((g, i) => !list.some((o, k) => inside(g, o) || (same(g, o) && (o.shows > g.shows || (o.shows === g.shows && k < i)))));
    s.tuplets.sort((a, b) => b.depth - a.depth);
    for (const g of s.tuplets) if (g.cross) g.cross.numbers.push(g);
  }

  digitWidth(c) { return c === ':' ? 8 : width(`tuplet-${c}`) + 0.5; }

  tupletNumber({ text, x, w, scale }, mid) {
    let at = x - w / 2;
    return [...text].map((c) => {
      const from = at;
      at += this.digitWidth(c) * scale;
      return c === ':' ? `<text x="${r1(from + 1)}" y="${r1(mid + 6 * scale)}" font-size="${r1(22 * scale)}" font-weight="bold">:</text>`
        : this.glyph(`tuplet-${c}`, from - box(`tuplet-${c}`, scale).x0, mid + (NUMBER_TALL / 2) * scale, scale);
    }).join('');
  }

  /**
   * Numbers beside a beam, and any tuplet deep inside a long slur, come before the
   * slurs, which go round them; the others stand outside slurs and ornaments (`late`).
   */
  drawTuplets(s, late) {
    for (const g of s.tuplets) {
      if (g.cross || this.insideSlurs(g) === late) continue; // eslint-disable-line no-continue
      const arms = g.bracket && g.x1 - g.x0 + 4 > g.w + 2 * BRACKET_GAP + 4;
      if (arms) this.drawTupletBracket(s, g); else this.drawTupletNumber(s, g);
    }
  }

  /** The beam's edge a number stands at: null if it stands at the heads. */
  numberEdge({ beam, above }) { return beam && beam.outer && beam.outer.dir < 0 === above ? beam.outer : null; }

  insideSlurs(g) {
    const place = ({ e }, open) => {
      if (e.at < this.start - EPS || e.at >= this.end - EPS) return open;
      return !e.rest && e.stemDown !== g.above && e.stemX !== undefined ? e.stemX : (e.x ?? this.entryX(e)) + HEAD_W / 2;
    };
    const spans = this.spanners.slurs.filter((q) => q.up === g.above && [q.from, q.to].some(({ e }) => e.voice === g.voice))
      .map((q) => [place(q.from, this.x0 + this.preludeW), place(q.to, this.x1)]);
    if (!g.bracket && this.numberEdge(g)) {
      return spans.filter(([a, z]) => a < g.x && z > g.x)
        .every(([a, z]) => z - a >= UNDER_SLUR.length && Math.min(g.x - a, z - g.x) >= UNDER_SLUR.tip);
    }
    const over = spans.filter(([a, z]) => a < g.x1 && z > g.x0);
    return over.length > 0 && over.every(([a, z]) => a < g.x0 + HEAD_W && z > g.x1 - HEAD_W && z - a >= UNDER_SLUR.over * (g.x1 - g.x0));
  }

  /** A number alone: as near to its beam or its notes as other ink allows, never inside the staff. */
  drawTupletNumber(s, g) {
    const d = g.above ? -1 : 1;
    const outer = this.numberEdge(g);
    const { sky, out, numbers } = outer ? outer.t : s;
    const [x0, x1] = [g.x - g.w / 2, g.x + g.w / 2];
    const staff = this.staffEdges(outer ? outer.t : s, g.x)[g.above ? 0 : 1];
    const from = Math.max(d * staff + NUMBER_CLEAR, ...(outer ? [x0, x1].map((x) => d * outer.yAt(x) + NUMBER_BEAM * g.scale) : []));
    const air = outer ? 0.3 * SP : NUMBER_CLEAR;
    const beside = sky.boxes.filter((b) => (!outer || b.beamOf !== g.beam) && b.x1 > x0 - 4 && b.x0 < x1 + 4)
      .map((b) => ({ y0: b.y0 - air, y1: b.y1 + air }));
    const mid = sky.clear(beside, g.above, d * from, g.tall) + (d * g.tall) / 2;
    out.push(`<g class="tuplet">${this.tupletNumber(g, mid)}</g>`);
    sky.add(x0, x1, mid - g.tall / 2, mid + g.tall / 2, { voice: g.voice, at: g.from, atBeam: Boolean(outer) });
    numbers.push({ x0, x1, y0: mid - g.tall / 2, y1: mid + g.tall / 2 });
  }

  /**
   * How far a bracket climbs from its first note to its last: as far as the heads
   * on its side, or as the stems there, if these climb the same way but less. It is
   * level if both stems are on its side and as long as it takes to reach the middle
   * line (a beam may end them a little apart), and if a rest is at one end, or
   * a note of another staff. If the stems do not climb with them, heads only a step
   * apart give a level bracket too.
   */
  bracketRise(s, { vis, above }) {
    const outer = (ys) => (above ? Math.min(...ys) : Math.max(...ys));
    const ends = [vis[0], vis[vis.length - 1]].map((e) => {
      const heads = (e.rest ? [] : e.heads).filter((h) => h.note.staff === s.staff).map((h) => h.y);
      const stem = e.stemTip !== undefined && e.stemDown !== above && !(e.beam && e.beam.cross) ? [e.stemTip] : [];
      return heads.length ? { head: outer(heads), ink: outer([...heads, ...stem]), far: stem.length > 0 && !stemReach(((above ? -1 : 1) * (outer(heads) - 40)) / SP, { flags: 0, scale: e.scale }) } : null;
    });
    if (ends.includes(null)) return 0;
    const [heads, ink] = ['head', 'ink'].map((k) => ends[1][k] - ends[0][k]);
    if (ends.every((e) => e.far)) return 0;
    const along = Math.abs(heads) > SP / 2 + 1 ? heads : 0;
    const rise = heads * ink < SP ? along : Math.abs(heads) < Math.abs(ink) ? heads : ink;
    return Math.max(-BRACKET_RISE, Math.min(BRACKET_RISE, rise));
  }

  /** A bracket with its number, clear of all ink from its first note to its last. */
  drawTupletBracket(s, g) {
    const d = g.above ? -1 : 1;
    const [x0, x1] = [g.x0 - 2, g.x1 + 2];
    const slope = Math.max(-BRACKET_SLOPE, Math.min(BRACKET_SLOPE, this.bracketRise(s, g) / (x1 - x0)));
    const gap = g.w / 2 + BRACKET_GAP;
    let far = -Infinity; // how far out the line must lie where it begins
    const clear = (from, to, y) => { far = Math.max(far, ...[from, to].map((x) => d * (y - slope * (x - x0)))); };
    [x0, x1].forEach((x) => clear(x, x, this.staffEdges(s, x)[g.above ? 0 : 1] + d * BRACKET_STAFF));
    for (const b of s.sky.boxes) {
      const meet = (from, to, air) => { if (b.x1 > from && b.x0 < to) clear(Math.max(from, b.x0), Math.min(to, b.x1), (g.above ? b.y0 : b.y1) + d * air); };
      meet(x0 - 2, x1 + 2, BRACKET_CLEAR);
      meet(g.x - g.w / 2 - 4, g.x + g.w / 2 + 4, g.tall / 2 + 0.4 * SP);
      [x0, x1].forEach((x) => meet(x - 3, x + 3, BRACKET_HOOK + 0.25 * SP));
    }
    const yAt = (x) => d * far + slope * (x - x0);
    const hook = -d * BRACKET_HOOK;
    const [l, r] = [g.x - gap, g.x + gap];
    const mid = yAt(g.x);
    s.out.push(`<g class="tuplet">${this.tupletNumber(g, mid)}<path d="M${r1(x0)} ${r1(yAt(x0) + hook)}V${r1(yAt(x0))}L${r1(l)} ${r1(yAt(l))}M${r1(r)} ${r1(yAt(r))}L${r1(x1)} ${r1(yAt(x1))}V${r1(yAt(x1) + hook)}" fill="none" stroke="currentColor" stroke-width="${this.pen.staff}"/></g>`);
    for (const [from, to] of [[x0, l], [r, x1]]) {
      const n = Math.ceil((to - from) / SP); // in short pieces, as it slants
      for (let i = 0; i < n; i += 1) {
        const [p, q] = [i, i + 1].map((k) => from + ((to - from) * k) / n);
        s.sky.add(p, q, Math.min(yAt(p), yAt(q)) - 1, Math.max(yAt(p), yAt(q)) + 1, { voice: g.voice, at: g.from });
      }
    }
    const number = { x0: g.x - g.w / 2, x1: g.x + g.w / 2, y0: mid - g.tall / 2, y1: mid + g.tall / 2 };
    s.sky.add(number.x0, number.x1, number.y0, number.y1, { voice: g.voice, at: g.from, number: true });
    s.numbers.push(number);
  }

  /**
   * Put a mark just outside everything drawn so far, or with `air` only what is nearer
   * than that to it sideways. It stands inside the slurs that are `passing`, if there is room.
   */
  outside(s, x0, x1, above, h, pad = 7, floor = 6, air = null, tag = undefined, passing = null) {
    const d = above ? -1 : 1;
    const past = (ink) => d * Math.max(d * (above ? -floor : 80 + floor), d * ink + pad);
    const edge = (skip) => d * Math.max(above ? 0 : 80, d * s.sky.edge(x0 - air, x1 + air, above, skip));
    let y = past(air !== null ? edge() : above ? s.sky.topIn(x0, x1) : s.sky.bottomIn(x0, x1));
    if (passing) {
      const inner = past(edge(passing));
      const end = d * inner + h + pad;
      if (!s.sky.boxes.some((b) => passing(b) && b.x1 > x0 && b.x0 < x1 && d * (above ? b.y1 : b.y0) < end)) y = inner;
    }
    const box_ = above ? [y - h, y] : [y, y + h];
    s.sky.add(x0, x1, box_[0], box_[1], tag);
    return box_;
  }

  drawOrnaments(s) {
    const entries = this.staffEntries(s);
    const all = [...entries];
    for (const b of this.bars) for (const e of s.staff.bars[b.bi].entries) if (e.rest && !e.hidden && e.articulations.length && e.x !== undefined) all.push(e);
    const held = new Set();
    // How far off the staff a mark stands clear of the heads and the stem that sound with it.
    const clear = (e, above, more = 0) => Math.max(6, HELD_AIR + more + Math.max(...entries.filter((o) => Math.abs(o.at - e.at) < EPS).flatMap((o) => {
      const ys = o.heads.filter((h) => h.note.staff === s.staff).map((h) => h.y + (above ? -10 : 10) * o.scale);
      const stem = o.stemTip !== undefined && above !== o.stemDown && !(o.beam && o.beam.cross) ? [o.stemTip] : [];
      return [...ys, ...stem].map((y) => (above ? -y : y - 80));
    })));
    const holdsBelow = (e) => (e.el.fermataSide ? e.el.fermataSide === 'below' : e.forced === 'down' && !e.alone);
    for (const e of all) {
      const cx = e.harmonic ? e.harmonic.cx : e.x + (e.rest ? 12 * e.scale : e.axis);
      const put = (name) => this.putOrnament(s, name, cx, true, { scale: e.scale });
      for (const [a, name] of STRING_MARKS) if (e.articulations.includes(a)) put(name);
      for (const o of e.ornaments) if (o !== 'trill') put({ turn: 'ornamentTurn', mordent: 'ornamentMordent', invertedMordent: 'ornamentShortTrill', invertedTurn: 'ornamentTurnInverted' }[o]);
      if (!e.ornaments.includes('trill')) this.drawOrnamentAccidental(s, e, cx);
      if (e.articulations.includes('fermata')) {
        // A cue does not share the fermata of the staff's own note or rest: its own goes on the other side.
        const main = e.scale < 1 && all.find((o) => o.scale === 1 && Math.abs(o.at - e.at) < EPS && o.articulations.includes('fermata'));
        const under = main ? !holdsBelow(main) : holdsBelow(e);
        const spot = `${under}|${Math.round(e.at * 1000)}`;
        const name = `fermata${FERMATAS[e.el.fermata] || ''}${under ? 'Below' : 'Above'}`;
        e.fermata = under ? 'below' : 'above';
        // It leaves room for a slur that will come down under it at 45 degrees.
        const slurred = this.waiting.some((q) => q.up === !under && [q.from, q.to].some((o) => o.e === e && !o.g));
        const passing = ({ slur }) => slur && slur.up === !under && slur.from.e.at < e.at - EPS && slur.to.e.at > e.at + EPS;
        if (!held.has(spot)) this.putOrnament(s, name, cx, !under, { scale: e.scale, air: FERMATA_AIR / 2, off: clear(e, !under, slurred ? (width(name) / 2) * e.scale : 0), passing });
        held.add(spot); // two voices may share one fermata
      }
    }
    // Trills go over fermatas. The sign and its line stand level, clear of all that is under either.
    const lines = this.spanners.trills.get(s.staff) || [];
    for (const e of entries) if (e.ornaments.includes('trill')) {
      const cx = e.harmonic ? e.harmonic.cx : e.x + e.axis;
      const x0 = cx + (box(TRILL).x1 - box(TRILL).x0) / 2 + 4;
      const line_ = lines.find((t) => t.from === e);
      const x1 = line_ ? this.trillLine(all, line_, x0) : null;
      const sign = trillAccidental(e, cx);
      const base = this.putOrnament(s, TRILL, cx, true, {
        off: Math.max(
          clear(e, true),
          x1 ? 4 - s.sky.topIn(x0 + 8, x1) - box(TRILL).y1 : 0,
          sign ? Math.max(6, 4 - s.sky.topIn(sign.x0, sign.x1)) + sign.y1 - box(TRILL).y1 : 0,
        ),
      });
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

  /** An ornament or the like centred on cx, at least `off` from the staff; `air` and `passing` as in `outside`. Returns the baseline. */
  putOrnament(s, name, cx, above, { off = 6, air = null, scale = 1, passing = null } = {}) {
    const b = box(name, scale);
    const w = b.x1 - b.x0;
    const [y0] = this.outside(s, cx - w / 2, cx + w / 2, above, b.y1 - b.y0, 7, off, air, undefined, passing);
    s.out.push(this.glyph(name, cx - w / 2 - b.x0, y0 - b.y0, scale, ' class="ornament"'));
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
    const ink = e.heads ? headInk(e, e.scale, hasFlag(e), e.x) : [{ x0: e.x, x1: e.x + width(restGlyph(e.value), e.scale) + (e.dots ? (7 + e.dots * DOT_PITCH) * e.scale : 0) }];
    const signs = (e.signs || []).map((q) => q.absX + q.w);
    return [Math.min(...ink.map((k) => k.x0), this.leftOfGraces(e, false)), Math.max(...ink.map((k) => k.x1), ...signs)];
  }

  leftOfGraces(e, after) {
    return Math.min(...e.graces.filter((g) => g.sys === this && !g.beside && Boolean(g.after) === after).map((g) => leftOf(g.absX, g.heads)));
  }

  /**
   * Breath marks and caesuras, at the end of their note's time. A comma stands on
   * the staff, a caesura across its top line. A comma rises with a note above the
   * staff, a caesura only when the note after it in the bar is up there too, or
   * none follows. Both rise over whatever else is in their way, but a comma stays
   * under a slur that leaves it room.
   */
  drawBreaths(s) {
    s.held = new Map(); // where the fermatas of the signs stand
    for (const b of this.bars) for (const e of b.bar.rests ? [] : s.staff.bars[b.bi].entries) for (const {
      glyph, scale, absX, w, parens, held,
    } of e.signs) {
      const m = box(glyph, scale);
      const comma = glyph === 'breathMarkComma';
      const top = (o) => Math.min(Infinity, ...(o.heads || []).filter((h) => h.note.staff === s.staff).map((h) => h.y));
      const next = !comma && s.staff.bars[b.bi].entries.find((o) => !o.hidden && o.x > absX);
      const head = next ? Math.max(top(e), top(next)) : top(e);
      // Other notes or a beam may run through the staff here, where only a comma is clear of them.
      const busy = s.staff.bars[b.bi].polyphonic || (e.beam && e.beam.entries[e.beam.entries.length - 1] !== e);
      let y = Math.min(comma ? -BREATH_RISE : busy ? -4 : SP, head + (comma ? -18 : 10));
      const ink = s.sky.topIn(absX + 2, absX + w - 2);
      const middle = (m.y0 + m.y1) / 2;
      // How far parentheses reach past the sign, up and down.
      const past = parens ? parens.half - (m.y1 - m.y0) / 2 : 0;
      if (comma) y = this.breathHeight(s, absX, absX + w, y + past, m.y1 - m.y0 + 2 * past) - past;
      else if (ink < 0) y = Math.min(y, ink - SP / 2);
      s.out.push(this.glyph(glyph, absX + (parens ? parens.room : 0) - m.x0, y, scale, ` class="${comma ? 'breath' : 'caesura'}"`));
      if (parens) s.out.push(this.parens({ ...parens, x0: 0, x1: w, y0: y + middle, y1: y + middle }, absX, 'mark'));
      s.sky.add(absX, absX + w, y + m.y0 - past, y + past);
      if (held) this.holdSign(s, held, scale, absX + w / 2);
    }
  }

  /** The fermata over the breath mark or caesura of note `e`. How long to wait, and the sign of a footnote, belong to it and not to the note. */
  holdSign(s, e, scale, cx) {
    const b = box('fermataAbove', scale);
    const y = this.putOrnament(s, 'fermataAbove', cx, true, { scale, air: FERMATA_AIR / 2 });
    s.held.set(e, { x0: cx - (b.x1 - b.x0) / 2, y1: y + b.y1 });
    for (const m of this.markers(s, (el) => el.text !== undefined && wordsAbove(el) && isPauseLength(el))) if (Math.abs(m.at - e.at) < EPS) s.centred.set(m, cx);
  }

  /** The foot of a comma that is to stand at y: lower under a slur in its way if that leaves room over the staff, else over the ink there. */
  breathHeight(s, x0, x1, y, h) {
    const boxes = s.sky.boxes.filter((b) => b.x0 < x1 + 2 && b.x1 > x0 - 2);
    const hits = (at) => boxes.filter((b) => b.y0 < at + BREATH_CLEAR && b.y1 > at - h - BREATH_CLEAR);
    const arcs = hits(y).filter((b) => b.voice);
    const under = Math.max(y, ...arcs.map((b) => b.y1 + BREATH_CLEAR + h));
    if (arcs.length && under <= -BREATH_CLEAR && !hits(under + 0.01).length) return under;
    let at = y;
    for (let q = hits(at); q.length; q = hits(at)) at = Math.min(...q.map((b) => b.y0)) - SP / 2;
    return at;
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
    const x0 = a ? this.glissEdge(q.from, true) + GLISS_GAP : this.x0 + this.preludeW - GLISS_START - this.score.sizes[this.first].glissRoom / this.k;
    let x1 = z ? this.glissEdge(q.to, false) - GLISS_GAP : this.x1 - 6;
    // Both ends on one note: a fall away from it, as long as the song says (`until`).
    const fall = q.from.n === q.to.n;
    if (fall && q.until) x1 = Math.min(this.x1 - 6, this.xAt(q.until, true) - GLISS_GAP);
    else if (fall) {
      const next = q.from.e.voice.events.find(({ entry: o }) => !o.hidden && o.at > q.from.e.at + EPS);
      const limit = next && next.entry.at < this.end - EPS ? this.xAt(next.entry.at) : this.x1;
      x1 = x0 + (limit - x0 > 5 * SP ? 3 : 1.5) * SP;
    }
    if (x1 - x0 < 8) return;
    const stroke = (y0, y1, openings = []) => {
      const at = (x) => y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      if (q.line !== 'wavy') return this.betweenSigns(openings, x0, x1, at).map(([from, to]) => line(from, at(from), to, at(to), this.pen.staff, ' class="glissando"')).join('');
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
    s.out.push(stroke(y0, y1, s.openings));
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

  /** What the signatures of new bars leave of a line whose height at x is `at`: it is interrupted for them, as a tie is. */
  betweenSigns(openings, x0, x1, at) {
    const meets = (b) => b.x1 > x0 && b.x0 < x1 && Math.max(at(b.x0), at(b.x1)) > b.y0 && Math.min(at(b.x0), at(b.x1)) < b.y1;
    const parts = [[x0, x1]];
    for (const signs of openings) if (signs.some(meets)) {
      parts[parts.length - 1][1] = signs[0].x0 - TIE_CUT;
      parts.push([signs[signs.length - 1].x1 + TIE_CUT, x1]);
    }
    return parts.filter(([from, to]) => to - from > TIE_CUT / 2);
  }

  /**
   * The words of a glissando, slanted along its line and centred on it, in the
   * first free place above. `ink` is what they must not touch. "Glissando" alone is
   * left out where it is longer than the line or cannot stand near it; words that
   * say more are always printed, inside the line of music. Returns the svg and
   * the middle axis of the words.
   */
  glissText(q, ink, [x0, y0], [x1, y1]) {
    if (!q.text) return null;
    const length = Math.hypot(x1 - x0, y1 - y0);
    const w = textWidth(q.text, GLISS_TEXT);
    const spare = isGliss(q.text);
    if (spare && w > length) return null;
    const [cos, sin] = [(x1 - x0) / length, (y1 - y0) / length];
    const [descent, h] = [GLISS_TEXT * 0.22, GLISS_TEXT * 0.92];
    const from = Math.max((this.x0 + this.preludeW - x0) / cos, Math.min((length - w) / 2, (this.x1 - x0) / cos - w));
    const span = [from, from + w];
    // Each box as seen from the line: how far along it, and how far above.
    const over = ink.map((b) => [[b.x0, b.y0], [b.x0, b.y1], [b.x1, b.y0], [b.x1, b.y1]].map(([x, y]) => [x - x0, y - y0]))
      .map((corners) => ({ along: corners.map(([x, y]) => x * cos + y * sin), up: corners.map(([x, y]) => x * sin - y * cos) }))
      .filter((b) => Math.max(...b.along) > span[0] - 3 && Math.min(...b.along) < span[1] + 3)
      .map((b) => [Math.min(...b.up), Math.max(...b.up)])
      .sort((p, r) => p[0] - r[0]);
    const near = 0.4 * SP + (q.line === 'wavy' ? 5 : 1.2);
    let up = near;
    for (const [low, high] of over) if (low < up + h + 3 && high > up - 3) up = high + 3;
    if (spare && up > near + GLISS_LIFT) return null;
    const point = (along) => [x0 + along * cos + (up + h / 2) * sin, y0 + along * sin - (up + h / 2) * cos];
    return {
      svg: `<text class="glissando-text" transform="translate(${r1(x0)} ${r1(y0)}) rotate(${r1((Math.atan2(sin, cos) * 180) / Math.PI)})" x="${r1(from + w / 2)}" y="${r1(-up - descent)}" font-size="${GLISS_TEXT}" font-style="italic" text-anchor="middle">${esc(q.text)}</text>`,
      from: point(span[0]), to: point(span[1]), half: h / 2 / cos,
    };
  }

  drawOttavas(s, above) {
    const items = s.staff.ottavas.filter((o) => o.type.endsWith('a') === above && o.first < this.end - EPS && o.last > this.start - EPS).map((o) => this.ottavaSpan(s, o));
    // Lines below the staff share one height: 26 is that of the figure, the line lies 4 above its foot.
    const under = (x0, x1) => Math.max(80, s.sky.bottomIn(x0, x1)) + ROW_GAP;
    const foot = above ? 0 : Math.max(...items.map(({ x0, from, x1, closes }) => Math.max(under(x0, from) + 28, under(x0, x1) + 4, closes ? under(x1 - 4, x1 + 4) + 4 + HOOK : 0)));
    // Right before a note that it does not cover, the end of a line above lies higher than that note and its marks.
    const over = ({ x1, next }) => (next - x1 < 2 * SP ? 0.5 * SP - s.sky.topIn(next, next + 1.5 * HEAD_W) - 24 : 0);
    for (const item of items) {
      const { label, x0, from, x1, closes } = item;
      const [y0, y1] = above ? this.outside(s, x0, x1, true, 30, ROW_GAP, Math.max(14, over(item)), null, OCTAVE) : [foot - 28, foot];
      if (!above) { s.sky.add(x0, from, y0, y1, OCTAVE); s.sky.add(x0, x1, y1 - 7, y1 - 1, OCTAVE); if (closes) s.sky.add(x1 - 2, x1 + 2, y1 - 4 - HOOK, y1, OCTAVE); }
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
    const { size, air, drop } = OTTAVA_PARENS;
    const paren = width('accidentalParensLeft') * size;
    const bracket = again ? paren + air : 0;
    return {
      w: w + 2 * bracket,
      draw: (x, y) => {
        const figure = name ? this.glyph(name, x + bracket, y, OTTAVA) : `<text x="${r1(x + bracket)}" y="${r1(y)}" font-size="30" font-style="italic">${type}</text>`;
        const middle = y + ((box('ottavaAlta').y0 + box('ottavaAlta').y1) / 2) * OTTAVA + drop;
        return again ? this.glyph('accidentalParensLeft', x, middle, size) + figure + this.glyph('accidentalParensRight', x + w + 2 * bracket - paren, middle, size) : figure;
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
    let x1 = this.barlineOf(this.bars[this.bars.length - 1]) - 3;
    let next = Infinity;
    if (closes) {
      const stop = Math.min(o.end, this.end);
      const bar = this.bars.find((b) => stop < b.bar.start + b.bar.beats + EPS);
      const barline = this.barlineOf(bar) - 0.3 * SP;
      const more = s.staff.bars[bar.bi].entries.some((e) => !e.hidden && e.at > o.last + EPS);
      const after = this.allEntries().filter((e) => e.at > stop - EPS && e.heads && e.heads.some((h) => h.note.staff === s.staff));
      next = Math.min(x1, ...after.map((e) => this.leftInk(e)));
      const head = Math.max(...covered.flatMap((e) => e.heads.map((h) => e.x + h.dx + h.w)));
      // With too little room between the two notes it ends midway.
      x1 = Math.min(Math.max(more ? this.xAt(stop, true) : barline, head + SP / 2), barline, Math.max(next - SP / 2, (head + next) / 2));
      x1 = Math.max(x1, Math.min(x0 + least, next, barline));
    }
    x0 = Math.min(x0, x1 - least);
    return { x0, from: x0 + w + OTTAVA_GAP, x1, next, closes, label: (y) => draw(x0, y) };
  }

  // ---- marks between and around staves -----------------------------------

  markers(s, pick) {
    const list = [];
    for (const b of this.bars) for (const m of s.staff.bars[b.bi].markers) if (pick(m.el)) list.push(m);
    return list;
  }

  /** How far a dynamic reaches above and below its baseline. */
  dynamicInk(size) {
    if (!size.letters) return [-24 * size.scale, 10 * size.scale];
    if (!size.ink) {
      const boxes = [...size.letters, ...(size.parens ? ['f'] : [])].map((c) => box(`dyn-${c}`, size.scale));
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
    const bars = this.bars.map((b) => [b.x0, b.x1 - DYN_EDGE]);
    // One written at the end of its bar does not lean on the barline.
    const span = (it) => [it.bar ? bars[it.bar][0] + (it.lead ? WORD_EDGE : DYN_EDGE) : -Infinity, bars[it.bar][1] - (it.el.atEnd ? HAIRPIN_EDGE - DYN_EDGE : 0)];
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
        const [lo, hi] = span(it);
        by(it, Math.min(0, hi - inkEnd(it)));
        by(it, Math.max(0, lo - it.x0));
      }
      // Of two too close together the first makes way, up to DYN_GIVE, then the second.
      for (let i = row.length - 2; i >= 0; i -= 1) {
        const it = row[i];
        const over = it.x1 + gap(it, row[i + 1]) - row[i + 1].x0;
        if (over > 0) by(it, -Math.min(over, DYN_GIVE, Math.max(0, it.x0 - span(it)[0])));
      }
      push();
      for (let i = row.length - 1; i >= 0; i -= 1) {
        const it = row[i];
        const next = row[i + 1];
        const [lo, hi] = span(it);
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
   * The heavy line that a text belongs to: the one that it is written over, else
   * one that begins later in its bar, else one that ends where it is written.
   */
  lineOf(s, { at, bar }) {
    const lines = this.spanners.durations.get(s.staff) || [];
    const { start, beats } = this.model.bars[bar];
    return lines.find((q) => q.from < at + EPS && q.to > at + SNAP)
      || lines.find((q) => q.from > at && q.from < start + beats - EPS && !this.shownEntries(s).some((e) => e.at > at - EPS && e.at < q.from + EPS))
      || lines.find((q) => Math.abs(q.to - at) < SNAP);
  }

  /** The mode to improvise in is the name of a heavy line. */
  namesOf(s, l) {
    return this.markers(s, isMode).filter((m) => this.lineOf(s, m) === l).sort((p, q) => p.at - q.at);
  }

  /** Whether a text under a heavy line repeats one over it: written for two voices, where nothing but the line is left of them. */
  repeats(s, m) {
    return !wordsAbove(m.el) && Boolean(this.lineOf(s, m))
      && this.markers(s, (el) => wordsAbove(el) && wordsOf(el) === wordsOf(m.el)).some((q) => Math.abs(q.at - m.at) < SNAP);
  }

  /** Print these names level with their line, where there is neither staff nor ink. Gives back where each of them stands. */
  nameLine(s, l, x0, y) {
    const placed = [];
    for (const m of this.namesOf(s, l)) {
      const { w, svg, h, low } = this.textItem(runsOf(m.el));
      const x = m.at > l.from - EPS ? Math.max(x0, this.xAt(m.at)) : this.xAt(m.at);
      const ink = { x0: x, x1: x + w, y0: y - (h + low) / 2, y1: y + (h + low) / 2 };
      const hits = (q) => q.x0 < ink.x1 + LINE_GAP && q.x1 > ink.x0 - LINE_GAP;
      // Written both over and under the staff it is one name all the same.
      const twice = placed.some((p) => p.words === wordsOf(m.el) && hits(p));
      if (!twice && (ink.x1 > this.wordEnd || s.runs.some((r) => r.lines && hits(r)) || [...s.sky.boxes, ...s.times].some((b) => hits(b) && b.y0 < ink.y1 && b.y1 > ink.y0))) continue; // eslint-disable-line no-continue
      s.attached.add(m);
      if (twice) continue; // eslint-disable-line no-continue
      s.out.push(`<g class="text" transform="translate(${r1(x)} ${r1(y + (h - low) / 2)})">${svg}</g>`);
      const air = RULE_GAP - LINE_GAP; // the line opens so much farther for a name than for other ink
      s.sky.add(ink.x0 - air, ink.x1 + air, ink.y0, ink.y1);
      placed.push({ ...ink, words: wordsOf(m.el) });
    }
    return placed;
  }

  /** Texts that say how many seconds a heavy line lasts share it evenly, each in the middle of its part. */
  placeSeconds(s, l, x0, x1) {
    const from = l.box ? l.box.from : l.from;
    const texts = this.markers(s, isSeconds).filter((m) => m.at > from - EPS && m.at < l.to - EPS).sort((a, b) => a.at - b.at);
    texts.forEach((m, i) => s.centred.set(m, x0 + ((x1 - x0) * (i + 0.5)) / texts.length));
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
    // The line goes on after a name near its start, and ends before one near its end.
    for (const name of this.nameLine(s, l, x0, y)) {
      if (name.x0 < x0 + LINE_NAMED) x0 = name.x1 + RULE_GAP;
      else if (name.x1 + LINE_NAMED > x1) x1 = Math.min(x1, name.x0 - RULE_GAP);
    }
    if (x1 - x0 < LINE_GAP) return;
    let d = `M${r1(x0)} ${r1(y)}`;
    for (const b of [...s.sky.boxes, ...s.times].filter((q) => q.y0 < y + HEAVY / 2 && q.y1 > y - HEAVY / 2 && q.x0 > x0 && q.x1 < x1).sort((p, q) => p.x0 - q.x0)) {
      d += `H${r1(b.x0 - LINE_GAP)}M${r1(b.x1 + LINE_GAP)} ${r1(y)}`;
    }
    this.placeSeconds(s, l, x0, x1);
    s.out.push(`<path class="duration-line" d="${d}H${r1(x1)}" fill="none" stroke="currentColor" stroke-width="${HEAVY}"/>`);
    s.sky.add(x0, x1, y - HEAVY / 2, y + HEAVY / 2);
  }

  /** How far a mark on the dynamics line reaches above and below its middle. */
  levelInk(it) {
    if (it.hairpin) { const half = Math.max(...hairpinBoxes(it).map((b) => b.half)); return [-half, half]; }
    if (it.rule) return [5 - RULE_RISE, 11 - RULE_RISE];
    if (it.word) return wordInk(it.word);
    const [top, bottom] = this.dynamicInk(it.size).map((v) => v + 8);
    if (!it.lead) return [top, bottom];
    const [over, under] = wordInk(it.lead);
    return [Math.min(top, over), Math.max(bottom, under)];
  }

  /** "sub." is one mark with the dynamic that it stands before, on the same baseline. */
  leadDynamics(s, items) {
    for (const { m, above, at } of s.staff.words.filter((w) => w.leads)) {
      if (at > this.end - EPS) s.attached.add(m); // it goes with its dynamic to the next line of music
      const it = items.find((o) => !o.lead && o.above === above && Math.abs(o.at - at) < EPS);
      if (!it) continue; // eslint-disable-line no-continue
      it.lead = this.textItem(runsOf(m.el));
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
      if (!own || own.held || s.attached.has(m)) continue; // eslint-disable-line no-continue
      const word = this.textItem(runsOf(m.el));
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
      if (!levelWord(m.el) || m.placed || s.attached.has(m)) continue; // eslint-disable-line no-continue
      const word = this.fitted(this.textItem(runsOf(m.el)));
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
    const d = it.above ? -1 : 1;
    const farthest = (a, b) => (d * a > d * b ? a : b);
    const outer = (y, b) => farthest(y, it.above ? b.y0 : b.y1);
    const reach = (x0, x1) => farthest(it.above ? 0 : 80, it.above ? s.sky.topIn(x0, x1) : s.sky.bottomIn(x0, x1));
    // The lowest dot of a chord can lie lower than its heads.
    const ink = (x0, x1) => s.dots.reduce((y, k) => (k.x0 < x1 && k.x1 > x0 ? outer(y, k) : y), reach(x0, x1));
    if (it.hairpin) return hairpinBoxes(it).map(({ x0, x1, half }) => ink(x0, x1) + d * (gap + half)).reduce(farthest);
    const [top, bottom] = this.levelInk(it);
    const inner = it.above ? bottom : top;
    const x1 = it.x1 + (it.size ? F_LEAN : 0);
    // Beside a dynamic the number of a tuplet would look like a part of it.
    const beside = it.size ? s.numbers.filter((n) => n.x1 > it.x0 - NUMBER_ASIDE && n.x0 < x1 + NUMBER_ASIDE) : [];
    return beside.reduce(outer, ink(it.x0, x1)) + d * gap - inner;
  }

  /**
   * The heights of the marks on one side of the staff. Those next to each other
   * are one gesture and always level. Others are level where that takes none of
   * them more than DYN_SHARE farther out than it has to go, or more than
   * DYN_NEAR.share for gestures of the same bar or not far away, or DYN_REST with
   * a bar of rest between. The line gets as few steps as that allows; then those
   * with others between them are level too.
   */
  dynamicLine(s, items) {
    const { above } = items[0];
    const d = above ? -1 : 1;
    const gestures = [];
    for (const it of items) {
      const last = gestures[gestures.length - 1];
      if (last && it.x0 - last.x1 < DYN_GESTURE) { last.marks.push(it); last.x1 = Math.max(last.x1, it.x1); } else gestures.push({ x1: it.x1, marks: [it] });
    }
    // A hairpin must not reach in between two notes either: the ink beside it counts, and the head before a dot there.
    // One with a word, wide open at its end, stands `beside` the note it leads to, not under its stem.
    const start = (x) => Math.min(x - SP, ...s.dots.filter((k) => k.x0 < x && k.x1 > x - SP).map((k) => k.x0 - SP));
    const reach = (it) => (it.hairpin ? { ...it, x0: start(it.x0), x1: it.x1 + (it.beside ? -SP / 2 : SP) } : it);
    const rest = above ? -Infinity : 80 + DYN_LINE;
    const deepest = (g, gap) => Math.max(rest, ...g.marks.map((it) => (it.held ? it.held.mid : d * this.dynamicLevel(s, reach(it), gap))));
    // Marks at a beam between two staves have a lowest place too. A gesture that has to go below it is level without them.
    const lowest = (g) => (g.marks.some((it) => it.held) ? Math.min(...g.marks.map((it) => (it.held ? it.held.lowest : this.lowestBetween(s, it)))) : Infinity);
    const parts = gestures.flatMap((g) => (deepest(g, DYN_CLEAR) <= lowest(g) ? [g]
      : [...g.marks.filter((it) => it.held).map((it) => ({ marks: [it], alone: true })), { marks: g.marks.filter((it) => !it.held) }])).filter((g) => g.marks.length);
    for (const g of parts) {
      g.own = g.alone ? g.marks[0].held.mid : deepest(g, DYN_CLEAR);
      g.want = g.own;
      g.need = g.alone ? g.own : deepest(g, DYN_TIGHT);
      g.lowest = lowest(g);
    }
    const staves = this.instrument(s);
    const rests = this.bars.filter(({ bi }) => staves.every((t) => t.staff.bars[bi].entries.every((e) => e.rest)));
    parts.forEach((g, i) => {
      const before = parts[i - 1];
      g.phrase = rests.filter((b) => b.x1 <= g.marks[0].x0).length;
      if (!before || before.alone || g.alone) return;
      const last = before.marks[before.marks.length - 1];
      const sameBar = this.besideGesture(before, g);
      g.bound = sameBar || (g.near && last.hairpin && Boolean(g.marks[0].size));
    });
    for (const g of shareHeights(shareHeights(parts).sort((p, q) => p.want - q.want))) {
      for (const it of g.marks) {
        it.mid = d * g.want;
        it.off = d * (it.mid - this.dynamicLevel(s, it, 0)); // from its own staff's ink
      }
    }
  }

  /**
   * Marks of one height go a little farther out, together, where one of them
   * would touch a corner of the ink beside it. Deeper ink stays beside it.
   */
  clearCorners(s, row) {
    const past = (it) => {
      if (!it.size) return 0;
      const [top, bottom] = this.levelInk(it);
      const ink = s.sky.edge(it.x0 - CORNER, it.x1 + it.size.lean + CORNER, it.above);
      const by = CORNER + (it.above ? it.mid + bottom - ink : ink - it.mid - top);
      return by > 0 && by <= CORNER ? by : 0;
    };
    for (const mid of new Set(row.map((it) => it.mid))) {
      const level = row.filter((it) => it.mid === mid);
      const by = level.some((it) => it.held) ? 0 : Math.max(...level.map(past));
      for (const it of level) { it.mid += it.above ? -by : by; it.off += by; }
    }
  }

  /** Marks whether a gesture is `near` the one before it. Returns whether they are in the same bar. */
  besideGesture(before, g) {
    const [from, to] = [Math.max(...before.marks.map((it) => it.x1)), g.marks[0].x0];
    const sameBar = !this.bars.some((b) => b.size.barlineW && b.x1 > from && b.x1 < to);
    g.near = to - from < DYN_NEAR.gap || sameBar;
    return sameBar;
  }

  /**
   * A dynamic that only grazes deep ink beside its note, above all the
   * accidental of a low note after it, steps aside by the little it takes to
   * stand next to it, if that saves it and its gesture a drop of DYN_DROP, and then
   * by a little more so as not to touch it, where there is room. So does
   * the end of a hairpin that runs on over a barline to a note, on its way there.
   */
  stepAside(s, row) {
    const { above } = row[0];
    const d = above ? -1 : 1;
    const tries = Array.from({ length: DYN_ASIDE }, (_, i) => i + 1).flatMap((n) => [-n, n]);
    const airs = Array.from({ length: BESIDE_INK + 1 }, (_, i) => BESIDE_INK - i);
    const waves = this.waves.map((w) => w.x / s.k);
    const move = (it, by) => { if (!it.hairpin) it.x0 += by; it.x1 += by; };
    const steps = [];
    for (const it of row) {
      if (it.held) continue; // eslint-disable-line no-continue
      const crossed = it.hairpin && it.hairpin.over && it.closes && !it.led && !it.open && this.bars.find((b, i) => i && Math.abs(b.bar.start - it.hairpin.to) < EPS);
      if (crossed) {
        const level = (by) => d * this.dynamicLevel(s, { ...it, x0: it.x0 - SP, x1: it.x1 + by + SP }, DYN_CLEAR);
        const here = level(0);
        const most = Math.max(0, Math.floor(it.x1 - Math.max(crossed.x0 + HAIRPIN_EDGE, it.x0 + HAIRPIN_LEAST)));
        const by = Array.from({ length: most }, (_, i) => -1 - i).find((n) => here - level(n) > DYN_DROP);
        if (by) steps.push({ it, by, here });
      }
      if (!it.size) continue; // eslint-disable-line no-continue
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
      const helps = (n) => here - level(n) > DYN_DROP && fits(n);
      const by = here - least > DYN_DROP && tries.find(helps);
      if (by) steps.push({ it, by: airs.map((air) => by + Math.sign(by) * air).find(helps), here });
    }
    if (!steps.length) return;
    steps.forEach(({ it, by }) => move(it, by));
    this.dynamicLine(s, row);
    if (steps.some(({ it, here }) => here - d * it.mid > DYN_DROP)) return;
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
        const o = { ...it, x0: x1 - (it.x1 - it.x0), x1: x1 + it.size.lean - F_LEAN }; // its own ink, no more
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

  /** From a beat to the middle of the head there, which for a whole note or a breve is wider than others. */
  headMiddle(s, at, scale = 1) {
    const e = s.staff.bars[this.bars[this.barOf(at)].bi].entries.find((q) => q.axis && !q.dx && !q.hidden && Math.abs(q.at - at) < EPS);
    return e ? e.axis : (HEAD_W * scale) / 2;
  }

  /** The dynamics of a staff in this system, each centred on its note. One without a side (`loose`) belongs between the staves, if there is another over this one. */
  dynamicsOf(s) {
    const items = [];
    const add = (mark, at, x, el, above, loose) => {
      const size = dynamicSize(String(el.dynamic), el, mark.scale);
      const cx = x + this.headMiddle(s, at, mark.scale);
      items.push({ mark, home: cx + size.w / 2, x0: cx - size.w / 2, x1: cx + size.w / 2, size, el, at, above, loose, bar: this.barOf(at) });
    };
    const inner = this.instrument(s).indexOf(s) > 0;
    for (const m of this.markers(s, (el) => el.dynamic !== undefined)) {
      const loose = inner && !m.el.placement;
      add(m, m.at, this.xAt(m.at), m.el, loose || m.el.placement === 'above', loose);
    }
    for (const e of this.staffEntries(s)) for (const dynamic of [].concat(e.el.dynamics || [])) add(e, e.at, e.x, { dynamic }, false, false);
    const once = onceEach(items);
    this.leadDynamics(s, once);
    return once;
  }

  /** Where the piece of a hairpin on this line starts and ends by its beats alone. */
  hairpinSpan(h) {
    const opens = h.from >= this.start - EPS;
    const closes = h.underGraces ? h.to < this.end - EPS : h.to <= this.end + EPS;
    return { x0: opens ? this.xAt(h.from, false, true) + 2 : this.x0 + this.preludeW - 10, x1: closes ? this.xAt(h.to, !h.over, true) : this.x1 };
  }

  /** What the marks beside a hairpin leave of it: the one it starts from, and the one it leads to. */
  betweenMarks({ hairpin, x0, x1 }, marks) {
    const inkEnd = (p) => p.x1 + (p.size ? p.size.lean : 0);
    const span = { x0, x1 };
    const near = nearEnd(hairpin);
    // A dynamic that comes only a moment after the start is where a crescendo starts, too.
    const soon = hairpin.type === 'diminuendo' ? near : HAIRPIN_SNAP;
    for (const p of marks) {
      const early = p.at <= hairpin.from + near;
      const late = !early && p.at > hairpin.to - near;
      if (!late && inkEnd(p) > span.x0 - HAIRPIN_AFTER.gap && (p.at <= hairpin.from + soon || p.x0 < span.x0 + 14)) { span.x0 = Math.max(span.x0, inkEnd(p) + HAIRPIN_AFTER.gap); span.head = p; }
      if (!early && p.x0 < span.x1 + HAIRPIN_BEFORE.gap && (late || (p.word && p.x1 > span.x1 - 24 && p.x0 > span.x0 + 10))) { span.x1 = Math.min(span.x1, p.x0 - HAIRPIN_BEFORE.gap); span.tail = p; }
    }
    return span;
  }

  /**
   * How long the piece of a hairpin on this line can be beside the given dynamics.
   * One that starts here may do so early (see fitHairpins): from the hairpin
   * `before`, the barline or the dynamic there, which may step aside.
   */
  hairpinRoom(hairpin, marks, before) {
    this.useStaff(this.staves[hairpin.staff.index]);
    const row = marks.filter((m) => m.at > this.start - EPS && m.at < this.end - EPS).sort((a, b) => a.at - b.at).map((m) => {
      const size = dynamicSize([].concat(m.el.dynamic ?? m.el.dynamics).join(''), m.el, m.scale);
      const cx = this.xAt(m.at) + this.headMiddle(this.staves[hairpin.staff.index], m.at, m.scale);
      return { at: m.at, bar: this.barOf(m.at), size, home: cx + size.w / 2, x0: cx - size.w / 2, x1: cx + size.w / 2 };
    });
    const { x0, x1, head, tail } = this.betweenMarks({ hairpin, ...this.hairpinSpan(hairpin) }, row);
    const end = this.offBarline(x1) + (tail ? HAIRPIN_BEFORE.gap - HAIRPIN_BEFORE.least : 0);
    if (hairpin.from < this.start - EPS) return end - x0;
    const after = (p) => p.x1 + p.size.lean + HAIRPIN_AFTER.least;
    const left = head || row.findLast((p) => p !== tail && after(p) <= x0);
    const bi = this.barOf(hairpin.from);
    const earliest = Math.max(
      bi ? this.bars[bi].x0 + HAIRPIN_EDGE : this.x0 + this.preludeW - 10,
      left ? after(left) - this.asideRoom(left, -1, row) : -Infinity,
      before && before.to > this.start + EPS ? this.hairpinSpan(before).x1 + HAIRPIN_APART : -Infinity,
    );
    return end - Math.min(x0, earliest);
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
   * One that is to hold a word needs more, and ends before the next note after its
   * stop, unless there is no such room.
   */
  fitHairpins(hairpins, marks) {
    const inkEnd = (p) => p.x1 + (p.size ? p.size.lean : 0);
    const row = hairpins.map((h) => {
      const { x0, x1, head, tail } = this.betweenMarks(h, marks);
      const it = { ...h, x0, x1: this.offBarline(x1), least: (this.holdsWord(h) && h.hairpin.least) || HAIRPIN_LEAST, led: Boolean(tail) };
      if (this.offBarline(x0, 1) < it.x1 - HAIRPIN_LEAST) it.x0 = this.offBarline(x0, 1);
      const first = this.bars.findLast((b, i) => i && b.x0 < x0);
      const last = this.bars.find((b) => b.x1 > it.x1);
      it.walls = [first ? first.x0 + HAIRPIN_EDGE : this.x0 + this.preludeW - 10, this.offBarline(last ? last.x1 : this.x1)];
      const note = this.holdsWord(h) && h.closes && nextNote(this.staffEntries(this.staves[h.hairpin.staff.index]), h.to);
      if (note) it.walls.push(note.x - STEM_CLEAR);
      it.left = head || marks.findLast((p) => p !== tail && inkEnd(p) <= x0);
      it.right = tail || marks.find((p) => p !== head && p.x0 >= x1);
      return it;
    });
    row.slice(1).forEach((it, i) => this.shareNote(row[i], it));
    // The earliest end and the latest start that leave every one its least length.
    const measure = () => {
      row.forEach((it, i) => {
        it.low = Math.max(it.walls[0], i ? row[i - 1].soonest + HAIRPIN_APART : -Infinity, it.left ? inkEnd(it.left) + HAIRPIN_AFTER.least : -Infinity);
        it.soonest = it.low + it.least;
      });
      [...row].reverse().forEach((it, i, all) => {
        it.high = Math.min(...it.walls.slice(1), i ? all[i - 1].latest - HAIRPIN_APART : Infinity, it.right ? it.right.x0 - HAIRPIN_BEFORE.least : Infinity);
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
    if (row.some((it) => it.low > it.latest)) { row.forEach((it) => it.walls.splice(2)); measure(); }
    if (row.some((it) => it.low > it.latest)) { row.forEach((it) => { it.least = HAIRPIN_LEAST; }); measure(); }
    row.forEach((it, i) => {
      it.x0 = Math.max(it.low, i ? row[i - 1].x1 + HAIRPIN_APART : -Infinity, Math.min(it.x0, it.latest));
      it.x1 = Math.max(it.x0 + HAIRPIN_CRUMB, Math.min(it.high, Math.max(it.x1, it.x0 + it.least)));
      it.beside = it.x1 > it.walls[2] - EPS;
    });
    return row;
  }

  /** Two hairpins that rise and fall on one held note share its room evenly, where one of them would be too short to read. */
  shareNote(a, b) {
    if (Math.min(a.x1 - a.x0, b.x1 - b.x0) >= HAIRPIN_LEAST || a.hairpin.type === b.hairpin.type || a.left !== b.left || !(a.opens && b.closes)) return;
    const [from, to] = [a.hairpin.from + SNAP, b.hairpin.to - SNAP];
    if (b.hairpin.from > a.hairpin.to + 0.25 || !b.hairpin.staff.bars.some((bar) => bar.entries.some((e) => !e.rest && e.at < from && e.at + e.dur > to))) return;
    const middle = (a.x0 + b.x1) / 2;
    a.x1 = middle - HAIRPIN_APART / 2;
    b.x0 = middle + HAIRPIN_APART / 2;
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
    if (!size.letters || size.parens || lead) return [{ x0, x1: x1 + size.lean, half: Math.max(...this.levelInk({ size, lead }).map(Math.abs)) }];
    let x = x0 - box(`dyn-${size.letters[0]}`, size.scale).x0;
    return size.letters.flatMap((c) => {
      const b = box(`dyn-${c}`, size.scale);
      const [left, right, up, down] = [x + b.x0, x + b.x1, Math.abs(b.y0 + 8), Math.abs(b.y1 + 8)];
      x += dynamicAdvance(c) * size.scale;
      const hook = left + ((right - left) * 2) / 3;
      return c === 'f' ? [{ x0: left, x1: hook, half: down }, { x0: hook, x1: right, half: up }] : [{ x0: left, x1: right, half: Math.max(up, down) }];
    });
  }

  /**
   * A hairpin with dynamics inside, which never cut it in two. One in the last third
   * towards the open end stands in the opening. A diminuendo starts from one near its
   * start. Any other, or one that would open it too far, stands between the notes and
   * the hairpin (`inner`): a crescendo that went no farther than to a dynamic would
   * say something else.
   */
  aroundDynamics(hairpin, items) {
    const inkEnd = (p) => p.x1 + p.size.lean;
    const inside = (o) => o.size && !o.held && o.above === hairpin.above && o.x0 < hairpin.x1 && inkEnd(o) > hairpin.x0;
    let it = hairpin;
    for (const p of hairpin.held ? [] : items.filter(inside)) {
      const past = { ...it, x0: Math.max(it.low, Math.min(it.x0, p.x0 - INSIDE.end)), x1: Math.min(it.high, Math.max(it.x1, inkEnd(p) + INSIDE.end)) };
      const roomy = [past, it].find((q) => this.mouthFor(q, p) <= HAIRPIN_WIDEST);
      const later = { ...it, x0: inkEnd(p) + HAIRPIN_AFTER.gap };
      if (roomy) {
        p.within = true;
        it = { ...roomy, open: Math.max(it.open || 0, this.mouthFor(roomy, p)) };
      } else if (it.hairpin.type === 'diminuendo' && this.mouthFor(it, p) && later.x1 - later.x0 >= HAIRPIN_LEAST) it = later;
      else p.inner = true;
    }
    return it;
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
    Object.assign(it, { open, inside: { x, drop: -(top + bottom) / 2, svg: this.textItem(runsOf(m.el)).svg } });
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
      const whole = this.aroundDynamics(it, items);
      this.holdWord(s, whole);
      items.push(whole);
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
    for (const { line: row } of rows) if (row.length) { this.dynamicLine(s, row); this.stepAside(s, row); this.clearCorners(s, row); }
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
      s.sky.add(x, x + word.w, y + word.low - word.h, y + word.low, ink);
    };
    if (it.word) { write(it.word, it.x0); return; }
    if (it.lead) write(it.lead, it.x0);
    const x0 = it.x0 + (it.lead ? it.lead.w + WORD_GAP : 0);
    const { niente, scale, left, parens } = it.size;
    if (niente) s.out.push(this.letters(it.el.dynamic, x0, mid + niente.half, niente.px, { attrs: ' class="dynamic"', italic: niente.italic, bold: niente.bold }));
    else if (it.size.text) s.out.push(`<text class="dynamic" x="${r1(x0 + left)}" y="${r1(y)}" font-size="${r1(32 * scale)}" font-weight="bold" font-style="italic">${esc(it.el.dynamic)}</text>`);
    else {
      let x = x0 + left - box(`dyn-${it.size.letters[0]}`, scale).x0;
      s.out.push(`<g class="dynamic" data-dynamic="${esc(it.el.dynamic)}">${it.size.letters.map((c) => { const g = this.glyph(`dyn-${c}`, x, y, scale); x += dynamicAdvance(c) * scale; return g; }).join('')}</g>`);
    }
    const [top, bottom] = this.dynamicInk(it.size);
    if (parens) s.out.push(this.parens({ scale: DYNAMIC_PARENS.scale * scale, w: DYNAMIC_PARENS.w * scale, x0: 0, x1: it.size.w, y0: y + top, y1: y + bottom }, x0, 'mark'));
    s.sky.add(x0, it.x1, y + top, y + bottom, ink);
  }

  /**
   * Text as the song breaks it: the last line stands on the baseline. An item
   * is `h` high, of which `low` is under the baseline, and `side` wider than
   * its text on both sides.
   */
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
      if (i) up += Math.max(rows[i].h - rows[i].low + rows[i - 1].low + 4, ...full[i].filter((r) => !r.glyph).map((r) => LEADING * textSize(r.size)));
    }
    return { w, ...this.boxed(svg, w, up + rows[0].h - rows[0].low, rows[rows.length - 1].low, enclosure) };
  }

  /** A rectangle round a text, if it has one. */
  boxed(parts, w, top, low, enclosure) {
    if (!enclosure) return { h: top + low, low, side: 0, svg: parts.join('') };
    const foot = low + 8; // the descenders have air under them too
    return { h: top + BOX_TEXT_AIR + foot + 2, low: foot + 1, side: BOX_TEXT_AIR + 1, svg: parts.join('') + this.frame(-BOX_TEXT_AIR, -top - BOX_TEXT_AIR, w + 2 * BOX_TEXT_AIR, top + BOX_TEXT_AIR + foot) };
  }

  frame(x, y, w, h) { return `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" fill="none" stroke="currentColor" stroke-width="${this.pen.staff}"/>`; }

  /** A rehearsal letter in the middle of its box, which is a square unless the letters are wider. */
  rehearsalItem({ rehearsal, size: type = TYPE.letter, bold = true }) {
    const text = String(rehearsal);
    const size = textSize(type);
    const w = textWidth(text, size, { bold });
    const top = size * CAPITAL;
    const air = Math.max(LETTER_AIR.least, LETTER_AIR.share * size);
    const side = air + Math.max(0, top - w) / 2;
    return { framed: true, w, h: top + 2 * air + 2, low: air + 1, side: side + 1, svg: this.letters(text, 0, 0, size, { bold }) + this.frame(-side, -top - air, w + 2 * side, top + 2 * air) };
  }

  /** An item made as small as it takes to fit into one line of music. */
  fitted(item) {
    const k = (this.wordEnd - this.x0) / (item.w + 2 * item.side);
    if (k >= 1) return item;
    const [w, h, low, side] = [item.w, item.h, item.low, item.side].map((v) => v * k);
    return { framed: item.framed, w, h, low, side, svg: `<g transform="scale(${Math.floor(k * 1000) / 1000})">${item.svg}</g>` };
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
    let low = DESCENT;
    const stems = []; // which reach higher than the words beside them
    let enclosure = false;
    let air = 0; // to leave after a note
    let ink = { x1: 0, end: '' }; // the last letter so far
    let note = null;
    const nameOf = (r) => TEXT_GLYPHS[r.glyph] || r.glyph;
    const isSign = (r) => Boolean(r && r.glyph) && Object.values(SIGNS).includes(nameOf(r));
    // A sign with a blank of its own before it stands at its letter all the same.
    const inked = measureRuns(runs.filter((r, i) => r.glyph || r.text.trim() || !isSign(runs[i + 1])));
    const words = inked.find((r) => !r.glyph && r.text.trim());
    for (const r of inked) {
      if (r.kind !== 'dot') x += air;
      air = 0;
      if (isSign(r)) {
        const own = textSize(r.size, 4);
        const from = x && x + LETTER_GAP * own;
        const sign = this.sign(nameOf(r), from, 0, own, words && words.px);
        parts.push(sign.svg);
        x = from + width(nameOf(r)) * signScale(own);
        top = Math.max(top, sign.top);
      } else if (r.kind === 'note') {
        const b = box(r.name);
        if (ink.end === '=') x += NOTE_AIR;
        else if (ink.end && !/[([]/.test(ink.end)) x = Math.max(x, ink.x1 + NOTE_APART);
        parts.push(this.glyph(r.name, x - b.x0 * r.scale, -b.y1 * r.scale, r.scale));
        stems.push({ x0: x + STEM_IN * r.scale, x1: x + (b.x1 - b.x0) * r.scale, h: (b.y1 - b.y0) * r.scale });
        x = stems[stems.length - 1].x1;
        note = r;
        air = NOTE_AIR;
        ink = { x1: x, end: '' };
      } else if (r.kind === 'dot') {
        const k = note ? note.scale : 1;
        x += DOT_AIR * k;
        parts.push(this.glyph('metAugmentationDot', x, -box(note ? note.name : 'metNoteQuarterUp').y1 * k, k));
        x += width('metAugmentationDot') * k;
        air = NOTE_AIR;
      } else if (r.kind === 'dash') {
        const y = -r.px * CAPITAL / 2;
        parts.push(line(x + 0.1 * r.px, y, x + 0.4 * r.px, y, 0.06 * r.px));
        x += r.px / 2;
      } else if (r.glyph) {
        const name = nameOf(r);
        const size = Math.min(r.px, SYMBOL_MOST * SP);
        top = Math.max(top, size * 0.72);
        if (GLYPHS[name]) {
          const k = /^ottava/.test(name) ? OTTAVA : size / 40 * (/segno|coda/.test(name) ? 0.7 : 1);
          const b = box(name);
          const y = /^(accidental|notehead)/.test(name) ? -size * 0.3 : /segno|coda/.test(name) ? -b.y1 * k : 0;
          const pad = /^arrowhead/.test(name) ? size * 0.156 : 0; // clear on both sides, on top of the space the text has
          parts.push(this.glyph(name, x + pad - b.x0 * k, y, k));
          x += (b.x1 - b.x0) * k + (2 * pad || 4);
          top = Math.max(top, -(b.y0 * k + y));
        }
      } else {
        const text = r.text.replace(/\s+/g, ' ');
        const shown = text.trimEnd();
        if (r.enclosure) enclosure = true;
        if (shown) {
          ink = { x1: x + textWidth(shown, r.px, r), end: shown.slice(-1) };
          top = Math.max(top, r.px * 0.72);
          low = Math.max(low, DESCENT + (r.px - 2 * SP) * DESCENDER);
        }
        parts.push(this.letters(text, x, 0, r.px, { italic: r.italic, bold: r.bold }));
        x += textWidth(text, r.px, r);
      }
    }
    const h = top + low;
    top = Math.max(top, ...stems.map((n) => n.h));
    return { w: x, ...this.boxed(parts, x, top, low, enclosure), ...(stems.length && !enclosure ? { stems, wordsH: h } : {}) };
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
      // Dashes of the tempo lead to a mark of the tempo rather than to other words in its place.
      if (next && next.layer < LAYER.tempo && this.layer([r]) === LAYER.tempo) next = marks.find((t) => t.above && t.layer === LAYER.tempo && Math.abs(t.m.at - next.m.at) < EPS) || next;
      if (word) r.x = r.l.head === r.l ? word.x1 + RULE_GAP : Math.max(r.x, word.x1 + RULE_GAP);
      if (next) {
        // The next word gives way a little; if that is not enough it takes a line of its own.
        const by = Math.max(0, (word ? word.x1 + SP / 2 : r.x) - next.x);
        if (by > 2 * SP || next.x1 + by > this.wordEnd + EPS) next = undefined;
        else {
          next.x += by; next.x1 += by;
          // Up to a word on the beat where they stop, over whatever barline and signatures stand between.
          const stop = !r.l.end && next.m.at < r.l.to + SNAP ? Infinity : r.x1;
          r.x1 = Math.min(stop, next.x - RULE_GAP);
        }
      }
      const sign = marks.find((t) => t.m === r.l.octave);
      if (sign) r.x = Math.max(r.x, sign.x1 + RULE_GAP);
      const joined = rows.filter((row) => row.includes(word) || row.includes(next) || row.includes(sign) || row.some((t) => t.l && t.l.head === r.l.head));
      joined.forEach((row) => rows.splice(rows.indexOf(row), 1));
      const crumb = !word && !(r.opens && r.closes) && (r.x1 - r.x < RULE_CRUMB || (!next && !r.opens && r.l.to - this.start <= LINE_LEAST));
      rows.push([...joined.flat(), ...((r.x1 - r.x >= SP && !crumb) || r.l.begin || r.l.end ? [r] : [])]);
      r.x1 = Math.max(r.x1, r.x + 12);
    }
    return rows.filter((row) => row.length);
  }

  /** The layer of a row: that of its tempo mark, if it has one, else that of its outermost part. */
  layer(row) {
    const layers = row.map((t) => (t.item ? t.layer : t.l.octave ? LAYER.sign : Math.max(LAYER.line, t.l.head.word ? layerOf(t.l.head.word.el) : isHeading(t.l) ? LAYER.tempo : 0)));
    const tempo = layers.filter((n) => n >= LAYER.tempo);
    return tempo.length ? Math.min(...tempo) : Math.max(...layers);
  }

  /**
   * The rows of one side in the order from the staff outward. In one layer they
   * read from the top down as the song has them, but above the staff a text of a
   * later note comes under a wide one from before. A later word of tempo goes over
   * the one before it, "rit." over "a tempo", as long as that has no metronome mark.
   */
  stacked(rows) {
    const list = rows.map((row) => {
      const first = row.filter((t) => t.item).sort((p, q) => p.m.at - q.m.at || p.n - q.n)[0];
      const layer = this.early(row, rows) ? LAYER.sign + 0.5 : this.layer(row);
      return { row, layer, ruled: row.some((t) => !t.item), at: first ? first.m.at : 0, n: first ? first.n : 0 };
    });
    const isSign = (r) => r.layer === LAYER.sign;
    const reading = (p, q) => (Math.abs(p.at - q.at) < EPS ? p.n - q.n : p.at - q.at);
    if (!list.length || !list[0].row[0].above) return list.sort((p, q) => isSign(q) - isSign(p) || p.ruled - q.ruled || q.layer - p.layer || reading(p, q)).map((r) => r.row);
    const passes = (r, q) => r.layer === LAYER.tempo && r.at > q.at + EPS && !q.row.some((t) => t.item && overTime(t.m.el));
    const out = [];
    for (const r of list.sort((p, q) => p.layer - q.layer || p.ruled - q.ruled || reading(p, q))) {
      const over = out.findIndex((q) => q.layer === r.layer && q.ruled === r.ruled && meet(q.row, r.row) && !passes(r, q));
      out.splice(over < 0 ? out.length : over, 0, r);
    }
    return out.map((r) => r.row);
  }

  /** Whether a lone word of tempo would leave its note only because the texts of a note before it are so wide. */
  early(row, rows) {
    if (row.length > 1 || !row[0].item || row[0].layer !== LAYER.tempo) return false;
    const under = rows.filter((q) => q !== row && this.layer(q) < LAYER.tempo && this.layer(q) > LAYER.sign && meet(q, row));
    return under.length > 0 && under.every((q) => q.every((t) => t.item && t.m.at <= row[0].m.at - OWN_NOTE + EPS));
  }

  /**
   * Texts on one side of the staff that belong on one line: above it the marks of
   * the tempo in one bar, or that follow each other closely, and those that would
   * stand nearly level, as far as they are marks of the tempo or in one bar.
   */
  lineUp(s, rows) {
    const above = rows.length > 0 && rows[0][0].above;
    const barsOf = (row) => row.flatMap((t) => (t.item ? [t.x] : [t.x, t.x1])).map((x) => this.bars.findIndex((b) => x < b.x1));
    const oneBar = (p, q) => barsOf(p).some((b) => barsOf(q).includes(b));
    // Dashes lead to the mark of the tempo on the beat where they end, wherever its bar begins.
    const leads = (p, q) => p.some(({ l }) => l && q.some((t) => t.item && t.layer === LAYER.tempo && t.m.at >= l.to - 0.5 && t.m.at <= l.to + 1));
    const nextBars = (p, q) => Math.min(...barsOf(q)) - Math.max(...barsOf(p)) === 1;
    const near = (p, q) => oneBar(p, q) || leads(p, q) || Math.min(...q.map((t) => t.x)) - Math.max(...p.map((t) => t.x1)) < NEXT_TO;
    const named = (row) => row.some((t) => t.item && isTitle(t.m.el)); // the name of a movement has a line of its own
    const marked = (row) => row.some((t) => t.item && overTime(t.m.el));
    // "In time" is a word of the tempo beside a metronome mark, otherwise one of how to play.
    const returns = (row) => row.length === 1 && Boolean(row[0].item) && isReturn(row[0].m.el) && rows.some((q) => marked(q) && q.some((t) => t.item && Math.abs(t.m.at - row[0].m.at) < ON_MARK));
    const ofTempo = (row) => above && ([LAYER.tempo, LAYER.heading].includes(this.layer(row)) || returns(row)) && !named(row);
    const bend = (row) => row.every(isPlainLine); // it goes with its notes, not with a text
    const free = (row) => !bend(row) && ![LAYER.sign, LAYER.boxed, LAYER.letter].includes(this.layer(row)) && !rows.some((q) => q !== row && this.layer(q) <= this.layer(row) && meet(q, row));
    const alone = new Map(rows.filter(free).map((row) => [row, this.placeRow(s, row)]));
    const level = (p, q) => alone.has(p) && alone.has(q) && !meet(p, q, [...p, ...q].every(isBracket) ? 0 : TEXT_APART) && Math.abs(alone.get(p) - alone.get(q)) <= (ofTempo(p) && ofTempo(q) && nextBars(p, q) ? LEVEL_TEMPO : LEVEL);
    const lines = [];
    const start = (row) => Math.min(...row.map((t) => t.x));
    const late = (row) => Math.min(...row.map((t) => t.late || 0));
    const modulates = (row) => row.some((t) => t.item && isModulation(t.m.el));
    for (const row of [...rows].sort((p, q) => start(p) - start(q) || returns(p) - returns(q) || this.layer(p) - this.layer(q) || modulates(q) - modulates(p) || late(p) - late(q))) {
      if (named(row)) { lines.push(row); continue; } // eslint-disable-line no-continue
      const tempo = ofTempo(row) ? lines.filter(ofTempo) : [];
      const host = tempo.find((q) => near(q, row) && this.follows(row, q, oneBar(q, row) ? TEXT_APART : BARS_APART))
        || lines.find((q) => !named(q) && tempo.includes(q) !== near(q, row) && level(q, row));
      if (host) host.push(...row); else lines.push(row);
    }
    lines.filter(bend).flat().forEach((t) => this.clearOfWords(t, lines.flat().filter((o) => o.item)));
    return lines;
  }

  /**
   * A plain line that a text covers in part would look like a line under or over
   * those words. It begins behind them, or ends before them, if more than a crumb of it is left.
   */
  clearOfWords(t, words) {
    const covers = (o) => o.x < t.x1 + RULE_GAP && o.x1 > t.x - RULE_GAP;
    const x = Math.max(t.x, ...words.filter((o) => covers(o) && o.x <= t.x).map((o) => o.x1 + RULE_GAP));
    const x1 = Math.min(t.x1, ...words.filter((o) => covers(o) && o.x > t.x).map((o) => o.x - RULE_GAP));
    if (x1 - x >= RULE_CRUMB) Object.assign(t, { x, x1 });
  }

  /**
   * Whether a row can stand behind another one, on its line. Dashes before it, or
   * else its first word, give way a little for that. The words of a heading come
   * close to their metronome mark. At the end of the line both move left, also
   * where the words would have stood clear of the mark but for that end.
   */
  follows(row, before, apart) {
    const [word, next] = [...row].sort((p, q) => p.x - q.x);
    const last = [...before].sort((p, q) => q.x1 - p.x1)[0];
    const beside = this.besideMark(word, before);
    const stop = word.x - RULE_GAP;
    if (word.item && !last.item && !last.l.end && last.x1 > stop && last.x1 < stop + GIVE_WAY && stop - last.x >= SP) last.x1 = stop;
    const from = Math.max(...before.map((t) => t.x1 + (t.item ? t.item.side : 0)));
    // A text gives way as far again as the one before it had to.
    const most = beside ? Infinity : GIVE_WAY + Math.max(0, word.by || 0) + (last.moved || 0);
    // As far apart as marks of two bars if that is within reach, else as near as `apart`.
    const least = last.item ? apart : TEXT_APART;
    const wide = last.item && word.item ? headGap(last.m.el, word.m.el) : BARS_APART;
    const shift = (t, by) => Object.assign(t, { x: t.x + by, x1: t.x1 + by });
    const mark = beside || (word.pushed > 0 && before.find((t) => t.item && overTime(t.m.el) && t.m.at < word.m.at && this.columnFor(t.m.at).b === this.columnFor(word.m.at).b));
    if (mark && !next && last.item) {
      const by = from + wide - word.x;
      const over = Math.max(0, word.x1 + by - this.wordEnd);
      const pair = before.filter((t) => t.x >= mark.x - EPS);
      const rest = before.filter((t) => !pair.includes(t));
      const room = pair.every((t) => t.item) && mark.x - over >= Math.max(this.x0, ...rest.map((t) => t.x1 + BARS_APART));
      if ((beside && by < 0 && word.layer === LAYER.heading) || (over && room)) {
        pair.forEach((t) => shift(t, -over));
        shift(word, by - over);
        return true;
      }
    }
    for (let gap = last.item ? wide : least; gap > least - EPS; gap -= 0.3 * SP) {
      if (!meet(before, row, gap)) return true;
      const by = from + gap - word.x;
      const x = word.x1 + by + (next && !next.item ? RULE_GAP : TEXT_APART);
      const fits = word.item && by <= most && word.x1 + by <= this.wordEnd + EPS && !(next && (next.item ? next.x : next.x1 - SP) < x);
      if (fits) {
        shift(word, by);
        word.moved = by;
        if (next && !next.item) next.x = Math.max(next.x, x);
        return true;
      }
    }
    return false;
  }

  /**
   * The metronome mark over the first note of its bar that a text belongs to the
   * right of, however wide that is.
   */
  besideMark(word, before) {
    return word.item && before.find((t) => t.item && t.opens && overTime(t.m.el)
      && standsBeside(word.m.el, word.late, t.m) && this.columnFor(word.late).b === t.opens);
  }

  /** The hooks of a rule, as [x, down]. */
  hooks({ l, x, x1, opens, closes }) {
    return [opens && [x, l.begin], closes && [x1, l.end]].filter((h) => h && (h[1] === 'up' || h[1] === 'down')).map((h) => [h[0], h[1] === 'down']);
  }

  /** One baseline for a row, clear of all ink above or below the staff. Another row of texts may be nearer, `pad`, than notes and marks. */
  placeRow(s, row, pad = row[0].above && this.layer(row) >= LAYER.tempo ? 9 : 7) {
    const { above } = row[0];
    const clear = Math.max(pad, WORD_CLEAR);
    const wants = [];
    const most = (ys) => (above ? Math.min(...ys) : Math.max(...ys));
    const out = above ? -1 : 1;
    const ink = (x0, x1) => {
      const ys = s.ledgers.filter((q) => q.x1 > x0 && q.x0 < x1).map((q) => q.y);
      return most([above ? s.sky.topIn(x0, x1) : s.sky.bottomIn(x0, x1), ...ys.map((y) => y + 2 * out)]);
    };
    const notes = [...s.sky.boxes.filter((b) => !b.row), ...s.dots];
    const edges = (boxes) => boxes.map((b) => (above ? b.y0 : b.y1) + clear * out);
    /** The baseline of an item whose ink ends at `y`. */
    const baseline = ({ h, low }, y) => (above ? y - low : y + h - low);
    for (const t of row) {
      if (t.item) {
        const [x0, x1] = [t.x - t.item.side, t.x1 + t.item.side];
        const { framed } = t.item; // its frame keeps the distance that words have
        wants.push(baseline(t.item, most([ink(x0, x1) + (framed ? clear : pad) * out, ...edges(notes.filter((b) => b.x0 < x1 && b.x1 > x0))])));
        wants.push(above ? -WORD_RISE - (framed ? t.item.low : 0) : baseline(t.item, 80 + WORD_DROP));
      } else {
        const far = (x0, x1, reach) => most([above ? 0 : 80, ink(x0, x1), ...s.dots.filter((b) => b.x0 < x1 && b.x1 > x0).map((b) => (above ? b.y0 : b.y1))]) + reach * out + riseOf(t);
        const passed = t.l.dash === 'solid' ? [] : s.sky.boxes.filter((b) => (b.row || b.octave) && b.x0 < t.x1 && b.x1 > t.x);
        wants.push(...passed.map((b) => (above ? b.y0 : b.y1) + (b.rule || b.octave ? RULES_APART : RULE_WORDS) * out + riseOf(t)));
        wants.push(far(t.x, t.x1, RULE_CLEAR), ...this.hooks(t).filter((h) => h[1] === above).map((h) => far(h[0] - 4, h[0] + 4, RULE_CLEAR + HOOK)));
      }
    }
    if (above) wants.push(this.layer(row) >= LAYER.tempo ? -23 : -15);
    // Dashes alone stand where they would with their word: any nearer they look like one more line of the staff.
    if (row.every((t) => t.l && t.l.dash !== 'solid')) wants.push(above ? -WORD_RISE : 80 + WORD_DROP + 0.72 * textSize());
    if (row.every(isBracket)) wants.push(PEDAL_LINE);
    const base = most(wants);
    // Words that would run right into the ink of the next note stand clear over it (or under it), and so do
    // those that would begin right at the dots of the one before, or so near a text of another row that both read as one.
    const level = (b, item) => b.y0 < base + item.low && b.y1 > base + item.low - item.h;
    const beside = row.filter((t) => t.item).flatMap((t) => {
      const { x, x1, item } = t;
      const apart = (b) => (b.bar === (t.m && this.barOf(t.m.at)) ? TEXT_APART : BARS_APART);
      return [
        ...edges([
          ...s.sky.boxes.filter((b) => !b.label && b.x0 > x1 - 2 && b.x0 < x1 + WORD_AIR && level(b, item)),
          ...s.dots.filter((b) => b.x1 < x + 2 && b.x1 > x - WORD_AIR && level(b, item)),
        ]),
        ...s.sky.boxes.filter((b) => b.bar !== undefined && b.x0 < x1 + apart(b) && b.x1 > x - apart(b) && level(b, item)).map((b) => (above ? b.y0 : b.y1) + pad * out),
      ].map((y) => baseline(item, y));
    });
    return most([base, ...beside]);
  }

  drawRule(s, t, base, tag = LABEL) {
    const y = base - riseOf(t);
    const weight = this.pen.staff;
    const hooks = this.hooks(t).map(([x, down]) => line(x, y, x, y + (down ? HOOK : -HOOK), weight) + (s.sky.add(x - 2, x + 2, y - (down ? 0 : HOOK), y + (down ? HOOK : 0), tag) || ''));
    s.out.push(line(t.x, y, t.x1, y, weight, t.l.dash === 'solid' ? '' : dashes(t.x1 - t.x)) + hooks.join(''));
    s.sky.add(t.x, t.x1, y - 3, y + 3, tag);
  }

  drawRow(s, row, base = this.placeRow(s, row)) {
    const kind = row[0].above && this.layer(row) >= LAYER.tempo ? HEADING : ROW;
    for (const t of row) {
      if (t.item) {
        const tag = { ...kind, bar: t.m && this.barOf(t.m.at) };
        const { h, low, stems = [], wordsH = h } = t.item;
        s.out.push(`<g class="${t.name}" transform="translate(${r1(t.x)} ${r1(base)})">${t.item.svg}</g>`);
        s.sky.add(t.x - t.item.side, t.x1 + t.item.side, base + low - wordsH, base + low, tag);
        for (const n of stems) s.sky.add(t.x + n.x0 - WORD_AIR, t.x + n.x1 + WORD_AIR, base - n.h, base, tag);
      } else this.drawRule(s, t, base, RULE);
    }
  }

  /**
   * An asterisk belongs to a note. Over the staff it goes to the nearest free place
   * straight over the head or right beside it, under a slur too. Says if there is one.
   */
  placeAsterisk(s, m) {
    const { b, col } = this.columnFor(m.at);
    const e = wordsAbove(m.el) && col !== undefined && this.staffEntries(s).find((q) => !q.rest && Math.abs(q.at - b.bar.start - b.size.cols[col].beat) < EPS);
    if (!e) return false;
    const item = this.textItem(runsOf(m.el));
    const [{ px }] = measureRuns(runsOf(m.el));
    const h = (ASTERISK.top - ASTERISK.bottom) * px;
    const head = e.heads.reduce((p, q) => (q.y < p.y ? q : p));
    const left = e.x + head.dx;
    const over = s.held.get(e);
    const places = over ? [[over.x0 - ASTERISK_AIR - item.w, over.y1]] : [[left + (head.w - item.w) / 2, head.y - head.r], [Math.max(...e.heads.map((q) => e.x + q.dx + q.w)) + ASTERISK_AIR, head.y]];
    const ink = [...s.sky.boxes, ...s.dots, ...s.ledgers.map(({ x0, x1, y }) => ({ x0, x1, y0: y, y1: y }))];
    const hits = (x, y) => x + item.w > b.x1 || ink.some((q) => q.x0 < x + item.w + ASTERISK_AIR && q.x1 > x - ASTERISK_AIR && q.y0 < y + ASTERISK_AIR && q.y1 > y - h - ASTERISK_AIR);
    for (let lift = ASTERISK_AIR; lift < ASTERISK_LIFT; lift += 0.1 * SP) {
      for (const [x, from] of places) {
        const y = Math.min(0, from) - lift;
        if (hits(x, y)) continue; // eslint-disable-line no-continue
        s.out.push(`<g class="text" transform="translate(${r1(x)} ${r1(y + ASTERISK.bottom * px)})">${item.svg}</g>`);
        s.sky.add(x, x + item.w, y - h, y, ROW);
        return true;
      }
    }
    return false;
  }

  /**
   * The texts of a staff in rows. Those below and the inner ones above are drawn;
   * the marks of the tempo wait in `s.outerTexts` for what else stands over the staff.
   */
  drawTexts(s) {
    const items = [];
    for (const m of this.markers(s, (el) => (el.text !== undefined || el.expression !== undefined || el.tempoChange !== undefined) && !isHeading(el))) {
      if (m.sign || s.attached.has(m) || s.level.has(m) || this.repeats(s, m) || (isAsterisk(m.el) && this.placeAsterisk(s, m))) continue; // eslint-disable-line no-continue
      items.push({ m, item: this.fitted(this.textItem(runsOf(m.el))), above: wordsAbove(m.el) });
    }
    const marks = items.map(({ m, item, above }) => {
      const { x: start, by, late, opens } = s.centred.has(m) ? { x: s.centred.get(m) - item.w / 2 } : this.textStart(m);
      const x = Math.min(start, Math.max(this.x0, this.wordEnd - item.w - item.side));
      return { x, x1: x + item.w, pushed: start - x, by, late, opens, item, above, m, name: 'text' };
    });
    const lines = (t) => this.spanners.lines.get(t) || [];
    const staves = this.pedalStaves(s);
    const last = staves.filter((t) => !t.hidden).pop();
    // A text that would run into a beam between two staves goes below the lower one, and
    // words about the pedal to its row, rather than outside a dynamic in that space.
    const beams = this.crossBeams.filter((c) => c.upper === s.staff.index);
    const meets = (t) => !t.above && beams.find((c) => c.ink.some((k) => k.x1 > t.x - 4 && k.x0 < t.x1 + 4));
    const crowded = (t) => !t.above && s !== last && PEDALLING.test(wordsOf(t.m.el)) && !lines(s.staff).some((l) => l.head.word === t.m) && s.levelMarks.some((it) => it.x0 < t.x1 && it.x1 > t.x);
    for (const t of marks.filter((q) => meets(q) || crowded(q))) {
      marks.splice(marks.indexOf(t), 1);
      const low = meets(t) ? this.staves[meets(t).lower] : last;
      (low.guestTexts = low.guestTexts || []).push(t);
    }
    marks.push(...(s.guestTexts || []), ...this.headings(s));
    marks.forEach((t, n) => Object.assign(t, { n, layer: layerOf(t.m.el) }));
    marks.sort((p, q) => p.x - q.x);
    const top = s === this.shown()[0];
    const rules = [...(top ? this.model.staves.flatMap(lines).filter((l) => l.system) : []), ...lines(s.staff).filter((l) => !l.system && (l.directive || (!l.level && !l.sign && !this.isPedal(s, l))))]
      .filter((l) => l.from < this.end - EPS && l.to > this.start + EPS).map((l) => this.ruleSpan(l));
    // Words about the pedal, with their dashes, wait for its row.
    const lowest = staves.length > 1 && last === s;
    const pedalled = (t) => {
      const m = t.item ? t.m : t.l.head.word;
      return lowest && m && !t.above && PEDALLING.test(wordsOf(m.el));
    };
    s.pedalWords = [];
    const rows = this.textRows(marks, rules);
    for (const row of this.stacked(this.lineUp(s, rows.filter((r) => !r[0].above)))) if (row.some(pedalled)) s.pedalWords.push(row); else this.drawRow(s, row);
    const over = this.stacked(this.lineUp(s, rows.filter((r) => r[0].above)));
    const outer = over.findIndex((row) => this.layer(row) >= LAYER.tempo && !this.early(row, over));
    s.outerTexts = outer < 0 ? [] : over.splice(outer);
    over.forEach((row) => this.drawRow(s, row));
  }

  /**
   * Where a text begins: at a note or rest, and copies on several staves all at
   * that of the earliest. The marks of the tempo in a bar that prints a time
   * signature stand over that if a metronome mark or a rehearsal letter is among
   * them. `by` is how much farther right the file has it, maybe behind another one, and
   * `late` its beat there; `opens` is the bar whose first note it stands over.
   */
  textStart(m) {
    if (!this.headingMarks) this.headingMarks = this.staves.flatMap((s) => this.markers(s, (el) => layerOf(el) >= LAYER.tempo)).sort((p, q) => p.at - q.at);
    const nameOf = (el) => wordsOf(el) || headingName(el);
    const name = nameOf(m.el);
    const copies = this.headingMarks.filter((q) => Math.abs(q.at - m.at) < COPY_APART && nameOf(q.el) === name);
    const [{ at }, last] = copies.length ? [copies[0], copies[copies.length - 1]] : [m, m];
    const { b, col } = this.columnFor(at);
    if (col === undefined) return { x: this.xAt(at), by: 0, late: last.at };
    const opens = (q) => { const c = this.columnFor(q.at); return c.b === b && c.col === 0 && overTime(q.el); };
    const overMeter = !col && b.size.timeW && layerOf(m.el) >= LAYER.tempo && this.headingMarks.some(opens);
    return { x: overMeter ? this.timeX(b) : b.colX[col], by: this.xAt(last.at) - b.colX[col], late: last.at, opens: col ? undefined : b };
  }

  /** The bar and the column of notes that a text written at some beat belongs to. */
  columnFor(at) {
    const b = this.bars.find((q) => at < q.bar.start + q.bar.beats - EPS) || this.bars[this.bars.length - 1];
    return { b, col: columnAt(b.size.cols, at - b.bar.start) };
  }

  /** The staves of the instrument that a staff belongs to, hidden ones too. A brace may also join players, who then have a name each. */
  instrument(s) {
    if (!s.instrument) {
      const group = this.model.groups.find((g) => g.instrument && s.staff.voices.some((v) => g.voiceIds.includes(v.id)));
      const staves = group ? this.staves.filter((t) => t.staff.voices.some((v) => group.voiceIds.includes(v.id))) : [s];
      s.instrument = staves.filter((t) => t.staff.name).length > 1 ? [s] : staves;
    }
    return s.instrument;
  }

  /**
   * Are two neighbours the staves of one instrument, for the space between them?
   * So are two unnamed parts that are all there is under one name.
   */
  areHands(up, s) {
    const row = this.pedalStaves(up);
    return this.instrument(up).includes(s) || (row.length === 2 && row.includes(s));
  }

  pedalStaves(s) { return pedalStaves(this.model, s.staff).map((t) => this.staves[t.index]); }

  /** A bracket with both hooks up, under a keyboard instrument, is a line of pedalling. */
  isPedal(s, l) {
    return isBracket({ l }) && !l.system && this.pedalStaves(s).length > 1;
  }

  /**
   * One row of pedalling, signs, brackets and words, under the lowest staff of
   * the instrument. It lies outside all other marks there, and never nearer the
   * staff than the dynamics, which it stands beside where it finds room. Like the
   * line of the dynamics it has a step where one part would sink too far for another.
   */
  drawPedals(s) {
    const mine = this.pedalStaves(s);
    if (mine.filter((t) => !t.hidden).pop() !== s) return;
    const signs = mine.flatMap((t) => this.markers(t, (el) => el.pedal === 'start' || el.pedal === 'stop'))
      .map((m) => ({ m, at: m.at, x: this.xAt(m.at), stop: m.el.pedal === 'stop', name: pedalGlyph(m.el), glyphW: pedalWidth(m.el), word: m.word && this.textItem(runsOf(m.word.el)) }))
      .sort((a, b) => (Math.abs(a.at - b.at) < EPS ? b.stop - a.stop : a.at - b.at));
    signs.forEach((g) => { g.w = g.glyphW + (g.word ? PEDAL_GAP + g.word.w : 0); });
    // Signs side by side: a release gives way to the left, then the next sign to the right.
    signs.forEach((g, i) => { const next = signs[i + 1]; if (g.stop && next) g.x = Math.max(g.x - PEDAL_GIVE, Math.min(g.x, next.x - g.w - PEDAL_GAP)); });
    let end = -Infinity;
    for (const g of signs) { g.x = Math.max(g.x, end); end = g.x + g.w + PEDAL_GAP; }
    end = this.endX + PEDAL_GAP;
    for (const g of [...signs].reverse()) { g.x = Math.min(g.x, end - PEDAL_GAP - g.w, g.word ? this.wordEnd - g.w : Infinity); end = g.x; }
    const lines = (pick) => mine.flatMap((t) => (this.spanners.lines.get(t.staff) || []).filter((l) => pick(t, l) && l.from < this.end - EPS && l.to > this.start + EPS))
      .sort((a, b) => a.from - b.from).map((l) => this.ruleSpan(l));
    const brackets = lines((t, l) => this.isPedal(t, l));
    // One that stops on a beat with graces holds them too, up to their main note.
    for (const r of brackets.filter(({ l }) => !l.atEnd && l.to < this.end - EPS)) {
      const mains = mine.flatMap((t) => this.staffEntries(t)).filter((e) => Math.abs(e.at - r.l.to) < EPS && this.leftOfGraces(e, false) < Infinity);
      if (mains.length) r.x1 = Math.max(r.x1, Math.min(...mains.map((e) => leftOf(e.x, e.heads))) - PEDAL_GAP);
    }
    const taken = [...brackets];
    const held = lines((t, l) => l.sign).map((r) => {
      const own = signs.find((g) => g.m === r.l.sign);
      const x = own ? own.x + own.w + (own.word ? RULE_GAP : PEDAL_GAP) : r.x;
      return [{ ...r, x: own && r.l === r.l.head ? x : Math.max(r.x, x) }];
    });
    const words = [...held.filter((row) => this.fitPedalWords(row, signs, taken)), ...s.pedalWords.filter((row) => this.fitPedalWords(row, signs, taken) || this.drawRow(s, row))];
    // Brackets stop short of each other and of the signs.
    const rules = [];
    brackets.forEach((r, i) => {
      let { x } = r;
      const piece = (x1, last) => { if (x1 - x >= SP) rules.push({ ...r, x, x1, opens: r.opens && !rules.some((q) => q.l === r.l), closes: r.closes && last }); };
      const x1 = Math.max(x + SP, Math.min(r.x1, brackets[i + 1] ? brackets[i + 1].x - PEDAL_GAP : Infinity));
      for (const g of signs.filter((q) => q.x < x1 + PEDAL_GAP && q.x + q.w > x - PEDAL_GAP)) {
        piece(g.x - PEDAL_GAP, g.x + g.w + PEDAL_GAP + SP > x1);
        x = Math.max(x, g.x + g.w + PEDAL_GAP);
      }
      piece(x1, true);
    });
    const items = [
      ...signs.map((g) => ({ g, x0: g.x - PEDAL_GAP, x1: g.x + g.glyphW + PEDAL_GAP, h: -box(g.name).y0 * PEDAL })),
      ...signs.filter((g) => g.word).map((g) => ({ x0: g.x + g.glyphW, x1: g.x + g.w + PEDAL_GAP, h: g.word.h - g.word.low })),
      ...rules.flatMap((r) => [{ r, x0: r.x, x1: r.x1, h: 2 }, ...this.hooks(r).map(([x]) => ({ x0: x - PEDAL_GAP, x1: x + PEDAL_GAP, h: HOOK }))]),
      ...words.map((row) => ({ row, x0: Math.min(...row.map((w) => w.x)), x1: Math.max(...row.map((w) => w.x1)) })),
    ].sort((a, b) => a.x0 - b.x0);
    // From a sign to its release, and on to what follows closely, all is level. Words
    // before a release hold the pedal down as a sign does.
    const spans = [];
    let down = false;
    items.forEach((it, i) => {
      const last = spans[spans.length - 1];
      if (last && (down || it.x0 - last.x1 < DYN_GESTURE)) { last.marks.push(it); last.x1 = Math.max(last.x1, it.x1); } else spans.push({ x1: it.x1, marks: [it], lowest: Infinity });
      const next = it.row && items.slice(i).find((q) => q.g);
      if (it.g) down = !it.g.stop;
      else if (next && next.g.stop) down = true;
    });
    spans.forEach((span, i) => {
      // Level with the dynamics beside its signs and brackets, or lower.
      const beside = s.levelMarks.filter((it) => span.marks.some((q) => !q.row && q.x0 < it.x1 + DYN_GESTURE && q.x1 > it.x0 - DYN_GESTURE));
      span.own = Math.max(PEDAL_LINE, ...beside.map((it) => it.mid + 8), ...span.marks.map((q) => (q.row ? this.placeRow(s, q.row, ROW_GAP) : s.sky.bottomIn(q.x0, q.x1) + ROW_GAP + q.h)));
      span.want = span.own;
      span.need = span.own;
      if (i) span.bound = this.besideGesture(spans[i - 1], span);
    });
    for (const { marks, want: y } of spans.length ? shareHeights(shareHeights(spans).sort((p, q) => p.want - q.want)) : []) {
      for (const { g } of marks.filter((it) => it.g)) {
        s.out.push(this.glyph(g.name, g.x, y, PEDAL, ' class="pedal"'));
        s.sky.add(g.x, g.x + g.glyphW, y + box(g.name).y0 * PEDAL, y, LABEL);
        if (g.word) this.drawRow(s, [{ x: g.x + g.w - g.word.w, x1: g.x + g.w, item: g.word, name: 'text' }], y);
      }
      for (const { r } of marks.filter((it) => it.r)) this.drawRule(s, r, y + RULE_RISE);
      for (const { row } of marks.filter((it) => it.row)) this.drawRow(s, row, y);
    }
  }

  /** Words stand behind the sign they would touch. False if the row of pedalling has no room for them. */
  fitPedalWords(row, signs, taken) {
    const [word, ...more] = row.filter((t) => t.item);
    const lines = row.filter((t) => !t.item);
    let by = 0;
    // A sign with hardly any room for its word before the end of the line gives way with it.
    const sign = word && signs.findLast((g) => g.x < word.x1 && g.x + g.w + PEDAL_GAP > word.x);
    const over = sign ? sign.x + sign.w + PEDAL_GAP + word.x1 - word.x - this.wordEnd : 0;
    const before = sign && signs[signs.indexOf(sign) - 1];
    if (over > 0 && over <= PEDAL_GIVE && sign.x - over >= Math.max(this.x0 + this.preludeW - SP, before ? before.x + before.w + PEDAL_GAP : 0)) sign.x -= over;
    if (word) for (const g of signs) if (g.x < word.x1 + by + PEDAL_GAP && g.x + g.w + PEDAL_GAP > word.x + by) by = g.x + g.w + PEDAL_GAP - word.x;
    const x = word ? word.x + by : lines[0].x;
    const x1 = Math.max(...row.map((t) => t.x1 + (t.item ? by : 0)));
    if (by > 5 * SP || (word && word.x1 + by > this.wordEnd + EPS) || (by && more.length) || taken.some((t) => t.x < x1 + PEDAL_GAP && t.x1 > x - PEDAL_GAP)) return false;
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
    const base = Math.max(88, s.sky.bottomIn(this.x0, this.endX) + LYRIC_AIR) + size * 0.8;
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
   * along the outside of the system, under it past the dynamics and hairpins
   * of the whole line. Bars too short for theirs leave some out.
   */
  drawBarNumbers() {
    const place = this.model.song.measureNumbers;
    if (!this.options.measureNumbers || !place) return;
    const above = place === 'above';
    const s = above ? this.shown()[0] : this.shown().pop();
    this.useStaff(s);
    const { size, rise, drop, clear, music, past, apart } = BAR_NUMBER;
    const height = size * CAPITAL;
    const numbers = [];
    const labels = Math.max(...s.sky.boxes.filter((b) => b.label).map((b) => b.y1));
    const notes = s.sky.boxes.filter((b) => !b.label && !b.octave);
    let y = above ? -rise : Math.max(80 + drop, Math.min(80 + drop + past, labels + clear + height));
    let free = -Infinity;
    for (const b of this.bars) {
      const n = numberOf(b);
      const x = this.middleOf(b);
      const half = textWidth(n, size) / 2;
      if (!b.bi || x - half < free) continue; // eslint-disable-line no-continue
      free = x + half + SP;
      const span = [x - half - clear, x + half + clear];
      const under = Math.max(...notes.filter((k) => k.x0 < span[1] && k.x1 > span[0]).map((k) => k.y1));
      y = above ? Math.min(y, s.sky.topIn(...span) - clear) : Math.max(y, s.sky.bottomIn(...span) + clear + height, under + music + height);
      numbers.push({ n, x, half });
    }
    for (const { n, x, half } of numbers) {
      s.out.push(`<text class="measure-number" x="${r1(x)}" y="${r1(y)}" font-size="${r1(size)}" text-anchor="middle">${esc(n)}</text>`);
      s.sky.add(x - half, x + half, y - height - (above ? apart : 0), y + (above ? 0 : apart));
    }
  }

  /**
   * The tempo marks of a staff, and over the top staff those of the whole system
   * with the rehearsal letters. A mark given both ways is printed once.
   */
  headings(s) {
    const shown = this.shown();
    const top = s === shown[0];
    const over = (el) => el.rehearsal !== undefined || el.navigation !== undefined || (el.system && (el.tempo !== undefined || el.text !== undefined));
    const own = (el) => !over(el) && (el.tempo !== undefined || (el.directive && el.text !== undefined));
    // The marks of a staff that is left out go to the next one.
    const printedAt = (t) => (t.hidden ? shown.find((q) => q.staff.index > t.staff.index) || shown[0] : t);
    const mine = this.staves.filter((t) => printedAt(t) === s);
    const marks = [...(top ? this.staves.flatMap((t) => this.markers(t, over)) : []), ...mine.flatMap((t) => this.markers(t, own))]
      .filter((m) => !s.attached.has(m) && !s.level.has(m));
    const items = [];
    for (const m of marks) {
      const { el } = m;
      if (items.some((t) => Math.abs(t.m.at - m.at) < SAME_BEAT && headingName(t.m.el) === headingName(el))) continue; // eslint-disable-line no-continue
      let item;
      if (el.rehearsal !== undefined) item = this.rehearsalItem(el);
      else if (el.navigation !== undefined) item = this.textItem([['segno', 'coda'].includes(el.navigation) ? { glyph: el.navigation, size: 2.4 } : { text: NAVIGATION[el.navigation] || el.navigation, bold: true, size: 1.8 }]);
      else item = this.textItem(runsOf(el));
      item = this.fitted(item);
      const { x: start, by, late, opens } = this.textStart(m);
      const x = Math.min(start, Math.max(this.x0, this.wordEnd - item.w - item.side));
      items.push({ x, x1: x + item.w, pushed: start - x, by, late, opens, item, above: true, m, name: 'system-text' });
    }
    return items;
  }

  // ---- vertical ----------------------------------------------------------

  /** What two neighbours are to each other: parts of one 'instrument', players of one 'family', or 'strangers'; else just 'players'. */
  kinship(up, s) {
    if (this.areHands(up, s)) return 'instrument';
    const holds = ({ a, z }, t) => a <= t.staff.index && t.staff.index <= z;
    const groups = this.score.groupSpans.filter((g) => holds(g, up) || holds(g, s));
    if (groups.some((g) => holds(g, up) && holds(g, s))) return 'family';
    // A piano or a single bracketed staff is no family.
    return groups.some(({ a, z }) => !this.areHands(this.staves[a], this.staves[z])) ? 'strangers' : 'players';
  }

  /** The least distance from one staff to the next. */
  floorBetween(up, s) {
    return 80 * up.k + (this.areHands(up, s) ? this.options.braceGap : this.options.staffGap);
  }

  /** The distance that two neighbours and their ink ask for. */
  inkBetween(up, s) {
    let need = this.floorBetween(up, s);
    const crossed = this.crossBeams.filter((c) => c.lower === s.staff.index && c.upper === up.staff.index);
    const [clear, side] = crossed.length ? [CROSS_FLOOR, 0] : [STAFF_CLEAR, STAFF_CLEAR];
    const most = up.sky.bottomIn(-Infinity, Infinity) * up.k - s.sky.topIn(-Infinity, Infinity) * s.k + clear;
    const n = most > need ? Math.max(up.sky.bottom.length, s.sky.top.length) : 0;
    for (let k = 0; k < n; k += 1) {
      // Skylines are in each staff's own units. Ink a little to the side counts as well.
      const x = k * 10 * Math.min(up.k, s.k);
      const b = up.sky.bottomIn((x - side) / up.k, (x + side) / up.k) * up.k;
      const t = s.sky.topIn(x / s.k, x / s.k) * s.k;
      if (b > -Infinity && t < Infinity) need = Math.max(need, b - t + clear);
    }
    for (const c of crossed) need = Math.max(need, c.apart);
    const facing = (pick) => {
      const ink = (t, faces) => t.sky.boxes.filter((b) => faces(b) && pick(b)).map((b) => ({ x0: b.x0 * t.k, x1: b.x1 * t.k, y0: b.y0 * t.k, y1: b.y1 * t.k, off: (b.off || 0) * t.k, heading: b.heading, octave: b.octave }));
      return [ink(up, (b) => b.y1 > 80), ink(s, (b) => b.y0 < 0)];
    };
    const keepApart = (over, under, aside) => {
      for (const a of over) for (const b of under) if (a.y1 - b.y0 + MARK_CLEAR > need && a.x0 - b.x1 < aside && b.x0 - a.x1 < aside) need = a.y1 - b.y0 + MARK_CLEAR;
    };
    // An octave line over the lower staff is for that staff alone, unless it runs over a beam that joins the two.
    const joined = (b) => crossed.some((c) => b.x0 < c.notes[c.notes.length - 1].stemX && b.x1 > c.notes[0].stemX);
    const ownLines = (b) => Math.min(-b.y1, NEXT_LINES);
    const underOctaves = () => facing((b) => b.octave && !joined(b))[1].map((b) => 80 * up.k + ownLines(b) - b.y0);
    if (crossed.length) return Math.max(need, ...underOctaves());
    keepApart(...facing((b) => b.markOf || b.slur || b.tie || b.number), STAFF_CLEAR);
    const [over, under] = facing((b) => b.label || b.octave);
    keepApart(over, under, MARK_CLEAR);
    // A mark that stands far from its own ink must not come nearer to that of the next staff.
    for (const a of over) need = Math.max(need, a.y1 + Math.min(a.off, MARK_CLEAR) - s.sky.topIn(a.x0 / s.k, a.x1 / s.k) * s.k);
    // Between two hands any other mark may be for both, but none must seem to belong to another player.
    if (this.areHands(up, s)) return Math.max(need, ...underOctaves());
    for (const a of over) need = Math.max(need, a.y1 + Math.min(a.y0 - 80 * up.k, NEXT_LINES), a.y1 + NEXT_INK - s.sky.topIn(a.x0 / s.k, a.x1 / s.k) * s.k);
    for (const b of under) {
      const [lines, ink] = b.heading ? [NEXT_LINES, MARK_CLEAR] : [ownLines(b), NEXT_INK];
      need = Math.max(need, 80 * up.k + lines - b.y0, up.sky.bottomIn(b.x0 / up.k, b.x1 / up.k) * up.k + ink - b.y0);
    }
    return need;
  }

  /**
   * Nearly equal gaps between the players of a family, or inside its
   * instruments, become equal; families stand farther apart.
   */
  evenGaps(gaps) {
    const alike = new Map();
    let family = 0;
    for (const g of gaps) {
      if (g.kin === 'strangers' || g.kin === 'players') family += 1;
      else alike.set(g.kin + family, [...(alike.get(g.kin + family) || []), g]);
    }
    for (const list of alike.values()) {
      const even = evenOut(list.map((g) => g.white));
      list.forEach((g, i) => { g.white = even[i]; });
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
      return { kin: this.kinship(up, s), white: this.inkBetween(up, s) - 80 * up.k };
    });
    this.evenGaps(gaps);
    shown.forEach((s, i) => { s.y = i ? shown[i - 1].y + 80 * shown[i - 1].k + gaps[i - 1].white : 0; });
    let top = Infinity;
    let bottom = -Infinity;
    for (const s of shown) {
      top = Math.min(top, s.y + s.sky.topIn(-Infinity, Infinity) * s.k);
      bottom = Math.max(bottom, s.y + s.sky.bottomIn(-Infinity, Infinity) * s.k);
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
    const joined = barlinesJoin(this.model.groups, staves.map((s) => s.staff));
    const oneInstrument = barlinesJoin(this.model.groups.filter((g) => g.instrument), staves.map((s) => s.staff));
    const runs = [];
    for (let i = 0; i < n; i += 1) { const a = i; while (joined[i]) i += 1; runs.push([a, i]); }
    if (n > 1) out.push(line(this.x0 + thin / 2, span(staves[0], single(staves[0], this))[0], this.x0 + thin / 2, span(staves[n - 1], single(staves[n - 1], this))[1], thin, ' class="system-barline"'));
    for (const b of this.bars) {
      const next = this.model.bars[b.bi + 1];
      let kind = b.bar.barline || (b.bi === this.model.bars.length - 1 ? 'final' : 'single');
      if (kind === 'single' && next && next.barlineLeft) kind = next.barlineLeft;
      if (b.bar.repeatEnd) kind = 'final';
      // A part may ask for a look of its own; it breaks the line drawn through. A short one only joins staves of one instrument.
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
          while (i < z && (looks[i] !== 'short' || oneInstrument[i]) && looks[i + 1] === looks[from]) i += 1;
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
    for (const { g, a, z } of this.score.groupSpans) {
      if (!g.instrument) continue; // eslint-disable-line no-continue
      if (keep.slice(a, z + 1).some(Boolean)) for (let i = a; i <= z; i += 1) keep[i] = keep[i] || !this.staves[i].staff.extra;
    }
    if (keep.some(Boolean)) this.staves.forEach((s, i) => { s.hidden = !keep[i]; });
  }

  assemble() {
    const barlines = this.drawBarlines();
    const brackets = this.drawBrackets();
    const staves = this.shown().map((s) => `<g class="staff" data-staff-id="${esc(s.staff.key)}" transform="translate(0 ${r1(s.y)})${s.k === 1 ? '' : ` scale(${s.k})`}">${s.out.join('')}${[...s.voices].map(([id, out]) => `<g class="voice" data-voice-id="${esc(id)}">${out.join('')}</g>`).join('')}${s.late.join('')}</g>`);
    const shown = this.shown();
    const foot = (s) => s.y + 80 * s.k;
    return {
      svg: brackets + staves.join('') + barlines + this.overlay.join(''), top: this.top, bottom: this.bottom, right: this.endX, firstBar: this.first, lastBar: this.last,
      // Its first and last staff line, and the widest gap between two of its staves.
      lines: { top: shown[0].y, bottom: foot(shown[shown.length - 1]), gap: Math.max(0, ...shown.slice(1).map((s, i) => s.y - foot(shown[i]))) },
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
