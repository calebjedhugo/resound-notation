/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const CUE = 0.75;
const n = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const cue = (pitch, extra = {}) => n(pitch, { cue: true, ...extra });
const rest = (length, extra = {}) => ({ rest: true, length, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices: voices.map((notes) => ({ clef: 'treble', keySignature: 'C', staff: 1, notes })) });
const words = (text, extra = {}) => ({ text: [{ text, size: 2, ...extra }], placement: 'above' });

/** Finds signs by a selector and texts by their words, each with the size it is drawn at. */
const draw = (music, width = 1000) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(music, width);
  const scale = (el) => Number((/scale\(([\d.]+)\)/.exec(el.getAttribute('transform') || '') || [0, 1])[1]);
  return {
    div,
    sizes: (css) => [...div.querySelectorAll(css)].map(scale),
    type: (text) => [...div.querySelectorAll('text')].filter((t) => t.textContent === text).map((t) => Number(t.getAttribute('font-size'))),
  };
};
const four = (make, first = {}) => [make('G4', first), make('A4'), make('B4'), make('A4')];

describe('what belongs to a cue is as small as its notes', () => {
  test.each([375, 1000])('label and dynamic at %i px', (width) => {
    const { sizes, type } = draw(song([words('Bsn.'), { dynamic: 'mp' }, ...four(cue), words('Fl.'), { dynamic: 'mf' }, ...four(n)]), width);
    expect(type('Bsn.')).toEqual([2 * 20 * CUE]);
    expect(type('Fl.')).toEqual([2 * 20]);
    expect(sizes('[data-dynamic="mp"] use')).toEqual([CUE, CUE]);
    expect(sizes('[data-dynamic="mf"] use')).toEqual([1, 1]);
  });

  test('words without a size, and a dynamic given on the note', () => {
    const { sizes, type } = draw(song([{ expression: 'dolce' }, ...four(cue, { dynamics: 'p' }), { expression: 'dolce' }, ...four(n, { dynamics: 'f' })]));
    expect(type('dolce').sort()).toEqual([1.75 * 20 * CUE, 1.75 * 20].map((v) => Math.round(v * 100) / 100));
    expect(sizes('[data-dynamic="p"] use')).toEqual([CUE]);
    expect(sizes('[data-dynamic="f"] use')).toEqual([1]);
  });

  test('fermata, breath mark, rests and their dots', () => {
    const { sizes } = draw(song([cue('G4', { articulation: ['fermata', 'breath'] }), rest('1/4', { cue: true, dotted: true }), rest('1/8', { cue: true }), cue('A4')]));
    expect(sizes('[href*="fermata"]')).toEqual([CUE]);
    expect(sizes('.breath')).toEqual([CUE]);
    expect(sizes('.rest')).toEqual([CUE, CUE]);
    expect(sizes('[href="#rs-dot"]')).toEqual([CUE]);
  });

  test('a cue beside a rest of the staff has its own fermata, on the other side', () => {
    const held = { articulation: 'fermata' };
    const { div, sizes } = draw(song([{ rest: true, length: '1/1', ...held, fermataSide: 'above' }], [cue('C5', { length: '1/1', stem: 'down', ...held })]));
    expect(sizes('[href="#rs-fermataAbove"]')).toEqual([1]);
    expect(sizes('[href="#rs-fermataBelow"]')).toEqual([CUE]);
    expect(div.querySelectorAll('[href*="fermata"]')).toHaveLength(2);
  });

  test('its grace notes are smaller still', () => {
    const grace = [{ pitch: 'A4', length: '1/8', type: 'acciaccatura' }];
    const { div, sizes } = draw(song([cue('G4', { grace }), n('G4', { grace }), n('A4'), n('A4')]));
    const [small, usual] = sizes('.note-head.grace');
    expect(small).toBeCloseTo(usual * CUE, 3);
    const long = [...div.querySelectorAll('.grace-slash')].map((l) => l.getAttribute('x2') - l.getAttribute('x1'));
    expect(long[0]).toBeCloseTo(long[1] * CUE, 0);
  });
});

describe('what does not belong to the cue keeps its size', () => {
  test('the rest of the staff itself, which does not take the label from the cue either', () => {
    const { sizes, type } = draw(song([rest('1/1', { fullMeasure: true })], [words('Bsn.'), { dynamic: 'p' }, ...four(cue)]));
    expect(sizes('.rest')).toEqual([1]);
    expect(type('Bsn.')).toEqual([30]);
    expect(sizes('.dynamic use')).toEqual([CUE]);
  });

  test('a label over the rests before the first cue note is still its label', () => {
    const { type } = draw(song([words('Bsn.'), rest('1/2'), cue('G4'), cue('G4')]));
    expect(type('Bsn.')).toEqual([30]);
  });

  test('marks where the staff plays a note of its own', () => {
    const { sizes, type } = draw(song([words('arco'), { dynamic: 'p' }, ...four(n)], four(cue)));
    expect(type('arco')).toEqual([40]);
    expect(sizes('.dynamic use')).toEqual([1]);
  });

  test('each dynamic of a bar goes with its own note', () => {
    const { sizes } = draw(song([{ dynamic: 'p' }, cue('G4'), cue('G4'), { dynamic: 'f' }, n('A4'), n('A4')]));
    expect([sizes('[data-dynamic="p"] use'), sizes('[data-dynamic="f"] use')]).toEqual([[CUE], [1]]);
  });

  test('marks of the tempo and headings', () => {
    const { type } = draw(song([words('rit.'), { ...words('Earnestly'), directive: true }, ...four(cue)]));
    expect([type('rit.'), type('Earnestly')]).toEqual([[40], [40]]);
  });

  test('a rest that both share is printed once, full size', () => {
    const { sizes } = draw(song([rest('1/2'), n('C5'), n('C5')], [rest('1/2', { cue: true }), cue('G4'), cue('G4')]));
    expect(sizes('.rest')).toEqual([1]);
  });
});

test('a bar with cues never changes the song it was given', () => {
  const music = song([words('Bsn.'), { dynamic: 'p' }, ...four(cue)]);
  const before = JSON.stringify(music);
  draw(music);
  expect(JSON.stringify(music)).toBe(before);
});
