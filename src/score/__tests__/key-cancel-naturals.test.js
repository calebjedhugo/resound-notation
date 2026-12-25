/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const WIDTHS = [375, 700, 1000];
const num = (el, a) => Number(el.getAttribute(a));
const bar = () => ['1/4', '1/4', '1/4', '1/4'].map((length) => ({ pitch: 'B4', length }));
const one = (notes, extra = {}, voice = {}) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', ...voice, notes }], ...extra });
const change = (from, to, { mode, song = {}, voice = {} } = {}) => one([...bar(), { keySignature: to, ...(mode ? { keyMode: mode } : {}) }, ...bar()], song, { keySignature: from, ...voice });

/** Per system: the signs of its key signatures as letters with their places and heights, its barlines, heads and width. */
const draw = (song, width = 700, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(song, width);
  return [...div.querySelectorAll('.system')].map((sys) => ({
    signs: [...sys.querySelectorAll('.key-accidental')].map((u) => ({ sign: { natural: 'n', sharp: '#', flat: 'b' }[u.getAttribute('href').slice(4)], x: num(u, 'x'), y: num(u, 'y') })).sort((a, b) => a.x - b.x),
    heads: [...sys.querySelectorAll('.note-head')].map((u) => num(u, 'x')).sort((a, b) => a - b),
  }));
};
/** The signs after the first bar, as a text. */
const printed = (song, width) => {
  const [{ signs, heads }] = draw(song, width, { lineBreaks: [0] });
  return signs.filter((s) => s.x > heads[3]).map((s) => s.sign).join('');
};

describe('naturals at a key change', () => {
  test.each([
    ['F#', 'E', 'nn####'], ['E', 'D', 'nn##'], ['Ab', 'F', 'nnnb'], // the signs that disappear
    ['D', 'E', '####'], ['C', 'Bb', 'bb'], ['F', 'Db', 'bbbbb'], // nothing disappears
    ['D', 'F', 'nnb'], ['Bb', 'G', 'nn#'], // the other kind of sign
    ['D', 'C', 'nn'], ['Ab', 'C', 'nnnn'], // no signs left
  ])('from %s to %s: %s', (from, to, signs) => {
    for (const width of WIDTHS) expect(printed(change(from, to), width)).toBe(signs);
  });

  test('a new mode cancels every sign, even where signs are added; without one the old mode goes on', () => {
    expect(printed(change('A', 'B', { mode: 'major', voice: { keyMode: 'minor' } }))).toBe('nnn#####');
    expect(printed(change('B', 'A', { mode: 'minor' }))).toBe('nnnnn###');
    expect(printed(change('B', 'A', { voice: { keyMode: 'minor' } }))).toBe('nn###');
  });

  test('the mode counts from the last signature printed', () => {
    const notes = [...bar(), { keySignature: 'A', keyMode: 'minor' }, ...bar(), { keySignature: 'D' }, ...bar(), { keySignature: 'G' }, ...bar()];
    const [{ signs }] = draw(one(notes, {}, { keySignature: 'A' }), 1400, { lineBreaks: [0] });
    expect(signs.map((s) => s.sign).join('')).toBe('###' + 'nnn##' + 'n#');
  });

  test('keyCancel "empty" leaves naturals only where the new key has no signs', () => {
    const song = { keyCancel: 'empty' };
    expect(printed(change('E', 'D', { song }))).toBe('##');
    expect(printed(change('D', 'F', { song }))).toBe('b');
    expect(printed(change('A', 'B', { song, mode: 'minor' }))).toBe('#####');
    expect(printed(change('D', 'C', { song }))).toBe('nn');
  });

  test.each(['treble', 'bass', 'alto', 'tenor'])('naturals stand on the places of the old signs (%s)', (clef) => {
    for (const [from, to, gone] of [['F#', 'E', 2], ['Gb', 'Bb', 4], ['A', 'F', 3]]) {
      const [{ signs, heads }] = draw(change(from, to, { voice: { clef } }), 700, { lineBreaks: [0] });
      const old = signs.filter((s) => s.x < heads[0]);
      const naturals = signs.filter((s) => s.sign === 'n');
      expect(naturals.map((s) => s.y)).toEqual(old.slice(-gone).map((s) => s.y));
    }
  });

  test.each(WIDTHS)('signs, barline and notes keep clear of each other at %i px', (width) => {
    const [{ signs, heads }] = draw(change('C#', 'Cb'), width, { lineBreaks: [0] });
    const row = signs.filter((s) => s.x > heads[3]);
    expect(row).toHaveLength(14);
    row.slice(1).forEach((s, i) => expect(s.x - row[i].x).toBeGreaterThanOrEqual(17));
    expect(row[0].x - heads[3]).toBeGreaterThan(24);
    expect(heads[4] - row[13].x).toBeGreaterThan(25);
  });

  test.each(WIDTHS)('a line end announces the change with its naturals, the next line shows the new key alone, at %i px', (width) => {
    const [first, second] = draw(change('E', 'D'), width, { lineBreaks: [0, 1] });
    expect(first.signs.map((s) => s.sign).join('')).toBe('####nn##');
    expect(second.signs.map((s) => s.sign).join('')).toBe('##');
  });

  test('staves with different naturals: both rows start together, the notes after the longer one', () => {
    const song = { timeSignature: [4, 4], voices: [['a', 'D', 'C'], ['b', 'E', 'D']].map(([id, from, to]) => ({ id, staff: id, clef: 'treble', keySignature: from, notes: [...bar(), { keySignature: to }, ...bar()] })) };
    const [{ signs, heads }] = draw(song, 900, { lineBreaks: [0] });
    const row = signs.filter((s) => s.x > heads[7]);
    expect(row.map((s) => s.sign).sort().join('')).toBe('##nnnn');
    expect(row[0].x).toBe(row[1].x);
    expect(heads[8] - row[5].x).toBeGreaterThan(20);
  });
});

describe('modes from MusicXML', () => {
  const file = (keys) => `<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1">${keys.map(([fifths, mode], i) => `<measure number="${i + 1}"><attributes>${i ? '' : '<divisions>1</divisions>'}<key><fifths>${fifths}</fifths>${mode ? `<mode>${mode}</mode>` : ''}</key>${i ? '' : '<time><beats>4</beats><beat-type>4</beat-type></time>'}</attributes><note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>`).join('')}</part></score-partwise>`;
  const read = (keys) => {
    const { song } = importMusicXml(file(keys));
    return { song, signs: draw(song, 1400, { lineBreaks: [0] })[0].signs.map((s) => s.sign).join('') };
  };

  test('they reach the page and are stated where they change', () => {
    const { song, signs } = read([[3, 'minor'], [5, 'major'], [3, 'major']]);
    expect(signs).toBe('###' + 'nnn#####' + 'nn###');
    expect(song.voices[0].keyMode).toBe('minor');
    expect(song.voices[0].notes.filter((n) => n.keySignature).map((n) => n.keyMode)).toEqual(['major', undefined]);
  });

  test('no mode, or "none", changes nothing', () => {
    expect(read([[4, 'major'], [2, 'none'], [1]]).signs).toBe('####' + 'nn##' + 'n#');
  });
});
