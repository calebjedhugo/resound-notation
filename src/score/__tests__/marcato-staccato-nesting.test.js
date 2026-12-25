/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const WIDTHS = [375, 1000];
const BOTTOM = 80; // the lowest line of the staff
const TALL = { staccato: 8.4, marcato: 20.3 };

const both = ['marcato', 'staccato'];
const e8 = (pitch, beam, more = {}) => ({ pitch, length: '1/8', beam, stem: 'up', ...more });
const songOf = (...notes) => ({ timeSignature: [2, 4], voices: [{ id: 'v', staff: 's', clef: 'treble', keySignature: 'C', notes }] });
const beamed = (pitch, more) => songOf(e8(pitch, 'start', { articulation: both, ...more }), e8('G4', 'end'), { pitch: 'G4', length: '1/4' });

const num = (el, key) => Number(el.getAttribute(key));
function draw(song, width = 700) {
  const box = document.createElement('div');
  box.innerHTML = `<svg>${new ScoreRenderer().setSong(song).layout(width).body}</svg>`;
  const marks = Object.fromEntries([...box.querySelectorAll('.articulation')].map((u) => {
    const [, name, side] = /^#rs-(\w+)(Above|Below)$/.exec(u.getAttribute('href'));
    const y = num(u, 'y');
    return [name, { side, y0: side === 'Above' ? y - TALL[name] : y, y1: side === 'Above' ? y : y + TALL[name] }];
  }));
  return { marks, head: num(box.querySelector('.note-head'), 'y') };
}

describe('marcato and dot as two signs', () => {
  test.each(WIDTHS)('both go to the notehead\'s side of a beam: the dot in a space at the head, the marcato outside the staff, at %i px', (width) => {
    const { marks: { staccato, marcato }, head } = draw(beamed('B4', { dotApart: true }), width);
    expect([staccato.side, marcato.side]).toEqual(['Below', 'Below']);
    expect((staccato.y0 + staccato.y1) / 2 - head).toBeCloseTo(30, 0);
    expect(marcato.y0 - BOTTOM).toBeCloseTo(8, 0);
  });

  test('outside the staff the marcato follows the dot closely', () => {
    const { marks: { staccato, marcato }, head } = draw(beamed('C4', { dotApart: true }));
    expect(staccato.y0 - head - 10).toBeCloseTo(12, 0);
    expect(marcato.y0 - staccato.y1).toBeCloseTo(3, 0);
  });

  test('over a note with its stem down too', () => {
    const { marks: { staccato, marcato } } = draw(songOf({ pitch: 'C5', length: '1/2', stem: 'down', articulation: both, dotApart: true }));
    expect([staccato.side, marcato.side]).toEqual(['Above', 'Above']);
    expect(staccato.y0).toBeGreaterThan(0);
    expect(marcato.y1).toBeCloseTo(-8, 0);
  });
});

test('one sign for both stays whole, over the beam', () => {
  const { marks: { staccato, marcato } } = draw(beamed('B4'));
  expect([staccato.side, marcato.side]).toEqual(['Above', 'Above']);
  expect(staccato.y0).toBeLessThan(marcato.y1);
});

describe('in a file from Finale', () => {
  const read = (articulations) => importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>1</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><stem>up</stem><notations><articulations>${articulations}</articulations></notations></note></measure></part></score-partwise>`).song;

  test('a dot without the placement of the marcato is a sign of its own', () => {
    const { marks } = draw(read('<staccato/><strong-accent placement="above" type="up"/>'));
    expect([marks.staccato.side, marks.marcato.side]).toEqual(['Below', 'Below']);
  });

  test.each([
    '<staccato placement="above"/><strong-accent placement="above" type="up"/>',
    '<staccato/><strong-accent type="up"/>',
  ])('else the two are one: %s', (articulations) => {
    const { marks } = draw(read(articulations));
    expect([marks.staccato.side, marks.marcato.side]).toEqual(['Above', 'Above']);
  });
});
