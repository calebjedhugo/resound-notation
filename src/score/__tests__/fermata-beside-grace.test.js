/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const HALF = { length: '1/2' };
const song = (...notes) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }] });
const grace = (...pitches) => ({ grace: pitches.map((pitch) => ({ pitch, ...(pitches.length > 1 ? { length: '1/16' } : { length: '1/8', type: 'acciaccatura' }) })) });

const draw = (music, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(music, width);
  const num = (el, a) => Number(el.getAttribute(a));
  const place = (el, scale = 1) => {
    const b = box(el.getAttribute('href').replace('#rs-', ''));
    return { x0: num(el, 'x') + b.x0 * scale, x1: num(el, 'x') + b.x1 * scale, y0: num(el, 'y') + b.y0 * scale, y1: num(el, 'y') + b.y1 * scale };
  };
  const all = (css) => [...div.querySelectorAll(css)];
  return {
    fermatas: all('.ornament').filter((el) => /fermata/.test(el.getAttribute('href'))).map((el) => place(el)),
    graceStems: all('line[stroke-width]').filter((el) => num(el, 'x1') === num(el, 'x2') && Math.abs(num(el, 'y1') - num(el, 'y2')) > 30 && Math.abs(num(el, 'y1') - num(el, 'y2')) < 50).map((el) => num(el, 'x1')),
    slashes: all('.grace-slash').map((el) => num(el, 'x2')),
    heads: all('.note-head:not(.grace)').map((el) => place(el)),
  };
};

describe('a fermata beside a grace note', () => {
  test.each(WIDTHS)('keeps the height it has without one, and clear of the flag, at %i px', (width) => {
    const plain = draw(song({ pitch: 'D5', ...HALF, articulation: 'fermata' }, { pitch: 'D5', ...HALF }), width);
    for (const pitches of [['E5'], ['A5'], ['D5', 'E5']]) {
      const { fermatas, slashes, graceStems } = draw(song({ pitch: 'D5', ...HALF }, { pitch: 'D5', ...HALF, articulation: 'fermata', ...grace(...pitches) }), width);
      expect(fermatas).toHaveLength(1);
      expect(fermatas[0].y1).toBeCloseTo(plain.fermatas[0].y1, 1);
      const edge = Math.max(...slashes, ...graceStems.filter((x) => x < fermatas[0].x1));
      expect(edge).toBeGreaterThan(0);
      expect(fermatas[0].x0 - edge).toBeGreaterThan(3);
    }
  });

  test('a grace that stays under it keeps its usual distance', () => {
    const gap = (articulation) => {
      const { heads, slashes } = draw(song({ pitch: 'D5', ...HALF }, { pitch: 'D5', ...HALF, ...articulation, ...grace('F4') }), 1000);
      return heads[1].x0 - slashes[0];
    };
    expect(gap({ articulation: 'fermata' })).toBeCloseTo(gap({}), 1);
  });
});

test('a fermata still rises over ink that comes within its arc', () => {
  const { fermatas, heads } = draw(song({ pitch: 'C6', ...HALF, articulation: 'fermata' }, { pitch: 'D5', ...HALF }), 1000);
  expect(fermatas[0].y1).toBeLessThan(heads[0].y0);
  const accent = draw(song({ pitch: 'E5', ...HALF, articulation: ['fermata', 'accent'] }, { pitch: 'D5', ...HALF }), 1000);
  expect(accent.fermatas[0].y1).toBeLessThan(-20);
});
