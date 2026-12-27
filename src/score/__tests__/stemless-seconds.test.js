/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const WIDTHS = [375, 1000];
const n = (pitch, length, more = {}) => ({ pitch, length, ...more });

/** The heads of the whole notes in the lower voice, the lowest first: how far right of the leftmost they stand. */
const steps = (chord, upper, width) => {
  const box = document.createElement('div');
  box.innerHTML = new ScoreRenderer().toSvg({
    timeSignature: [4, 4],
    voices: [{ id: 'a', staff: 's', clef: 'bass', notes: upper }, { id: 'b', staff: 's', clef: 'bass', notes: [chord.map((p) => n(p, '1/1'))] }],
  }, width);
  const heads = [...box.querySelectorAll('.note-head')].filter((h) => h.getAttribute('href') === '#rs-noteheadWhole').map((h) => [Number(h.getAttribute('y')), Number(h.getAttribute('x'))]);
  expect(heads).toHaveLength(chord.length);
  const left = Math.min(...heads.map(([, x]) => x));
  return heads.sort((a, b) => b[0] - a[0]).map(([, x]) => (x - left > 10 ? 'right' : 'left'));
};
const over = (stem) => [{ length: '1/4' }, n('F3', '1/4', { stem }), n('A3', '1/2', { stem })];

describe('a second in a chord without a stem, the lower of two voices', () => {
  test.each(WIDTHS)('lies as on a stem down, where the notes above have their stems up (%i px)', (width) => {
    expect(steps(['B1', 'C2', 'F2'], over('up'), width)).toEqual(['left', 'right', 'right']);
  });

  test.each(WIDTHS)('lies as in a single voice, the bass on the beat, where they have them down too (%i px)', (width) => {
    expect(steps(['B1', 'C2', 'F2'], over('down'), width)).toEqual(['left', 'right', 'left']);
  });
});
