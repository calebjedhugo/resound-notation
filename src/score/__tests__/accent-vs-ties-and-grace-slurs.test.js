/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const SP = 20;
const NORMAL = 0.4 * SP;
const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const accent = { articulation: 'accent' };
const bars = (notes) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }] });
const num = (el, a) => Number(el.getAttribute(a));

/** Heads and marks by their ink, curves by the points of their outer edge, all in staff units. */
const draw = (music, width = 900) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(music, width);
  const glyphs = (css) => [...div.querySelectorAll(css)].map((el) => {
    const name = el.getAttribute('href').replace('#rs-', '');
    const b = box(name);
    return { name, x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: num(el, 'y') + b.y0, y1: num(el, 'y') + b.y1 };
  }).sort((a, b) => a.x0 - b.x0);
  const curves = (css) => [...div.querySelectorAll(css)].map((el) => {
    const c = el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const at = (t, k) => (1 - t) ** 3 * c[k] + 3 * (1 - t) ** 2 * t * c[k + 2] + 3 * (1 - t) * t * t * c[k + 4] + t ** 3 * c[k + 6];
    return Array.from({ length: 101 }, (_, i) => [at(i / 100, 0), at(i / 100, 1)]);
  });
  return { marks: glyphs('.articulation'), heads: glyphs('.note-head'), ties: curves('.tie') };
};
const middle = (m) => (m.x0 + m.x1) / 2;
const headOf = (mark, heads) => heads.reduce((a, b) => (Math.abs(middle(b) - middle(mark)) < Math.abs(middle(a) - middle(mark)) ? b : a));
/** From the note, or from the edge of the staff beyond it, to the mark. */
const gap = (m, heads) => {
  const head = headOf(m, heads);
  return /Above$/.test(m.name) ? Math.min(head.y0, 0) - m.y1 : m.y0 - Math.max(head.y1, 80);
};
/** Does a curve run through the sign? Beside an accent's closed end, toward the note, there is room. */
const cuts = (curve, m) => curve.some(([x, y]) => {
  if (x <= m.x0 || x >= m.x1) return false;
  const free = /^accent/.test(m.name) ? ((x - m.x0) / (m.x1 - m.x0)) * 0.4 * (m.y1 - m.y0) : 0;
  return /Above$/.test(m.name) ? y > m.y0 && y < m.y1 - free : y > m.y0 + free && y < m.y1;
});

describe('an accent keeps its place at the note', () => {
  test.each(WIDTHS)('over the start of a tie, at %i px', (width) => {
    for (const [pitch, stem] of [['A5', 'down'], ['F5', 'down'], ['C6', 'down'], ['C4', 'up'], ['E4', 'up'], ['A3', 'up']]) {
      const { marks, heads, ties } = draw(bars([n(pitch, '1/2', { stem, ...accent, tie: 'start' }), n(pitch, '1/2', { stem, tie: 'stop' })]), width);
      expect(ties).toHaveLength(1);
      expect(gap(marks[0], heads)).toBeCloseTo(NORMAL, 0);
      expect(cuts(ties[0], marks[0])).toBe(false);
    }
  });

  test.each(WIDTHS)('so tied and untied notes of a row have theirs at one height, at %i px', (width) => {
    const row = [{}, { tie: 'start' }, { tie: 'stop' }, {}].map((tie) => n('G5', '1/4', { stem: 'down', ...accent, ...tie }));
    const { marks } = draw(bars(row), width);
    expect(marks).toHaveLength(4);
    // Over the end of a tie it steps out a little, for that would run through it.
    expect(new Set([0, 1, 3].map((i) => Math.round(marks[i].y0))).size).toBe(1);
    expect(marks[0].y0 - marks[2].y0).toBeLessThan(0.6 * SP);
  });
});

test.each(WIDTHS)('marks stand over the middle of a whole note, like those of any other, at %i px', (width) => {
  for (const articulation of ['accent', 'tenuto', 'staccato', 'marcato']) {
    for (const [length, count] of [['1/1', 1], ['1/2', 2]]) {
      const { marks, heads } = draw(bars(Array.from({ length: count }, () => n('A5', length, { stem: 'down', articulation }))), width);
      expect(marks).toHaveLength(count);
      marks.forEach((m) => expect(middle(m)).toBeCloseTo(middle(headOf(m, heads)), 0));
    }
  }
});
