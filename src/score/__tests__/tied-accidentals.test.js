/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const n = (pitch, length = '1/4', more = {}) => ({ pitch, length, ...more });
const from = { tie: 'start' };
const to = { tie: 'stop' };
const line = (notes, { key = 'C', ...more } = {}) => ({
  timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', keySignature: key, notes }], ...more,
});

/** Accidentals and heads from left to right: each sign by name, each head as `o`. */
const read = (song, width = 1400) => {
  const box = document.createElement('div');
  box.innerHTML = new ScoreRenderer().toSvg(song, width);
  return [...box.querySelectorAll('.accidental, .note-head')]
    .map((use) => ({ x: Number(use.getAttribute('x')), name: use.classList.contains('accidental') ? use.getAttribute('href').replace('#rs-', '') : 'o' }))
    .sort((a, b) => a.x - b.x).map((i) => i.name).join(' ');
};

describe('after a note tied over the barline', () => {
  test('a different note on its line shows its accidental, against the key', () => {
    expect(read(line([n('C4', '1/1', from), n('C4', '1/2', to), n('C#4', '1/2')]))).toBe('o o sharp o');
    expect(read(line([n('C4', '1/1', from), n('C4', '1/2', to), n('C#4', '1/2')], { key: 'D' }))).toBe('natural o o sharp o');
  });

  test('a note that returns to the key says so', () => {
    expect(read(line([n('D#4', '1/1', from), n('D#4', '1/2', to), n('D4', '1/4'), n('D4', '1/4')]))).toBe('sharp o o natural o o');
  });

  test('the same note struck again shows its accidental once', () => {
    expect(read(line([n('D#4', '1/1', from), n('D#4', '1/2', to), n('D#4', '1/4'), n('D#4', '1/4')]))).toBe('sharp o o sharp o o');
  });

  test('other octaves and steps are not touched', () => {
    expect(read(line([n('D#4', '1/1', from), n('D#4', '1/2', to), n('D5', '1/4'), n('E4', '1/4')]))).toBe('sharp o o o o');
  });

  test('the next bar goes by the key again', () => {
    expect(read(line([n('D#4', '1/1', from), n('D#4', '1/1', to), n('D4', '1/1')]))).toBe('sharp o o o');
  });

  test('the note tied on is silent, also where another voice has changed the line', () => {
    const song = {
      timeSignature: [4, 4],
      voices: [
        { id: 'a', staff: 's', clef: 'treble', notes: [n('F#4', '1/2', { ...from, stem: 'up' }), n('F#4', '1/2', { ...to, stem: 'up' })] },
        { id: 'b', staff: 's', clef: 'treble', notes: [n('C4', '1/4', { stem: 'down' }), n('F4', '1/4', { stem: 'down' }), n('C4', '1/2', { stem: 'down' })] },
      ],
    };
    expect(read(song).match(/sharp|natural/g)).toEqual(['sharp', 'natural']);
  });

  test('an accidental that the song asks for is printed all the same, and holds', () => {
    expect(read(line([n('D#4', '1/1', from), n('D#4', '1/2', { ...to, accidental: 'show' }), n('D#4', '1/2')]))).toBe('sharp o sharp o o');
  });
});

describe('two forms of one step in a chord', () => {
  const pair = (length, more) => [n('Db4', length, more), n('D#4', length, more)];
  const signs = (song) => read(song).split(' ').filter((i) => i !== 'o').sort();

  test('each shows its own sign, the tied chord none', () => {
    expect(signs(line([pair('1/2', from), pair('1/2', { tie: 'continue' }), pair('1/1', to)]))).toEqual(['flat', 'sharp']);
  });

  test('also a form that is in the key or in force already', () => {
    expect(signs(line([[n('D4', '1/1'), n('D#4', '1/1')]]))).toEqual(['natural', 'sharp']);
    expect(signs(line([n('Db4', '1/2'), pair('1/2')]))).toEqual(['flat', 'flat', 'sharp']);
  });

  test('the next note on that line shows its sign again, once', () => {
    expect(read(line([pair('1/2'), n('D#4', '1/4'), n('D#4', '1/4')]))).toMatch(/sharp o o$/);
    expect(read(line([pair('1/1', from), pair('1/2', to), n('Db4', '1/2')]))).toMatch(/o o flat o$/);
  });

  test('a unison of two voices still shows one sign', () => {
    const voice = (id, stem) => ({ id, staff: 's', clef: 'treble', notes: [n('F#4', '1/2', { stem }), n('F#4', '1/2', { stem })] });
    expect(signs({ timeSignature: [4, 4], voices: [voice('a', 'up'), voice('b', 'down')] })).toEqual(['sharp']);
  });
});

test('from MusicXML: a tie into the bar, then the note of the key', () => {
  const note = (alter, tie, accidental = '') => `<note><pitch><step>E</step><alter>${alter}</alter><octave>4</octave></pitch><duration>2</duration>${tie ? `<tie type="${tie}"/>` : ''}<voice>1</voice><type>half</type>${accidental}</note>`;
  const attributes = '<attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
  const { song } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1">${attributes}${note(-1, 'start')}</measure><measure number="2"><attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${note(-1, 'stop')}${note(0)}</measure></part></score-partwise>`);
  expect(read(song)).toBe('flat o o natural o');
});

describe('a note left to ring into the same note', () => {
  const ring = { letRing: true };
  test('is read as tied to it, so that one shows no sign', () => {
    expect(read(line([n('D#4', '1/1', ring), n('D#4', '1/1')]))).toBe('sharp o o');
  });

  test('a rest between them, or a new key, brings the sign back', () => {
    expect(read(line([n('D#4', '1/1', ring), { rest: true, length: '1/2' }, n('D#4', '1/2')]))).toBe('sharp o sharp o');
    expect(read(line([n('Ab4', '1/1', ring), { keySignature: 'D' }, n('Ab4', '1/1')]))).toMatch(/flat o( \w+)* flat o$/);
  });
});
