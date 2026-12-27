/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const UP = { staffShift: -1 };
const n = (pitch, length = '1/4', more = {}) => ({ pitch, length, ...more });
const rest = (length) => ({ length, hidden: true });
/** One bar for two hands on a grand staff. */
const piano = (right, left, { time = [4, 4], keys = ['C', 'C'] } = {}) => ({
  timeSignature: time,
  staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
  voices: [
    { id: 'r', staff: 'rh', clef: 'treble', keySignature: keys[0], notes: right },
    { id: 'l', staff: 'lh', clef: 'bass', keySignature: keys[1], notes: left },
  ],
});
const draw = (song, width = 700) => {
  const box = document.createElement('div');
  box.innerHTML = new ScoreRenderer().toSvg(song, width);
  return [...box.querySelectorAll('.staff')];
};

// Ink of each glyph used here, in px at 20 px to a space: right edge, up and down from its middle.
const INK = {
  noteheadBlack: [23.6, 10, 10], sharp: [19.9, 28, 28], natural: [13.4, 27, 27], flat: [18.1, 35, 14],
};
const inks = (staff, selector) => [...staff.querySelectorAll(selector)].map((use) => {
  const name = use.getAttribute('href').replace('#rs-', '');
  const x = Number(use.getAttribute('x'));
  const y = Number(use.getAttribute('y'));
  const [w, up, down] = INK[name];
  return { name, x0: x, x1: x + w, y0: y - up, y1: y + down, y };
}).sort((a, b) => a.x0 - b.x0);
const signs = (staff) => inks(staff, '.accidental').map((a) => a.name);
const touching = (staff) => {
  const all = inks(staff, '.accidental, .note-head');
  return all.flatMap((a, i) => all.slice(i + 1).filter((b) => a.x1 > b.x0 + 1 && b.x1 > a.x0 + 1 && a.y1 > b.y0 + 2 && b.y1 > a.y0 + 2));
};

describe('which notes show an accidental', () => {
  test('a note on the other staff shows its accidental there, once in the bar', () => {
    const [upper, lower] = draw(piano([rest('1/1')], [n('D3'), n('F#4', '1/4', UP), n('F#4', '1/4', UP), n('D3')]));
    expect(signs(upper)).toEqual(['sharp']);
    expect(signs(lower)).toEqual([]);
    const [sharp] = inks(upper, '.accidental');
    const [head] = inks(upper, '.note-head');
    expect(sharp.y).toBe(head.y);
    expect(head.x0 - sharp.x1).toBeGreaterThan(2);
    expect(head.x0 - sharp.x1).toBeLessThan(8);
  });

  test('the key of the staff it is printed on decides', () => {
    const left = [n('F#4', '1/2', UP), n('F4', '1/2', UP)];
    expect(signs(draw(piano([rest('1/1')], left, { keys: ['G', 'C'] }))[0])).toEqual(['natural']);
    expect(signs(draw(piano([rest('1/1')], left, { keys: ['C', 'G'] }))[0])).toEqual(['sharp', 'natural']);
  });

  test('it changes what the staff\'s own notes need afterwards, and the other way round', () => {
    const own = draw(piano([rest('1/2'), n('F4', '1/2')], [n('F#4', '1/2', UP), rest('1/2')]));
    expect(signs(own[0])).toEqual(['sharp', 'natural']);
    const visitor = draw(piano([n('F#4', '1/2'), rest('1/2')], [rest('1/2'), n('F4', '1/2', UP)]));
    expect(signs(visitor[0])).toEqual(['sharp', 'natural']);
  });

  test('an accidental shown on one staff does not serve the other', () => {
    const [upper, lower] = draw(piano([rest('1/1')], [n('C#4', '1/2'), n('C#4', '1/2', UP)]));
    expect(signs(lower)).toEqual(['sharp']);
    expect(signs(upper)).toEqual(['sharp']);
  });

  test('a hand that joins on the staff shows the accidental once more', () => {
    const [upper] = draw(piano([n('F#4'), n('F#4'), rest('1/2')], [rest('1/2'), n('F#4', '1/4', UP), n('F#4', '1/4', UP)]));
    expect(inks(upper, '.note-head')).toHaveLength(4);
    expect(signs(upper)).toEqual(['sharp', 'sharp']);
  });

  test('so does each voice of one staff, but a unison shows one sign', () => {
    const two = (upper, lower) => draw({ timeSignature: [4, 4], voices: [upper, lower].map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })) })[0];
    const later = [rest('1/2'), n('F#4', '1/4', { stem: 'down' }), n('F#4', '1/4', { stem: 'down' })];
    expect(signs(two([n('F#4', '1/2', { stem: 'up' }), n('A4', '1/2', { stem: 'up' })], later))).toEqual(['sharp', 'sharp']);
    const both = (stem) => [n('F#4', '1/2', { stem }), n('F#4', '1/2', { stem })];
    expect(signs(two(both('up'), both('down')))).toEqual(['sharp']);
  });

  test('a note held by a tie from the bar before shows none', () => {
    const song = piano([rest('1/2'), rest('1/2')], [n('F#4', '1/2', { ...UP, tie: 'start' }), n('F#4', '1/2', { ...UP, tie: 'stop' })], { time: [2, 4] });
    expect(signs(draw(song)[0])).toEqual(['sharp']);
  });

  test('from MusicXML, where Finale names no accidental at all', () => {
    const note = (step, alter, octave, staff) => `<note><pitch><step>${step}</step><alter>${alter}</alter><octave>${octave}</octave></pitch><duration>1</duration><voice>9</voice><type>quarter</type><staff>${staff}</staff></note>`;
    const { song } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes><note><rest measure="yes"/><duration>4</duration><voice>1</voice><staff>1</staff></note><backup><duration>4</duration></backup>${note('D', 0, 2, 2)}${note('F', 1, 4, 1)}${note('B', 0, 2, 2)}${note('C', 1, 3, 2)}</measure></part></score-partwise>`);
    const [upper, lower] = draw(song);
    expect(signs(upper)).toEqual(['sharp']);
    expect(signs(lower)).toEqual(['sharp']);
  });
});

describe('room for them', () => {
  const chord = (pitches, length) => pitches.map((p) => n(p, length, UP));
  const widths = [200, 375, 1000];

  test('between the notes that the staff has already', () => {
    const right = [n('G4', '1/32'), rest('1/32'), n('G4', '1/32'), rest('1/32'), n('G4', '1/32'), rest('1/32'), rest('1/16')];
    const left = [rest('1/32'), chord(['F#4', 'A#4'], '1/32'), rest('1/32'), chord(['Fb4', 'Ab4'], '1/32'), rest('1/32'), chord(['F#4', 'A#4'], '1/32'), rest('1/16')];
    for (const w of widths) {
      const [upper] = draw(piano(right, left, { time: [1, 4] }), w);
      expect(signs(upper)).toHaveLength(6);
      expect(touching(upper)).toEqual([]);
    }
  });

  test('beside the staff\'s own accidentals on the same beat', () => {
    const right = [n('D5', '1/8'), [n('G#4', '1/8'), n('D#5', '1/8')]];
    const left = [n('D3', '1/8'), chord(['C#4', 'E#4'], '1/8')];
    for (const w of widths) {
      const [upper] = draw(piano(right, left, { time: [1, 4] }), w);
      expect(signs(upper)).toHaveLength(4);
      expect(touching(upper)).toEqual([]);
    }
  });

  test('a chord spread over both staves keeps each accidental next to its note', () => {
    const [upper, lower] = draw(piano([rest('1/4')], [[n('F#3', '1/4'), n('F#4', '1/4', UP)]], { time: [1, 4] }));
    for (const staff of [upper, lower]) {
      const [sharp] = inks(staff, '.accidental');
      const [head] = inks(staff, '.note-head');
      expect(head.x0 - sharp.x1).toBeLessThan(8);
    }
  });

  test('what stands above the staff keeps clear of them', () => {
    const height = (pitch) => {
      const { height: px, k } = new ScoreRenderer().setSong(piano([rest('1/4')], [n(pitch, '1/4', UP)], { time: [1, 4] })).layout(400);
      return px / k;
    };
    expect(height('Cb7') - height('C7')).toBeGreaterThan(20);
  });
});
