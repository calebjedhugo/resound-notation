/**
 * A large score in the page. The SVG is as tall as the whole score, but only the
 * lines near the window are in it; the others wait as text. The breaks are known from
 * the start, the exact heights only once a line is drawn: what shows is drawn at once,
 * the rest when the browser has time, and until then its height is an estimate.
 */
import { listen } from './listen.js';
import { defsOf, lineSvg, openSvg, sizeAttributes, transformsOf } from './svgText.js';

// Window heights above and below the window
const NEAR = 1; // in which lines are put in the page when there is time,
const MOST = 2; // in which fast scrolling puts them there beforehand,
const FAR = 3; // and where they leave it again.
const SPARE = 10; // ms that must be left of an idle period to start another line: about what one takes
const AHEAD = 200; // ms of scrolling that the lines put there beforehand last for: the browser needs some of it to paint them
const QUIET = 150; // ms without scrolling before the estimates give way to the exact heights, and without a change of width before lines are drawn that do not show
const PATIENCE = 200; // ms to wait for an idle period: in a page that is always busy none comes
const NO_TIME = { timeRemaining: () => 0 };

/** Calls back when the browser has time, at the latest after a while, or after `wait` ms. Returns what cancels it. */
function whenIdle(work, wait) {
  if (wait || !globalThis.requestIdleCallback) { // Safari has none
    const timer = setTimeout(work, wait || 16, NO_TIME);
    return () => clearTimeout(timer);
  }
  const id = requestIdleCallback(work, { timeout: PATIENCE });
  return () => cancelIdleCallback(id);
}

/** The elements around the container that cut off what is outside them, from the inside out. The window does so anyway. */
function clippers(container) {
  const { body, documentElement: root } = document;
  const overflow = (el) => getComputedStyle(el).overflowY;
  const found = [];
  for (let el = container; el && el !== root; el = el.assignedSlot || el.parentElement || el.getRootNode().host) {
    // What <body> says holds for the window, unless <html> says something too.
    if (/auto|scroll|overlay|hidden|clip/.test(overflow(el)) && (el !== body || overflow(root) !== 'visible')) found.push(el);
  }
  return found;
}

const topOf = (line) => line.y + line.top;
const heightOf = (line) => line.foot - topOf(line);
const pageOf = () => document.scrollingElement || document.documentElement;
const shows = (line, top, bottom) => topOf(line) < bottom && line.foot > top;

const onMove = (view) => view.update(); // out here, as a function made in a method may keep its `this` alive

export class ScoreView {
  /**
   * @param {import('./ScoreRenderer.js').ScoreRenderer} score
   * @param {Object} plan - its lines, not drawn yet
   * @param {Object|null} [place] - the `place` of the view before (see `placeNow()`)
   */
  constructor(score, plan, place) {
    Object.assign(this, { score, plan, lines: plan.lines });
    this.lines.forEach((line, i) => Object.assign(line, { i, top: 0, notes: [], staves: line.drawer.shown().length }));
    this.stack();
    const { container } = score;
    this.svg = score.svg; // the one before
    const foot = this.svg ? this.footNow() : null;
    container.innerHTML = `${openSvg(this.size())}<defs></defs>${plan.heading}</svg>`;
    this.svg = container.firstElementChild;
    this.svg.style.cssText = 'display:block;width:100%;height:auto';
    this.defined = 0;
    this.scrolledAt = -Infinity;
    this.resizedAt = -Infinity;
    this.update = this.update.bind(this);
    this.work = this.work.bind(this);
    // Caught on the way down, as the scrolling of an element does not bubble.
    this.unlisten = listen(window, ['scroll', 'resize'], this, onMove, { capture: true, passive: true });
    // Lines also come and go without a scroll: something above the score grows, a panel opens.
    if (typeof IntersectionObserver !== 'undefined') this.seen = new IntersectionObserver(this.update);
    this.show(place, { foot });
    this.place = place || this.placeNow();
    this.ready = true;
  }

  stop() {
    this.stopped = true;
    this.unlisten();
    if (this.seen) this.seen.disconnect();
    if (this.cancel) this.cancel();
  }

  // ---- positions ---------------------------------------------------------------

  size() {
    const { k, right } = this.plan;
    return { width: right * k, height: this.height * k, viewBox: `0 0 ${Math.ceil(right)} ${this.height}` };
  }

  /** Gives every line its place; one not drawn yet is as high, for its staves, as the drawn ones are. */
  stack() {
    const drawn = this.lines.filter((l) => l.sys);
    const sum = (of) => drawn.reduce((a, l) => a + of(l), 0);
    const { staffGap } = this.score.options;
    const perStaff = drawn.length ? sum((l) => l.low - l.top) / sum((l) => l.staves) : staffGap + 80;
    for (const line of this.lines) {
      if (!line.sys) line.low = perStaff * line.staves;
      line.exact = Boolean(line.sys);
    }
    this.height = this.score.stack(this.plan);
  }

  /** What the reader can see of the SVG, in its own units, and where that begins on the screen. Of one that is hidden, without a `width`, the top. */
  pane() {
    const { width, top: origin } = this.svg.getBoundingClientRect();
    const px = width / Math.ceil(this.plan.right) || this.plan.k;
    const parts = clippers(this.score.container).map((el) => el.getBoundingClientRect());
    const y = Math.max(0, ...parts.map((r) => r.top));
    const end = Math.max(y, Math.min(window.innerHeight, ...parts.map((r) => r.bottom)));
    return { px, y, width, origin, top: (y - origin) / px, height: (end - y) / px, margin: window.innerHeight / px };
  }

  /** Where the top of the window is on a line: `part` of its height down, and `gap` farther. Null over the first line. */
  placeOn(line, top) {
    if (!line || top <= topOf(this.lines[0])) return null;
    const part = Math.min(1, Math.max(0, (top - topOf(line)) / heightOf(line)));
    return { bar: line.firstBar, part, gap: top - topOf(line) - part * heightOf(line) };
  }

  /**
   * The place to return to after a change of width: on the first line of which at least half shows, or which
   * fills half the window. Null if the top of the window is over the score or under it, as the page is not this
   * view's to move then; undefined while the score is hidden.
   */
  placeNow() {
    const { top, height, width } = this.pane();
    if (!width) return undefined;
    if (top >= this.height) return null;
    const line = this.lines.find((l) => (topOf(l) + l.foot) / 2 > top || l.foot > top + height / 2);
    return this.placeOn(line || this.lines[this.lines.length - 1], top);
  }

  /** What must not move while lines get their exact heights: the first line that the reader sees. */
  holdNow({ top, height }) {
    const seen = this.lines.filter((l) => shows(l, top, top + height));
    return this.placeOn(seen.find((l) => l.nodes) || seen[0] || this.lines.findLast((l) => l.foot <= top), top);
  }

  /** Where the page goes on under a score that is all above the window: the reader is there. Null for any other. */
  footNow() {
    const { width, bottom } = this.svg.getBoundingClientRect();
    return width && bottom <= this.pane().y ? bottom : null;
  }

  lineOf(bar) { return this.lines.find((l) => l.lastBar >= bar); }

  /**
   * Puts the lines that show in the page and moves the window with the music, so that `place` stays at its top.
   * A reader under the score stays where he is too; after a change of width the browser sees to that.
   * @param {Object} [place] - by default what is there now, or the kept one while the music has another
   *   size on the screen, until it is broken anew
   * @param {Object} [more] - `line` to put in the page too; `ahead`, so much more music, in px, above (< 0) or
   *   below the window; `settle` to give all lines their exact places; `foot`, see `footNow()`
   */
  show(place, { line: extra, ahead = 0, settle, foot: before = null } = {}) {
    const { width } = this.pane();
    const resized = this.isResized();
    let kept = width ? place || (resized && this.place) : null;
    const foot = kept || resized ? null : before ?? this.footNow();
    let added = [];
    for (let pass = 0; pass < 4; pass += 1) {
      const win = this.pane();
      const hold = kept || (foot === null && this.place !== null && this.holdNow(win));
      const on = hold && this.lineOf(hold.bar);
      const windowTop = () => {
        if (foot !== null) return this.height + (win.y - foot) / win.px;
        return on ? topOf(on) + hold.part * heightOf(on) + hold.gap : win.top;
      };
      const due = () => {
        const from = windowTop() + Math.min(0, ahead / win.px);
        const to = windowTop() + win.height + Math.max(0, ahead / win.px);
        return this.lines.filter((l) => this.whole || l === this.wanted || l === extra || shows(l, from, to));
      };
      let moved = settle && !pass;
      if (moved) this.stack();
      for (let rough = due().filter((l) => !l.exact); rough.length; rough = due().filter((l) => !l.exact)) {
        const from = on ? on.i : 0;
        const next = rough.filter((l) => !l.sys).sort((a, b) => Math.abs(a.i - from) - Math.abs(b.i - from))[0];
        if (next) this.score.drawLine(this.plan, next);
        this.stack();
        moved = true;
      }
      if (moved) this.moveLines();
      added = added.concat(this.mount(due()));
      const top = windowTop();
      const { top: origin, bottom } = this.svg.getBoundingClientRect();
      const off = foot === null ? origin - (win.y - top * win.px) : bottom - foot;
      kept = null;
      if (Math.abs(off) < 0.5) break;
      this.scrollBy(off);
      if (Math.abs(this.pane().top - top) * win.px < 2) break; // else the page ends before
    }
    const win = this.pane();
    if (width) Object.assign(this, { shownAt: win.origin, shownWidth: width, shownScroll: this.scrollNow() });
    if (this.wanted && shows(this.wanted, win.top, win.top + win.height)) this.wanted = null;
    const removed = width ? this.unmount(win) : [];
    if (this.lines.some((l) => !l.exact || (!l.nodes && this.isNear(l, win, NEAR)))) this.later();
    if (this.ready) this.score.tellLines(added, removed);
  }

  scrollBy(px) {
    const moves = (el) => el.scrollHeight > el.clientHeight && !/hidden|clip/.test(getComputedStyle(el).overflowY);
    const scroller = clippers(this.score.container).find(moves) || pageOf();
    if (scroller.scrollBy) scroller.scrollBy({ top: px, behavior: 'instant' }); // also where the page says `scroll-behavior: smooth`
    else scroller.scrollTop += px;
  }

  /** How far everything around the score is scrolled, all together. */
  scrollNow() { return clippers(this.score.container).reduce((sum, el) => sum + el.scrollTop, pageOf().scrollTop); }

  isResized() {
    const { width } = this.svg.getBoundingClientRect();
    return width > 0 && Math.abs(width - this.shownWidth) >= 0.5;
  }

  /** For the printer, every line in the page; else those near the window again. */
  showAll(whole) {
    this.whole = whole;
    this.show();
  }

  extents() { return this.lines.map((line) => ({ top: topOf(line), foot: line.foot })); }

  /** Something moved: the page, the window, or both. */
  update() {
    const { top, width } = this.svg.getBoundingClientRect();
    if (this.stopped || this.whole) return;
    if (!width) { // hidden: the reader may be anywhere when it comes back
      Object.assign(this, { place: undefined, shownWidth: undefined });
      return;
    }
    // Scrolled by the reader: not by this view, nor by what is above the score getting higher, nor by both at once.
    const resized = this.isResized();
    const moved = !resized && Math.abs(top - this.shownAt) >= 1 && Math.abs(this.scrollNow() - this.shownScroll) >= 1;
    const by = this.shownAt - top;
    const now = performance.now();
    const page = window.innerHeight;
    const reach = (by / Math.max(16, now - this.scrolledAt)) * AHEAD;
    const ahead = moved && Math.abs(by) < page ? Math.max(-MOST * page, Math.min(MOST * page, reach)) : 0; // farther is a jump
    if (moved) Object.assign(this, { scrolledAt: now, place: undefined });
    if (resized) this.resizedAt = now;
    this.show(null, { ahead });
    if (this.place === undefined) this.place = this.placeNow();
  }

  // ---- lines in the page -------------------------------------------------------

  isNear(line, { top, height, margin }, reach) { return shows(line, top - reach * margin, top + height + reach * margin); }

  /** Puts lines in the page, in their order. Returns the new ones. */
  mount(lines) {
    const fresh = lines.filter((l) => !l.nodes);
    const hold = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const parse = (text) => { hold.innerHTML = text; return [...hold.childNodes]; };
    if (fresh.length) {
      const { used } = this.plan;
      this.svg.firstElementChild.append(...parse(defsOf([...used].slice(this.defined))));
      this.defined = used.size;
    }
    return fresh.map((line) => {
      const next = this.lines.find((l) => l.i > line.i && l.nodes);
      line.nodes = parse(lineSvg(line));
      for (const node of line.nodes) this.svg.insertBefore(node, next ? next.nodes[0] : null);
      if (this.seen) this.seen.observe(line.nodes[0]);
      return line.nodes[0];
    });
  }

  /** Takes those far from the window out of the page. */
  unmount(win) {
    const gone = this.whole ? [] : this.lines.filter((l) => l.nodes && l !== this.wanted && !this.isNear(l, win, FAR));
    return gone.map((line) => {
      const [system] = line.nodes;
      if (this.seen) this.seen.unobserve(system);
      line.nodes.forEach((node) => node.remove());
      line.nodes = null;
      return system;
    });
  }

  /** The lines in the page follow their new places, and the SVG its new height. */
  moveLines() {
    const set = (node, name, value) => { if (node.getAttribute(name) !== value) node.setAttribute(name, value); };
    for (const [name, value] of Object.entries(sizeAttributes(this.size()))) set(this.svg, name, value);
    for (const { nodes, ...line } of this.lines) if (nodes) transformsOf(line).forEach((transform, i) => set(nodes[i], 'transform', transform));
  }

  // ---- the rest, when there is time --------------------------------------------

  later(wait) {
    if (!this.cancel && !this.stopped) this.cancel = whenIdle(this.work, wait);
  }

  work(deadline) {
    this.cancel = null;
    if (performance.now() - this.resizedAt < QUIET) { // the lines are about to be broken anew
      this.later(QUIET);
      return;
    }
    const win = this.pane();
    if (!this.place) this.place = this.placeNow(); // something above the score may have got lower
    const middle = win.top + win.height / 2;
    const away = (l) => Math.max(topOf(l) - middle, middle - l.foot);
    const nearest = (lines) => lines.reduce((a, b) => (a && away(a) <= away(b) ? a : b), null);
    do {
      const near = nearest(this.lines.filter((l) => !l.nodes && this.isNear(l, win, NEAR)));
      if (near) { this.show(null, { line: near }); break; }
      const next = nearest(this.lines.filter((l) => !l.sys));
      if (!next) {
        if (win.width) this.settle(); // else when it shows again
        return;
      }
      this.score.drawLine(this.plan, next);
    } while (deadline.timeRemaining() > SPARE);
    this.later();
  }

  /** All lines are drawn: the last estimates go, but not while the reader scrolls. */
  settle() {
    if (this.lines.every((l) => l.exact)) return;
    if (performance.now() - this.scrolledAt < QUIET) this.later(QUIET);
    else this.show(null, { settle: true });
  }

  /** The renderer turns to another song: this view goes on with a copy of it as it is now. */
  leave() {
    const { score } = this;
    this.score = Object.assign(Object.create(Object.getPrototypeOf(score)), score);
    for (const { drawer } of this.lines) drawer.score = this.score;
  }

  /** Draws what is not drawn yet, before the renderer lays the same song out anew. */
  fill() {
    for (const line of this.lines) if (!line.sys) this.score.drawLine(this.plan, line);
  }

  /** Puts the line of a bar in the page, to stay until it has been in the window. Says whether the way there is known exactly. */
  want(bar) {
    const line = this.lineOf(bar);
    if (!line) return true;
    this.wanted = line;
    this.show();
    const { top } = this.pane();
    const [a, b] = [this.lines.findIndex((l) => l.foot > top), line.i].sort((p, q) => p - q);
    return this.lines.slice(Math.max(0, a), b).every((l) => l.exact);
  }
}
