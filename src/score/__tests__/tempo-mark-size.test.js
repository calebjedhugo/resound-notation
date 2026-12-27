/** Tempo marks and rehearsal letters in the size the song gives, notes in proportion to their numbers. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box, textWidth, SP } from '../metrics.js';

const NOTES = ['C5', 'D5', 'E5', 'F5'].map((pitch) => ({ pitch, length: '1/4' }));
const song = (marks, bars = 1) => ({ timeSignature: [4, 4], voices: [{ id: 'a', clef: 'treble', notes: [...marks, ...Array.from({ length: bars }, () => NOTES).flat()] }] });
const draw = (marks, width = 1000) => new ScoreRenderer().setSong(song(marks)).layout(width).body;
const line = (text) => [{ text, system: true }];

/** The marks of the whole system: how far their baseline is over the staff, and their own ink. */
const markOf = (body) => {
  const [, y, svg] = body.match(/<g class="system-text" transform="translate\([\d.-]+ ([\d.-]+)\)">((?:<g transform[^>]*>.*?<\/g>|<(?!g|\/g)[^>]*>|[^<])*)<\/g>/);
  const letters = [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)" font-size="([\d.]+)"([^>]*)>([^<]*)<\/text>/g)]
    .map(([, x, at, size, style, text]) => {
      const face = { bold: /bold/.test(style), italic: /italic/.test(style) };
      return { text, y: Number(at), size: Number(size), ...face, x0: Number(x) + textWidth(text.match(/^\s*/)[0], Number(size), face), x1: Number(x) + textWidth(text.trimEnd(), Number(size), face) };
    });
  const glyphs = [...svg.matchAll(/<use href="#rs-([\w-]+)" (?:x="([\d.-]+)" y="([\d.-]+)"|transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)")/g)].map(([, name, x, at, tx, ty, k = 1]) => {
    const b = box(name);
    return { name, x0: Number(x ?? tx) + b.x0 * k, x1: Number(x ?? tx) + b.x1 * k, y0: Number(at ?? ty) + b.y0 * k, y1: Number(at ?? ty) + b.y1 * k };
  });
  const frame = svg.match(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/);
  return { y: Number(y), svg, letters, glyphs, notes: glyphs.filter((g) => /^metNote/.test(g.name)), frame: frame && frame.slice(1).map(Number) };
};
const tall = (g) => (g.y1 - g.y0) / SP;

describe('texts', () => {
  test.each([1.75, 3, 4, 6])('a size of %s is the size drawn', (size) => {
    expect(markOf(draw(line([{ text: 'Playfully', size }]))).letters[0].size).toBeCloseTo(size * SP);
  });

  test('nothing is larger than 6 spaces or smaller than 1.1', () => {
    expect(markOf(draw(line([{ text: 'Playfully', size: 9 }]))).letters[0].size).toBe(6 * SP);
    expect(markOf(draw(line([{ text: 'Playfully', size: 0.5 }]))).letters[0].size).toBe(1.1 * SP);
  });

  test.each([2, 4, 6])('the descenders of type of size %s stay clear of the staff', (size) => {
    expect(markOf(draw(line([{ text: 'Playfully', size }]))).y).toBeLessThan(-0.217 * size * SP - 4);
  });

  test('a mark wider than the line of music is made to fit', () => {
    const { svg } = markOf(draw(line([{ text: 'With a smooth intensity, and always a little faster than before', size: 6 }]), 320));
    expect(Number(svg.match(/^<g transform="scale\(([\d.]+)\)/)[1])).toBeLessThan(1);
  });

  test('bold and italic letters count with the widths of their own Times faces', () => {
    expect(textWidth('without warmth', 10, { bold: true })).toBeCloseTo(69.16, 2);
    expect(textWidth('molto rubato', 10, { italic: true })).toBeCloseTo(51.95, 2);
    expect(textWidth('WE', 10, { bold: true, italic: true })).toBeCloseTo(15.56, 2);
  });
});

describe('a metronome mark', () => {
  test.each([[{}, 2, 2.6], [{ size: 2.3 }, 2.3, 3], [{ size: 4 }, 4, 5.2], [{ size: 3, noteSize: 6 }, 3, 6.12]])('%j', (sizes, number, note) => {
    const { letters, notes } = markOf(draw([{ tempo: { beat: '1/4', bpm: 54, ...sizes } }]));
    expect(letters[0].size / SP).toBeCloseTo(number);
    expect(tall(notes[0])).toBeCloseTo(note, 1);
  });

  test.each(['1/2', '1/4', '1/8'])('a note of %s stands on the baseline, as far from "=" as the number', (beat) => {
    const { letters: [number], notes: [note] } = markOf(draw([{ tempo: { beat, bpm: 54, size: 3 } }]));
    expect(note.y1).toBeCloseTo(0, 1);
    expect((number.x0 - note.x1) / SP).toBeCloseTo(0.75 + 0.1, 1);
  });

  test('in a line of words the note goes with the number after it, else with the words before', () => {
    const runs = [{ text: 'without warmth ', bold: true, size: 2.33 }, { glyph: 'metNoteQuarterUp' }, { text: ' = 54', size: 2 }];
    expect(tall(markOf(draw(line(runs))).notes[0])).toBeCloseTo(2.6, 1);
    expect(tall(markOf(draw(line([{ text: 'like ', size: 4 }, { glyph: 'metNoteQuarterUp' }]))).notes[0])).toBeCloseTo(5.2, 1);
  });

  test('a note of the music font has its own size, and blanks beside it that of the number', () => {
    const { notes, letters } = markOf(draw(line([{ glyph: 'noteQuarterUp', size: 6 }, { text: ' ', size: 6 }, { text: '=', size: 4 }, { text: ' ', size: 6 }, { glyph: 'noteHalfUp', size: 6 }])));
    notes.forEach((n) => expect(tall(n)).toBeCloseTo(6.12, 1));
    const equals = letters.find((l) => l.text === '=');
    expect((equals.x0 - notes[0].x1) / SP).toBeCloseTo(1.1, 1);
    expect((notes[1].x0 - equals.x1) / SP).toBeCloseTo(1.1, 1);
  });

  test.each([1.1, 2, 4])('a word of size %s stays 0.6 clear of the note', (size) => {
    const { notes, letters } = markOf(draw(line([{ text: 'without warmth ', bold: true, size }, { glyph: 'metNoteQuarterUp' }, { text: ' = 54', size }])));
    expect((notes[0].x0 - letters[0].x1) / SP).toBeGreaterThan(0.59);
  });

  test.each(['metAugmentationDot', 'articStaccatoAbove'])('%s after a note is its dot, beside the head', (glyph) => {
    const { glyphs: [note, dot] } = markOf(draw(line([{ glyph: 'metNoteQuarterUp' }, { glyph }, { text: ' = 54', size: 4 }])));
    expect(dot.name).toBe('metAugmentationDot');
    expect(dot.x0).toBeGreaterThan(note.x1 + 4);
    expect((dot.y0 + dot.y1) / 2).toBeCloseTo((box('metNoteQuarterUp').y1 * -5.2 * SP) / (box('metNoteQuarterUp').y1 - box('metNoteQuarterUp').y0), 0);
  });

  test('the dash of a range is at half the height of the figures, midway between them', () => {
    const { svg, letters, glyphs } = markOf(draw(line([{ glyph: 'metNoteQuarterUp' }, { text: ' = 115', size: 2 }, { glyph: 'articTenutoAbove' }, { text: '120', size: 2 }])));
    const [x0, y, x1] = svg.match(/<line x1="([\d.]+)" y1="([\d.-]+)" x2="([\d.]+)"/).slice(1).map(Number);
    expect(glyphs).toHaveLength(1);
    expect(y).toBeCloseTo(-0.33 * 2 * SP, 0);
    expect(x0 - letters[0].x1).toBeCloseTo(letters[1].x0 - x1, 1);
    expect(x0 - letters[0].x1).toBeGreaterThan(3);
  });
});

describe('a rehearsal letter', () => {
  test('has the size and weight of the song, bold without one', () => {
    const [letter] = markOf(draw([{ rehearsal: 'A', size: 6, bold: false }])).letters;
    expect(letter).toMatchObject({ text: 'A', size: 6 * SP, bold: false });
    expect(markOf(draw([{ rehearsal: 'A' }])).letters[0].bold).toBe(true);
  });

  test.each([[2, 3.3], [6, 7.6]])('of size %s is in the middle of a square of about %s', (size, side) => {
    const { frame: [x, y, w, h], letters: [letter] } = markOf(draw([{ rehearsal: 'B', size, bold: false }]));
    expect(Math.abs(w - h) / SP).toBeLessThan(0.5);
    expect(Math.abs(h / SP - side)).toBeLessThan(0.4);
    expect(letter.x0 - x).toBeCloseTo(x + w - letter.x1, 0);
    expect(-0.66 * size * SP - y).toBeCloseTo(y + h, 0);
  });

  test.each(['A', 'W', '12', 'AA'])('%s has 0.5 of air on every side and its box is clear of the staff', (rehearsal) => {
    const mark = markOf(draw([{ rehearsal, size: 4 }]));
    const [x, y, w, h] = mark.frame;
    const [letter] = mark.letters;
    expect(Math.min(letter.x0 - x, x + w - letter.x1, y + h, -0.66 * 4 * SP - y)).toBeGreaterThanOrEqual(0.5 * SP);
    expect(mark.y + y + h).toBeLessThan(-4);
  });
});

describe('the note of a metronome mark', () => {
  const headOf = (sizes, beat = '1/4') => markOf(draw([{ tempo: { beat, bpm: 54, ...sizes } }])).notes[0];

  test('in the music font has the shape of a note on the staff: at 4 spaces of type a head as wide', () => {
    const note = headOf({ size: 2, noteSize: 4 });
    expect(note.x1 - note.x0).toBeCloseTo(box('noteheadBlack').x1, 0);
    expect(tall(note)).toBeCloseTo(4.08, 1);
  });

  test.each([['1/1', 1], ['1/2', 4.08], ['1/8', 4.08], ['1/16', 4.08]])('of %s stands on the baseline, %s spaces tall', (beat, height) => {
    const note = headOf({ size: 2, noteSize: 4 }, beat);
    expect(tall(note)).toBeCloseTo(height, 1);
    expect(note.y1).toBeCloseTo(0, 1);
  });

  test('in a text font has a larger head for its height', () => {
    const shape = (note) => tall(note) / ((note.x1 - note.x0) / SP);
    expect(shape(headOf({ size: 2 }))).toBeLessThan(2.7);
    expect(shape(headOf({ size: 2, noteSize: 4 }))).toBeGreaterThan(3.1);
  });
});
