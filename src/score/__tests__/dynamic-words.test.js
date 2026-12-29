/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { textWidth } from '../metrics.js';

const SP = 20;
const WIDTHS = [320, 375, 1000];
const num = (el, a) => Number(el.getAttribute(a));
const n = (length = '1/4', extra = {}) => ({ pitch: 'A4', length, ...extra });
const word = (text, extra) => ({ text: [{ text, italic: true }], placement: 'below', ...extra });
const p = (extra) => ({ dynamic: 'p', placement: 'below', ...extra });
const four = () => [1, 2, 3, 4].map(() => n());

const draw = (notes, width = 900, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ measureNumbers: false, ...options }).toSvg({ timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', keySignature: 'C', notes }] }, width);
  const all = (q) => [...div.querySelectorAll(q)];
  return {
    texts: all('.text').map((el) => {
      const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
      return { text: el.textContent, x, y, x1: x + textWidth(el.textContent, Number(el.querySelector('text').getAttribute('font-size')), { italic: true }) };
    }),
    dynamics: all('.dynamic').map((el) => ({ x: num(el.querySelector('use'), 'x'), y: num(el.querySelector('use'), 'y') })),
    pins: all('.hairpin').map((el) => { const v = el.getAttribute('d').match(/-?[\d.]+/g).map(Number); return { x0: v[0], x1: v[2], mid: (v[1] + v[5]) / 2 }; }),
    dashes: all('.staff > line[stroke-dasharray]').map((el) => ({ x0: num(el, 'x1'), x1: num(el, 'x2'), y: num(el, 'y1') })),
  };
};

test('shades of a dynamic stand before it like "sub."', () => {
  for (const text of ['sub.', 'più', 'meno', 'poco']) {
    const { texts: [shade], dynamics: [dyn] } = draw([n(), n(), p(), word(text), n(), n()]);
    expect(shade.y).toBeCloseTo(dyn.y, 1);
    expect(shade.x1).toBeLessThan(dyn.x);
  }
});

test.each(WIDTHS)('at the start of a bar "sub." keeps half a space from the barline, at %i px', (width) => {
  const div = document.createElement('div');
  const notes = [...four(), p(), word('sub.'), ...four()];
  div.innerHTML = new ScoreRenderer({ measureNumbers: false, lineBreaks: [0] }).toSvg({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }] }, width);
  const barline = num(div.querySelector('.barlines line'), 'x1');
  const [x] = div.querySelector('.text').getAttribute('transform').match(/-?[\d.]+/g).map(Number);
  const head = [...div.querySelectorAll('.note use')].map((el) => num(el, 'x')).find((v) => v > barline);
  expect(x - barline).toBeGreaterThan(0.45 * SP);
  expect(num(div.querySelector('.dynamic use'), 'x') - head).toBeLessThan(2.1 * SP);
});

describe('a remark at the beat of a dynamic', () => {
  test.each(WIDTHS)('stands beside it, on its baseline, at %i px', (width) => {
    for (const placement of ['above', 'below']) {
      const { texts: [text], dynamics: [dyn] } = draw([p({ placement }), word('A little slower', { placement }), ...four(), ...four()], width);
      expect(text.y).toBeCloseTo(dyn.y, 1);
      expect(text.x).toBeGreaterThan(dyn.x + SP);
    }
  });

  test('but "sempre", "molto" and tempo words stay outside', () => {
    for (const outside of ['sempre', 'molto', 'rit.']) {
      const { texts: [text], dynamics: [dyn] } = draw([p(), word(outside), ...four()]);
      expect(text.y).toBeGreaterThan(dyn.y + SP / 2);
    }
  });

  test('stays outside where the next mark leaves it no room', () => {
    for (const next of [[{ dynamic: 'f', placement: 'below' }], [{ hairpin: 'crescendo', start: true, id: 'a' }]]) {
      const { texts: [text], dynamics: [dyn] } = draw([p(), word('Leave sustained'), n('1/8'), ...next, n('1/8'), n(), n('1/2'), { hairpin: 'stop', stop: true, id: 'a' }], 320);
      expect(text.y).toBeGreaterThan(dyn.y + SP / 2);
    }
  });
});

test('dashes without a word soon after a dynamic lie on its line', () => {
  const { dynamics: [dyn], dashes: [rule] } = draw([p(), n(), { line: 'start', id: 'l', dash: 'dashed', placement: 'below' }, n(), n(), n(), { line: 'stop', id: 'l' }, ...four()]);
  expect(rule.y).toBeLessThan(dyn.y);
  expect(rule.y).toBeGreaterThan(dyn.y - SP);
  expect(rule.x0).toBeGreaterThan(dyn.x + SP);
});

test.each([375, 1000])('"sub." before a dynamic of the next line of music stands only there, at %i px', (width) => {
  const notes = [n(), n(), n(), n('1/8'), word('sub.'), n('1/8'), p(), ...four()];
  const { texts, dynamics: [dyn] } = draw(notes, width, { lineBreaks: [0, 1] });
  expect(texts).toHaveLength(1);
  expect(texts[0].y).toBeCloseTo(dyn.y, 1);
  expect(texts[0].x1).toBeLessThan(dyn.x);
});
