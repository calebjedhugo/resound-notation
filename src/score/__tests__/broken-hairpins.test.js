import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const FULL = 22; // a hairpin's full opening, where a staff space is 20
const quarters = (bars) => Array.from({ length: bars * 4 }, () => ({ pitch: 'B4', length: '1/4' }));
const song = (notes) => ({ timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', keySignature: 'C', notes }] });
/** Every hairpin piece in reading order: its opening at the left (a) and right end (z), and its length. */
const pieces = (svg) => [...svg.matchAll(/class="hairpin" d="M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)M[-\d.]+ ([-\d.]+)L[-\d.]+ ([-\d.]+)/g)]
  .map((m) => m.slice(1).map(Number)).map(([x0, y0, x1, y1, y2, y3]) => ({ a: (y2 - y0) / FULL, z: (y3 - y1) / FULL, length: x1 - x0 }));
/** A hairpin from one beat to another in four-bar music that breaks before the given bars. */
const draw = (type, from, to, lineBreaks = [2], extra = {}) => {
  const notes = quarters(4);
  notes.splice(to, 0, { hairpin: 'stop', stop: true, id: 'a', ...extra });
  notes.splice(from, 0, { hairpin: type, start: true, id: 'a', ...extra });
  return pieces(new ScoreRenderer({ lineBreaks }).toSvg(song(notes), 900));
};
const expectOpen = (piece, a, z) => { expect(piece.a).toBeCloseTo(a, 1); expect(piece.z).toBeCloseTo(z, 1); };

describe('a hairpin broken over two lines', () => {
  // The break comes an eighth, half and seven eighths of the way through.
  test.each([[7, 15], [4, 12], [1, 9]])('crescendo from beat %i to %i: both pieces open', (from, to) => {
    const [out, on] = draw('crescendo', from, to);
    expectOpen(out, 0, 1);
    expectOpen(on, 1 / 3, 1);
  });

  test.each([[7, 15], [4, 12], [1, 9]])('diminuendo from beat %i to %i: both pieces close', (from, to) => {
    const [out, on] = draw('diminuendo', from, to);
    expectOpen(out, 1, 1 / 3);
    expectOpen(on, 2 / 3, 0);
  });

  test('above the staff as below it', () => {
    const [out, on] = draw('diminuendo', 1, 9, [2], { placement: 'above' });
    expectOpen(out, 1, 1 / 3);
    expectOpen(on, 2 / 3, 0);
  });

  test('a piece that fills a whole line shows its direction too', () => {
    const up = draw('crescendo', 3, 13, [1, 2, 3]);
    expect(up).toHaveLength(4);
    expectOpen(up[1], 1 / 3, 1);
    expectOpen(up[2], 1 / 3, 1);
    const down = draw('diminuendo', 3, 13, [1, 2, 3]);
    expectOpen(down[1], 2 / 3, 1 / 3);
    expectOpen(down[2], 2 / 3, 1 / 3);
  });

  test('at any width, wherever the lines break by themselves', () => {
    const notes = quarters(12);
    notes.splice(46, 0, { hairpin: 'stop', stop: true, id: 'a' });
    notes.splice(1, 0, { hairpin: 'diminuendo', start: true, id: 'a' });
    for (const width of [320, 375, 600, 1000]) {
      const all = pieces(new ScoreRenderer().toSvg(song(notes), width));
      expect(all.length).toBeGreaterThan(1);
      for (const { a, z } of all) expect(a - z).toBeGreaterThan(0.3);
    }
  });

  test('from a MusicXML file', () => {
    const wedge = (type) => `<direction><direction-type><wedge type="${type}"/></direction-type></direction>`;
    const note = '<note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>';
    const xml = `<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1">
      <measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${note.repeat(3)}${wedge('crescendo')}${note}</measure>
      <measure number="2">${note.repeat(4)}${wedge('stop')}</measure></part></score-partwise>`;
    const [out, on] = pieces(new ScoreRenderer({ lineBreaks: [1] }).toSvg(importMusicXml(xml).song, 900));
    expectOpen(out, 0, 1);
    expectOpen(on, 1 / 3, 1);
  });
});

test('a hairpin on one line runs from a point to its full opening', () => {
  expectOpen(draw('crescendo', 1, 7)[0], 0, 1);
  expectOpen(draw('diminuendo', 1, 8)[0], 1, 0);
});
