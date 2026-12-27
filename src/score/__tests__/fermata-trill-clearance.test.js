/** @jest-environment jsdom */
/** White between a fermata or trill sign and the note it belongs to. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box, SP } from '../metrics.js';

const draw = (notes, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }] }, width);
  const y = (el, a = 'y') => Number(el.getAttribute(a));
  const use = (css) => [...div.querySelectorAll(css)].map((el) => {
    const b = box(el.getAttribute('href').replace('#rs-', ''));
    return { y0: y(el) + b.y0, y1: y(el) + b.y1 };
  });
  return {
    signs: use('.ornament'), heads: use('.note-head'), stems: [...div.querySelectorAll('.note-stem')].map((el) => [y(el, 'y1'), y(el, 'y2')].sort((a, b) => a - b)),
  };
};

describe.each([['fermata', { articulation: 'fermata' }], ['trill', { ornament: 'trill' }]])('a %s', (_, mark) => {
  test.each([375, 1000])('stands about a space clear of a head at the top of the staff or above it, at %i px', (width) => {
    for (const pitch of ['E5', 'F5', 'A5', 'C6']) {
      const { signs, heads } = draw([{ pitch, length: '1/2', stem: 'down', ...mark }, { pitch: 'G4', length: '1/2' }], width);
      expect((heads[0].y0 - signs[0].y1) / SP).toBeGreaterThan(0.8);
      expect((heads[0].y0 - signs[0].y1) / SP).toBeLessThan(1.1);
    }
  });

  test('and of a stem that rises over the staff', () => {
    const { signs, stems } = draw([{ pitch: 'B4', length: '1/2', stem: 'up', ...mark }, { pitch: 'G4', length: '1/2' }], 1000);
    expect((stems[0][0] - signs[0].y1) / SP).toBeGreaterThan(0.8);
    expect((stems[0][0] - signs[0].y1) / SP).toBeLessThan(1.1);
  });

  test('over a note inside the staff it stays close to the staff', () => {
    const { signs } = draw([{ pitch: 'A4', length: '1/2', stem: 'down', ...mark }, { pitch: 'G4', length: '1/2' }], 1000);
    expect(-signs[0].y1 / SP).toBeGreaterThan(0.2);
    expect(-signs[0].y1 / SP).toBeLessThan(0.5);
  });
});

test('a fermata below keeps the same distance', () => {
  const { signs, heads } = draw([{ pitch: 'C4', length: '1/2', stem: 'up', articulation: 'fermata', fermataSide: 'below' }, { pitch: 'G4', length: '1/2' }], 1000);
  expect((signs[0].y0 - heads[0].y1) / SP).toBeGreaterThan(0.8);
  expect((signs[0].y0 - heads[0].y1) / SP).toBeLessThan(1.1);
});
