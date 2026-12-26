/** Which staff a direction of the file is for: the whole system's, or the one it is written on. */
import { importMusicXml } from '../importMusicXml.js';

const REST = '<note><rest/><duration>4</duration><voice>1</voice></note>';
const direction = (attrs, inner) => `<direction placement="above"${attrs}><direction-type>${inner}</direction-type></direction>`;
const words = (text, attrs = '', type = '') => direction(attrs, `<words${type}>${text}</words>`);
const boxed = (text) => words(text, '', ' enclosure="rectangle"');
const quarter = (attrs) => direction(attrs, '<metronome><beat-unit>quarter</beat-unit><per-minute>54</per-minute></metronome>');

/** The markers of each part's first bar. */
const marks = (...parts) => importMusicXml(`<score-partwise><part-list>${parts.map((_, i) => `<score-part id="P${i + 1}"><part-name/></score-part>`).join('')}</part-list>${parts.map((d, i) => `<part id="P${i + 1}"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${d}${REST}</measure></part>`).join('')}</score-partwise>`)
  .song.voices.map((v) => v.notes.filter((n) => n.text || n.tempo || n.rehearsal));

describe('a direction belongs to', () => {
  test('the whole system with system="only-top"', () => {
    const [[text]] = marks(words('Allegro', ' system="only-top" directive="yes"'));
    expect(text).toMatchObject({ system: true });
    expect(text).not.toHaveProperty('directive');
  });

  test('its own staff with directive="yes" alone, as a tempo mark', () => {
    const [, [text]] = marks('', words('Allegro', ' directive="yes"'));
    expect(text).toMatchObject({ directive: true });
    expect(text).not.toHaveProperty('system');
  });

  test('its own staff without either', () => {
    const [, [text]] = marks('', words('arco'));
    expect(text).not.toHaveProperty('system');
    expect(text).not.toHaveProperty('directive');
  });

  test('its own staff also when it is a metronome mark', () => {
    const [[first], [second]] = marks(quarter(' system="only-top"'), quarter(' directive="yes"'));
    expect(first.system).toBe(true);
    expect(second).not.toHaveProperty('system');
  });

  test.each([['text', words], ['tempo', (_, attrs) => quarter(attrs)]])('both with system="also-top" (%s)', (kind, make) => {
    const [, copies] = marks('', make('Allegro', ' system="also-top"'));
    expect(copies.map((m) => Boolean(m.system))).toEqual([true, false]);
    expect(copies[1][kind]).toEqual(copies[0][kind]);
  });
});

describe('words in a box', () => {
  test.each(['A', 'G', '7', '120'])('are a rehearsal mark if they are %s on the top part', (text) => {
    expect(marks(boxed(text))[0]).toMatchObject([{ rehearsal: text }]);
  });

  test.each(['mrb.', 'AB', 'a'])('are an instruction if they are %s', (text) => {
    expect(marks(boxed(text))[0]).toMatchObject([{ text: [{ text }] }]);
  });

  test('are an instruction on any lower part', () => {
    const [, [mark]] = marks('', boxed('A'));
    expect(mark).toMatchObject({ text: [{ text: 'A' }] });
  });
});
