/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const SP = 20;
const quarters = () => ['1/4', '1/4', '1/4', '1/4'].map((length) => ({ pitch: 'C5', length }));
const signs = (song, width, options) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(song, width);
  const xs = (what) => [...div.querySelector('.system').querySelectorAll(what)].map((u) => Number(u.getAttribute('x')));
  return { keys: xs('.key-accidental'), heads: xs('.note-head') };
};
const song = (keySignature, notes = quarters()) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature, notes }] });
const steps = (xs) => xs.slice(1).map((x, i) => (x - xs[i]) / SP);

describe('steps in a key signature', () => {
  test.each([['C#', 7, 1.125], ['Cb', 7, 1], ['D', 2, 1.125], ['Eb', 3, 1]])('%s: %i signs, %f spaces from one to the next', (key, count, step) => {
    for (const width of [375, 1000]) {
      const { keys } = signs(song(key), width);
      expect(keys).toHaveLength(count);
      steps(keys).forEach((d) => expect(d).toBeCloseTo(step, 2));
    }
  });

  test('a new key within the line has the same steps', () => {
    const { keys } = signs(song('C', [...quarters(), { keySignature: 'E' }, ...quarters()]), 1000, { lineBreaks: [0] });
    expect(keys).toHaveLength(4);
    steps(keys).forEach((d) => expect(d).toBeCloseTo(1.125, 2));
  });

  test('the notes stand as far behind the last sign, however many there are and of whatever kind', () => {
    const after = (key) => { const { keys, heads } = signs(song(key), 1000); return heads[0] - keys[keys.length - 1]; };
    for (const key of ['F', 'Bb', 'Ab']) expect(after(key)).toBeCloseTo(after('G'), 0);
  });
});
