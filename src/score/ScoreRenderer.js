/**
 * Full-score renderer for the shared song format: any number of staves and
 * voices, reflowed to the width it is given. `layout()` is DOM-free and
 * returns SVG text; `render()` puts it in a container and follows its width.
 */
import { buildModel } from './model.js';
import { layoutLyrics } from './lyrics.js';
import {
  measureBar, sizeEmptyBars, breakSystems, clefWidth, keyWidth, signatureWidth, SIG_GAP, SIG_PAD,
} from './spacing.js';
import {
  SystemDrawer, CHANGE, wordsOf, wordsAbove, levelWord,
} from './drawSystem.js';
import {
  placeSigns, groupSpans, LABEL_GAP, LABEL_SIZE,
} from './brackets.js';
import { GLYPHS, FU, textWidth } from './metrics.js';

const EPS = 1e-4;
const FACE_SLACK = 1.09; // the face that shows the names may run wider than Times
const NAMES_SHARE = 0.25; // of a line's width, the most that full names may take
export const FONT_STACK = "'Times New Roman', Times, 'Liberation Serif', serif";
// 1.75 mm to a staff space at 96 dpi, as in NotationRenderer.
const BASE_SCALE = (1.75 * 96) / 25.4 / 20;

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
   *   (0-based) instead of reflowing; a line that does not fit is shrunk
   * @param {number} [options.staffGap=120] - least space between the staves of two
   *   players, in units of 1/20 staff space; marks between them may open it farther,
   *   and beside a bracketed family it is three staff spaces more
   * @param {number} [options.braceGap=88] - the same between the staves of one instrument, at least 160 where a beam joins them
   * @param {number} [options.pixelRatio] - device pixels to a CSS px, the window's by
   *   default (1 without a window): no line gets thinner than the screen can show
   * @param {boolean} [options.measureNumbers=true] - at every line start, or at every
   *   bar if the song's own `measureNumbers` says so
   * @param {boolean} [options.title=true] - print title and composer
   */
  constructor(options = {}) {
    this.options = {
      scale: 1, measureNumbers: true, title: true, multiMeasureRests: false, hideEmptyStaves: false, minScale: 0.75, staffGap: 120, braceGap: 88, systemGap: 90, ...options,
    };
    this.container = options.container || null;
  }

  setSong(song) {
    this.song = song;
    this.model = buildModel(song);
    gatherRests(this.model, this.options.multiMeasureRests);
    layoutLyrics(this.model);
    this.pairGlisses();
    this.needed = undefined;
    this.sizes = sizeEmptyBars(this.model, this.model.bars.map((_, i) => measureBar(this.model, i)));
    this.collectSpanners();
    this.bracketWidth = placeSigns(this.model.groups, this.model.staves).width;
    // Heavy brackets have one shape throughout: short hooks where none of them joins staves.
    this.shortBrackets = !groupSpans(this.model.groups, this.model.staves).some(({ g, a, z }) => g.type === 'bracket' && a < z);
    this.cache = new Map();
    return this;
  }

  // ---- widths at the start of a system -----------------------------------
  // Measured from the staves it prints. Which these are is known once its bars
  // are; before that every staff counts, so that no line gets too full.

  clefColumn(bi, staves = this.model.staves) {
    const widest = Math.max(0, ...staves.map((s) => (s.bars[bi].clefless ? 0 : clefWidth(s.bars[bi].clef) * s.size)));
    return widest && SIG_GAP + widest;
  }

  keyColumn(bi, staves = this.model.staves) {
    return Math.max(0, ...staves.map((s) => (s.bars[bi].clef.startsWith('percussion') ? 0 : keyWidth(s.bars[bi].keyShown, null, s.size))));
  }

  preludeWidth(bi, staves) {
    const signatures = signatureWidth(this.keyColumn(bi, staves), this.sizes[bi].timeW);
    return this.clefColumn(bi, staves) + (signatures || SIG_PAD) + (this.model.bars[bi].repeatStart ? 40 : 0);
  }

  /** Notes stand closer to a bare clef than to a key or time signature. */
  bareClef(bi, staves) { return !this.keyColumn(bi, staves) && !this.sizes[bi].timeW && !this.model.bars[bi].repeatStart; }

  /** What a staff or group is called on the first line, where a narrow window may shorten it, and on the others. */
  nameOf({ name, abbreviation }, first) {
    return first && !(this.shortNames && name && abbreviation) ? name : abbreviation;
  }

  nameWidth(first) {
    const names = [...this.model.staves, ...this.model.groups].map((s) => this.nameOf(s, first)).filter(Boolean);
    const widest = Math.max(0, ...names.flatMap((n) => n.split('\n')).map((n) => textWidth(n, LABEL_SIZE)));
    return this.bracketWidth + (widest && widest * FACE_SLACK + LABEL_GAP);
  }

  // ---- spanners ------------------------------------------------------------

  /**
   * A beam between two staves fills the space between them. Hairpins, texts
   * and marks placed above go outside: below the lower staff, or above the
   * upper one. A dynamic goes along when it belongs to a line down there.
   * Any other may stay between the staves, if drawDynamics finds it room.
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
    for (const h of this.hairpins) {
      const beam = beams.find((b) => between(b, h.staff, h.above) && b.notes.some((e) => e.at >= h.from - EPS && e.at < h.to - EPS));
      if (beam) h.staff = outside(beam, h.above);
    }
    const move = (m, staff) => {
      const old = m.staff.bars[m.bar].markers;
      old.splice(old.indexOf(m), 1);
      m.staff = staff;
      staff.bars[m.bar].markers.push(m);
    };
    // A line of dashes takes its words along.
    for (const l of this.lines) {
      const from = l.word ? Math.min(l.word.at, l.from) : l.from;
      const beam = !l.system && beams.find((b) => between(b, l.staff, l.above) && b.to >= from - EPS && b.from < l.to - EPS);
      if (!beam) continue; // eslint-disable-line no-continue
      const staff = outside(beam, l.above);
      for (const m of [l.word, l.next]) if (m && m.staff === l.staff) move(m, staff);
      l.staff = staff;
    }
    const dynamics = staves.map((s) => s.bars.flatMap((b) => b.markers).filter((m) => m.el.dynamic !== undefined && m.el.placement !== 'above'));
    /** Does this dynamic start, end or continue the line below the lower staff? */
    const joins = (m, b) => {
      const low = dynamics[b.lo].filter((d) => d !== m);
      const free = (from, to) => !low.some((d) => d.at >= from - EPS && d.at <= to + EPS);
      const lines = this.hairpins.filter((h) => !h.above && h.staff.index === b.lo);
      if (lines.some((h) => (h.from > m.at + EPS && h.from <= m.at + 1 && free(h.from - 1, h.from)) || (h.to <= m.at + EPS && h.to >= m.at - 0.5 && free(h.to, m.at)))) return true;
      return low.some((d) => d.at >= b.from - EPS && d.at < m.at - EPS)
        && !dynamics[m.staff.index].some((d) => d !== m && d.at >= b.from - EPS && d.at < m.at)
        && !this.hairpins.some((h) => !h.above && h.staff === m.staff && h.from > m.at - EPS && h.from <= m.at + 1);
    };
    for (const m of staves.flatMap((s) => s.bars.flatMap((b) => b.markers))) {
      const { el } = m;
      const dynamic = el.dynamic !== undefined;
      if (!dynamic && (el.text === undefined || el.system)) continue; // eslint-disable-line no-continue
      const above = dynamic ? el.placement === 'above' : el.placement !== 'below';
      const beam = beams.find((b) => between(b, m.staff, above) && m.at >= b.from - EPS && m.at <= b.to + EPS);
      if (!beam || (dynamic && !above && !joins(m, beam))) continue; // eslint-disable-line no-continue
      move(m, outside(beam, above));
    }
  }

  /**
   * Which word a line of dashes continues, and which word follows it: the
   * three are one line of text. A word like "accel." comes before any other
   * text near the start of the line. A bracket that opens with a hook stands
   * for itself. What touches a mark of the whole system is printed with it.
   */
  joinLines() {
    const { staves, bars } = this.model;
    const change = (m) => CHANGE.test(wordsOf(m.el));
    const used = new Set();
    const all = staves.map((s) => s.bars.flatMap((b) => b.markers).filter((m) => /[a-z]{2}/i.test(wordsOf(m.el))));
    const joined = [...this.lines].sort((a, b) => a.from - b.from).filter((l) => l.dash !== 'solid' || !l.begin);
    for (const l of joined) {
      const top = l.staff.index === 0;
      const pool = all.flatMap((list, i) => list.filter((m) => (m.el.system ? top && l.above : i === l.staff.index) && wordsAbove(m.el) === l.above));
      pool.sort((a, b) => a.at - b.at || Boolean(a.el.system) - Boolean(b.el.system));
      const bar = bars.findIndex((b) => l.from < b.start + b.beats - EPS);
      const since = bars[Math.max(0, (bar < 0 ? bars.length : bar) - 1)].start;
      const before = pool.filter((m) => m.at <= l.from + EPS && m.at >= since - EPS && !used.has(m)).reverse();
      const inside = pool.find((m) => m.at > l.from && m.at < l.from + ((l.to - l.from) * 2) / 3 && change(m));
      l.word = before.find(change) || inside || before[0];
      if (l.word) used.add(l.word);
      const after = pool.filter((m) => m !== l.word && m.at > l.from + EPS && m.at >= l.to - 0.5 && m.at <= l.to + 1);
      l.next = after.find(change) || after[0];
    }
    for (const l of joined.reverse()) {
      const words = [l.word, l.next].filter(Boolean);
      l.system = words.some((m) => m.el.system) && words.every((m) => m.el.text !== undefined);
      if (l.system) for (const m of words) m.el = { ...m.el, system: true };
      l.level = Boolean(l.word) && !l.system && levelWord(l.word.el);
    }
  }

  collectSpanners() {
    const { model } = this;
    this.ties = [];
    this.slurs = [];
    this.trills = [];
    this.hairpins = [];
    this.lines = [];
    const end = model.bars.reduce((s, b) => s + b.beats, 0);
    for (const staff of model.staves) {
      const entries = staff.bars.flatMap((b) => b.entries).filter((e) => !e.hidden).sort((a, b) => a.at - b.at || a.voice.slot - b.voice.slot);
      const byStart = new Map();
      for (const e of entries) { const k = Math.round(e.at * 1024); if (!byStart.has(k)) byStart.set(k, []); byStart.get(k).push(e); }
      for (const e of entries) {
        for (const n of e.notes) {
          if (n.src.letRing) this.ties.push({ from: e, note: n, to: null });
          if (n.tie !== 'start' && n.tie !== 'continue') continue; // eslint-disable-line no-continue
          let next = (byStart.get(Math.round((e.at + e.dur) * 1024)) || []).filter((o) => !o.rest);
          // Hidden rests, as after a fermata, do not break a tie.
          if (!next.length) next = [entries.find((o) => o.voice === e.voice && o.at > e.at + EPS)].filter((o) => o && !o.rest);
          next.sort((a, b) => (b.voice === e.voice) - (a.voice === e.voice));
          for (const o of next) {
            const m = o.notes.find((q) => (n.pitch ? q.pitch === n.pitch : q.pos === n.pos) && (q.tie === 'stop' || q.tie === 'continue')) || (o.voice === e.voice && o.notes.find((q) => q.pitch === n.pitch));
            if (m) { this.ties.push({ from: e, note: n, to: o, toNote: m }); break; }
          }
        }
      }
      const openTrill = [];
      // The stop of a trill line may stand on the note after it. Only a tie carries the trill on to that note.
      const lastTrilled = (from, stop) => (this.ties.some((t) => t.to === stop) ? stop
        : entries.filter((e) => e.voice === from.voice && !e.rest && e.at > from.at && e.at < stop.at - 1e-4).pop() || from);
      for (const e of entries) {
        for (const t of [].concat(e.el.trillLine || [])) {
          if (t === 'start') openTrill.push(e);
          else if (openTrill.length) { const from = openTrill.shift(); this.trills.push({ staff, from, to: lastTrilled(from, e) }); }
        }
      }
      openTrill.forEach((e) => this.trills.push({ staff, from: e, to: null }));
      const open = new Map();
      const strayStops = new Map();
      // A hairpin whose stop is missing ends at the next one or the next dynamic.
      const unstopped = (h, to) => {
        // Its stop came first: drawn from right to left, so it opens the other way.
        if (h.stray >= h.from - 4) return { ...h, type: h.type === 'crescendo' ? 'diminuendo' : 'crescendo', from: h.stray, to: h.from };
        return { ...h, to: Math.min(to, nextDynamic(h, h.from + 0.25)) };
      };
      for (const m of staff.bars.flatMap((b) => b.markers)) {
        const { el } = m;
        const key = `${el.hairpin ? 'h' : 'l'}|${m.voice.id}|${el.id || ''}`;
        if (el.hairpin) {
          const last = open.get(key);
          if ((el.stop || el.start) && last) { this.hairpins.push(el.start ? unstopped(last, m.at) : { ...last, to: m.at }); open.delete(key); }
          if (el.stop && !last) strayStops.set(key, m.at);
          if (el.start) { open.set(key, { staff, type: el.hairpin, from: m.at, above: el.placement === 'above', stray: strayStops.get(key) }); strayStops.delete(key); }
        } else if (el.line) {
          if (el.line === 'stop' && open.has(key)) { this.lines.push({ ...open.get(key), to: m.at, end: el.end }); open.delete(key); }
          if (el.line === 'start') open.set(key, { staff, from: m.at, dash: el.dash, begin: el.end, above: el.placement !== 'below' });
        }
      }
      for (const [k, h] of open) if (k[0] === 'h') this.hairpins.push(unstopped(h, Math.min(end, h.from + 4)));
    }
    this.hairpins = this.hairpins.filter((h) => h.to > h.from + EPS);
    this.joinLines();
    this.leaveCrossBeams();
    this.hairpins = withoutOverlaps(this.hairpins);
    // One that ends a hair past a barline, or just past it on a dynamic, leaves no
    // tail on a new line: where the music breaks there it ends at the barline.
    for (const h of this.hairpins) {
      const bar = [...model.bars].reverse().find((b) => b.start < h.to - EPS);
      const past = h.to - bar.start;
      if (h.from < bar.start - EPS && (past < 0.1 || (past < 0.25 && nextDynamic(h, bar.start - EPS) < h.to))) h.toAtBreak = bar.start;
    }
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

  /** Everything that is under way at some point of a system, by staff. */
  spannersIn(start, end) {
    const byStaff = (list, staffOf, from, to) => {
      const map = new Map();
      for (const q of list) {
        if (from(q) >= end - EPS || to(q) < start - EPS) continue; // eslint-disable-line no-continue
        const st = staffOf(q);
        if (!map.has(st)) map.set(st, []);
        map.get(st).push(q);
      }
      return map;
    };
    const own = (q) => q.staff;
    return {
      ties: byStaff(this.ties, (q) => q.from.staff, (q) => q.from.at, (q) => (q.to || q.from).at),
      slurs: this.slurs.filter((q) => q.from.e.at < end - EPS && q.to.e.at >= start - EPS),
      trills: byStaff(this.trills, own, (q) => q.from.at, (q) => (q.to || q.from).at + (q.to || q.from).dur),
      glisses: byStaff(this.model.glisses, (q) => q.from.e.staff, (q) => q.from.e.at, (q) => q.to.e.at),
      hairpins: byStaff(this.hairpins, own, (q) => q.from, (q) => q.to),
      lines: byStaff(this.lines, own, (q) => q.from, (q) => q.to),
    };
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
        if (e.el.arpeggio && !e.hidden && e.notes.length) this.addRoll({ e, n: e.notes[0] }, { e, n: e.notes[e.notes.length - 1] });
      }
    }
    const together = (o, z) => Math.abs(o.at - z.at) < EPS / 2 && (o.n === z.n || (o.mark.line === 'wavy' && !o.g && !z.g));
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
        if (together(o, z) && o.n !== z.n) this.addRoll(o, z);
        else model.glisses.push({ from: o, to: z, line: o.mark.line });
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
  }

  /** A rolled chord from one note to another, on one staff or across several. */
  addRoll(a, b) {
    const [low, high] = a.n.staff.index > b.n.staff.index || (a.n.staff === b.n.staff && a.n.pos < b.n.pos) ? [a.n, b.n] : [b.n, a.n];
    const roll = { at: a.e.at, low, high };
    const first = Math.min(high.staff.index, a.e.staff.index, b.e.staff.index);
    const last = Math.max(low.staff.index, a.e.staff.index, b.e.staff.index);
    for (const staff of this.model.staves.slice(first, last + 1)) {
      for (const e of staff.bars[a.e.bar].entries) if (Math.abs(e.at - roll.at) < EPS) (e.rolls = e.rolls || []).push(roll);
    }
  }

  /**
   * Numbered slurs. Two voices or hands may use one number at the same time,
   * so a stop looks for its start in its own voice first. What that leaves
   * over pairs within the staff, then across the staves of one instrument.
   */
  pairSlurs() {
    const { model } = this;
    const pairs = [];
    let starts = [];
    let stops = [];
    for (const voice of model.voices) {
      const instrument = this.instrumentOf(voice);
      const open = [];
      for (const { entry: e } of voice.events) {
        const take = (list, g) => {
          const marks = [].concat(list || []);
          // A grace note before the beat comes earlier than any note on it.
          const at = e.at + (!g ? 0 : g.after ? EPS : -EPS);
          for (const mark of marks.filter((m) => m.type === 'stop')) {
            const end = { ref: { e, g }, mark, at, voice, instrument };
            const i = open.map((o) => o.mark.id).lastIndexOf(mark.id);
            if (i >= 0) pairs.push([open.splice(i, 1)[0], end]); else stops.push(end);
          }
          for (const mark of marks.filter((m) => m.type === 'start')) open.push({ ref: { e, g }, mark, at, voice, instrument });
        };
        e.graces.filter((g) => !g.after).forEach((g) => take(g.src.slurs, g));
        take(e.el.slurs);
        e.graces.filter((g) => g.after).forEach((g) => take(g.src.slurs, g));
      }
      starts.push(...open);
    }
    for (const near of [(o, z) => o.voice.staff === z.voice.staff, (o, z) => o.instrument === z.instrument]) {
      starts.sort((a, b) => a.at - b.at);
      stops = stops.sort((a, b) => a.at - b.at).filter((z) => {
        const o = starts.filter((q) => q.at < z.at - EPS / 2 && q.mark.id === z.mark.id && near(q, z)).pop();
        if (!o) return true;
        starts = starts.filter((q) => q !== o);
        pairs.push([o, z]);
        return false;
      });
    }
    // Two slurs that swap voices leave a stop, then a start, inside one pair.
    for (const z of stops) {
      const lies = ([a, b], o) => a.at < z.at - EPS / 2 && z.at <= o.at && o.at < b.at - EPS / 2;
      const alike = (o) => o.instrument === z.instrument && o.mark.id === z.mark.id;
      const pair = pairs.find((q) => alike(q[0]) && starts.some((o) => alike(o) && lies(q, o)));
      if (!pair) continue; // eslint-disable-line no-continue
      const o = starts.find((q) => alike(q) && lies(pair, q));
      starts = starts.filter((q) => q !== o);
      pairs.push([o, pair[1]]);
      pair[1] = z;
    }
    const shown = ({ e, g }) => Boolean(g) || !e.hidden;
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
      // slur lies on the notehead side. Ends that face both ways take it above, unless
      // they are on two staves and the file says below.
      const twoStaves = e.notes[0].staff !== to.e.notes[0].staff;
      up = e.stemDown === to.e.stemDown ? e.stemDown : !(twoStaves && mark.side === 'below');
    } else if (mark.side) up = mark.side === 'above';
    else if (e.forced && !e.alone) up = e.forced === 'up';
    else {
      // Above unless every stem under it points up.
      const { events } = e.voice;
      let lo = 0;
      let hi = events.length;
      while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (events[mid].at < e.at - EPS) lo = mid + 1; else hi = mid; }
      up = false;
      for (let i = lo; i < events.length && events[i].at <= to.e.at + EPS && !up; i += 1) { const o = events[i].entry; up = !o.rest && !o.hidden && o.stemDown; }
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
    return this.preludeWidth(i) + this.nameWidth(i === 0) + s.lead + s.minSum + s.tail + courtesy + 8;
  }

  /**
   * @param {number} cssWidth
   * @returns {{ width:number, height:number, viewBox:string, body:string, systems:Array }}
   */
  layout(cssWidth) {
    const k = this.options.scale * BASE_SCALE;
    // A bar wider than the window, its columns as close as they can stand, makes
    // the whole score a little smaller; past that, only the line that holds it
    // shrinks (see layoutAt).
    if (this.needed === undefined) this.needed = Math.max(0, ...this.sizes.slice(1).map((_, i) => this.barNeeds(i + 1)));
    // Before that, the names on the first line are shortened; also where they would take much of a narrow line.
    this.shortNames = false;
    this.shortNames = this.barNeeds(0) > cssWidth / k || this.nameWidth(true) > (cssWidth / k) * NAMES_SHARE;
    const fit = Math.min(k, Math.max(this.options.minScale * k, cssWidth / Math.max(this.needed, this.barNeeds(0))));
    return this.layoutAt(cssWidth / fit, fit);
  }

  layoutAt(units, k) {
    const width = Math.max(300, units);
    this.used = new Set();
    this.pixels = k * (this.options.pixelRatio || globalThis.devicePixelRatio || 1);
    const usable = width - 4;
    const systems = this.options.lineBreaks ? this.fixedSystems() : breakSystems(this.sizes, (i) => usable - this.preludeWidth(i) - this.nameWidth(i === 0));
    let y = 0;
    const right = width;
    const parts = [];
    if (this.options.title && (this.song.title || this.song.composer)) y = this.drawTitle(parts, width);
    const placed = systems.map((range) => {
      const sys = { ...new SystemDrawer(this, range, this.options).draw(usable), ...this.songBars(range) };
      const ratio = (width - 4) / sys.right;
      const q = ratio > 0.999 ? 1 : ratio;
      const top = y - sys.top * q + 6;
      parts.push(`<g class="system" data-start-measure="${sys.firstBar}" data-end-measure="${sys.lastBar}" transform="translate(2 ${Math.round(top)})${q < 1 ? ` scale(${q.toFixed(4)})` : ''}">${sys.svg}</g>`);
      y = top + sys.bottom * q + this.options.systemGap;
      return { ...sys, svg: undefined, y: top, scale: q, top: sys.top * q, bottom: sys.bottom * q };
    });
    const height = Math.ceil(y - this.options.systemGap + 12);
    const defs = [...this.used].map((n) => `<path id="rs-${n}" transform="scale(${FU} ${-FU})" d="${GLYPHS[n].d}"${GLYPHS[n].fillRule ? ` fill-rule="${GLYPHS[n].fillRule}"` : ''}/>`).join('');
    return {
      k, width: right * k, height: height * k, viewBox: `0 0 ${Math.ceil(right)} ${height}`, body: `<defs>${defs}</defs>${parts.join('')}`, systems: placed,
    };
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
    const starts = [...new Set([0, ...this.options.lineBreaks.filter((b) => b >= 0).map(holding)])].filter((b) => b >= 0).sort((a, b) => a - b);
    return starts.map((b, i) => [b, (starts[i + 1] ?? n) - 1]);
  }

  drawTitle(parts, width) {
    const { title, subtitle, composer, arranger } = this.song;
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    let y = 0;
    const centre = (text, size, extra = '') => {
      const fit = Math.min(size, (size * (width - 40)) / textWidth(text, size));
      y += fit * 1.15;
      parts.push(`<text x="${width / 2}" y="${Math.round(y)}" font-size="${Math.round(fit)}" text-anchor="middle"${extra}>${esc(text)}</text>`);
    };
    if (title) centre(title, 84, ' class="title"');
    if (subtitle) centre(subtitle, 44, ' class="subtitle"');
    for (const c of [composer, arranger && (/^\s*arr(\.|\s|ang)/i.test(arranger) ? arranger : `arr. ${arranger}`)]) {
      if (c) { y += 46; parts.push(`<text class="composer" x="${width - 6}" y="${Math.round(y)}" font-size="36" text-anchor="end">${esc(c)}</text>`); }
    }
    return y + 50;
  }

  /** The SVG as a string, for a server or a file. */
  toSvg(song, cssWidth) {
    if (song) this.setSong(song);
    const l = this.layout(cssWidth || this.options.width || 900);
    return `<svg xmlns="http://www.w3.org/2000/svg" class="notation score" width="${l.width.toFixed(2)}" height="${l.height.toFixed(2)}" viewBox="${l.viewBox}" fill="currentColor" font-weight="normal" font-style="normal" letter-spacing="0" font-family="${FONT_STACK}">${l.body}</svg>`;
  }

  render(song) {
    if (song) this.setSong(song);
    const { container } = this;
    if (!container) throw new Error('render() needs a container; use toSvg() without one.');
    const width = this.options.width || container.clientWidth || 900;
    this.shownWidth = width;
    const began = performance.now();
    container.innerHTML = this.toSvg(null, width);
    const svg = container.firstElementChild;
    svg.style.cssText = 'display:block;width:100%;height:auto';
    this.cost = performance.now() - began;
    if (!this.options.width && !this.observer && typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => {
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
    return container.firstElementChild;
  }

  destroy() {
    if (this.observer) this.observer.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.observer = null;
    this.frame = null;
    if (this.container) this.container.innerHTML = '';
  }
}

/** The first dynamic after a beat, on the hairpin's side of its staff. */
function nextDynamic({ staff, above }, after) {
  const marks = staff.bars.flatMap((b) => b.markers).filter((m) => m.el.dynamic !== undefined && (m.el.placement === 'above') === above);
  const onNotes = above ? [] : staff.bars.flatMap((b) => b.entries).filter((e) => e.el.dynamics);
  return Math.min(...[...marks, ...onNotes].map((m) => m.at).filter((at) => at > after));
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
  const joins = (k) => !bars[k].multiRest && !bars[k].time && !bars[k].hasKeyChange && !bars[k].repeatStart && !bars[k].endings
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
