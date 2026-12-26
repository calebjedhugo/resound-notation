/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const WIDTHS = [375, 1000];
const SP = 20;
const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })) });
const num = (el, a) => Number(el.getAttribute(a));

const draw = (music, width = 900) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(music, width);
  const glyphs = (css) => [...div.querySelectorAll(css)].map((el) => {
    const name = el.getAttribute('href').replace('#rs-', '');
    const b = box(name);
    return { name, x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: num(el, 'y') + b.y0, y1: num(el, 'y') + b.y1 };
  }).sort((a, b) => a.x0 - b.x0);
  const numbers = (css) => [...div.querySelectorAll(css)].map((el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number));
  const stems = [...div.querySelectorAll('.note-stem')].map((el) => ({ x: num(el, 'x1'), top: Math.min(num(el, 'y1'), num(el, 'y2')) })).sort((a, b) => a.x - b.x);
  return { marks: glyphs('.articulation'), heads: glyphs('.note-head'), slurs: numbers('.slur'), ties: numbers('.tie'), beams: numbers('.beam'), stems };
};
/** The white in staff spaces between a mark and its head. */
const gap = (m, h) => Math.max(m.y0 - h.y1, h.y0 - m.y1) / SP;

describe('white between a head and a mark alone outside the staff', () => {
  const one = (pitch, stem, articulation, width) => {
    const { marks, heads } = draw(song([n(pitch, '1/2', { stem, articulation }), n('B4', '1/2')]), width);
    return gap(marks[0], heads[0]);
  };

  test.each(WIDTHS)('0.45 to a tenuto and 0.6 to a dot, at %i px', (width) => {
    for (const [pitch, stem] of [['G5', 'down'], ['A5', 'down'], ['C6', 'down'], ['D4', 'up'], ['A3', 'up']]) {
      expect(one(pitch, stem, 'tenuto', width)).toBeCloseTo(0.45, 1);
      expect(one(pitch, stem, 'staccato', width)).toBeCloseTo(0.6, 1);
    }
  });

  test('0.55 to a tenuto beyond the edge of the staff that its head touches', () => {
    expect(one('E5', 'down', 'tenuto')).toBeCloseTo(0.55, 1);
    expect(one('F4', 'up', 'tenuto')).toBeCloseTo(0.55, 1);
  });

  test('0.2 more over the start of a tie, which it does not touch', () => {
    for (const [pitch, stem] of [['A5', 'down'], ['D4', 'up']]) {
      const { marks, heads, ties } = draw(song([n(pitch, '1/2', { stem, articulation: 'tenuto', tie: 'start' }), n(pitch, '1/2', { stem, tie: 'stop' })]));
      expect(gap(marks[0], heads[0])).toBeGreaterThan(0.63);
      expect(gap(marks[0], heads[0])).toBeLessThan(0.85);
      const [xa, ya, x1, y1, x2, y2, xz, yz] = ties[0];
      for (let t = 0; t <= 1; t += 0.01) {
        const at = (a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
        const [x, y] = [at(xa, x1, x2, xz), at(ya, y1, y2, yz)];
        expect(x > marks[0].x0 && x < marks[0].x1 && y > marks[0].y0 - 1 && y < marks[0].y1 + 1).toBe(false);
      }
    }
  });

  test('inside the staff a mark still stands in the middle of a space', () => {
    const { marks } = draw(song([n('B4', '1/2', { stem: 'down', articulation: 'tenuto' }), n('C5', '1/2', { stem: 'down', articulation: 'staccato' })]));
    marks.forEach((m) => expect((((m.y0 + m.y1) / 2) % SP + SP) % SP).toBeCloseTo(SP / 2, 0));
  });
});

describe('on the side of the stem', () => {
  // The lower voice's note close by sends the marks of the upper one over its stem.
  const under = [n('E4', '1/2', { stem: 'down' }), n('E4', '1/2', { stem: 'down' })];
  const beamed = (first, second = {}) => [n('A4', '1/8', { stem: 'up', beam: 'start', ...first }), n('A4', '1/8', { stem: 'up', beam: 'end', ...second }), n('A4', '1/4', { stem: 'up' }), n('A4', '1/2', { stem: 'up' })];

  test.each(WIDTHS)('0.75 beyond a stem and 0.65 beyond a beam for a tenuto, at %i px', (width) => {
    const plain = draw(song([n('A4', '1/2', { stem: 'up', articulation: 'tenuto' }), n('A4', '1/2', { stem: 'up' })], under), width);
    expect(plain.marks[0].name).toBe('tenutoAbove');
    expect((Math.min(...plain.stems.map((s) => s.top)) - plain.marks[0].y1) / SP).toBeCloseTo(0.75, 1);
    const { marks, beams } = draw(song(beamed({ articulation: 'tenuto' }), under), width);
    expect((beams[0][1] - marks[0].y1) / SP).toBeCloseTo(0.65, 1);
  });

  test.each(WIDTHS)('a slur starts over the dash, clear of it, at %i px', (width) => {
    const slur = (type) => ({ slurs: { id: 1, type, side: 'above' } });
    for (const articulation of ['tenuto', 'staccato']) {
      const { marks, slurs } = draw(song(beamed({ articulation, ...slur('start') }, slur('stop')), under), width);
      expect(slurs).toHaveLength(1);
      expect(marks[0].y0 - slurs[0][1]).toBeGreaterThanOrEqual(0.3 * SP);
    }
  });
});
