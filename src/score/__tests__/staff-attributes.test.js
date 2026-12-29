/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const note = (what, type = 'quarter', duration = 1) => `<note>${what}<duration>${duration}</duration><voice>1</voice><type>${type}</type></note>`;
const pitch = (name) => note(`<pitch><step>${name[0]}</step>${name.length > 2 ? '<alter>1</alter>' : ''}<octave>${name.slice(-1)}</octave></pitch>`);
const hit = (at = 'E4') => note(`<unpitched><display-step>${at[0]}</display-step><display-octave>${at[1]}</display-octave></unpitched>`);
const key = (fifths, hidden) => `<key${hidden ? ' print-object="no"' : ''}><fifths>${fifths}</fifths></key>`;
const lines = (n) => `<staff-details><staff-lines>${n}</staff-lines></staff-details>`;
const barline = (style) => `<barline location="right"><bar-style>${style}</bar-style></barline>`;
const attributes = (inner) => `<attributes>${inner}</attributes>`;
const silent = '<note print-object="no"><rest measure="yes"/><duration>4</duration><voice>1</voice></note>';
const four = pitch('C5').repeat(4);
const open = (more = '', clef = '<clef><sign>G</sign><line>2</line></clef>') => `<attributes><divisions>1</divisions>${more}<time><beats>4</beats><beat-type>4</beat-type></time>${clef}</attributes>`;
const drum = '<clef><sign>percussion</sign></clef>';

/** Each part is a list of bars. */
const songOf = (...parts) => importMusicXml(`<score-partwise><part-list>${parts.map((_, i) => `<score-part id="P${i + 1}"><part-name/></score-part>`).join('')}</part-list>${parts.map((bars, i) => `<part id="P${i + 1}">${bars.map((b, k) => `<measure number="${k + 1}">${b}</measure>`).join('')}</part>`).join('')}</score-partwise>`).song;
const draw = (song, width = 1000, options = {}) => {
  const box = document.createElement('div');
  box.innerHTML = new ScoreRenderer(options).toSvg(song, width);
  return box;
};
const num = (el, name) => Number(el.getAttribute(name));
const staves = (box) => [...box.querySelectorAll('g.staff')].map((el) => ({ el, y: Number(/translate\(0 ([-\d.]+)\)/.exec(el.getAttribute('transform'))[1]) }));
const glyphs = (el, name) => [...el.querySelectorAll('use')].filter((u) => u.getAttribute('href') === `#rs-${name}`);
/** Barlines as [top, bottom] seen from the staff's own top line, for each staff, left to right. */
const barlines = (box) => staves(box).map(({ y }) => [...box.querySelectorAll('.barlines line:not(.system-barline)')]
  .map((l) => ({ x: num(l, 'x1'), a: num(l, 'y1') - y, b: num(l, 'y2') - y }))
  .filter((l) => l.a < 60 && l.b > 20).sort((p, q) => p.x - q.x).map((l) => [Math.round(l.a), Math.round(l.b)]));
const FULL = [0, 80];
const SHORT = [20, 60];

describe('a key the file does not print', () => {
  const lower = (hidden) => [open(key(-1, hidden)) + pitch('A4').repeat(4), attributes(key(1, hidden)) + pitch('A4').repeat(4)];
  const accidentals = (box, i) => staves(box)[i].el.querySelectorAll('.key-accidental').length;

  test('is left out at the line start and at a change, beside a staff that shows its own', () => {
    const box = draw(songOf([open(key(2)) + four, attributes(key(4)) + four], lower(true)));
    expect(accidentals(box, 0)).toBe(2 + 4);
    expect(accidentals(box, 1)).toBe(0);
  });

  test('is left out at the start of every line and as a courtesy at the line end', () => {
    const box = draw(songOf(lower(true)), 700, { lineBreaks: [0, 1] });
    expect(box.querySelectorAll('.staff')).toHaveLength(2);
    expect(box.querySelectorAll('.key-accidental')).toHaveLength(0);
  });

  test('leaves no gap', () => {
    const firstHead = (song) => num(draw(song).querySelector('.note-head'), 'x');
    expect(firstHead(songOf([open(key(1, true)) + four]))).toBeCloseTo(firstHead(songOf([open(key(0)) + four])), 0);
  });

  test('still rules the accidentals', () => {
    const box = draw(songOf([open(key(1, true)) + pitch('F#4') + pitch('F4') + pitch('C5').repeat(2)]));
    expect([...box.querySelectorAll('.accidental')].map((u) => u.getAttribute('href'))).toEqual(['#rs-natural']);
  });

  test('a printed key after it shows its own signs, not naturals', () => {
    const box = draw(songOf([open(key(3, true)) + four, attributes(key(2)) + four]));
    expect([...box.querySelectorAll('.key-accidental')].map((u) => u.getAttribute('href'))).toEqual(['#rs-sharp', '#rs-sharp']);
  });
});

describe('a percussion staff of one line', () => {
  const line = 40;

  test.each([375, 1000])('its notes sit on the line, stems down, at %i px', (width) => {
    const box = draw(songOf([open(lines(1), drum) + hit().repeat(4)]), width);
    const heads = [...box.querySelectorAll('.note-head')];
    expect(heads.map((h) => num(h, 'y'))).toEqual([line, line, line, line]);
    const stems = [...box.querySelectorAll('.note-stem')];
    expect(stems).toHaveLength(4);
    stems.forEach((s) => expect(Math.max(num(s, 'y1'), num(s, 'y2'))).toBeGreaterThan(line + 40));
    expect(box.querySelector('.staff-lines').getAttribute('d')).toMatch(new RegExp(`^M[\\d.]+ ${line}H`));
  });

  test('a note above the line stays above it', () => {
    const box = draw(songOf([open(lines(1), drum) + hit('F4') + hit() + hit('D4') + hit()]));
    expect([...box.querySelectorAll('.note-head')].map((h) => num(h, 'y'))).toEqual([30, 40, 50, 40]);
  });

  test('five lines keep E4 at the bottom line', () => {
    const box = draw(songOf([open('', drum) + hit().repeat(4)]));
    expect(num(box.querySelector('.note-head'), 'y')).toBe(80);
  });

  test('whole rests hang from the line, half rests stand on it', () => {
    const rest = note('<rest/>', 'half', 2);
    const box = draw(songOf([open(lines(1), drum) + rest + rest, '<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>']));
    expect(glyphs(box, 'rest-half').map((u) => num(u, 'y'))).toEqual([line, line]);
    expect(glyphs(box, 'rest-whole').map((u) => num(u, 'y'))).toEqual([line]);
  });
});

describe('barlines of one part', () => {
  test('a short barline stays with the part that asks for it', () => {
    const song = songOf([open() + four + barline('short'), attributes(lines(1)) + silent], [open() + four, four]);
    [375, 1000].forEach((width) => {
      const [upper, lower] = barlines(draw(song, width, { lineBreaks: [0] }));
      expect(upper[0]).toEqual(SHORT);
      expect(lower[0]).toEqual(FULL);
    });
  });

  test('one part without a barline does not take it from the other', () => {
    const [upper, lower] = barlines(draw(songOf([open() + four + barline('none'), four], [open() + four, four])));
    expect(lower).toHaveLength(upper.length + 1);
  });

  test('a barline every part leaves out is not drawn', () => {
    const [upper, lower] = barlines(draw(songOf([open() + four + barline('none'), four], [open() + four + barline('none'), four])));
    expect(upper).toHaveLength(2); // the final barline
    expect(lower).toHaveLength(2);
  });

  test('a short barline breaks the line drawn through a group', () => {
    const song = songOf([open() + four, four], [open() + four + barline('short'), attributes(lines(1)) + silent], [open() + four, four]);
    song.staffGroups = [{ type: 'bracket', barlines: true, voiceIds: song.voices.map((v) => v.id) }];
    expect(barlines(draw(song)).map((b) => b[0])).toEqual([FULL, SHORT, FULL]);
  });

  test('short barlines join the staves of one instrument', () => {
    const bars = [open() + four + barline('short'), attributes(lines(1)) + silent + barline('short')];
    const joined = (type) => {
      const song = songOf(bars, bars);
      song.staffGroups = [{ type, barlines: true, voiceIds: song.voices.map((v) => v.id) }];
      const box = draw(song);
      const [upper, lower] = staves(box).map(({ y }) => y);
      return [...box.querySelectorAll('.barlines line:not(.system-barline)')].some((l) => num(l, 'y1') < upper + 60 && num(l, 'y2') > lower + 20);
    };
    expect(joined('brace')).toBe(true);
    expect(joined('bracket')).toBe(false);
  });

  test('bars on one line have barlines two spaces high, and five lines stop before a short one', () => {
    const box = draw(songOf([open() + four + barline('short'), attributes(lines(1)) + silent + barline('light-light'), silent, attributes(lines(5)) + four], [open() + four, four, four, four]));
    const [upper, lower] = barlines(box);
    expect(upper.slice(0, 3)).toEqual([SHORT, SHORT, SHORT]);
    expect(lower.slice(0, 3)).toEqual([FULL, FULL, FULL]);
    const first = [...box.querySelectorAll('.barlines line:not(.system-barline)')].map((l) => num(l, 'x1')).sort((a, b) => a - b)[0];
    const end = Number(/H([\d.]+)/.exec(box.querySelector('.staff-lines').getAttribute('d'))[1]);
    expect(first - end).toBeGreaterThan(40);
  });

  test('where five lines start again the barline spans them, but not at the end of a line', () => {
    const song = songOf([open() + four, attributes(lines(1)) + silent + barline('short'), attributes(lines(5)) + four]);
    expect(barlines(draw(song, 1000, { lineBreaks: [0] }))[0]).not.toContainEqual(SHORT);
    expect(barlines(draw(song, 1000, { lineBreaks: [0, 2] }))[0]).toContainEqual(SHORT);
  });

  test('notes on one line bring the five lines back, up to a full barline', () => {
    const rest = '<note><rest/><duration>2</duration><voice>1</voice><type>half</type></note>';
    const bar = (what) => songOf([open() + four, attributes(lines(1)) + rest + what, rest + rest, attributes(lines(5)) + four]);
    const staffLines = (box) => [...box.querySelector('.staff-lines').getAttribute('d').matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)/g)].map((m) => m.slice(1).map(Number));
    for (const lineBreaks of [[0], [0, 2]]) {
      const box = draw(bar(pitch('C5').repeat(2)), 1000, { lineBreaks });
      expect(barlines(box)[0].slice(0, 2)).toEqual([FULL, FULL]);
      const heads = [...box.querySelectorAll('.note-head')].map((h) => num(h, 'x'));
      const top = staffLines(box).filter(([, y]) => y === 0);
      expect(top[1][0]).toBeGreaterThan(heads[3]);
      expect(top[1][0]).toBeLessThan(heads[4] - 20);
    }
    // A rhythm on the line itself needs no other line.
    const rhythm = draw(bar(pitch('B4').repeat(2)), 1000, { lineBreaks: [0] });
    expect(staffLines(rhythm).filter(([, y]) => y === 0)).toHaveLength(2);
    expect(barlines(rhythm)[0][1]).toEqual(SHORT);
  });
});
