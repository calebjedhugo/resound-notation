/**
 * Full-score renderer for the shared song format: any number of staves and
 * voices, reflowed to the width it is given. `layout()` is DOM-free and
 * returns SVG text; `render()` puts it in a container and follows its width.
 */
import { buildModel, rungInto, sizeOn } from './model.js';
import { layoutLyrics } from './lyrics.js';
import {
  measureBar, sizeEmptyBars, breakSystems, tiedOn, clefWidth, keyWidth, signatureWidth, SIG_GAP, SIG_PAD,
} from './spacing.js';
import {
  SystemDrawer, SAME_BEAT, COPY_APART, LINE_LEAST, SNAP, HAIRPIN_LEAST, hairpinFor, pedalWidth, PEDAL_GAP,
} from './drawSystem.js';
import {
  LAYER, layerOf, overTime, CHANGE, PEDALLING, PLAYING, LEADING, SUDDEN, DEGREE, LASTING, WITH_PEDAL, wordsOf, wordsAbove, levelWord, hairpinOf, plainWords, isHeading, isSeconds, isOctave,
} from './texts.js';
import {
  placeSigns, groupSpans, pedalStaves, LABEL_GAP, LABEL_SIZE,
} from './brackets.js';
import { textWidth } from './metrics.js';
import { titleBlock, movementTitle } from './titles.js';
import { footnoteBar, footnoteBlock, FOOTNOTE_AIR } from './footnotes.js';
import { noteMarkOf } from '../lib/noteMarks.js';
import { defsOf, lineSvg, openSvg } from './svgText.js';
import { ScoreView } from './ScoreView.js';
import { splitLines } from './printLines.js';
import { listen } from './listen.js';

export { FONT_STACK } from './svgText.js';

const EPS = 1e-4;
const FACE_SLACK = 1.09; // the face that shows the names may run wider than Times
const NAMES_SHARE = 0.25; // of a line's width, the most that full names may take
// 1.75 mm to a staff space at 96 dpi, as in NotationRenderer.
const BASE_SCALE = (1.75 * 96) / 25.4 / 20;

// What it costs a slur, in quarter notes of length, to end in another voice or on another staff.
const VOICE_FEE = 4;
const STAFF_FEE = 8;

const shown = new WeakMap(); // the renderer of each container: it lives as long as its score is in the page, though nothing else may hold it

const LARGE = 4000; // notes and rests; see `virtualize`

const DASHES_AFTER = 1.5; // dashes without a word that start within so many beats after a dynamic prolong it
const PEDAL_REACH = { word: 4, dashes: 2 }; // so many beats after a pedal sign they may start and still belong to it
const HAIR = 0.1; // so little of a hairpin, in beats, before or after the end of a line counts for nothing
const AT_ONCE = 0.5; // so many beats after the stop of a hairpin comes what it leads on to
// Two lines of dashes on two staves are one tempo change if they end together, within so many beats; they start with less care,
const TOGETHER = 0.5;
const NEAR_WORD = 4; // but no farther apart than this, and no farther after their word
const LINE_PAUSE = 2; // a line of dashes that starts within so many beats after the last one goes on with it

/**
 * Joins the slur starts and stops of one instrument and number. Voices and
 * hands may use a number at the same time, so a stop takes the latest open
 * start of its own voice. A slur that changes voice leaves an end over there,
 * or makes its voices pair ends that lie far apart: an end left over takes the
 * nearest partner, also out of a pair that is longer, whose other end then
 * looks on in the same way.
 */
const matchSlurs = (starts, stops) => {
  const mate = new Map();
  const free = (q) => !mate.has(q);
  const join = (o, z) => { mate.set(o, z); mate.set(z, o); };
  const before = (o, z) => o.at < z.at - EPS / 2;
  const cost = (a, b) => {
    const [o, z] = a.mark.type === 'start' ? [a, b] : [b, a];
    if (!before(o, z)) return Infinity;
    if (o.voice === z.voice) return z.at - o.at;
    return z.at - o.at + (o.voice.staff === z.voice.staff ? VOICE_FEE : STAFF_FEE);
  };
  starts.sort((a, b) => a.at - b.at);
  stops.sort((a, b) => a.at - b.at);
  for (const z of stops) {
    const o = starts.filter((q) => q.voice === z.voice && free(q) && before(q, z)).pop();
    if (o) join(o, z);
  }
  // Each exchange puts a cheaper pair in the place of a dearer one, so this ends.
  const left = [...stops, ...starts].filter(free);
  while (left.length) {
    const end = left.shift();
    let best;
    let least = Infinity;
    for (const q of free(end) ? (end.mark.type === 'start' ? stops : starts) : []) {
      const price = cost(end, q);
      if (price < least && (free(q) || price < cost(q, mate.get(q)))) { best = q; least = price; }
    }
    if (best) {
      const other = mate.get(best);
      if (other) { mate.delete(other); left.push(other); }
      join(best, end);
    }
  }
  // Two short slurs that swap voices leave a stop, then a start, inside one pair.
  for (const z of stops.filter(free)) {
    const inside = (s) => starts.find((o) => free(o) && o.at >= z.at && before(o, mate.get(s)));
    const s = starts.find((q) => !free(q) && before(q, z) && inside(q));
    if (s) { join(inside(s), mate.get(s)); join(s, z); }
  }
  return starts.filter((o) => !free(o)).map((o) => [o, mate.get(o)]);
};

/** The index of the first in a list that passes a test which all after it pass too. */
const firstWhere = (list, passes) => {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (passes(list[mid])) hi = mid; else lo = mid + 1; }
  return lo;
};

const SYSTEMS_APART = 1.1; // from the last staff of a system to the next system, of the widest gap between staves in the two

export class ScoreRenderer {
  /**
   * @param {Object} [options]
   * @param {HTMLElement} [options.container] - where to put the SVG; without a
   *   `width`, its width drives the layout and resizing reflows the score
   * @param {number} [options.width] - fixed width in CSS px
   * @param {number} [options.scale=1] - 1 is a 7 mm staff
   * @param {boolean} [options.multiMeasureRests=false] - gather empty bars (parts)
   *   also where the song does not ask for it (`measures[i].multiRest`)
   * @param {boolean} [options.hideEmptyStaves=false] - after the first system,
   *   print only the staves that play
   * @param {number} [options.minScale=0.75] - how far one too-wide bar may shrink the
   *   whole score; past that only its own line shrinks
   * @param {number[]} [options.lineBreaks] - start a line at exactly these bars
   *   (0-based), as the engraver of the original did, instead of reflowing; a line that does not fit is shrunk
   * @param {number} [options.staffGap=120] - least space between the staves of two
   *   players, in units of 1/20 staff space; marks between them may open it farther,
   *   and beside a bracketed family it is three staff spaces more
   * @param {number} [options.braceGap=88] - the same between the staves of one instrument, at least 160 where a beam joins them
   * @param {number} [options.pixelRatio] - device pixels to a CSS px, the window's by
   *   default (1 without a window): no line gets thinner than the screen can show
   * @param {boolean} [options.measureNumbers=true] - at every line start, or at every
   *   bar if the song's own `measureNumbers` says so
   * @param {boolean} [options.title=true] - print title, names and the titles of movements
   * @param {boolean} [options.virtualize] - `render()` keeps only the lines near the window
   *   in the page; by default for scores of more than 4000 notes and rests
   * @param {(change: {added: SVGGElement[], removed: SVGGElement[]}) => void} [options.onLines] -
   *   called when `render()`, scrolling or `showBar()` has put lines (`g.system`) in the page or taken them out
   */
  constructor(options = {}) {
    this.options = {
      scale: 1, measureNumbers: true, title: true, multiMeasureRests: false, hideEmptyStaves: false, minScale: 0.75, staffGap: 120, braceGap: 88, systemGap: 90, ...options,
    };
    this.container = options.container || null;
  }

  setSong(song) {
    if (this.view) this.view.leave();
    this.song = song;
    this.model = buildModel(song);
    gatherRests(this.model, this.options.multiMeasureRests);
    layoutLyrics(this.model);
    this.pairGlisses();
    this.pairTrills();
    this.pairHeadings();
    this.pairLines();
    this.joinLines();
    this.leaveCrossBeams();
    this.pairPedals();
    this.pairHairpins();
    this.pairWords();
    this.needed = undefined;
    this.sizes = sizeEmptyBars(this.model, this.model.bars.map((_, i) => measureBar(this.model, i)));
    this.collectSpanners();
    this.footnotes = (song.footnotes || []).map((note) => ({ note, bar: footnoteBar(note, this.model) }));
    this.bracketWidth = placeSigns(this.model.groups, this.model.staves).width;
    // Heavy brackets have one shape throughout: short hooks where none of them joins staves.
    this.groupSpans = groupSpans(this.model.groups, this.model.staves);
    this.shortBrackets = !this.groupSpans.some(({ g, a, z }) => g.type === 'bracket' && a < z);
    this.nameWidths = {};
    return this;
  }

  // ---- widths at the start of a system -----------------------------------
  // Measured from the staves it prints. Which these are is known once its bars
  // are; before that every staff counts, so that no line gets too full.

  /**
   * The clef a staff prints at the start of a line from bar `bi` to `last`, or null.
   * One without its five lines prints none. But lines that come back for notes show
   * none either if it is the old one, so where the renderer breaks the lines, that
   * clef stands at the start. Given line breaks are the engraver's own, who knew this.
   */
  lineClef(staff, bi, last) {
    if (!staff.bars[bi].clefless) return staff.bars[bi].clef;
    if (this.options.lineBreaks) return null;
    for (let i = bi; i <= last; i += 1) if (staff.bars[i].reads !== undefined) return staff.bars[i].reads;
    return null;
  }

  clefColumn(bi, last, staves = this.model.staves) {
    const widest = Math.max(0, ...staves.map((s) => { const clef = this.lineClef(s, bi, last); return clef ? clefWidth(clef) * sizeOn(s, bi, last) : 0; }));
    return widest && SIG_GAP + widest;
  }

  keyColumn(bi, last, staves = this.model.staves) {
    return Math.max(0, ...staves.map((s) => (s.bars[bi].clef.startsWith('percussion') ? 0 : keyWidth(s.bars[bi].keyShown, sizeOn(s, bi, last)))));
  }

  preludeWidth(bi, last, staves) {
    const signatures = signatureWidth(this.keyColumn(bi, last, staves), this.sizes[bi].timeW);
    return this.clefColumn(bi, last, staves) + (signatures || SIG_PAD) + (this.model.bars[bi].repeatStart ? 40 : 0) + this.sizes[bi].glissRoom;
  }

  /** Notes stand closer to a bare clef than to a key or time signature. */
  bareClef(bi, staves) { return !this.keyColumn(bi, bi, staves) && !this.sizes[bi].timeW && !this.model.bars[bi].repeatStart; }

  /** What a staff or group is called on the first line, where a narrow window may shorten it, and on the others. */
  nameOf({ name, abbreviation }, first) {
    return first && !(this.shortNames && name && abbreviation) ? name : abbreviation;
  }

  nameWidth(first) {
    const shown = first ? `first${this.shortNames ? ', short' : ''}` : 'others';
    if (this.nameWidths[shown] === undefined) {
      const names = [...this.model.staves, ...this.model.groups].map((s) => this.nameOf(s, first)).filter(Boolean);
      const widest = Math.max(0, ...names.flatMap((n) => n.split('\n')).map((n) => textWidth(n, LABEL_SIZE)));
      this.nameWidths[shown] = this.bracketWidth + (widest && widest * FACE_SLACK + LABEL_GAP);
    }
    return this.nameWidths[shown];
  }

  // ---- spanners ------------------------------------------------------------

  /**
   * A beam between two staves fills the space between them. Texts go outside:
   * below the lower staff, or above the upper one. For dynamics and hairpins,
   * which may find room there, see SystemDrawer.
   */
  leaveCrossBeams() {
    const { staves } = this.model;
    // The stem of a chord on both staves stands between them like a beam.
    const alone = (e) => e.split && !e.hidden && !e.beam && e.value.stem && e.el.stem !== 'none';
    const crossing = this.model.voices.flatMap((v) => [...v.beams.filter((b) => b.cross).map((b) => b.entries), ...v.events.filter((ev) => alone(ev.entry)).map((ev) => [ev.entry])]);
    const beams = crossing.map((list) => {
      const notes = list.filter((e) => !e.rest);
      const on = notes.flatMap((e) => e.notes.map((n) => n.staff.index));
      return { notes, from: notes[0].at, to: notes[notes.length - 1].at, hi: Math.min(...on), lo: Math.max(...on) };
    });
    if (!beams.length) return;
    const outside = (b, above) => staves[above ? b.hi : b.lo];
    const between = (b, staff, above) => staff.index >= b.hi && staff.index <= b.lo && staff !== outside(b, above);
    const move = (m, staff) => {
      const old = m.staff.bars[m.bar].markers;
      old.splice(old.indexOf(m), 1);
      m.staff = staff;
      staff.bars[m.bar].markers.push(m);
    };
    // A line of dashes takes its words along.
    for (const l of this.lines) {
      const run = this.lines.filter((q) => q.head === l.head);
      const from = Math.min(...run.map((q) => q.from), l.head.word ? l.head.word.at : Infinity);
      const to = Math.max(...run.map((q) => q.to));
      const beam = !l.system && beams.find((b) => between(b, l.staff, l.above) && b.to >= from - EPS && b.from < to - EPS);
      if (!beam) continue; // eslint-disable-line no-continue
      const staff = outside(beam, l.above);
      for (const m of [l.word, l.next]) if (m && m.staff === l.staff) move(m, staff);
      l.staff = staff;
    }
    for (const m of staves.flatMap((s) => s.bars.flatMap((b) => b.markers))) {
      if (m.el.text === undefined || m.el.system) continue; // eslint-disable-line no-continue
      const above = m.el.placement !== 'below';
      const beam = beams.find((b) => between(b, m.staff, above) && m.at >= b.from - EPS && m.at <= b.to + EPS);
      if (beam) move(m, outside(beam, above));
    }
  }

  /**
   * The lines of brackets and dashes. Solid ones without hooks may frame free
   * music: one above and one below a staff with the same ends are a box round
   * the notes between them, and a line that starts at the end of a box, or runs
   * over a staff that prints no lines, shows how long the music goes on. Both are
   * drawn heavy and have no words. Runs before the bars are measured, because
   * they need room.
   */
  pairLines() {
    const { model } = this;
    this.lines = [];
    model.boxes = [];
    model.durations = [];
    const plain = (l) => l.dash === 'solid' && !l.begin && !l.end;
    for (const staff of model.staves) {
      const open = new Map();
      const found = [];
      for (const { el, at, voice } of staff.bars.flatMap((b) => b.markers).filter((m) => m.el.line)) {
        const key = `${voice.id}|${el.id || ''}`;
        const last = open.get(key);
        if (el.line === 'start') open.set(key, { staff, from: at, dash: el.dash, begin: el.end, above: el.placement !== 'below', placed: Boolean(el.placement) });
        else if (last) { found.push({ ...last, to: at, end: el.end, atEnd: el.atEnd }); open.delete(key); }
      }
      const lines = found.filter((l) => !plain(l) || l.to - l.from > LINE_LEAST);
      const near = (a, b) => Math.abs(a - b) < SNAP;
      const notes = staff.bars.flatMap((b) => b.entries).filter((e) => !e.hidden).sort((a, b) => a.at - b.at);
      const sides = new Set();
      for (const top of lines.filter((l) => plain(l) && l.above && l.placed)) {
        const foot = lines.find((l) => plain(l) && !l.above && near(l.from, top.from) && near(l.to, top.to));
        const entries = notes.filter((e) => e.at > top.from - SNAP && e.at < top.to - SNAP);
        if (!foot || !entries.length) continue; // eslint-disable-line no-continue
        model.boxes.push({ staff, from: top.from, to: top.to, entries });
        sides.add(top).add(foot);
      }
      for (const l of lines.filter((q) => !sides.has(q))) {
        const box = plain(l) && model.boxes.find((b) => b.staff === staff && near(b.to, l.from));
        if (box) model.durations.push({ ...l, box, staves: [staff] });
        else if (plain(l) && bareIn(staff, l)) {
          // One line for both hands, if neither has a staff to show.
          const hands = model.staves.filter((s) => this.instrumentOf(s.voices[0]) === this.instrumentOf(staff.voices[0]));
          const staves = hands.every((s) => bareIn(s, l)) ? hands : [staff];
          model.durations.push({ ...l, staves, staff: staves[0] });
        } else this.lines.push(l);
      }
    }
  }

  /**
   * Which word a line of dashes continues, and which word follows it: the
   * three are one line of text. A word like "accel." comes before any other
   * text near the start of the line, then the last text there, and of several on
   * one beat the one about playing, "sul G". A line without a word of its own that
   * starts soon after the last one goes on with it (`head`). A bracket that opens
   * with a hook stands for itself, and so does a plain solid line that begins at a
   * later note than the text (`bendOf`). What touches a mark of the whole system is
   * printed with it, and what touches a tempo mark of one staff with that one.
   * Dashes without any word, right after a dynamic, lie on its line.
   */
  joinLines() {
    const { staves, bars } = this.model;
    const change = (m) => CHANGE.test(wordsOf(m.el));
    const playing = (m) => PLAYING.test(wordsOf(m.el));
    const used = new Set();
    const nexts = new Set();
    const letter = (m) => noteMarkOf(m.el) === 'string';
    const all = staves.map((s) => s.bars.flatMap((b) => b.markers).filter((m) => (/[a-z]{2}/i.test(wordsOf(m.el)) && !isSeconds(m.el)) || letter(m)));
    for (const l of this.lines) l.head = l;
    // A staff's own copy of a mark of the system is a tempo mark too.
    const whole = staves.flatMap((s) => s.bars.flatMap((b) => b.markers)).filter((m) => m.el.system && m.el.text !== undefined);
    const copies = (m, o) => Math.abs(m.at - o.at) < SAME_BEAT && wordsOf(m.el) === wordsOf(o.el);
    for (const m of all.flat()) if (m.el.text !== undefined && !m.el.system && !levelWord(m.el) && whole.some((o) => copies(m, o))) m.el = { ...m.el, directive: true };
    // Over the top staff the mark of the system stands for both.
    all[0] = all[0].filter((m) => m.el.system || !m.el.directive || !whole.some((o) => copies(m, o)));
    // Whether a plain solid line begins while the note of a text lasts.
    const goesOn = (l) => {
      const word = all[l.staff.index].findLast((m) => m.at <= l.from + EPS && !isHeading(m.el) && wordsAbove(m.el) === l.above);
      return word && !l.staff.bars.some((b) => b.entries.some((e) => !e.rest && !e.hidden && e.at > word.at + EPS && e.at <= l.from + EPS));
    };
    for (const l of this.lines.filter((q) => q.dash === 'solid' && !q.begin && !q.end && !goesOn(q))) {
      const bend = bendOf(l);
      if (bend) {
        this.model.glisses.push(bend);
        this.lines.splice(this.lines.indexOf(l), 1);
      }
    }
    const joined = [...this.lines].sort((a, b) => a.from - b.from).filter((l) => l.dash !== 'solid' || (!l.begin && (l.end || goesOn(l))));
    // A tempo mark written under a staff stands over it, and takes along its dashes, which are over the next staff.
    for (const l of joined.filter((q) => q.above && q.staff.index)) {
      const leads = (list, pick) => list.some((m) => pick(m.el) && m.at <= l.from + EPS && m.at >= l.from - NEAR_WORD);
      if (!leads(all[l.staff.index], wordsAbove) && leads(all[l.staff.index - 1], (el) => el.directive && el.placement === 'below')) l.staff = staves[l.staff.index - 1];
    }
    joined.forEach((l, i) => {
      const top = l.staff.index === 0;
      const pool = all.flatMap((list, k) => list.filter((m) => (m.el.system ? top && l.above : k === l.staff.index) && wordsAbove(m.el) === l.above));
      pool.sort((a, b) => a.at - b.at || isHeading(a.el) - isHeading(b.el));
      const bar = bars.findIndex((b) => l.from < b.start + b.beats - EPS);
      const last = l.dash !== 'solid' && joined.slice(0, i).reverse().find((q) => q.staff === l.staff && q.above === l.above && q.dash === l.dash && !q.end && l.from > q.to - EPS && l.from <= q.to + LINE_PAUSE);
      const since = last ? last.to - 0.5 : bars[Math.max(0, (bar < 0 ? bars.length : bar) - 1)].start;
      const own = (m) => !used.has(m) && !letter(m) && (change(m) || !isHeading(m.el));
      const before = pool.filter((m) => m.at <= l.from + EPS && m.at >= since - EPS && own(m)).reverse();
      const inside = pool.find((m) => m.at > l.from && m.at < l.from + ((l.to - l.from) * 2) / 3 && change(m));
      l.word = before.find(change) || before.find((m) => playing(m) && m.at > before[0].at - EPS) || inside || before[0];
      if (l.word) used.add(l.word);
      else if (last) l.head = last.head;
      // A line about playing leads to the letter of the next string, but not to a new tempo, which has a line of its own.
      const plays = l.head.word && !change(l.head.word) && playing(l.head.word);
      const after = pool.filter((m) => m !== l.word && !nexts.has(m) && m.at > l.from + EPS && m.at >= l.to - 0.5 && m.at <= l.to + 1 && !(plays ? change(m) : letter(m)));
      l.next = after.find(change) || after[0];
      if (l.next) nexts.add(l.next);
    });
    // Loose dashes after an octave sign that is written as text are its line, also if they are stored under the staff over it.
    for (const l of joined.filter((q) => q.dash === 'dashed' && !q.head.word && !q.next)) {
      const staff = l.above ? l.staff : staves[l.staff.index + 1];
      const bar = staff && staff.bars[bars.findLastIndex((b) => b.start < l.from + EPS)];
      const octave = bar && bar.markers.findLast((m) => isOctave(m.el) && wordsAbove(m.el) && m.at < l.from + EPS);
      if (octave) Object.assign(l, { octave, staff, above: true });
    }
    // Dashes that run along with those of the system belong to the same word, also where the file leaves it out.
    const leads = joined.filter((l) => l.staff.index === 0 && l.head === l && l.word && l.word.el.system && change(l.word));
    for (const l of joined.filter((q) => q.staff.index && q.above && q.head === q && !(q.word && (change(q.word) || playing(q.word))))) {
      const lead = leads.find((q) => Math.abs(q.to - l.to) < TOGETHER && Math.abs(q.from - l.from) < NEAR_WORD);
      if (!lead) continue; // eslint-disable-line no-continue
      const { system, ...el } = lead.word.el;
      l.word = { ...lead.word, staff: l.staff, el: { ...el, directive: true } };
      l.staff.bars[l.word.bar].markers.push(l.word);
    }
    for (const head of joined.filter((l) => l.head === l).reverse()) {
      const run = joined.filter((l) => l.head === head);
      const words = [head.word, ...run.map((l) => l.next)].filter(Boolean);
      const system = words.some((m) => m.el.system) && words.every((m) => m.el.text !== undefined);
      if (system) for (const m of words) m.el = { ...m.el, system: true };
      const prolongs = () => head.dash === 'dashed' && run.every((l) => !l.begin && !l.end) && dynamicsBeside(head).some((d) => head.from > d.at - EPS && head.from < d.at + DASHES_AFTER);
      const directive = !system && words.some((m) => m.el.directive) && !(head.word && levelWord(head.word.el));
      const level = !system && !directive && (head.word ? levelWord(head.word.el) : prolongs());
      if (directive) for (const m of words) m.el = { ...m.el, directive: true };
      for (const l of run) Object.assign(l, { system, level, directive });
    }
    // What such a word asks for lasts from there on, also where a line of music ends between it and its dashes.
    for (const l of joined) if (l.word && (change(l.word) || playing(l.word)) && l.dash !== 'solid' && !l.begin) l.from = Math.min(l.from, l.word.at);
  }

  collectSpanners() {
    const { model } = this;
    this.ties = [];
    this.slurs = [];
    for (const staff of model.staves) {
      const entries = staff.bars.flatMap((b) => b.entries).filter((e) => !e.hidden).sort((a, b) => a.at - b.at || a.voice.slot - b.voice.slot);
      const byStart = new Map();
      for (const e of entries) { const k = Math.round(e.at * 1024); if (!byStart.has(k)) byStart.set(k, []); byStart.get(k).push(e); }
      for (const e of entries) {
        const following = () => {
          let next = (byStart.get(Math.round((e.at + e.dur) * 1024)) || []).filter((o) => !o.rest);
          // Hidden rests, as after a fermata, do not break a tie.
          if (!next.length) next = [entries.find((o) => o.voice === e.voice && o.at > e.at + EPS)].filter((o) => o && !o.rest);
          return next.sort((a, b) => (b.voice === e.voice) - (a.voice === e.voice));
        };
        const partner = (n, next) => {
          for (const o of next) {
            const stops = o.notes.filter((q) => q.tie === 'stop' || q.tie === 'continue');
            const toNote = stops.find((q) => (n.pitch ? q.pitch === n.pitch : q.pos === n.pos))
              || (o.voice === e.voice && o.notes.find((q) => q.pitch === n.pitch))
              // Where an 8va starts or ends between them, the file may give the same written note an octave apart.
              || (n.pitch && stops.find((q) => q.pos === n.pos && q.step === n.step && q.alter === n.alter));
            if (toNote) return { to: o, toNote };
          }
          return null;
        };
        for (const n of e.notes) {
          if (n.src.letRing) this.ties.push({ from: e, note: n, ...rungInto(e, n, following().filter((o) => Math.abs(o.at - e.at - e.dur) < EPS)) });
          const end = (n.tie === 'start' || n.tie === 'continue') && partner(n, following());
          if (end) this.ties.push({ from: e, note: n, ...end });
        }
        for (const g of e.graces.filter((o) => !o.hidden)) {
          for (const n of g.notes.filter(tiedOn)) {
            const end = partner(n, g.after ? following() : [e]) || (n.src.letRing && { to: null });
            if (end) this.ties.push({ from: e, g, note: n, ...end });
          }
        }
      }
    }
    // A tie does not cross the side of a box: it rings on up to it.
    for (const { entries } of model.boxes) for (const t of this.ties) if (entries.includes(t.to) && !entries.includes(t.from)) t.to = null;
    for (const t of this.trills) Object.assign(t, this.endTrill(t));
    this.pairSlurs();
    for (const e of model.voices.flatMap((v) => v.events.map((ev) => ev.entry)).filter((x) => !x.hidden)) {
      // The older per-voice form: `slur: 'start' | 'stop'`, nested by stack.
      const old = e.ev.notes.map((n) => n.slur).filter(Boolean);
      for (const t of old) {
        e.voice.slurStack = e.voice.slurStack || [];
        if (t === 'stop' && e.voice.slurStack.length) this.addSlur(e.voice.slurStack.pop(), { e }, {});
        else if (t === 'start') e.voice.slurStack.push({ e });
      }
    }
  }

  /**
   * The hairpins, one at a time on each side of a staff. Runs before the bars are
   * measured, because they need room. One whose stop stands at the first note of a
   * bar, not at the end of the bar before, runs on to that note, `over` the barline;
   * where that bar begins with silence, there is nothing to run on to.
   */
  pairHairpins() {
    const { model } = this;
    const found = [];
    const end = model.bars.reduce((s, b) => s + b.beats, 0);
    for (const staff of model.staves) {
      const open = new Map();
      const strayStops = new Map();
      // A hairpin whose stop is missing ends at the next one or the next dynamic.
      const unstopped = (h, to) => {
        // A stop at the barline is kept with the bar before, so before its start.
        if (Math.abs(h.stray - h.from) < EPS) return { ...h, to: h.from };
        // Its stop came first: drawn from right to left, so it opens the other way.
        if (h.stray >= h.from - 4) return { ...h, type: h.type === 'crescendo' ? 'diminuendo' : 'crescendo', from: h.stray, to: h.from };
        return { ...h, to: Math.min(to, nextDynamic(h, h.from + 0.25)) };
      };
      for (const m of staff.bars.flatMap((b) => b.markers)) {
        const { el } = m;
        const key = `${m.voice.id}|${el.id || ''}`;
        if (el.hairpin) {
          const last = open.get(key);
          if ((el.stop || el.start) && last) { found.push(el.start ? unstopped(last, m.at) : { ...last, to: m.at, over: !el.atEnd }); open.delete(key); }
          if (el.stop && !last) strayStops.set(key, m.at);
          if (el.start) { open.set(key, { staff, type: el.hairpin, from: m.at, above: el.placement === 'above', loose: !el.placement, stray: strayStops.get(key) }); strayStops.delete(key); }
        }
      }
      const starts = staff.bars.flatMap((b) => b.markers).filter((m) => m.el.hairpin && m.el.start);
      for (const h of open.values()) found.push(unstopped(h, Math.min(end, h.from + 4, ...starts.filter((m) => m.at > h.from + EPS && (m.el.placement === 'above') === h.above).map((m) => m.at))));
    }
    this.hairpins = withoutOverlaps(found);
    for (const h of this.hairpins) reachNiente(h, this.hairpins);
    for (const h of this.hairpins) h.staff.bars[firstWhere(model.bars, (bar) => h.from < bar.start + bar.beats - EPS)].hairpins.push(h);
    // One that leads to a dynamic behind grace notes runs on under these, but not over a barline after its stop.
    const together = (a, b) => Math.abs(a - b) < EPS;
    for (const h of this.hairpins) {
      h.over = h.over && this.leadsOn(h);
      const at = nextDynamic(h, h.to - EPS);
      const inBar = () => (h.over && together(at, h.to)) || !model.bars.some((b) => together(b.start, at));
      h.underGraces = at < h.to + 0.25 && inBar() && h.staff.bars.some((b) => b.entries.some((e) => together(e.at, at) && e.graces.some((g) => !g.after && !g.hidden)));
      if (h.underGraces) Object.assign(h, { to: at, over: true });
    }
  }

  /** Whether a hairpin that stops at the start of a bar meets a note, a dynamic or another hairpin of its player there. */
  leadsOn(h) {
    const i = this.model.bars.findIndex((b) => Math.abs(b.start - h.to) < EPS);
    const near = (at) => at > h.to - EPS && at < h.to + AT_ONCE + EPS;
    const own = pedalStaves(this.model, h.staff);
    return i < 0 || this.plays(h, i, near) || this.hairpins.some((o) => o !== h && own.includes(o.staff) && near(o.from))
      || own.some((s) => s.bars[i].markers.some((m) => m.el.dynamic !== undefined && near(m.at)));
  }

  /** Whether the player of a hairpin has a note in a bar that begins at such a beat. */
  plays({ staff }, i, near) {
    return pedalStaves(this.model, staff).some((s) => s.bars[i].entries.some((e) => !e.rest && near(e.at)));
  }

  /**
   * "Ped. sempre": a word that says how long the pedal lasts is one mark with the
   * sign before it (`sign.word`), and so are dashes (`line.sign`), unless a dynamic
   * stands nearer or a whole bar lies between. A sign that both staves have at one
   * beat is printed once. Runs before the bars are measured, because the word needs
   * room up to the next sign.
   */
  pairPedals() {
    const { staves } = this.model;
    for (const staff of staves) {
      const mine = pedalStaves(this.model, staff);
      if (mine[0] !== staff) continue; // eslint-disable-line no-continue
      const signs = [];
      for (const b of mine.flatMap((s) => s.bars)) {
        b.markers = b.markers.filter((m) => {
          const again = m.el.pedal && signs.some((q) => q.el.pedal === m.el.pedal && Math.abs(q.at - m.at) < EPS);
          if (m.el.pedal && !again) signs.push(m);
          return !again;
        });
      }
      if (!signs.length) continue; // eslint-disable-line no-continue
      signs.sort((a, b) => a.at - b.at || (b.el.pedal === 'stop') - (a.el.pedal === 'stop'));
      const signBefore = (at, on, reach) => {
        const sign = signs.findLast((q) => q.at < at + EPS && q.at > at - reach - EPS);
        if (sign && this.model.bars.some((b) => b.start > sign.at + EPS && b.start + b.beats < at + EPS)) return undefined;
        return sign && !sign.word && !dynamicsBeside({ staff: on, above: false }).some((d) => d.at > sign.at + EPS && d.at < at + EPS) ? sign : undefined;
      };
      for (const m of mine.flatMap((s) => s.bars.flatMap((b) => b.markers))) {
        const size = WITH_PEDAL.test(wordsOf(m.el)) && !isHeading(m.el) && !wordsAbove(m.el) && plainWords(m.el);
        const sign = size && signBefore(m.at, m.staff, PEDAL_REACH.word);
        if (!sign) continue; // eslint-disable-line no-continue
        const next = signs[signs.indexOf(sign) + 1];
        Object.assign(sign, { word: m, room: pedalWidth(sign.el) + size.w + 2 * PEDAL_GAP, until: next ? next.at : Infinity });
        m.sign = sign;
        m.placed = true;
      }
      for (const l of this.lines) {
        const run = this.lines.filter((q) => q.head === l);
        if (!mine.includes(l.staff) || !run.length || l.above || l.dash === 'solid' || run.some((q) => q.next || q.begin || q.end)) continue; // eslint-disable-line no-continue
        const sign = l.word ? l.word.sign : signBefore(l.from, l.staff, PEDAL_REACH.dashes);
        if (sign) for (const q of run) Object.assign(q, { sign, level: false });
      }
    }
  }

  /**
   * Short words that stand on the line of the dynamics (`staff.words`, with the
   * side and beat of their dynamic): one that `leads` to it ("sub. p") is one mark with it,
   * any other is a remark beside it where there is room ("p A little slower").
   * One at a hairpin goes into its opening (`hairpin.word`): "molto", "much vib.", and
   * "cresc." without dashes at one that says the same.
   * Tempo words, "sempre" and any other "molto" are none of these. What has its place in
   * this way asks for no room as a text (`placed`). Runs before the bars are measured,
   * because they need room.
   */
  pairWords() {
    const { staves } = this.model;
    const all = (staff) => staff.bars.flatMap((b) => b.markers);
    for (const staff of staves) {
      staff.words = [];
      const hairpins = this.hairpins.filter((h) => h.staff === staff);
      for (const m of all(staff)) {
        const words = wordsOf(m.el);
        const size = !isHeading(m.el) && plainWords(m.el);
        if (!size || m.sign || this.lines.some((l) => l.word === m || l.next === m)) continue; // eslint-disable-line no-continue
        const above = wordsAbove(m.el);
        const leads = LEADING.test(words);
        const degree = DEGREE.test(words);
        const kind = levelWord(m.el) && hairpinOf(m.el);
        const count = words.split(' ').length;
        if (!leads && (size.bold || count > 3 || (!kind && [CHANGE, PEDALLING, LASTING].some((no) => no.test(words))))) continue; // eslint-disable-line no-continue
        const near = (d) => Math.abs(d.at - m.at);
        const [own] = dynamicsBeside({ staff, above }).filter((q) => (leads ? q.at > m.at - 0.25 && q.at < m.at + 1 : q.at > m.at - 1 - EPS && q.at < m.at + EPS)).sort((a, b) => near(a) - near(b));
        // A leading word says nothing alone: with no dynamic on its side it goes to the one across the staff.
        const d = own || (leads && dynamicsBeside({ staff, above: !above }).find((q) => near(q) < EPS));
        const hairpin = !(leads && d) && count < 3 && !SUDDEN.test(words) && !PLAYING.test(words)
          && hairpins.find((h) => h.above === above && !h.word && (!kind || h.type === kind) && m.at > h.from - (degree ? 1 : 0.3) && m.at < h.to - EPS);
        m.placed = Boolean(hairpin || (d && leads));
        if (hairpin) Object.assign(hairpin, { word: m, least: hairpinFor(size) });
        else if (d && !degree && !kind) staff.words.push({ m, leads, above: own ? above : !above, at: d.at, w: size.w });
      }
    }
  }

  /**
   * Where a line of music ends, no piece of a hairpin is a mere crumb: a tail that
   * would be one is left out, so that the hairpin ends with the line, and one that
   * would begin with one begins on the next line. So does one that starts a hair
   * before the break. One that stops a hair after it, on a rest, ends with the line.
   */
  breakHairpins(lines) {
    for (const h of this.hairpins) Object.assign(h, { shownFrom: h.from, shownTo: h.to });
    lines.slice(1).forEach((line, i) => {
      const at = line.start;
      const crossing = [...line.spanners.hairpins.values()].flat().filter((h) => h.from < at - EPS && (h.to > at + EPS || (h.underGraces && h.to > at - EPS)));
      for (const h of crossing) {
        const marks = dynamicsBeside(h);
        const before = this.hairpins.findLast((o) => o.staff === h.staff && o.above === h.above && o.from < h.from - EPS);
        const [head, tail] = [lines[i].hairpinRoom(h, marks, before), line.hairpinRoom(h, marks)];
        const [short, brief] = [head < HAIRPIN_LEAST, tail < HAIRPIN_LEAST];
        if ((brief && tail <= head) || (!short && h.to < at + HAIR && !h.underGraces && !this.plays(h, line.first, (q) => q < h.to + EPS))) h.shownTo = at;
        else if (short || (!brief && h.from > at - HAIR)) h.shownFrom = at;
      }
    });
  }

  /** Gives each line of music what is under way at some point of it (`spanners`), by staff; only the slurs are one list. */
  shareSpanners(lines) {
    const share = (list, from, to, add) => {
      for (const q of list) {
        const [start, end] = [from(q), to(q)];
        for (let i = firstWhere(lines, (l) => start < l.end - EPS); i < lines.length && end >= lines[i].start - EPS; i += 1) add(lines[i].spanners, q);
      }
    };
    const byStaff = (name, list, staffOf, from, to) => {
      for (const { spanners } of lines) spanners[name] = new Map();
      share(list, from, to, ({ [name]: map }, q) => {
        const staff = staffOf(q);
        if (!map.has(staff)) map.set(staff, []);
        map.get(staff).push(q);
      });
    };
    const own = (q) => q.staff;
    for (const line of lines) line.spanners = { slurs: [] };
    share(this.slurs, (q) => q.from.e.at, (q) => q.to.e.at, ({ slurs }, q) => slurs.push(q));
    byStaff('ties', this.ties, (q) => q.from.staff, (q) => q.from.at, (q) => (q.to || q.from).at);
    byStaff('trills', this.trills, own, (q) => q.from.at, (q) => q.end);
    byStaff('glisses', this.model.glisses, (q) => q.from.e.staff, (q) => q.from.e.at, (q) => q.to.e.at);
    byStaff('hairpins', this.hairpins, own, (q) => q.from - 1, (q) => q.to + 1); // see SystemDrawer.hairpinsBeside
    byStaff('lines', this.lines, own, (q) => q.from, (q) => q.to);
    byStaff('boxes', this.model.boxes, own, (q) => q.entries[0].at, (q) => q.entries[q.entries.length - 1].at);
    byStaff('durations', this.model.durations, own, (q) => q.from + SNAP, (q) => q.to - SNAP);
    this.likeSlurs(lines);
  }

  /**
   * How much longer the usual slur of a figure is than each one, negative if it is
   * shorter: the same notes with the same marks look alike in every line, however wide
   * their bars are there (`spare`, see SystemDrawer.underStacks).
   */
  likeSlurs(lines) {
    const figures = new Map();
    for (const line of lines) {
      line.spare = new Map();
      for (const q of line.spanners.slurs) {
        const notes = [q.from.e, q.to.e];
        if (q.from.g || q.to.g || !notes.some((e) => e.articulations.length) || notes.some((e) => e.at < line.start - EPS || e.at > line.end - EPS)) continue; // eslint-disable-line no-continue
        const key = [q.up, Math.round((q.to.e.at - q.from.e.at) * 1024), ...notes.map((e) => `${e.stemDown} ${e.articulations} ${e.notes.map((n) => n.pos)}`)].join('|');
        if (!figures.has(key)) figures.set(key, []);
        figures.get(key).push({ q, line, span: line.entryX(q.to.e) - line.entryX(q.from.e) });
      }
    }
    for (const like of figures.values()) {
      const spans = like.map(({ span }) => span).sort((a, b) => a - b);
      const [short, middle] = [spans[(spans.length - 1) >> 1], spans[spans.length >> 1]];
      // Where the middle two are far apart neither is usual: beside two marks the shorter would be a hook, so it decides.
      const usual = middle - short > 10 && like[0].q.from.e.articulations.length > 1 ? short : middle;
      for (const { q, line, span } of like) line.spare.set(q, usual - span);
    }
  }

  /** The part a voice belongs to; without `part`, its brace, else its staff. */
  instrumentOf(voice) {
    if (voice.part !== undefined) return `p:${voice.part}`;
    const g = this.model.groups.find((q) => q.type === 'brace' && q.voiceIds.includes(voice.id));
    return g ? `g:${g.voiceIds[0]}` : `s:${voice.staff.index}`;
  }

  /**
   * Glissandi, and the rolled chords some programs write as a wavy glissando
   * whose two ends share a beat. Runs before the bars are measured, because
   * both need room. A start or stop left alone is dropped.
   */
  pairGlisses() {
    const { model } = this;
    model.glisses = [];
    let starts = [];
    let stops = [];
    for (const voice of model.voices) {
      const instrument = this.instrumentOf(voice);
      for (const { entry: e } of voice.events) {
        const take = (notes, g, at) => {
          for (const n of notes) {
            for (const mark of [].concat(n.src.gliss || [])) (mark.type === 'start' ? starts : stops).push({ e, g, n, at, mark, voice, instrument });
          }
        };
        const before = e.graces.filter((g) => !g.after);
        before.forEach((g, i) => take(g.notes, g, e.at - EPS * (before.length - i)));
        if (!e.hidden) take(e.notes, undefined, e.at);
        e.graces.filter((g) => g.after).forEach((g, i) => take(g.notes, g, e.at + EPS * (i + 1)));
        if (e.el.arpeggio && !e.hidden && e.notes.length) this.addRoll(e, e);
      }
    }
    const begun = [...starts];
    const together = (o, z) => Math.abs(o.at - z.at) < EPS / 2 && (o.n === z.n || (o.mark.line === 'wavy' && !o.g && !z.g));
    // A wave that starts and stops on one note of a chord rolls the whole chord; on a single note it is a fall.
    const rolls = (o) => o.mark.line === 'wavy' && !o.g && o.e.notes.length > 1;
    // A glissando ends where its own voice next plays, whichever voice it joins.
    const next = (o, z) => o.at < z.at - EPS / 2 && !o.voice.events.some(({ entry: q }) => q.at > o.e.at + EPS && q.at < z.e.at - EPS
      && !q.hidden && q.notes.some((n) => n.tie !== 'stop' && n.tie !== 'continue'));
    const sameVoice = (o, z) => o.voice === z.voice;
    const sameStaff = (o, z) => o.voice.staff === z.voice.staff;
    const pair = (tests) => {
      stops = stops.filter((z) => {
        const mine = starts.filter((o) => o.instrument === z.instrument && o.mark.id === z.mark.id);
        const o = tests.map((t) => mine.filter((q) => t(q, z)).pop()).find(Boolean);
        if (!o) return true;
        starts = starts.filter((q) => q !== o);
        if (together(o, z) && (o.n !== z.n || rolls(o))) this.addRoll(o.e, z.e);
        else model.glisses.push({ from: o, to: z, line: o.mark.line, text: o.mark.text });
        return false;
      });
    };
    starts.sort((a, b) => a.at - b.at);
    stops.sort((a, b) => a.at - b.at);
    pair([
      (o, z) => sameVoice(o, z) && next(o, z),
      (o, z) => sameVoice(o, z) && together(o, z),
      (o, z) => sameStaff(o, z) && together(o, z),
      together,
    ]);
    pair([(o, z) => sameStaff(o, z) && next(o, z), next]);
    // What is left passes over written notes, up to the next start in its voice.
    pair([(o, z) => sameVoice(o, z) && o.at < z.at - EPS / 2
      && !begun.some((p) => sameVoice(p, z) && p.mark.id === z.mark.id && p.at > o.at + EPS / 2 && p.at < z.at - EPS / 2)]);
  }

  /** One wave for all notes of a chord, or of the two chords that hold its ends, on one staff or across several. */
  addRoll(a, b) {
    const depth = (n) => n.staff.index * 1000 - n.pos;
    const notes = [...a.notes, ...b.notes].sort((p, q) => depth(p) - depth(q));
    const [high, low] = [notes[0], notes[notes.length - 1]];
    if ((a.rolls || []).some((r) => r.low === low && r.high === high)) return;
    const roll = { at: a.at, low, high };
    const first = Math.min(high.staff.index, a.staff.index, b.staff.index);
    const last = Math.max(low.staff.index, a.staff.index, b.staff.index);
    for (const staff of this.model.staves.slice(first, last + 1)) {
      for (const e of staff.bars[a.bar].entries) if (Math.abs(e.at - roll.at) < EPS) (e.rolls = e.rolls || []).push(roll);
    }
  }

  /**
   * Trill lines, by staff. Either end may stand on a rest, often a hidden one that
   * only holds its place. The line then starts over the note that sounds there, or
   * over the next one within a beat. A line always begins with "tr", also when the
   * file does not list the sign. Runs before the bars are measured, because it needs room.
   */
  pairTrills() {
    this.trills = [];
    for (const staff of this.model.staves) {
      const entries = staff.bars.flatMap((b) => b.entries).sort((a, b) => a.at - b.at || a.voice.slot - b.voice.slot);
      const shown = (e) => !e.hidden && !e.rest;
      const noteAt = (at) => entries.filter((e) => shown(e) && e.at <= at + EPS && e.at + e.dur > at + EPS).pop()
        || entries.find((e) => shown(e) && e.at > at && e.at <= at + 1 + EPS);
      const open = [];
      for (const e of entries) {
        for (const type of [].concat(e.el.trillLine || [])) {
          if (type === 'start') {
            const from = shown(e) ? e : noteAt(e.at);
            if (from) {
              open.push({ staff, voice: e.voice, from });
              from.trillLine = true;
              if (!from.ornaments.includes('trill')) from.ornaments = [...from.ornaments, 'trill'];
            }
          } else {
            const own = open.filter((t) => t.voice === e.voice).pop() || open[open.length - 1];
            if (own) { open.splice(open.indexOf(own), 1); this.trills.push({ ...own, stop: e }); }
          }
        }
      }
      this.trills.push(...open);
      for (const e of entries) if (e.ornaments.includes('trill')) placeOtherNote(e);
    }
  }

  /**
   * The last note under a trill's line and the time where the line ends. That note is
   * the last one that begins before the stop, or the stop's own note if it is tied on.
   * Without a stop only ties carry the trill on. No line passes a rest. A
   * hidden rest that holds the stop, after the last note's time, takes the line on.
   */
  endTrill({ from, stop }) {
    let last = from;
    let next;
    for (const { entry: e } of from.voice.events) {
      if (e.hidden || e.at <= from.at + EPS) continue; // eslint-disable-line no-continue
      const before = stop && e.at < stop.at - EPS;
      const tied = (!stop || e === stop) && this.ties.some((t) => t.to === e && !t.g);
      if (e.rest || !(before || tied)) { next = e; break; }
      last = e;
    }
    const reach = stop && stop.hidden ? Math.min(stop.at + stop.dur, next ? next.at : Infinity) : 0;
    return { to: last, end: Math.max(last.at + last.dur, reach) };
  }

  /**
   * What heads the music on one staff does so on every staff that has the words there, also where the
   * song does not say so: at about that beat, or with a metronome mark of their own anywhere in that bar.
   * Words on just the staves that have the metronome mark of their bar are such a heading as well, and so
   * are bold words written below the staff, other than those that lead to a dynamic.
   */
  pairHeadings() {
    const all = this.model.staves.flatMap((s) => s.bars.flatMap((b) => b.markers));
    const lead = (m) => { m.el = { ...m.el, directive: true }; };
    const isMark = (m) => layerOf(m.el) === LAYER.tempo && overTime(m.el);
    const plain = (m) => !isHeading(m.el) && !isMark(m) && !PLAYING.test(wordsOf(m.el)) && [LAYER.words, LAYER.heading].includes(layerOf(m.el));
    all.filter((m) => plain(m) && layerOf(m.el) === LAYER.heading && !wordsAbove(m.el) && !LEADING.test(wordsOf(m.el))).forEach(lead);
    for (const bar of this.model.bars) {
      const here = this.model.staves.flatMap((s) => s.bars[bar.index].markers);
      const marked = [...new Set(here.filter(isMark).map((m) => m.staff))];
      const others = marked.length > 1 ? here.filter((m) => plain(m) && wordsAbove(m.el)) : [];
      for (const words of new Set(others.map((m) => wordsOf(m.el)))) {
        const copies = others.filter((m) => wordsOf(m.el) === words);
        const staves = new Set(copies.map((m) => m.staff));
        if (staves.size === marked.length && marked.every((s) => staves.has(s))) copies.forEach(lead);
      }
    }
    const heads = all.filter((m) => isHeading(m.el) && layerOf(m.el) === LAYER.heading);
    const marked = (m) => m.staff.bars[m.bar].markers.some(isMark);
    const near = (m, q) => Math.abs(q.at - m.at) < COPY_APART || (q.bar === m.bar && marked(m) && marked(q));
    for (const m of all) {
      const words = !isHeading(m.el) && wordsOf(m.el);
      if (!words || !wordsAbove(m.el) || PLAYING.test(words) || layerOf(m.el) === LAYER.boxed) continue; // eslint-disable-line no-continue
      if (heads.some((q) => q.staff !== m.staff && wordsOf(q.el) === words && near(m, q))) lead(m);
    }
  }

  /** Numbered slurs: every end, by instrument and number, then joined in pairs. */
  pairSlurs() {
    const ends = new Map();
    for (const voice of this.model.voices) {
      const instrument = this.instrumentOf(voice);
      for (const { entry: e } of voice.events) {
        const take = (list, g, at) => {
          for (const mark of [].concat(list || [])) {
            const key = `${instrument} ${mark.id}`;
            if (!ends.has(key)) ends.set(key, { start: [], stop: [] });
            const same = ends.get(key)[mark.type];
            if (same) same.push({ ref: { e, g }, mark, at, voice });
          }
        };
        const before = e.graces.filter((g) => !g.after);
        before.forEach((g, i) => take(g.src.slurs, g, e.at - EPS * (before.length - i)));
        take(e.el.slurs, undefined, e.at);
        e.graces.filter((g) => g.after).forEach((g, i) => take(g.src.slurs, g, e.at + EPS * (i + 1)));
      }
    }
    const shown = ({ e, g }) => Boolean(g) || !e.hidden;
    const pairs = [...ends.values()].flatMap(({ start, stop }) => matchSlurs(start, stop));
    pairs.sort(([, a], [, b]) => a.at - b.at);
    for (const [o, z] of pairs) if (shown(o.ref) && shown(z.ref)) this.addSlur(o.ref, z.ref, o.mark);
  }

  addSlur(from, to, mark) {
    if (from.e === to.e && !from.g && !to.g) return;
    let up;
    const { e } = from;
    const crossing = !from.g && !to.g && [e, to.e].some((o) => o.beam && o.beam.cross);
    if (crossing) {
      // On a beam between two staves Finale's stored side is not the one it prints: the
      // slur lies on the notehead side, or above where its ends face both ways. Between
      // notes on two staves the file is right.
      const twoStaves = e.notes[0].staff !== to.e.notes[0].staff;
      if (twoStaves && mark.side) up = mark.side === 'above';
      else up = e.stemDown === to.e.stemDown ? e.stemDown : true;
    } else if (mark.side) up = mark.side === 'above';
    else if (e.forced && !e.alone) up = e.forced === 'up';
    else {
      // Above unless every stem under it points up.
      const { events } = e.voice;
      up = false;
      for (let i = firstWhere(events, (ev) => ev.at >= e.at - EPS); i < events.length && events[i].at <= to.e.at + EPS && !up; i += 1) { const o = events[i].entry; up = !o.rest && !o.hidden && o.stemDown; }
      if (from.g && !from.g.after && from.e === to.e) up = false;
    }
    // The same slur listed twice is drawn once; the slur shapes would set the two apart.
    if (this.slurs.some((q) => q.from.e === e && q.to.e === to.e && q.from.g === from.g && q.to.g === to.g && q.up === up)) return;
    this.slurs.push({ from, to, up, dashed: Boolean(mark.dashed) });
  }

  // ---- layout ----------------------------------------------------------------

  /** The least width of a line that holds only this bar. */
  barNeeds(i) {
    const s = this.sizes[i];
    const next = this.sizes[i + 1];
    const courtesy = next ? signatureWidth(next.keyW, next.timeW) : 0;
    return this.preludeWidth(i, i) + this.nameWidth(i === 0) + s.lead + s.minSum + s.tail + courtesy + 8;
  }

  /**
   * The whole score. Lines that `render()` has not drawn yet are drawn first: right after it this takes about twice as long.
   * @param {number} cssWidth
   * @returns {{ width:number, height:number, viewBox:string, body:string, systems:Array }}
   */
  layout(cssWidth) {
    if (this.view && this.view.score === this) this.view.fill(); // its lines share their notes with the new ones
    return this.layoutAt(...this.fit(cssWidth));
  }

  /** The width of the lines in the units of the drawing, and CSS px to a unit. */
  fit(cssWidth) {
    const k = this.options.scale * BASE_SCALE;
    // A bar wider than the window, its columns as close as they can stand, makes
    // the whole score a little smaller; past that, only the line that holds it
    // shrinks (see layoutAt).
    if (this.needed === undefined) this.needed = Math.max(0, ...this.sizes.slice(1).map((_, i) => this.barNeeds(i + 1)));
    // Before that, the names on the first line are shortened; also where they would take much of a narrow line.
    this.shortNames = false;
    this.shortNames = this.barNeeds(0) > cssWidth / k || this.nameWidth(true) > (cssWidth / k) * NAMES_SHARE;
    const fit = Math.min(k, Math.max(this.options.minScale * k, cssWidth / Math.max(this.needed, this.barNeeds(0))));
    return [cssWidth / fit, fit];
  }

  layoutAt(units, k) {
    const plan = this.plan(units, k);
    plan.lines.forEach((line) => this.drawLine(plan, line));
    const height = this.stack(plan);
    const { lines, right, used } = plan;
    return {
      k,
      width: right * k,
      height: height * k,
      viewBox: `0 0 ${Math.ceil(right)} ${height}`,
      body: `<defs>${defsOf(used)}</defs>${plan.heading}${lines.map(lineSvg).join('')}`,
      systems: lines.map(({ sys, y, scale, top, foot }) => ({ ...sys, svg: undefined, y, scale, top, bottom: foot - y })),
    };
  }

  /** The breaks and the horizontal places of all lines; nothing is drawn yet but the title. */
  plan(units, k) {
    const width = Math.max(300, units);
    this.used = new Set();
    this.pixels = k * (this.options.pixelRatio || globalThis.devicePixelRatio || 1);
    const usable = width - 4;
    const systems = this.options.lineBreaks ? this.fixedSystems()
      : breakSystems(this.sizes, (i, last) => usable - this.preludeWidth(i, last) - this.nameWidth(i === 0), (i) => Boolean(this.model.bars[i].title));
    const options = { ...this.options }; // lines may be drawn after a change in them
    const { svg: heading, height: start } = titleBlock(this.options.title ? this.song : {}, width);
    const drawers = systems.map((range) => new SystemDrawer(this, range, options).prepare(usable));
    this.shareSpanners(drawers);
    this.breakHairpins(drawers);
    const lines = drawers.map((drawer, i) => ({ drawer, ...this.songBars(systems[i]) }));
    return { k, right: width, usable, used: this.used, heading, start, lines };
  }

  /** Draws one line of a plan. The lines may come in any order. */
  drawLine({ usable, right }, line) {
    const { drawer, firstBar, lastBar } = line;
    const sys = { ...drawer.draw(usable), firstBar, lastBar };
    const ratio = (right - 4) / sys.right;
    const scale = ratio > 0.999 ? 1 : ratio;
    const { title } = drawer.bars[0].bar;
    if (title && this.options.title) {
      const over = movementTitle(title, usable);
      sys.svg = `<g transform="translate(0 ${Math.round(sys.top)}) scale(${(1 / scale).toFixed(4)})">${over.svg}</g>${sys.svg}`;
      sys.top -= over.height / scale;
    }
    const x = this.nameWidth(false);
    const notes = this.footnotes.filter(({ bar }) => bar >= firstBar && bar <= lastBar)
      .map(({ note }) => ({ x, ...footnoteBlock(note, usable - x, (runs) => drawer.textLine(runs)) }));
    Object.assign(line, { sys, scale, top: sys.top * scale, low: sys.bottom * scale, notes });
  }

  /** Sets the lines of a plan, each with its footnotes, one under the other. Returns the height of the whole. */
  stack({ lines, start }) {
    let y = start;
    let before = null; // the last staff line of the line before, and its widest gap
    for (const line of lines) {
      line.y = y - line.top + 6;
      const own = line.sys && line.sys.lines;
      // Farther apart than any two staves inside them, or the eye finds no end of a system.
      if (own && before) line.y = Math.max(line.y, before.y + SYSTEMS_APART * Math.max(before.gap, own.gap * line.scale) - own.top * line.scale);
      before = own && { y: line.y + own.bottom * line.scale, gap: own.gap * line.scale };
      line.foot = line.y + line.low;
      line.notes.forEach((note, i) => {
        note.y = line.foot + (i ? FOOTNOTE_AIR.note : FOOTNOTE_AIR.music);
        line.foot = note.y + note.h;
      });
      y = line.foot + this.options.systemGap;
    }
    return Math.ceil(y - this.options.systemGap + 12);
  }

  /** Bars of the model, counted as the song counts them: several rests may print as one bar. */
  songBars([first, last]) {
    const { bars } = this.model;
    const at = (bar) => bar.songBar ?? bar.index;
    return { firstBar: at(bars[first]), lastBar: at(bars[last]) + (bars[last].rests || 1) - 1 };
  }

  fixedSystems() {
    const n = this.sizes.length;
    const holding = (b) => this.model.bars.findIndex((_, i) => this.songBars([i, i]).lastBar >= b);
    const movements = this.model.bars.flatMap((bar, i) => (bar.title ? [i] : []));
    const starts = [...new Set([0, ...movements, ...this.options.lineBreaks.filter((b) => b >= 0).map(holding)])].filter((b) => b >= 0).sort((a, b) => a - b);
    return starts.map((b, i) => [b, (starts[i + 1] ?? n) - 1]);
  }

  /** The SVG as a string, for a server or a file. */
  toSvg(song, cssWidth) {
    if (song) this.setSong(song);
    return svgOf(this.layout(cssWidth || this.options.width || 900));
  }

  /**
   * Draws the score in its container and follows the container's width. A large score
   * keeps only the lines near the window in the page (see `virtualize`).
   * @param {Object} [song] - by default the one it has
   * @returns {SVGSVGElement}
   */
  render(song) {
    const { container, view } = this;
    if (view) view.stop();
    const printing = Boolean(this.rejoin);
    if (printing) this.rejoin();
    this.rejoin = null;
    this.view = null;
    if (song) this.setSong(song);
    if (!container) throw new Error('render() needs a container; use toSvg() without one.');
    const width = this.options.width || container.clientWidth || 900;
    this.shownWidth = width;
    const removed = linesIn(this.svg);
    const began = performance.now();
    if (this.options.virtualize ?? this.isLarge()) {
      this.view = new ScoreView(this, this.plan(...this.fit(width)), song || !view ? undefined : view.place);
    } else {
      const l = this.layout(width);
      this.extents = l.systems.map(({ y, top, bottom }) => ({ top: y + top, foot: y + bottom }));
      container.innerHTML = svgOf(l);
      container.firstElementChild.style.cssText = 'display:block;width:100%;height:auto';
    }
    this.svg = container.firstElementChild;
    shown.set(container, this);
    this.cost = performance.now() - began;
    const { defaultView } = container.ownerDocument;
    if (defaultView && !this.unlisten) {
      this.unlisten = listen(defaultView, ['beforeprint', 'afterprint'], this, onPrint);
    }
    if ((!this.options.width || this.view) && !this.observer && typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => {
        if (this.view) this.view.update();
        if (this.options.width) return;
        const reflow = () => {
          this.frame = null;
          this.timer = null;
          if (container.clientWidth && Math.abs(container.clientWidth - this.shownWidth) >= 1) this.render();
        };
        // Small scores reflow on every frame of a drag. A large one scales with
        // the window meanwhile and reflows as soon as the drag pauses.
        if (this.cost < 24) { if (!this.frame) this.frame = requestAnimationFrame(reflow); return; }
        clearTimeout(this.timer);
        this.timer = setTimeout(reflow, 90);
      });
      this.observer.observe(container);
    }
    this.tellLines(linesIn(this.svg), removed);
    if (printing) this.beforePrint();
    return this.svg;
  }

  /** While the page prints every line has an SVG of its own (see `splitLines()`). */
  beforePrint() {
    if (this.rejoin || !this.svg.isConnected) return;
    if (this.view) this.view.showAll(true);
    this.rejoin = splitLines(this.svg, this.view ? this.view.extents() : this.extents);
  }

  afterPrint() {
    if (!this.rejoin) return;
    this.rejoin();
    this.rejoin = null;
    if (this.view) this.view.showAll(false);
  }

  isLarge() { return this.model.voices.reduce((sum, voice) => sum + voice.events.length, 0) > LARGE; }

  tellLines(added, removed) {
    const { onLines } = this.options;
    if (onLines && (added.length || removed.length)) onLines({ added, removed });
  }

  /**
   * Scrolls to the line that holds a bar, whether or not it is in the page yet.
   * @param {number} bar - 0-based, as the song counts them
   * @param {Object} [options] - as for `Element.scrollIntoView()`
   * @param {'start'|'center'|'end'|'nearest'} [options.block='nearest'] - 'nearest' moves nothing if the line already shows
   * @param {'auto'|'instant'|'smooth'} [options.behavior='auto'] - 'smooth' only where every line on the way has been drawn
   * @returns {SVGGElement|null} the line, `g.system`, now in the page; null if there is no such bar
   */
  showBar(bar, { block = 'nearest', behavior = 'auto' } = {}) {
    const exact = !this.view || this.view.want(bar);
    const line = linesIn(this.svg && this.container).find((g) => bar >= g.dataset.startMeasure && bar <= g.dataset.endMeasure);
    if (!line) return null;
    if (line.scrollIntoView) line.scrollIntoView({ block, inline: 'nearest', behavior: exact ? behavior : 'instant' });
    if (this.view) this.view.update();
    return line;
  }

  destroy() {
    if (this.unlisten) this.unlisten();
    if (this.observer) this.observer.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    if (this.view) this.view.stop();
    this.observer = null;
    this.frame = null;
    this.view = null;
    this.unlisten = null;
    if (shown.get(this.container) === this) shown.delete(this.container);
    if (this.rejoin) this.rejoin();
    this.rejoin = null;
    this.svg = null;
    if (this.container) this.container.innerHTML = '';
  }
}

// Out here, as a function made in a method may keep its `this` alive.
const onPrint = (score, { type }) => (type === 'beforeprint' ? score.beforePrint() : score.afterPrint());

const svgOf = (layout) => `${openSvg(layout)}${layout.body}</svg>`;

const linesIn = (element) => (element ? [...element.querySelectorAll('.system')] : []);

/** Does a staff print no lines somewhere under this line? */
function bareIn(staff, { from, to }) {
  const changes = [{ at: -Infinity, lines: staff.lines }, ...(staff.lineChanges || [])];
  return changes.some((c, i) => c.lines === 0 && c.at < to - EPS && (i + 1 === changes.length || changes[i + 1].at > from + EPS));
}

/**
 * A plain solid line that runs from a note to the next one, or as long as the
 * note lasts, bends its pitch: a glissando to the next note, else a fall. In a
 * chord it leaves the note that is neither tied on nor there again.
 */
function bendOf({ staff, from: start, to: stop }) {
  const notes = staff.bars.flatMap((b) => b.entries).filter((e) => !e.rest && !e.hidden).sort((a, b) => a.at - b.at);
  const i = notes.findLastIndex((e) => e.at <= start + EPS);
  const [e, next] = notes.slice(Math.max(0, i));
  if (i < 0 || e.at + e.dur < start + EPS || (next && next.at < stop - SNAP)) return null;
  const target = next && next.at < stop + SNAP ? next : null;
  const tied = (n) => n.tie === 'start' || n.tie === 'continue';
  const moves = e.notes.filter((n) => !target || (!tied(n) && !target.notes.some((o) => o.pos === n.pos)));
  if (!moves.length) return null;
  const end = (o, n) => ({ e: o, n, voice: o.voice });
  const from = end(e, moves[0]);
  return { from, to: target ? end(target, target.notes[0]) : from, line: 'solid', until: stop };
}

const besideStaff = new WeakMap();
/** The dynamics on the hairpin's side of its staff. */
function dynamicsBeside({ staff, above }) {
  if (!besideStaff.has(staff)) besideStaff.set(staff, [false, true].map((side) => dynamicsOn(staff, side)));
  return besideStaff.get(staff)[Number(above)];
}
function dynamicsOn(staff, above) {
  const marks = staff.bars.flatMap((b) => b.markers).filter((m) => m.el.dynamic !== undefined && (m.el.placement === 'above') === above);
  const onNotes = above ? [] : staff.bars.flatMap((b) => b.entries).filter((e) => e.el.dynamics);
  return [...marks, ...onNotes];
}

/** The first of them after a beat. */
const nextDynamic = (hairpin, after) => Math.min(...dynamicsBeside(hairpin).map((m) => m.at).filter((at) => at > after));

/**
 * A hairpin that starts and stops at one point lost its length in the file. It
 * runs from the last note or dynamic before it, or from the hairpin there, to
 * the next dynamic or hairpin; without one, for 4 beats at most.
 */
function stretch(h, before, hairpins) {
  const near = [...dynamicsBeside(h), ...h.staff.bars.flatMap((b) => b.entries).filter((e) => !e.rest && !e.hidden)].map((m) => m.at);
  h.from = Math.max(0, ...near.filter((at) => at <= h.from - 0.5), before ? before.to : 0);
  const next = hairpins.filter((o) => o.staff === h.staff && o.above === h.above && o.from > h.from + EPS && o.to > o.from + EPS).map((o) => o.from);
  h.to = Math.min(nextDynamic(h, h.from + EPS), ...next);
  const { bar } = h.staff.bars[h.staff.bars.length - 1];
  if (h.to === Infinity) h.to = Math.min(h.from + 4, bar.start + bar.beats);
}

/** An n within a beat of the closed end of a hairpin is part of the gesture, which reaches to it. */
function reachNiente(h, hairpins) {
  const grows = h.type === 'crescendo';
  const tip = grows ? h.from : h.to;
  const near = (at) => (grows ? tip - at : at - tip);
  const [first] = dynamicsBeside(h).filter((m) => near(m.at) > -EPS && near(m.at) < 1 + EPS).sort((a, b) => near(a.at) - near(b.at));
  if (!first || first.el.dynamic !== 'n') return;
  const between = (o) => o !== h && o.staff === h.staff && o.above === h.above && o.from < Math.max(tip, first.at) - EPS && o.to > Math.min(tip, first.at) + EPS;
  if (!hairpins.some(between)) h[grows ? 'from' : 'to'] = first.at;
}

/**
 * One hairpin at a time on each side of a staff: one inside another goes, and
 * one that runs into the next ends there, or at the dynamic before it.
 */
function withoutOverlaps(hairpins) {
  const kept = [];
  const last = new Map();
  for (const h of [...hairpins].sort((a, b) => a.from - b.from || b.to - a.to)) {
    const key = `${h.staff.index}|${h.above}`;
    const before = last.get(key);
    if (h.to < h.from + EPS) stretch(h, before, hairpins);
    if (before && h.to <= before.to + EPS) continue; // eslint-disable-line no-continue
    if (before && h.from < before.to - EPS) before.to = Math.min(h.from, nextDynamic(before, before.from + 0.25));
    last.set(key, h);
    kept.push(h);
  }
  return kept.filter((h) => h.to > h.from + EPS);
}

/**
 * Print several bars of rest as one that shows their number: those the song names
 * (`multiRest`), and with `unasked` every other run of empty bars too.
 */
function gatherRests(model, unasked) {
  const { bars, staves } = model;
  if (!unasked && !bars.some((b) => b.multiRest)) return;
  const all = (k, quality) => staves.every((s) => s.bars[k][quality]);
  const joins = (k) => !bars[k].multiRest && !bars[k].title && !bars[k].time && !bars[k].hasKeyChange && !bars[k].repeatStart && !bars[k].endings
    && !staves.some((s) => s.bars[k].clefBefore) && !bars[k - 1].staffBarlines && (!bars[k - 1].barline || bars[k - 1].barline === 'single') && !bars[k - 1].repeatEnd;
  const keep = [];
  for (let i = 0; i < bars.length; i += 1) {
    const { multiRest } = bars[i];
    const rests = (k) => (multiRest ? k < i + multiRest && all(k, 'silent') : unasked && all(k, 'empty'));
    let j = i;
    if (rests(i)) while (j + 1 < bars.length && joins(j + 1) && rests(j + 1)) j += 1;
    if (j > i) {
      const total = bars.slice(i, j + 1).reduce((a, b) => a + b.beats, 0);
      bars[i] = { ...bars[i], beats: total, rests: j - i + 1, barline: bars[j].barline, staffBarlines: bars[j].staffBarlines, repeatEnd: bars[j].repeatEnd };
      for (const s of staves) s.bars[i].markers.push(...lineEnds(s.bars.slice(i + 1, j + 1).flatMap((b) => b.markers)));
    }
    keep.push(i);
    i = j;
  }
  model.bars = keep.map((i, k) => ({ ...bars[i], index: k, songBar: i }));
  for (const s of staves) {
    s.bars = keep.map((i) => s.bars[i]);
    s.bars.forEach((b, k) => { b.bar = model.bars[k]; b.entries.forEach((e) => { e.bar = k; }); b.markers.forEach((m) => { m.bar = k; }); });
  }
}

/** What is left of the marks in bars that are not printed: the ends of lines that began before them. */
function lineEnds(markers) {
  const begun = new Set();
  return markers.filter(({ el, voice }) => {
    const kind = ['hairpin', 'line', 'ottava', 'pedal'].find((k) => el[k] !== undefined);
    if (!kind) return false;
    const key = `${kind}|${voice.id}|${el.id || ''}`;
    if (el.stop || el[kind] === 'stop') return !begun.delete(key);
    begun.add(key);
    return false;
  });
}

/**
 * A grace note in parentheses at a trill names its other note. It stands beside the
 * trilled note, also where the song has it at a later one that is tied on.
 */
function placeOtherNote(trilled) {
  const tied = (e) => !e.rest && e.notes.some((n) => n.tie === 'stop' || n.tie === 'continue');
  for (const { entry: e } of trilled.voice.events) {
    if (e.hidden || e.at < trilled.at - EPS) continue; // eslint-disable-line no-continue
    if (e !== trilled && !tied(e)) break;
    const named = e.graces.filter((g) => (e !== trilled || g.after) && g.notes.length && g.notes.every((n) => n.src.headParens));
    e.graces = e.graces.filter((g) => !named.includes(g));
    trilled.graces.push(...named.map((g) => Object.assign(g, { after: true, beside: true })));
  }
}
