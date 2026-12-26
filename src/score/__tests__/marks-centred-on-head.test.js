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
  const paths = (css) => [...div.querySelectorAll(css)].map((el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number));
  return {
    marks: glyphs('.articulation'), holds: glyphs('.ornament'), heads: glyphs('.note-head'), beams: paths('.beam'), slurs: paths('.slur'),
  };
};
const middle = (m) => (m.x0 + m.x1) / 2;

// A lower voice close by sends the marks of the upper one over its stems and beams.
const low = (pitch) => [n(pitch, '1/2', { stem: 'down' }), n(pitch, '1/2', { stem: 'down' })];
const upper = (heads, lowY) => heads.filter((h) => (h.y0 + h.y1) / 2 !== lowY).sort((a, b) => a.x0 - b.x0);

describe('marks on the side of the stem stand over the middle of the head', () => {
  test.each(WIDTHS)('over a stem, with the fermata, at %i px', (width) => {
    for (const articulation of ['tenuto', 'accent', 'marcato', 'staccato', ['accent', 'tenuto']]) {
      const { marks, holds, heads } = draw(song([n('A4', '1/2', { stem: 'up', articulation: [].concat(articulation, 'fermata') }), n('A4', '1/2', { stem: 'up' })], low('E4')), width);
      const [head] = upper(heads, 80);
      expect(marks).toHaveLength([].concat(articulation).length);
      marks.forEach((m) => { expect(m.name).toMatch(/Above$/); expect(middle(m)).toBeCloseTo(middle(head), 0); });
      expect(middle(holds[0])).toBeCloseTo(middle(head), 0);
    }
  });

  const beamed = (pitches, articulation) => [...pitches.map((p, i) => n(p, '1/8', { stem: 'up', articulation, beam: ['start', 'continue', 'continue', 'end'][i] })), n('A4', '1/2', { stem: 'up' })];

  test.each(WIDTHS)('over a beam, and a sloping one is as far from them as a level one, at %i px', (width) => {
    for (const articulation of ['tenuto', 'staccato', 'accent']) {
      for (const pitches of [['A4', 'B4', 'C5', 'D5'], ['D5', 'C5', 'B4', 'A4']]) {
        const { marks, heads, beams } = draw(song(beamed(pitches, articulation), low('E4')), width);
        const tops = upper(heads, 80);
        expect(marks).toHaveLength(4);
        const [xa, ya, xz, yz] = beams[0];
        marks.forEach((m, i) => {
          expect(middle(m)).toBeCloseTo(middle(tops[i]), 0);
          const beam = ya + ((yz - ya) * (middle(m) - xa)) / (xz - xa);
          expect(beam - m.y1).toBeGreaterThanOrEqual((articulation === 'tenuto' ? 0.65 : articulation === 'staccato' ? 0.6 : 0.4) * SP - 0.2);
        });
      }
    }
  });

  test('a slur starts over the middle of such a mark', () => {
    const slur = (type) => ({ slurs: { id: 1, type, side: 'above' } });
    const notes = beamed(['A4', 'A4', 'A4', 'A4'], 'tenuto');
    Object.assign(notes[0], slur('start'));
    Object.assign(notes[2], slur('stop'));
    const { marks, slurs } = draw(song(notes, low('E4')));
    expect(slurs[0][0]).toBeCloseTo(middle(marks[0]), 0);
  });
});

describe('the axis is the middle of the real head', () => {
  test('of a chord with a second, on the regular side of the stem', () => {
    for (const [pitch, chord, stem] of [['A4', 'B4', 'up'], ['A4', 'B4', 'down']]) {
      const { marks, heads } = draw(song([[n(pitch, '1/2', { stem, articulation: 'accent' }), n(chord, '1/2', { stem })], n('B4', '1/2')]));
      const regular = heads.slice(0, 2)[stem === 'up' ? 0 : 1];
      expect(middle(marks[0])).toBeCloseTo(middle(regular), 0);
    }
  });

  test('of a hollow x, a diamond and a whole note', () => {
    for (const [notehead, length] of [['x', '1/2'], ['diamond', '1/4'], [undefined, '1/1']]) {
      const { marks, heads } = draw(song([n('B4', length, { notehead, stem: 'down', articulation: 'accent' }), ...(length === '1/1' ? [] : [n('B4', '1/2')])]));
      expect(middle(marks[0])).toBeCloseTo(middle(heads[0]), 0);
    }
  });
});
