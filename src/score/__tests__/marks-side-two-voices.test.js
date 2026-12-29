/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const WIDTHS = [375, 700, 1000];
const draw = (song, width = 700) => {
  const box = document.createElement('div');
  box.innerHTML = new ScoreRenderer().toSvg(song, width);
  return box;
};
const staffOf = (timeSignature, ...voices) => ({
  timeSignature,
  voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })),
});
const n = (pitch, length, stem, articulation, more = {}) => ({ pitch, length, ...(stem ? { stem } : {}), ...(articulation ? { articulation } : {}), ...more });
const rest = (length) => ({ rest: true, length });

const num = (el, key) => Number(el.getAttribute(key));
const glyphs = (box) => [...box.querySelectorAll('use')].map((u) => ({ name: u.getAttribute('href').replace('#rs-', ''), x: num(u, 'x'), y: num(u, 'y') }));
/** The marks from left to right, on one beat from the highest down: `tenutoBelow`, `accentAbove`. */
const marks = (box) => glyphs(box).filter((g) => /^(accent|tenuto|staccato|marcato)(Above|Below)$/.test(g.name))
  .sort((a, b) => (Math.abs(a.x - b.x) > 24 ? a.x - b.x : a.y - b.y));
const names = (box) => marks(box).map((m) => m.name);

describe('in a bar of two voices the marks stand at the noteheads', () => {
  test.each(WIDTHS)('while the other voice holds its note, at %i px', (width) => {
    const song = staffOf([4, 4],
      [n('D5', '1/4', 'up'), n('E5', '1/4', 'up', 'tenuto'), n('D5', '1/4', 'up', 'accent'), n('C5', '1/4', 'up')],
      [n('C4', '1/1')]);
    expect(names(draw(song, width))).toEqual(['tenutoBelow', 'accentBelow']);
  });

  test('of the lower voice too', () => {
    const song = staffOf([4, 4],
      [n('A5', '1/1')],
      [n('D4', '1/4', 'down'), n('E4', '1/4', 'down', 'tenuto'), n('F4', '1/4', 'down', 'staccato'), n('E4', '1/4', 'down')]);
    expect(names(draw(song))).toEqual(['tenutoAbove', 'staccatoAbove']);
  });

  test('also with a note of the other voice on the beat, when it is far away', () => {
    const song = staffOf([2, 4], [n('G5', '1/2', 'up', 'tenuto')], [n('C4', '1/2', 'down')]);
    expect(names(draw(song))).toEqual(['tenutoBelow']);
  });
});

describe('the other voice takes the place at the head', () => {
  test.each(WIDTHS)('with a note close by on the same beat, at %i px', (width) => {
    const song = staffOf([2, 4], [n('C5', '1/2', 'up', 'tenuto')], [n('E4', '1/2', 'down')]);
    expect(names(draw(song, width))).toEqual(['tenutoAbove']);
  });

  test('with a rest close by', () => {
    const song = staffOf([2, 4],
      [n('C5', '1/2', 'up', 'tenuto')],
      [rest('1/4'), n('E4', '1/4', 'down')]);
    expect(names(draw(song))).toEqual(['tenutoAbove']);
  });

  test('one such note gives way alone', () => {
    const song = staffOf([4, 4],
      [n('C5', '1/4', 'up', 'tenuto'), n('C5', '1/4', 'up', 'tenuto'), n('D5', '1/4', 'up', 'tenuto'), n('C5', '1/4', 'up')],
      [n('E4', '1/1')]);
    expect(names(draw(song))).toEqual(['tenutoAbove', 'tenutoBelow', 'tenutoBelow']);
  });

  test('its beam goes with it', () => {
    const song = staffOf([2, 4],
      [n('C5', '1/8', 'up', 'staccato'), n('C5', '1/8', 'up', 'staccato'), n('D5', '1/4', 'up', 'staccato')],
      [n('E4', '1/2', 'down')]);
    expect(names(draw(song))).toEqual(['staccatoAbove', 'staccatoAbove', 'staccatoBelow']);
  });

  test.each(WIDTHS)('one such note amid the others takes them along, the first or last goes alone, at %i px', (width) => {
    const upper = [...Array(4)].map(() => n('C5', '1/4', 'up', 'tenuto'));
    // E4 is close under its note, A3 is far away.
    const under = (at) => upper.map((_, i) => n(i === at ? 'E4' : 'A3', '1/4', 'down'));
    const sides = (at) => names(draw(staffOf([4, 4], upper, under(at)), width)).map((name) => name.replace('tenuto', ''));
    expect(sides(1)).toEqual(Array(4).fill('Above'));
    expect(sides(2)).toEqual(Array(4).fill('Above'));
    expect(sides(0)).toEqual(['Above', 'Below', 'Below', 'Below']);
    expect(sides(3)).toEqual(['Below', 'Below', 'Below', 'Above']);
  });

  test('two such notes take all marks of their voice in the bar, not in the next', () => {
    const line = () => [n('C5', '1/4', 'up', 'tenuto'), n('C5', '1/4', 'up', 'tenuto'), n('D5', '1/4', 'up', 'tenuto'), n('C5', '1/4', 'up')];
    const song = staffOf([4, 4], [...line(), ...line()], [n('E4', '1/4', 'down'), n('F4', '1/4', 'down'), n('E4', '1/2', 'down'), n('A3', '1/1')]);
    expect(names(draw(song))).toEqual([...Array(3).fill('tenutoAbove'), ...Array(3).fill('tenutoBelow')]);
  });
});

describe('two marked notes on one beat', () => {
  test.each(WIDTHS)('have their marks above and below at %i px', (width) => {
    const song = staffOf([2, 4], [n('A5', '1/2', 'up', 'accent')], [n('C4', '1/2', 'down', 'accent')]);
    expect(names(draw(song, width))).toEqual(['accentAbove', 'accentBelow']);
  });
});

describe('a note far outside the staff', () => {
  test('has its marks over the stem, not between its ledger lines and the staff', () => {
    const song = staffOf([4, 4],
      [n('D5', '1/4', 'up'), n('D6', '1/2', 'up', 'tenuto'), n('D5', '1/4', 'up')],
      [n('C4', '1/1')]);
    expect(names(draw(song))).toEqual(['tenutoAbove']);
  });
});

describe('a marcato', () => {
  test('stands above, over the stem', () => {
    const song = staffOf([4, 4],
      [n('D5', '1/4', 'up'), n('E5', '1/2', 'up', 'marcato'), n('D5', '1/4', 'up')],
      [n('C4', '1/1')]);
    expect(names(draw(song))).toEqual(['marcatoAbove']);
  });

  test('stands below where the other voice is close above', () => {
    const song = staffOf([2, 4], [n('C5', '1/2', 'up')], [n('F4', '1/2', 'down', 'marcato')]);
    expect(names(draw(song))).toEqual(['marcatoBelow']);
  });
});

describe('an accent under the other voice', () => {
  test.each(WIDTHS)('stands between its head and a rest far above it at %i px', (width) => {
    const box = draw(staffOf([2, 4], [{ ...rest('1/4'), restAt: 'G6' }, n('G6', '1/4', 'up')], [n('A4', '1/2', 'down', 'accent')]), width);
    const [mark] = marks(box);
    const [sign] = glyphs(box).filter((g) => g.name.startsWith('rest'));
    expect(mark.name).toBe('accentAbove');
    expect(mark.y).toBeGreaterThan(sign.y);
  });

  test('goes over the stem under a head, whose ledger lines leave it no room', () => {
    expect(names(draw(staffOf([2, 4], [n('E6', '1/2', 'up')], [n('C5', '1/2', 'down', 'accent')])))).toEqual(['accentBelow']);
  });
});

describe('an accent that would end up far away, past a note the other voice holds', () => {
  test.each(WIDTHS)('stands over the stem when the whole staff lies between, at %i px', (width) => {
    const song = staffOf([2, 4], [n('G5', '1/2', 'up')], [n('G3', '1/4', 'down'), n('E4', '1/4', 'down', 'accent')]);
    expect(names(draw(song, width))).toEqual(['accentBelow']);
  });

  test('stays at the head when it is nearer', () => {
    const song = staffOf([2, 4], [n('G5', '1/2', 'up')], [n('G3', '1/4', 'down'), n('G4', '1/4', 'down', 'accent')]);
    expect(names(draw(song))).toEqual(['accentAbove']);
  });

  test('a dot or tenuto stays at the head', () => {
    const song = staffOf([2, 4], [n('G5', '1/2', 'up')], [n('G3', '1/4', 'down'), n('E4', '1/4', 'down', 'tenuto')]);
    expect(names(draw(song))).toEqual(['tenutoAbove']);
  });

  test('stays too when a mark under its beam does', () => {
    const song = staffOf([2, 4], [n('G5', '1/2', 'up')], [n('G3', '1/4', 'down'), n('F4', '1/8', 'down', 'tenuto'), n('E4', '1/8', 'down', 'accent')]);
    expect(names(draw(song))).toEqual(['tenutoAbove', 'accentAbove']);
  });

  test.each(WIDTHS)('goes over the stem under a beam of the other voice at %i px', (width) => {
    const song = staffOf([2, 4],
      [n('A5', '1/8', 'up', null, { dotted: true }), n('C6', '1/16', 'up'), n('B5', '1/4', 'up')],
      [n('F4', '1/8', 'down'), n('G4', '1/4', 'down', 'accent', { dotted: true })]);
    expect(names(draw(song, width))).toEqual(['accentBelow']);
  });

  test('stands over the stem, not in one row with the accent of a note held below the staff', () => {
    const song = staffOf([4, 4],
      [rest('1/4'), n('D5', '1/4', 'up', 'accent'), n('E5', '1/2', 'up', 'accent')],
      [n('C4', '1/1', null, 'accent')]);
    expect(names(draw(song))).toEqual(['accentBelow', 'accentAbove', 'accentAbove']);
  });
});

test.each(WIDTHS)('an accent beyond its slur goes over the stem, not behind the rest of the other voice, at %i px', (width) => {
  const song = staffOf([2, 4],
    [{ ...rest('1/4'), restAt: 'F6' }, n('G6', '1/4', 'up')],
    [n('G4', '1/8', 'down', 'accent', { slurs: { id: 1, type: 'start', side: 'above' } }), n('F4', '1/8', 'down', null, { slurs: { id: 1, type: 'stop' } }), n('E4', '1/4', 'down')]);
  expect(names(draw(song, width))).toEqual(['accentBelow']);
});

test.each(WIDTHS)('a marcato over the note of another voice stands over its stem at %i px', (width) => {
  const box = draw(staffOf([1, 4], [n('C6', '1/4', 'up')], [n('G4', '1/4', 'down', 'marcato')]), width);
  const [mark] = marks(box);
  const tip = Math.min(...[...box.querySelectorAll('.note-stem')].flatMap((l) => [num(l, 'y1'), num(l, 'y2')]));
  expect(mark.name).toBe('marcatoAbove');
  expect(mark.y).toBeLessThan(tip);
});

describe('unchanged', () => {
  test('one voice alone has its marks at the head', () => {
    const song = staffOf([2, 4], [n('C5', '1/4', 'down', 'tenuto'), n('F4', '1/4', 'up', 'tenuto')]);
    expect(names(draw(song))).toEqual(['tenutoAbove', 'tenutoBelow']);
  });

  test('notes without a stem have them on the side of their voice', () => {
    const song = staffOf([4, 4], [n('G5', '1/1', null, 'accent')], [n('C4', '1/1', null, 'accent')]);
    expect(names(draw(song))).toEqual(['accentAbove', 'accentBelow']);
  });
});

test('an imported score follows the same rule', () => {
  const note = (step, octave, type, duration, voice, stem, mark = '') => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type><stem>${stem}</stem>${mark && `<notations><articulations><${mark}/></articulations></notations>`}</note>`;
  const xml = `<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    ${note('D', 5, 'quarter', 1, 1, 'up')}${note('E', 5, 'quarter', 1, 1, 'up', 'accent')}
    <backup><duration>2</duration></backup>${note('E', 4, 'half', 2, 2, 'down', 'tenuto')}
  </measure></part></score-partwise>`;
  expect(names(draw(importMusicXml(xml).song))).toEqual(['tenutoBelow', 'accentBelow']);
});

describe('a tenuto of a note without a stem', () => {
  const chord = (step) => staffOf([4, 4], [['A3', 'C5'].map((pitch) => n(pitch, '1/1', 'up', 'tenuto'))], [{ ...rest('1/4'), restAt: step }, n('B4', '1/4', 'down'), n('B4', '1/2', 'down')]);

  test.each(WIDTHS)('goes to the other side where a rest of the other voice leaves it no room, at %i px', (width) => {
    expect(names(draw(chord('A5'), width))).toEqual(['tenutoBelow']);
  });

  test('keeps the side of its voice before a rest farther off', () => {
    expect(names(draw(chord('E6')))).toEqual(['tenutoAbove']);
  });
});
