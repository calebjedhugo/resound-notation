/** @jest-environment jsdom */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { ScoreRenderer } from '../ScoreRenderer.js';

/** A melody of so many bars, of one quarter-note figure; every bar is a little different in height. */
const song = (bars, extra = {}) => ({
  title: 'Long',
  timeSignature: [4, 4],
  voices: ['a', 'b'].map((id) => ({
    id, staff: id, clef: 'treble', name: 'Violin', abbreviation: 'V.', notes: Array.from({ length: bars }, (_, i) => ['C5', i % 7 ? 'E5' : 'E7', 'G4', i % 5 ? 'B4' : 'B2'].map((pitch) => ({ pitch, length: '1/4' }))).flat(),
  })),
  ...extra,
});

/** jsdom lays nothing out: this stands in for a window of 600 px with the container 100 px below the top of the page. */
const page = { width: 500, above: 0 }; // `above`: how much higher something over the container has become
const HEADER = 100;
const scroller = () => document.scrollingElement || document.documentElement;
const rects = jest.spyOn(Element.prototype, 'getBoundingClientRect');

const mount = (options, container = document.body.appendChild(document.createElement('div'))) => {
  Object.defineProperty(container, 'clientWidth', { configurable: true, get: () => page.width });
  const changes = [];
  const renderer = new ScoreRenderer({ container, virtualize: true, onLines: (c) => changes.push(c), ...options });
  const lines = () => [...container.querySelectorAll('.system')];
  return { container, renderer, changes, lines, first: () => lines().map((l) => Number(l.dataset.startMeasure)) };
};
/** Where a line begins on the screen: its place in the SVG, as the reader sees it. */
const placeOf = (line) => {
  const svg = line.ownerSVGElement;
  const y = Number(/translate\(\S+ (-?\d+)/.exec(line.getAttribute('transform'))[1]);
  return svg.getBoundingClientRect().top + y * (page.width / Number(svg.getAttribute('viewBox').split(' ')[2]));
};
const scrollTo = (y) => { scroller().scrollTop = y; window.dispatchEvent(new Event('scroll')); };
/** The lines of layout(), as the page would hold them. */
const whole = (theSong, width, options) => {
  const { body, viewBox } = new ScoreRenderer(options).setSong(theSong).layout(width);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.innerHTML = body;
  return { viewBox, svg };
};
const texts = (svg) => [...svg.children].slice(1).map((e) => e.outerHTML);
/** What the printer gets: the title and the lines, each line in an SVG of its own. */
const pieces = (container) => [...container.querySelectorAll('.score-lines > svg')];
const onPaper = (container) => pieces(container).flatMap((svg) => [...svg.children].map((e) => e.outerHTML));
const glyphs = (svg) => [...svg.querySelectorAll('defs path')].map((p) => p.id).sort();

beforeEach(() => {
  jest.useFakeTimers();
  window.innerHeight = 600;
  Object.assign(page, { width: 500, above: 0 });
  scroller().scrollTop = 0;
  rects.mockImplementation(function rect() {
    if (!this.matches('svg.score')) return { top: 0, bottom: 0, left: 0, width: 0 };
    const [w, h] = ['width', 'height'].map((name) => Number(this.getAttribute(name)));
    const top = HEADER + page.above - scroller().scrollTop;
    return { top, bottom: top + (h * page.width) / w, left: 0, width: page.width };
  });
});
afterEach(() => {
  jest.useRealTimers();
  document.body.innerHTML = '';
  for (const name of ['requestIdleCallback', 'cancelIdleCallback']) delete globalThis[name]; // jsdom has none
});
afterAll(() => rects.mockRestore());

describe('which scores', () => {
  test('a small score is in the page completely, exactly as toSvg() writes it', () => {
    const { container, renderer, lines, changes } = mount({ virtualize: undefined });
    const small = song(40);
    renderer.render(small);
    const as = document.createElement('div');
    as.innerHTML = new ScoreRenderer().toSvg(small, 500);
    as.firstElementChild.style.cssText = container.firstElementChild.style.cssText;
    expect(container.innerHTML).toBe(as.innerHTML);
    expect(changes).toEqual([{ added: lines(), removed: [] }]);
    renderer.destroy();
  });

  test('a large one is not, unless it is asked for', () => {
    const large = song(550);
    const auto = mount({ virtualize: undefined });
    auto.renderer.render(large);
    expect(auto.lines().length).toBeLessThan(10);
    auto.renderer.destroy();
    const all = mount({ virtualize: false });
    all.renderer.render(large);
    expect(all.lines().length).toBeGreaterThan(100);
    all.renderer.destroy();
  });
});

describe('a score with only the lines near the window in the page', () => {
  test('ends up with the lines, places, height and glyphs of layout(), at any width', () => {
    const notes = { footnotes: [{ text: '* A note.', from: 3, to: 3 }, { text: '** Another.', from: 3, to: 3 }] };
    const theSong = song(120, notes);
    const { container, renderer } = mount();
    renderer.render(theSong);
    for (const width of [500, 320, 900]) {
      page.width = width;
      renderer.render();
      jest.runAllTimers();
      window.dispatchEvent(new Event('beforeprint'));
      const svg = container.firstElementChild;
      const expected = whole(song(120, notes), width);
      expect(svg.getAttribute('viewBox')).toBe(expected.viewBox);
      expect(onPaper(container)).toEqual(texts(expected.svg));
      expect(glyphs(svg)).toEqual(glyphs(expected.svg));
      expect(container.querySelectorAll('.footnote')).toHaveLength(2);
      window.dispatchEvent(new Event('afterprint'));
      expect(container.querySelectorAll('.system').length).toBeLessThan(expected.svg.querySelectorAll('.system').length);
    }
    renderer.destroy();
  });

  test('the lines in the window are there at once, wherever it goes, and hold their glyphs', () => {
    const { container, renderer, lines, first } = mount();
    renderer.render(song(300));
    expect(first()[0]).toBe(0);
    const end = () => scroller().scrollTop + container.firstElementChild.getBoundingClientRect().bottom - 600;
    for (const y of [9000, 9300, 2000, Infinity, 0]) {
      scrollTo(Math.min(y, end()));
      const shown = lines().map(placeOf).filter((at) => at > -200 && at < 800);
      expect(Math.min(...shown)).toBeLessThan(y ? 60 : 200);
      expect(Math.max(...shown)).toBeGreaterThan(400);
      const ids = new Set(glyphs(container));
      for (const use of container.querySelectorAll('.system use')) expect(ids).toContain(use.getAttribute('href').slice(1));
      expect(lines().length).toBeLessThan(25);
    }
    renderer.destroy();
  });

  test('what the reader sees does not move while the rest is drawn', () => {
    const { renderer, lines, container } = mount();
    renderer.render(song(300));
    scrollTo(9000);
    const line = lines().find((l) => placeOf(l) > 0);
    const [at, height] = [placeOf(line), container.firstElementChild.getAttribute('height')];
    jest.runAllTimers();
    expect(container.firstElementChild.getAttribute('height')).not.toBe(height);
    expect(line.isConnected).toBe(true);
    expect(Math.abs(placeOf(line) - at)).toBeLessThan(2);
    renderer.destroy();
  });

  test('the bar at the top of the window stays there through changes of width', () => {
    const { renderer, lines } = mount();
    renderer.render(song(300));
    scrollTo(9000);
    const topLine = () => lines().filter((l) => placeOf(l) < 200).pop();
    const bar = Number(topLine().dataset.startMeasure);
    for (const width of [400, 330, 900, 640, 500]) {
      page.width = width;
      window.dispatchEvent(new Event('resize')); // the music is scaled, before it is broken anew
      renderer.render();
      jest.advanceTimersByTime(30);
      const { startMeasure, endMeasure } = lines().find((l) => Number(l.dataset.endMeasure) >= bar).dataset;
      const line = lines().find((l) => l.dataset.startMeasure === startMeasure);
      expect([Number(startMeasure) <= bar, Number(endMeasure) >= bar]).toEqual([true, true]);
      expect(Math.abs(placeOf(line))).toBeLessThan(200);
    }
    expect(Number(topLine().dataset.startMeasure)).toBe(bar);
    renderer.destroy();
  });

  test('a reader in the text under the score stays there while it is drawn, changes its width or its song', () => {
    const { renderer, container } = mount();
    const end = () => container.firstElementChild.getBoundingClientRect().bottom;
    renderer.render(song(300));
    scrollTo(scroller().scrollTop + end() + 900);
    const stays = (act) => { const at = end(); act(); expect(Math.abs(end() - at)).toBeLessThan(1); };
    stays(() => jest.runAllTimers());
    for (const width of [400, 900]) {
      // The browser keeps the text in place when the music gets lower or higher with the window.
      const [at, { scrollTop }] = [end(), scroller()];
      page.width = width;
      window.dispatchEvent(new Event('resize'));
      expect(scroller().scrollTop).toBe(scrollTop);
      scrollTo(scrollTop + end() - at);
      stays(() => { renderer.render(); jest.runAllTimers(); });
    }
    stays(() => { renderer.render(song(200)); jest.runAllTimers(); });
    renderer.destroy();
  });

  test('a hidden score does not scroll the page, and is there when it shows again', () => {
    const { renderer, lines } = mount();
    renderer.render(song(300));
    scrollTo(9000);
    page.width = 0;
    window.dispatchEvent(new Event('resize'));
    scrollTo(700);
    jest.runAllTimers();
    window.dispatchEvent(new Event('beforeprint'));
    window.dispatchEvent(new Event('afterprint'));
    expect(renderer.showBar(150)).not.toBeNull();
    expect(scroller().scrollTop).toBe(700);
    page.width = 400;
    window.dispatchEvent(new Event('resize'));
    expect(scroller().scrollTop).toBe(700);
    const shown = lines().map(placeOf).filter((at) => at > -200 && at < 700);
    expect(Math.min(...shown)).toBeLessThan(60);
    expect(Math.max(...shown)).toBeGreaterThan(400);
    renderer.destroy();
  });

  test('the bar at the top stays there too when a score above has another height', () => {
    const { renderer, lines } = mount();
    renderer.render(song(300));
    scrollTo(9000);
    jest.runAllTimers();
    const top = () => Number(lines().filter((l) => placeOf(l) < 200).pop().dataset.startMeasure);
    const bar = top();
    page.width = 400;
    window.dispatchEvent(new Event('resize'));
    page.above = -1500; // the one above is broken anew first
    window.dispatchEvent(new Event('resize'));
    renderer.render();
    jest.runAllTimers();
    page.width = 500;
    window.dispatchEvent(new Event('resize'));
    page.above = 0;
    window.dispatchEvent(new Event('resize'));
    renderer.render();
    expect(top()).toBe(bar);
    renderer.destroy();
  });

  test('scrolls in an element around it too', () => {
    const box = document.body.appendChild(document.createElement('div'));
    box.style.overflowY = 'auto';
    Object.defineProperty(box, 'scrollHeight', { value: 1e5 });
    Object.defineProperty(box, 'clientHeight', { value: 300 });
    rects.mockImplementation(function rect() {
      if (this === box) return { top: 50, bottom: 350, left: 0, width: 500 };
      if (!this.matches('svg.score')) return { top: 0, bottom: 0, left: 0, width: 0 };
      return { top: 50 - box.scrollTop, bottom: 1e5, left: 0, width: page.width };
    });
    const { renderer, lines } = mount({}, box.appendChild(document.createElement('div')));
    renderer.render(song(300));
    box.scrollTop = 9000;
    box.dispatchEvent(new Event('scroll'));
    const shown = lines().map(placeOf).filter((at) => at > -100 && at < 350);
    expect(shown.length).toBeGreaterThan(1);
    expect(scroller().scrollTop).toBe(0);
    renderer.destroy();
  });

  test('the waiting lines get drawn in a page that is never idle too', () => {
    const late = { didTimeout: true, timeRemaining: () => 0 };
    Object.assign(globalThis, {
      requestIdleCallback: (work, { timeout } = {}) => (timeout ? setTimeout(work, timeout, late) : 0),
      cancelIdleCallback: (id) => clearTimeout(id),
    });
    const { renderer, container } = mount();
    renderer.render(song(120));
    jest.runAllTimers();
    expect(container.firstElementChild.getAttribute('viewBox')).toBe(whole(song(120), 500).viewBox);
    renderer.destroy();
  });

  test('lines that do not show wait until the width stops changing', () => {
    const { renderer, container } = mount();
    renderer.render(song(120));
    const drawn = jest.spyOn(renderer, 'drawLine');
    for (page.width = 510; page.width <= 600; page.width += 10) { // wider: fewer lines show
      window.dispatchEvent(new Event('resize'));
      jest.advanceTimersByTime(60);
    }
    expect(drawn).not.toHaveBeenCalled();
    page.width = 600;
    jest.runAllTimers();
    expect(container.firstElementChild.getAttribute('viewBox')).toBe(whole(song(120), 500).viewBox);
    renderer.destroy();
  });

  test('onLines tells of every line that comes or goes', () => {
    const { renderer, changes, lines } = mount();
    const there = new Set();
    const follow = () => { for (const { added, removed } of changes.splice(0)) { removed.forEach((l) => expect(there.delete(l)).toBe(true)); added.forEach((l) => there.add(l)); } };
    const agree = () => { follow(); expect([...there].sort((a, b) => a.dataset.startMeasure - b.dataset.startMeasure)).toEqual(lines()); };
    renderer.render(song(200));
    agree();
    for (const y of [3000, 3500, 12000]) { scrollTo(y); agree(); jest.runAllTimers(); agree(); }
    page.width = 700;
    renderer.render();
    agree();
    renderer.destroy();
  });

  test('layout(), toSvg() and another song are not disturbed by lines that still wait', () => {
    const { renderer, container } = mount();
    const theSong = song(60);
    renderer.render(theSong);
    expect(renderer.toSvg(null, 800)).toBe(new ScoreRenderer().toSvg(theSong, 800));
    jest.runAllTimers();
    window.dispatchEvent(new Event('beforeprint'));
    expect(onPaper(container)).toEqual(texts(whole(theSong, 500).svg));
    window.dispatchEvent(new Event('afterprint'));
    renderer.render(song(80));
    const drawn = jest.spyOn(renderer, 'drawLine');
    renderer.setSong(song(3)); // not shown yet
    expect(drawn).not.toHaveBeenCalled();
    expect(renderer.toSvg(null, 800)).toBe(new ScoreRenderer().toSvg(song(3), 800));
    window.dispatchEvent(new Event('beforeprint'));
    expect(onPaper(container)).toEqual(texts(whole(song(80), 500).svg));
    renderer.destroy();
  });

  test('destroy() leaves nothing behind, also between two others on the page', () => {
    const [one, two] = [mount(), mount()];
    one.renderer.render(song(100));
    two.renderer.render(song(100));
    one.renderer.destroy();
    one.changes.length = 0;
    scrollTo(4000);
    jest.runAllTimers();
    window.dispatchEvent(new Event('beforeprint'));
    expect(one.container.innerHTML).toBe('');
    expect(one.changes).toEqual([]);
    expect(two.lines().length).toBeGreaterThan(20);
    two.renderer.destroy();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('while the page prints', () => {
  const footnotes = [{ text: '* A note.', from: 3, to: 3 }];
  const print = () => window.dispatchEvent(new Event('beforeprint'));
  const printed = () => window.dispatchEvent(new Event('afterprint'));

  test.each([true, false])('every line has an SVG of its own, as a page may end only between two (virtualize: %s)', (virtualize) => {
    const { renderer, container, lines } = mount({ virtualize });
    renderer.render(song(60, { footnotes }));
    jest.runAllTimers();
    print();
    printed(); // now the page has all glyphs
    const [svg] = container.children;
    const before = container.innerHTML;
    print();
    print();
    expect(svg.style.display).toBe('none');
    expect(pieces(container).map((piece) => piece.querySelectorAll('.system').length)).toEqual(lines().map(() => 1));
    expect(pieces(container)[0].querySelector('.title')).not.toBeNull();
    expect(Number(container.querySelector('.footnote').previousElementSibling.dataset.endMeasure)).toBeGreaterThanOrEqual(3);
    expect(container.querySelector('.footnote').previousElementSibling.matches('.system')).toBe(true);
    // One under the other, with the gaps between them, they are as high as the score.
    const [width, height] = svg.getAttribute('viewBox').split(' ').slice(2).map(Number);
    const extents = new ScoreRenderer().setSong(song(60, { footnotes })).layout(500).systems;
    let at = 0;
    for (const piece of pieces(container)) {
      const [, top, , high] = piece.getAttribute('viewBox').split(' ').map(Number);
      expect(top).toBeCloseTo(at, 3);
      const line = piece.querySelector('.system');
      // Ink may reach a little past the extent of a line; a page must not cut it off.
      const { y, top: from, bottom } = extents.find((l) => l.firstBar === Number(line.dataset.startMeasure));
      expect(y + from - top).toBeGreaterThan(3);
      expect(top + high - (y + bottom)).toBeGreaterThan(3);
      at = top + high + (parseFloat(piece.style.marginBottom || 0) / 100) * width;
      expect(piece.getAttribute('width') / width).toBeCloseTo(svg.getAttribute('width') / width, 3);
    }
    expect(at).toBeCloseTo(height, 3);
    printed();
    printed();
    expect(container.innerHTML === before).toBe(true);
    renderer.destroy();
  });

  test('the bar at the top of the window stays there, whatever the page tells meanwhile', () => {
    const { renderer, container, lines } = mount();
    renderer.render(song(300));
    scrollTo(9000);
    jest.runAllTimers();
    const { scrollTop } = scroller();
    const line = lines().find((l) => placeOf(l) > 0);
    const bar = line.dataset.startMeasure;
    const at = placeOf(line);
    print();
    page.width = 0; // the SVG of the score is hidden
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
    jest.runAllTimers();
    expect(pieces(container).length).toBe(lines().length);
    page.width = 500;
    printed();
    expect(scroller().scrollTop).toBe(scrollTop);
    expect(placeOf(lines().find((l) => l.dataset.startMeasure === bar))).toBe(at);
    page.width = 400;
    window.dispatchEvent(new Event('resize'));
    renderer.render();
    expect(lines().some((l) => placeOf(l) < 200 && l.dataset.startMeasure <= bar && l.dataset.endMeasure >= bar - 1)).toBe(true);
    renderer.destroy();
  });

  test.each([true, false])('the score can be drawn anew or go away (virtualize: %s)', (virtualize) => {
    const { renderer, container, lines, changes } = mount({ virtualize });
    renderer.render(song(60));
    print();
    const there = lines();
    changes.length = 0;
    renderer.render(song(20)); // the printer gets this one, line by line too
    expect(new Set(changes[0].removed)).toEqual(new Set(there));
    expect(onPaper(container)).toEqual(texts(whole(song(20), 500).svg));
    printed();
    expect(pieces(container)).toEqual([]);
    expect(texts(container.firstElementChild).slice(0, 3)).toEqual(texts(whole(song(20), 500).svg).slice(0, 3));
    print();
    renderer.destroy();
    printed();
    print();
    expect(container.innerHTML).toBe('');
  });
});

describe('while the page prints, the page itself', () => {
  const print = () => window.dispatchEvent(new Event('beforeprint'));
  const printed = () => window.dispatchEvent(new Event('afterprint'));

  test.each([true, false])('still finds the line of a bar (virtualize: %s)', (virtualize) => {
    const { renderer, container } = mount({ virtualize });
    renderer.render(song(60));
    print();
    const line = renderer.showBar(30);
    expect(container.contains(line)).toBe(true);
    expect(Number(line.dataset.endMeasure)).toBeGreaterThanOrEqual(30);
    renderer.destroy();
  });

  test('may place and decorate the SVG as it likes: the lines stay in one box, look alike and repeat no id', () => {
    const rules = document.head.appendChild(document.createElement('style'));
    rules.textContent = '#here { display: grid } #here > svg { position: absolute; padding: 9px; color: rgb(255, 0, 0); font-weight: 700 }';
    const { renderer, container } = mount({ virtualize: false });
    container.id = 'here';
    renderer.render(song(30)).id = 'mine';
    print();
    expect(container.children).toHaveLength(2);
    expect(pieces(container).length).toBeGreaterThan(1);
    for (const piece of pieces(container)) {
      expect(piece.parentNode === container.lastElementChild).toBe(true);
      const { position, padding, color, fontWeight } = getComputedStyle(piece);
      expect([position, padding]).not.toEqual(['absolute', '9px']);
      expect([color, fontWeight]).toEqual(['rgb(255, 0, 0)', '700']);
    }
    expect(document.querySelectorAll('#mine')).toHaveLength(1);
    printed();
    expect(container.children).toHaveLength(1);
    renderer.destroy();
    rules.remove();
  });

  test('may place every SVG inside it: that places the score, not each of its lines', () => {
    const rules = document.head.appendChild(document.createElement('style'));
    rules.textContent = '#here svg { position: absolute; float: left; min-height: 80px; margin: 9px; padding: 9px; border: 1px solid }';
    const { renderer, container } = mount({ virtualize: false });
    container.id = 'here';
    renderer.render(song(30));
    print();
    expect(pieces(container).length).toBeGreaterThan(1);
    for (const piece of pieces(container)) {
      const { position, cssFloat, minHeight, marginTop, paddingTop, borderTopWidth } = getComputedStyle(piece);
      expect([position, cssFloat]).toEqual(['static', 'none']);
      expect([minHeight, marginTop, paddingTop, borderTopWidth].map(parseFloat)).toEqual([0, 0, 0, 0]);
    }
    printed();
    renderer.destroy();
    rules.remove();
  });

  test('may have another color on paper than on the screen', () => {
    const paper = new EventTarget();
    window.matchMedia = () => paper;
    const rules = document.head.appendChild(document.createElement('style'));
    rules.textContent = '#here > svg { color: rgb(255, 255, 255) }';
    const { renderer, container } = mount({ virtualize: false });
    container.id = 'here';
    renderer.render(song(30));
    print();
    rules.textContent = '#here > svg { color: rgb(0, 0, 0) }'; // as from @media print
    paper.dispatchEvent(new Event('change'));
    expect(getComputedStyle(pieces(container)[1]).color).toBe('rgb(0, 0, 0)');
    renderer.destroy();
    rules.remove();
    delete window.matchMedia;
  });

  test('may allow no <style>, where the browser has style sheets without one', () => {
    const sheets = [];
    document.adoptedStyleSheets = sheets;
    window.CSSStyleSheet.prototype.replaceSync = function replaceSync(text) { this.text = text; };
    const { renderer, container } = mount();
    renderer.render(song(60));
    print();
    expect(container.querySelector('style')).toBeNull();
    expect(document.adoptedStyleSheets.map((sheet) => sheet.text)).toEqual([expect.stringMatching(/@media print.*max-height/)]);
    printed();
    expect(document.adoptedStyleSheets).toEqual([]);
    print();
    renderer.destroy();
    expect(document.adoptedStyleSheets).toEqual([]);
    delete document.adoptedStyleSheets;
    delete window.CSSStyleSheet.prototype.replaceSync;
  });
});

describe('a renderer', () => {
  test('that is dropped without destroy() can go, large or small', async () => {
    jest.useRealTimers();
    setFlagsFromString('--expose_gc');
    const collect = runInNewContext('gc');
    const make = (virtualize) => {
      const container = document.body.appendChild(document.createElement('div'));
      const renderer = new ScoreRenderer({ container, virtualize, width: 500 });
      renderer.render(song(3));
      container.remove();
      return new WeakRef(renderer);
    };
    const dropped = [true, false, true, false].map(make);
    make(false); // jsdom keeps the last element in which it looked for something
    rects.mockClear(); // it remembers the elements
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    collect();
    expect(dropped.map((ref) => ref.deref() === undefined)).toEqual([true, true, true, true]);
  });

  test('that nothing holds still prints line by line while its score is in the page', async () => {
    jest.useRealTimers();
    setFlagsFromString('--expose_gc');
    const collect = runInNewContext('gc');
    const container = document.body.appendChild(document.createElement('div'));
    (() => { new ScoreRenderer({ container, virtualize: false, width: 500 }).render(song(30)); })();
    rects.mockClear();
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    collect();
    window.dispatchEvent(new Event('beforeprint'));
    expect(pieces(container).length).toBeGreaterThan(1);
    window.dispatchEvent(new Event('afterprint'));
  });

  test('draws in a document that has no window, or one that is not global', () => {
    const other = document.implementation.createHTMLDocument();
    const { renderer, lines } = mount({ virtualize: false }, other.body.appendChild(other.createElement('div')));
    renderer.render(song(20));
    expect(lines().length).toBeGreaterThan(1);
    renderer.destroy();
    const frame = document.body.appendChild(document.createElement('iframe')).contentWindow;
    const framed = mount({ virtualize: false }, frame.document.body.appendChild(frame.document.createElement('div')));
    framed.renderer.render(song(20));
    window.dispatchEvent(new Event('beforeprint'));
    expect(pieces(framed.container)).toEqual([]);
    frame.dispatchEvent(new frame.Event('beforeprint'));
    expect(pieces(framed.container)).toHaveLength(framed.lines().length);
    framed.renderer.destroy();
  });
});

describe('showBar()', () => {
  let scrolled;
  beforeEach(() => { scrolled = []; Element.prototype.scrollIntoView = function into(options) { scrolled.push([this, options]); scroller().scrollTop += placeOf(this); }; });
  afterEach(() => { delete Element.prototype.scrollIntoView; });

  test.each([true, false])('brings the line of a bar into the window and returns it (virtualize: %s)', (virtualize) => {
    const { renderer, container } = mount({ virtualize });
    renderer.render(song(200));
    for (const bar of [150, 3, 199]) {
      const line = renderer.showBar(bar, { block: 'start' });
      expect(Number(line.dataset.startMeasure)).toBeLessThanOrEqual(bar);
      expect(Number(line.dataset.endMeasure)).toBeGreaterThanOrEqual(bar);
      expect(container.contains(line)).toBe(true);
      expect(Math.abs(placeOf(line))).toBeLessThan(2);
      expect(scrolled.pop()[1]).toMatchObject({ block: 'start', inline: 'nearest' });
      jest.runAllTimers();
      expect(container.contains(line)).toBe(true);
    }
    expect(renderer.showBar(200)).toBeNull();
    renderer.destroy();
    expect(renderer.showBar(1)).toBeNull();
  });

  test('moves smoothly only over lines whose heights are known', () => {
    const { renderer } = mount();
    renderer.render(song(200));
    renderer.showBar(150, { behavior: 'smooth' });
    expect(scrolled.pop()[1].behavior).toBe('instant');
    jest.runAllTimers();
    renderer.showBar(3, { behavior: 'smooth' });
    expect(scrolled.pop()[1].behavior).toBe('smooth');
    renderer.destroy();
  });
});
