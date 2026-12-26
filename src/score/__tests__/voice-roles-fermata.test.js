/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const draw = (song, width = 700) => {
  const box = document.createElement('div');
  box.innerHTML = new ScoreRenderer().toSvg(song, width);
  return box;
};
const staffOf = (timeSignature, ...voices) => ({
  timeSignature,
  voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })),
});
const n = (pitch, length, stem, more = {}) => ({ pitch, length, ...(stem ? { stem } : {}), ...more });

const num = (el, key) => Number(el.getAttribute(key));
const heads = (box) => [...box.querySelectorAll('.note-head')].map((u) => ({ x: num(u, 'x'), y: num(u, 'y') })).sort((a, b) => a.x - b.x || a.y - b.y);
const ties = (box) => [...box.querySelectorAll('path.tie')].map((p) => {
  const [x, y, , bend] = p.getAttribute('d').match(/-?[\d.]+/g).map(Number);
  const side = bend < y ? 'above' : 'below';
  return { x, side, head: y + (side === 'above' ? 13 : -13) }; // a tie starts 13 px off its head's middle
}).sort((a, b) => a.head - b.head);
/** Sides of the ties, from the highest head down. */
const sides = (box) => ties(box).map((t) => t.side);
const marks = (box, name) => [...box.querySelectorAll('use')].map((u) => u.getAttribute('href').replace('#rs-', '')).filter((h) => h.startsWith(name));

describe('the stated stem tells which voice a note is', () => {
  // The first voice in the file has its stems down, a second below the other.
  const second = (stems = ['down', 'up']) => staffOf([3, 4],
    [n('F4', '1/2', stems[0], { dotted: true, tie: 'start' })],
    [n('G4', '1/2', stems[1], { tie: 'start' }), n('G4', '1/4', stems[1], { tie: 'stop' })]);

  test('in a second the stem-up head stands left, the stem-down head right', () => {
    const [left, right] = heads(draw(second()));
    expect(left.y).toBeLessThan(right.y); // G left, F right
    expect(right.x - left.x).toBeGreaterThan(15);
  });

  test('the dot stays with the head that has it, below its line', () => {
    const box = draw(second());
    const dot = box.querySelector('.augmentation-dot');
    const f = heads(box)[1];
    expect(num(dot, 'x')).toBeGreaterThan(f.x);
    expect(num(dot, 'y')).toBeGreaterThanOrEqual(f.y);
  });

  test.each([375, 700, 1000])('ties curve away from the other voice at %i px', (width) => {
    const song = staffOf([4, 4],
      [n('F4', '1/2', 'down', { tie: 'start' }), n('F4', '1/2', 'down', { tie: 'stop' })],
      [n('G4', '1/2', 'up', { tie: 'start' }), n('G4', '1/2', 'up', { tie: 'stop' })]);
    expect(sides(draw(song, width))).toEqual(['above', 'below']);
  });

  test('marks go to the side of the stem', () => {
    const song = staffOf([1, 4], [n('E4', '1/4', 'down', { articulation: 'accent' })], [n('C5', '1/4', 'up', { articulation: 'tenuto' })]);
    const box = draw(song);
    expect(marks(box, 'accent')).toEqual(['accentBelow']);
    expect(marks(box, 'tenuto')).toEqual(['tenutoAbove']);
  });

  test('where the voices cross, the ties still curve away from each other', () => {
    const pair = (pitch, stem) => [n(pitch, '1/2', stem, { tie: 'start' }), n(pitch, '1/2', stem, { tie: 'stop' })];
    expect(sides(draw(staffOf([4, 4], pair('G4', 'up'), pair('A4', 'down'))))).toEqual(['above', 'below']);
  });
});

describe('notes without a stem of their own', () => {
  const whole = (pitch, articulation) => n(pitch, '1/1', null, { articulation });

  test('go by pitch in a song that states its stems', () => {
    const song = staffOf([4, 4],
      [whole('D4', 'accent'), n('D4', '1/1', null)],
      [whole('C5', 'tenuto'), n('C5', '1/2', 'up'), n('C5', '1/2', 'up')]);
    const box = draw(song);
    expect(marks(box, 'accent')).toEqual(['accentBelow']);
    expect(marks(box, 'tenuto')).toEqual(['tenutoAbove']);
  });

  test('keep the order of the voices in a song that states none', () => {
    const box = draw(staffOf([4, 4], [whole('D4', 'accent')], [whole('C5', 'tenuto')]));
    expect(marks(box, 'accent')).toEqual(['accentAbove']);
    expect(marks(box, 'tenuto')).toEqual(['tenutoBelow']);
  });
});

describe('stems that split no voices', () => {
  test('a stem-down note over a low whole note keeps its marks above', () => {
    const song = staffOf([4, 4], [n('D4', '1/1', null)], [n('A4', '1/2', 'down', { articulation: 'tenuto' }), n('A4', '1/2', 'down')]);
    expect(marks(draw(song), 'tenuto')).toEqual(['tenutoAbove']);
  });

  test('a tie into the divided part goes to the side of the voice it reaches', () => {
    const song = staffOf([4, 4],
      [n('A4', '1/2', 'down', { tie: 'start' }), n('A4', '1/2', 'up', { tie: 'stop' })],
      [{ rest: true, length: '1/2', hidden: true }, n('F4', '1/2', 'down')]);
    expect(sides(draw(song))).toEqual(['above']);
  });
});

describe('fermatas', () => {
  const xml = (notes) => importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${notes}</measure></part></score-partwise>`).song;
  const half = (step, voice, stem, type) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>2</duration><voice>${voice}</voice><type>half</type><stem>${stem}</stem>${type ? `<notations><fermata type="${type}"/></notations>` : ''}</note>`;
  const back = '<backup><duration>2</duration></backup>';
  const yOf = (box) => num([...box.querySelectorAll('use')].find((u) => u.getAttribute('href').includes('fermata')), 'y');

  test('an upright one goes above, also from the lower voice', () => {
    const box = draw(xml(half('A', 1, 'up') + back + half('E', 2, 'down', 'upright')));
    expect(marks(box, 'fermata')).toEqual(['fermataAbove']);
    expect(yOf(box)).toBeLessThan(heads(box)[0].y);
  });

  test('two voices with one each share it', () => {
    const song = xml(half('A', 1, 'up', 'upright') + back + half('E', 2, 'down', 'upright'));
    const renderer = new ScoreRenderer().setSong(song);
    for (const width of [375, 1000]) {
      expect((renderer.layout(width).body.match(/#rs-fermata/g) || [])).toHaveLength(1);
    }
  });

  test('an inverted one goes below the lower voice, and above a single voice', () => {
    expect(marks(draw(xml(half('A', 1, 'up') + back + half('E', 2, 'down', 'inverted'))), 'fermata')).toEqual(['fermataBelow']);
    expect(marks(draw(xml(half('E', 1, 'up', 'inverted'))), 'fermata')).toEqual(['fermataAbove']);
  });
});
