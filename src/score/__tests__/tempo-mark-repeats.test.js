/** @jest-environment jsdom */
/** Tempo marks that are repeated on several staves: each over its own, with its dashes. */
import { ScoreRenderer } from '../ScoreRenderer.js';

const WIDTHS = [375, 1000];
const REST = { rest: true, length: '1/1' };
const NOTES = ['A4', 'A4', 'A4', 'A4'].map((pitch) => ({ pitch, length: '1/4' }));
const words = (text, more = {}) => ({ text: [{ text, italic: true, ...(more.size ? { size: more.size } : {}) }], placement: 'above', ...more });
const system = (text, more) => words(text, { system: true, ...more });
const directive = (text, more) => words(text, { directive: true, ...more });
const dashes = (line, more) => ({ line, id: 'd', dash: 'dashed', placement: 'above', ...more });
const quarter = (more) => ({ tempo: { beat: '1/4', bpm: '60' }, ...more });
const song = (...voices) => ({ timeSignature: [4, 4], voices: voices.map((notes, i) => ({ id: `v${i}`, clef: 'treble', notes })) });

/** For every staff, its words and its dashes, in its own coordinates. */
const draw = (music, width = 1000, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(music, width);
  return [...div.querySelectorAll('.staff')].map((staff) => ({
    texts: [...staff.querySelectorAll('.text, .system-text')].map((el) => {
      const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
      return { text: el.textContent.trim(), x, y };
    }),
    dashes: [...staff.querySelectorAll('line[stroke-dasharray]')].map((el) => ({ x: Number(el.getAttribute('x1')), y: Number(el.getAttribute('y1')) })),
  }));
};
const said = (staves) => staves.map((s) => s.texts.map((t) => t.text));

describe('a tempo mark', () => {
  test.each(WIDTHS)('stands over every staff that has a copy, at %i px', (width) => {
    const staves = draw(song([system('Allegro'), ...NOTES], NOTES, [directive('Allegro'), ...NOTES]), width);
    expect(said(staves)).toEqual([['Allegro'], [], ['Allegro']]);
    for (const s of staves) for (const t of s.texts) expect(t.y).toBeLessThan(0);
  });

  test('is printed over its staff with note and number as well', () => {
    const [first, second, third] = said(draw(song([quarter({ system: true }), ...NOTES], NOTES, [quarter(), ...NOTES])));
    expect(first).toEqual([expect.stringContaining('60')]);
    expect(second).toEqual([]);
    expect(third).toEqual(first);
  });

  test('is printed once where the top staff has it both ways', () => {
    expect(said(draw(song([system('Allegro'), directive('Allegro'), quarter({ system: true }), quarter(), ...NOTES], NOTES)))[0]).toHaveLength(2);
  });

  test('is printed once also where the copy of the top staff is in smaller type', () => {
    expect(said(draw(song([directive('Allegro', { size: 1.5 }), ...NOTES], [system('Allegro', { size: 2 }), directive('Allegro', { size: 2 }), ...NOTES])))).toEqual([['Allegro'], ['Allegro']]);
  });

  test('of the whole system goes over the top staff from any staff', () => {
    expect(said(draw(song(NOTES, [system('Allegro'), ...NOTES])))).toEqual([['Allegro'], []]);
  });

  test('stands over its staff even where the file writes it below', () => {
    const [, second] = draw(song(NOTES, [directive('Allegro', { placement: 'below' }), ...NOTES]));
    expect(second.texts[0].y).toBeLessThan(0);
  });
});

describe('words that head the music though the file does not say so', () => {
  // A high note under the metronome mark lifts it over the words, unless they belong to it.
  const both = [quarter(), { pitch: 'E6', length: '1/4' }, { text: [{ text: 'With growing intensity' }], placement: 'above' }, ...NOTES.slice(1), ...NOTES];
  const levels = ({ texts }) => [...new Set(texts.map((t) => Math.round(t.y)))];

  test.each(WIDTHS)('stand beside the metronome mark if they are on just the staves that have one, at %i px', (width) => {
    const staves = draw(song(both, [...NOTES, ...NOTES], both), width);
    expect(staves[0].texts).toHaveLength(2);
    expect(levels(staves[0])).toHaveLength(1);
    expect(levels(staves[2])).toHaveLength(1);
  });

  test.each(WIDTHS)('are words for the player where another staff with the mark is without them, at %i px', (width) => {
    expect(levels(draw(song(both, both, [quarter(), ...NOTES, ...NOTES]), width)[0])).toHaveLength(2);
  });

  test.each(WIDTHS)('stand over the staff if they are bold, also where the file has them below, at %i px', (width) => {
    const bold = (text) => ({ text: [{ text, bold: true }], placement: 'below' });
    const [{ texts }] = draw(song([bold('Majestically'), ...NOTES, bold('sub.'), ...NOTES]), width);
    expect(texts.find((t) => t.text === 'Majestically').y).toBeLessThan(0);
    expect(texts.find((t) => t.text === 'sub.').y).toBeGreaterThan(80);
  });
});

describe('the dashes of a tempo mark', () => {
  const run = (word, more = {}) => [...(word ? [word] : []), dashes('start', more), ...NOTES, dashes('stop', more), directive('a tempo'), ...NOTES];
  const level = (staff, text) => expect(staff.dashes[0].y).toBeCloseTo(staff.texts.find((t) => t.text === text).y - 9, 0);

  test.each(WIDTHS)('stay with their words on each staff, at %i px', (width) => {
    const staves = draw(song(run(system('rit.')), NOTES.concat(NOTES), run(directive('rit.'))), width, { lineBreaks: [0] });
    expect(staves.map((s) => s.dashes.length)).toEqual([1, 0, 1]);
    for (const s of [staves[0], staves[2]]) {
      level(s, 'rit.');
      level(s, 'a tempo');
    }
  });

  test('get the word of the system where the file leaves it out', () => {
    const staves = draw(song(run(system('accel.')), run(null)));
    expect(said(staves)[1]).toContain('accel.');
    level(staves[1], 'accel.');
  });

  test('follow a word written under the staff above theirs', () => {
    const staves = draw(song([...NOTES, ...NOTES], [directive('accel.', { placement: 'below' }), ...NOTES, ...NOTES], [dashes('start'), ...NOTES, dashes('stop'), ...NOTES]));
    expect(staves.map((s) => s.dashes.length)).toEqual([0, 1, 0]);
    level(staves[1], 'accel.');
  });

  test('of an instruction are not taken by a tempo mark on the beat', () => {
    const staves = draw(song([REST, REST], [words('sul A'), directive('rubato'), dashes('start'), ...NOTES, dashes('stop'), ...NOTES]));
    level(staves[1], 'sul A');
  });
});

describe('a copy of a heading that lies elsewhere in the bar', () => {
  const [a, b, c, d] = NOTES;
  const bold = { text: [{ text: 'With new courage' }] };
  const mark = () => ({ tempo: { beat: '1/4', bpm: 60 }, placement: 'above' });

  test.each(WIDTHS)('stands beside the metronome mark of its own staff too, at %i px', (width) => {
    const staves = draw(song([mark(), a, system('With new courage', bold), b, c, d], [mark(), a, b, c, words('With new courage', bold), d]), width);
    for (const { texts } of staves) {
      expect(texts).toHaveLength(2);
      expect(texts[1].y).toBeCloseTo(texts[0].y, 1);
    }
    expect(staves[1].texts.map((t) => t.x)).toEqual(staves[0].texts.map((t) => t.x));
  });

  test('stays at its note without such a mark', () => {
    const [, { texts }] = draw(song([mark(), a, system('With new courage', bold), b, c, d], [a, b, c, words('With new courage', bold), d]), 1000);
    expect(texts[0].x).toBeGreaterThan(300);
  });
});
