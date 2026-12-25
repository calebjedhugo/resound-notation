/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const SP = 20;
const WIDTHS = [320, 375, 1000];
const num = (el, a) => Number(el.getAttribute(a));
const n = (length = '1/4', extra = {}) => ({ pitch: 'B4', length, ...extra });
const start = (type, extra) => ({ hairpin: type, start: true, id: 'a', ...extra });
const stop = (extra) => ({ hairpin: 'stop', stop: true, id: 'a', ...extra });
const around = (p) => ({ x0: Math.min(...p.map((q) => q.x0)), x1: Math.max(...p.map((q) => q.x1)), y0: Math.min(...p.map((q) => q.y0)), y1: Math.max(...p.map((q) => q.y1)) });

/** The hairpins and dynamics (their real ink), system by system. */
const draw = (notes, width = 900, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ measureNumbers: false, ...options }).toSvg({ timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', keySignature: 'C', notes }] }, width);
  return [...div.querySelectorAll('.system')].map((system) => {
    const all = (q) => [...system.querySelectorAll(q)];
    return {
      pins: all('.hairpin').map((el) => { const [x0, a, x1, b, , c, , d] = el.getAttribute('d').match(/-?[\d.]+/g).map(Number); return { x0, x1, left: (c - a) / 2, right: (d - b) / 2, mid: (a + c) / 2 }; }),
      dynamics: all('.dynamic').map((el) => ({
        text: el.dataset.dynamic,
        ...around([...el.querySelectorAll('use')].map((u) => { const b = box(u.getAttribute('href').slice(4)); return { x0: num(u, 'x') + b.x0, x1: num(u, 'x') + b.x1, y0: num(u, 'y') + b.y0, y1: num(u, 'y') + b.y1 }; })),
      })),
    };
  });
};

test('a dynamic inside a hairpin interrupts it, and all of it is on one line', () => {
  for (const type of ['crescendo', 'diminuendo']) {
    const [{ pins, dynamics: [p] }] = draw([start(type), n('1/2'), { dynamic: 'p' }, n('1/2'), stop(), n('1/1')]);
    expect(pins).toHaveLength(2);
    expect(pins[1].mid).toBeCloseTo(pins[0].mid, 1);
    expect(p.x0 - pins[0].x1).toBeGreaterThan(0.9 * SP);
    expect(pins[1].x0 - p.x1).toBeGreaterThan(0.7 * SP);
    for (const pin of pins) {
      expect(pin.x1 - pin.x0).toBeGreaterThan(2.4 * SP);
      expect(Math.sign(pin.right - pin.left)).toBe(type === 'crescendo' ? 1 : -1);
    }
  }
});

test('a diminuendo starts from a dynamic just after its start', () => {
  const [{ pins, dynamics: [f] }] = draw([start('diminuendo'), n('1/8'), { dynamic: 'f' }, n('1/8'), n(), n('1/2'), stop(), n('1/1')]);
  expect(pins).toHaveLength(1);
  expect(pins[0].x0 - f.x1).toBeGreaterThan(0.7 * SP);
  expect(pins[0].left).toBeCloseTo(0.75 * SP, 0);
});

test.each(WIDTHS)('without room for two pieces it stands between the notes and the hairpin, at %i px', (width) => {
  const [{ pins, dynamics: [sfz] }] = draw([start('crescendo'), n('1/16'), { dynamic: 'sfz' }, n('1/16'), n('1/8'), n(), n('1/2'), stop(), n('1/1')], width);
  expect(pins).toHaveLength(1);
  expect(pins[0].x0).toBeLessThan(sfz.x1);
  expect(sfz.y0).toBeGreaterThan(80); // below the staff
  expect(sfz.y1).toBeLessThan(pins[0].mid - 0.75 * SP); // the hairpin is outside it
});
