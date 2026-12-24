/**
 * Full-score renderer for the shared song format: any number of staves and
 * voices, reflowed to the width it is given. `layout()` is DOM-free and
 * returns SVG text; `render()` puts it in a container and follows its width.
 */
import { buildModel } from './model.js';
import {
  measureBar, breakSystems, commonValue, clefWidth, keyWidth, timeWidth,
} from './spacing.js';
import {
  SystemDrawer, CHANGE, wordsOf, wordsAbove, levelWord,
} from './drawSystem.js';
import { GLYPHS, FU, textWidth } from './metrics.js';

const EPS = 1e-4;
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
   * @param {boolean} [options.hideEmptyStaves=false] - after the first system,
   *   print only the staves that play
   * @param {number} [options.minScale=0.75] - how far one too-wide bar may shrink the
   *   whole score; past that only its own line shrinks
   * @param {number[]} [options.lineBreaks] - start a line at exactly these bars
   *   (0-based) instead of reflowing; a line that does not fit is shrunk
   * @param {number} [options.staffGap=120] - least space between the staves of two
   *   players, in units of 1/20 staff space; marks between them may open it farther
   * @param {number} [options.braceGap=88] - the same between the staves of one instrument
   * @param {boolean} [options.measureNumbers=true]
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
    if (this.options.multiMeasureRests) gatherRests(this.model);
    this.needed = undefined;
    this.common = commonValue(this.model);
    this.sizes = this.model.bars.map((_, i) => measureBar(this.model, i, this.common));
    this.collectSpanners();
    const depth = this.model.groups.filter((g) => g.type !== 'none').length ? 1 : 0;
    const nested = this.model.groups.some((g) => this.model.groups.some((h) => h !== g && g.type !== 'none' && h.type !== 'none' && g.voiceIds.length < h.voiceIds.length && g.voiceIds.every((v) => h.voiceIds.includes(v))));
    this.bracketWidth = depth ? (nested ? 46 : 28) : 0;
    this.cache = new Map();
    return this;
  }

  // ---- widths every system shares ---------------------------------------

  clefColumn(bi) {
    return 12 + Math.max(...this.model.staves.map((s) => clefWidth(s.bars[bi].clef) * s.size)) + 14;
  }

  keyColumn(bi) {
    return Math.max(0, ...this.model.staves.map((s) => (s.bars[bi].clef.startsWith('percussion') ? 0 : keyWidth(s.bars[bi].key))));
  }

  timeInForce(bi) {
    for (let i = bi; i >= 0; i -= 1) if (this.model.bars[i].time) return this.model.bars[i];
    return {};
  }

  showsTime(bi) { return Boolean(this.model.bars[bi].time) && !this.model.bars[bi].timeHidden; }

  preludeWidth(bi) {
    const time = this.showsTime(bi) ? timeWidth(this.model.bars[bi]) + 16 : 0;
    return this.clefColumn(bi) + this.keyColumn(bi) + time + (this.model.bars[bi].repeatStart ? 40 : 0);
  }

  nameWidth(first) {
    const field = first ? 'name' : 'abbreviation';
    const names = [...this.model.staves, ...this.model.groups].map((s) => s[field]).filter(Boolean);
    return this.bracketWidth + (names.length ? 1.04 * Math.max(...names.flatMap((n) => n.split('\n')).map((n) => textWidth(n, 32) * 1.05)) + 12 : 0);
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
    const beams = this.model.voices.flatMap((v) => v.beams).filter((b) => b.cross).map((b) => {
      const notes = b.entries.filter((e) => !e.rest);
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
    this.glisses = [];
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
          const next = (byStart.get(Math.round((e.at + e.dur) * 1024)) || []).filter((o) => !o.rest);
          next.sort((a, b) => (b.voice === e.voice) - (a.voice === e.voice));
          for (const o of next) {
            const m = o.notes.find((q) => (n.pitch ? q.pitch === n.pitch : q.pos === n.pos) && (q.tie === 'stop' || q.tie === 'continue')) || (o.voice === e.voice && o.notes.find((q) => q.pitch === n.pitch));
            if (m) { this.ties.push({ from: e, note: n, to: o, toNote: m }); break; }
          }
        }
      }
      const openTrill = [];
      for (const e of entries) {
        for (const t of [].concat(e.el.trillLine || [])) {
          if (t === 'start') openTrill.push(e);
          else if (openTrill.length) this.trills.push({ staff, from: openTrill.shift(), to: e });
        }
      }
      openTrill.forEach((e) => this.trills.push({ staff, from: e, to: null }));
      const openGliss = new Map();
      for (const e of entries) {
        for (const n of e.notes) {
          for (const g of [].concat(n.src.gliss || []).sort((a) => (a.type === 'stop' ? -1 : 1))) {
            const key = `${e.voice.id}|${g.id}`;
            if (g.type === 'start') openGliss.set(key, { from: e, fromNote: n, line: g.line });
            else if (openGliss.has(key)) { this.glisses.push({ ...openGliss.get(key), to: e, toNote: n }); openGliss.delete(key); }
          }
        }
      }
      const open = new Map();
      for (const m of staff.bars.flatMap((b) => b.markers)) {
        const { el } = m;
        const key = `${el.hairpin ? 'h' : 'l'}|${m.voice.id}|${el.id || ''}`;
        if (el.hairpin) {
          const last = open.get(key);
          if ((el.stop || el.start) && last) { this.hairpins.push({ ...last, to: m.at }); open.delete(key); }
          if (el.start) open.set(key, { staff, type: el.hairpin, from: m.at, above: el.placement === 'above' });
        } else if (el.line) {
          if (el.line === 'stop' && open.has(key)) { this.lines.push({ ...open.get(key), to: m.at, end: el.end }); open.delete(key); }
          if (el.line === 'start') open.set(key, { staff, from: m.at, dash: el.dash, begin: el.end, above: el.placement !== 'below' });
        }
      }
      for (const [k, h] of open) if (k[0] === 'h') this.hairpins.push({ ...h, to: Math.min(end, h.from + 4) });
    }
    this.hairpins = this.hairpins.filter((h) => h.to > h.from + EPS);
    this.joinLines();
    this.leaveCrossBeams();
    // Slurs may cross the staves of one braced instrument.
    const scopeOf = (staff) => {
      const g = model.groups.find((q) => q.type === 'brace' && staff.voices.some((v) => q.voiceIds.includes(v.id)));
      return g ? g.voiceIds[0] : staff.voices[0].id;
    };
    const open = new Map();
    const ends = model.voices.flatMap((v) => v.events.map((ev) => ev.entry)).filter((e) => !e.hidden).sort((a, b) => a.at - b.at);
    const take = (list, scope, at, ref) => {
      const marks = [].concat(list || []);
      for (const m of marks.filter((q) => q.type === 'stop')) {
        const key = `${scope}|${m.id}`;
        const o = open.get(key);
        if (o) { open.delete(key); this.addSlur(o.ref, ref, o.mark); }
      }
      for (const m of marks.filter((q) => q.type === 'start')) open.set(`${scope}|${m.id}`, { ref, mark: m });
    };
    for (const e of ends) {
      const scope = scopeOf(e.staff);
      e.graces.filter((g) => !g.after).forEach((g) => take(g.src.slurs, scope, e.at, { e, g }));
      take(e.el.slurs, scope, e.at, { e });
      e.graces.filter((g) => g.after).forEach((g) => take(g.src.slurs, scope, e.at, { e, g }));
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
      glisses: byStaff(this.glisses, (q) => q.from.staff, (q) => q.from.at, (q) => q.to.at),
      hairpins: byStaff(this.hairpins, own, (q) => q.from, (q) => q.to),
      lines: byStaff(this.lines, own, (q) => q.from, (q) => q.to),
    };
  }

  addSlur(from, to, mark) {
    if (from.e === to.e && !from.g && !to.g) return;
    let up;
    const { e } = from;
    if (e.forced && !e.alone) up = e.forced === 'up';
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
    this.slurs.push({ from, to, up, dashed: Boolean(mark.dashed) });
  }

  // ---- layout ----------------------------------------------------------------

  /**
   * @param {number} cssWidth
   * @returns {{ width:number, height:number, viewBox:string, body:string, systems:Array }}
   */
  layout(cssWidth) {
    const k = this.options.scale * BASE_SCALE;
    // A bar wider than the window makes the whole score a little smaller; past
    // that, only the line that holds it shrinks (see layoutAt).
    if (this.needed === undefined) {
      this.needed = Math.max(...this.sizes.map((s, i) => {
        const next = this.sizes[i + 1];
        const courtesy = next ? (next.keyW ? next.keyW + 10 : 0) + (next.timeW ? next.timeW + 18 : 0) : 0;
        return this.preludeWidth(i) + this.nameWidth(i === 0) + s.lead + s.minSum + s.tail + courtesy;
      })) + 8;
    }
    const fit = Math.min(k, Math.max(this.options.minScale * k, cssWidth / this.needed));
    return this.layoutAt(cssWidth / fit, fit);
  }

  layoutAt(units, k) {
    const width = Math.max(300, units);
    this.used = new Set();
    const usable = width - 4;
    const systems = this.options.lineBreaks ? this.fixedSystems() : breakSystems(this.sizes, (i) => usable - this.preludeWidth(i) - this.nameWidth(i === 0));
    let y = 0;
    const right = width;
    const parts = [];
    if (this.options.title && (this.song.title || this.song.composer)) y = this.drawTitle(parts, width);
    const placed = systems.map((range) => {
      const sys = new SystemDrawer(this, range, this.options).draw(usable);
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

  fixedSystems() {
    const n = this.sizes.length;
    const starts = [...new Set([0, ...this.options.lineBreaks])].filter((b) => b >= 0 && b < n).sort((a, b) => a - b);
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
    for (const c of [composer, arranger && `arr. ${arranger}`]) {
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

/** Fold runs of empty bars into one bar that shows their count. */
function gatherRests(model) {
  const { bars, staves } = model;
  const keep = [];
  for (let i = 0; i < bars.length; i += 1) {
    const plain = (k) => staves.every((s) => s.bars[k].empty);
    const joins = (k) => plain(k) && !bars[k].time && !bars[k].hasKeyChange && !bars[k].repeatStart && !bars[k].endings
      && !staves.some((s) => s.bars[k].clefBefore) && (!bars[k - 1].barline || bars[k - 1].barline === 'single') && !bars[k - 1].repeatEnd;
    let j = i;
    if (plain(i)) while (j + 1 < bars.length && joins(j + 1)) j += 1;
    if (j > i) {
      const total = bars.slice(i, j + 1).reduce((a, b) => a + b.beats, 0);
      bars[i] = { ...bars[i], beats: total, rests: j - i + 1, barline: bars[j].barline, repeatEnd: bars[j].repeatEnd };
    }
    keep.push(i);
    i = j;
  }
  model.bars = keep.map((i, k) => ({ ...bars[i], index: k }));
  const at = new Map(keep.map((i, k) => [i, k]));
  for (const s of staves) {
    s.bars = keep.map((i) => s.bars[i]);
    s.bars.forEach((b, k) => { b.bar = model.bars[k]; b.entries.forEach((e) => { e.bar = k; }); b.markers.forEach((m) => { m.bar = at.get(m.bar); }); });
  }
}
