/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const q = (pitch, ...slurs) => ({ pitch, length: '1/4', ...(slurs.length ? { slurs } : {}) });
const start = (id = 1) => ({ id, type: 'start' });
const stop = (id = 1) => ({ id, type: 'stop' });
const hiddenRest = () => ({ length: '1/4', hidden: true });

/** Slurs as [staff, first note, staff, last note], notes counted within a staff. */
const slursOf = (song, width = 900) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const staffY = (el) => { const m = /translate\([^ ,)]+[ ,]+([-\d.]+)\)/.exec(el.getAttribute('transform') || ''); return m ? Number(m[1]) : 0; };
  const staves = [...div.querySelectorAll('.staff')];
  const heads = staves.flatMap((s, i) => [...new Set([...s.querySelectorAll('.note-head')].map((h) => Number(h.getAttribute('x'))))].sort((a, b) => a - b).map((x, n) => ({ staff: i, n, x })));
  return [...div.querySelectorAll('.slur')].map((p) => {
    const [xa, ya, , , , , xz, yz] = p.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const own = staves.findIndex((s) => s.contains(p));
    const end = (x, y) => {
      const near = (i) => Math.abs((y - staffY(staves[i])) - 40);
      const staff = own >= 0 ? own : staves.map((_, i) => i).sort((a, b) => near(a) - near(b))[0];
      const note = heads.filter((h) => h.staff === staff).sort((a, b) => Math.abs(a.x + 12 - x) - Math.abs(b.x + 12 - x))[0];
      return [staff, note.n];
    };
    return [...end(xa, ya), ...end(xz, yz)];
  }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
};

const piano = (right, left, extra = {}) => ({
  timeSignature: [4, 4],
  staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
  voices: [
    { id: 'r', staff: 'r', clef: 'treble', keySignature: 'C', notes: right, ...extra.r },
    { id: 'l', staff: 'l', clef: 'bass', keySignature: 'C', notes: left, ...extra.l },
  ],
});
const oneStaff = (upper, lower) => ({
  timeSignature: [4, 4],
  voices: [['a', upper], ['b', lower]].map(([id, notes]) => ({ id, staff: 's', clef: 'treble', keySignature: 'C', notes })),
});

describe('slur pairing', () => {
  test.each([300, 900])('two hands using one number at once each keep their slur (%i px)', (width) => {
    const song = piano(
      [q('C5'), q('D5', start()), q('E5'), q('F5', stop())],
      [q('C3', start()), q('D3'), q('E3', stop()), q('F3')],
    );
    expect(slursOf(song, width)).toEqual([[0, 1, 0, 3], [1, 0, 1, 2]]);
  });

  test('two hands that start together and stop together', () => {
    const notes = (o) => [q(`C${o}`, start()), q(`D${o}`), q(`E${o}`, stop()), q(`F${o}`)];
    expect(slursOf(piano(notes(5), notes(3)))).toEqual([[0, 0, 0, 2], [1, 0, 1, 2]]);
  });

  test('a slur from one hand to the other still crosses the staves', () => {
    const song = piano(
      [hiddenRest(), hiddenRest(), q('C5'), q('E5', stop())],
      [q('C3', start()), q('E3'), hiddenRest(), hiddenRest()],
    );
    expect(slursOf(song)).toEqual([[1, 0, 0, 1]]);
  });

  test('a start and a stop left over in two voices of a staff pair up', () => {
    const song = oneStaff(
      [q('C5'), q('D5'), q('E5', stop()), q('F5')],
      [q('C4', start()), q('D4'), q('E4'), q('F4')],
    );
    expect(slursOf(song)).toEqual([[0, 0, 0, 2]]);
  });

  test('two slurs that change voice, one after the other, stay two short slurs', () => {
    const song = oneStaff(
      [q('C5', start()), q('D5'), q('E5'), q('F5', stop())],
      [q('C4'), q('D4', stop()), q('E4', start()), q('F4')],
    );
    expect(slursOf(song)).toEqual([[0, 0, 0, 1], [0, 2, 0, 3]]);
  });

  describe('a slur that changes voice', () => {
    // Bars of quarters; `marks` maps a beat (counted over all bars) to its slur marks.
    const line = (pitch, bars, marks) => Array.from({ length: bars * 4 }, (_, i) => q(pitch, ...(marks[i] || [])));

    test('sets a whole chain of odd pairs right', () => {
      // Voice by voice the first pairs would be 0-13 and 12-25, with 1 and 24 left over.
      const song = oneStaff(
        line('C5', 8, { 0: [start()], 13: [stop()], 24: [start()] }),
        line('C4', 8, { 1: [stop()], 12: [start()], 25: [stop()] }),
      );
      expect(slursOf(song, 3000)).toEqual([[0, 0, 0, 1], [0, 12, 0, 13], [0, 24, 0, 25]]);
    });

    test('takes the nearest start, not one bars before it', () => {
      const song = oneStaff(
        line('C5', 4, { 14: [start()] }),
        line('C4', 4, { 0: [start()], 15: [stop()] }),
      );
      expect(slursOf(song, 3000)).toEqual([[0, 14, 0, 15]]);
    });

    test('does not disturb long slurs that overlap in two voices or hands', () => {
      const upper = line('C5', 4, { 0: [start()], 8: [stop()] });
      const lower = line('C4', 4, { 7: [start()], 15: [stop()] });
      expect(slursOf(oneStaff(upper, lower), 3000)).toEqual([[0, 0, 0, 8], [0, 7, 0, 15]]);
      expect(slursOf(piano(upper, lower), 3000)).toEqual([[0, 0, 0, 8], [1, 7, 1, 15]]);
    });

    test('an end left over does not break up a short slur of one voice', () => {
      const song = oneStaff(
        line('C5', 1, { 0: [start()], 3: [stop()] }),
        line('C4', 1, { 2: [stop()] }),
      );
      expect(slursOf(song)).toEqual([[0, 0, 0, 3]]);
    });
  });

  test('a slur from one grace note to the next of the same note', () => {
    const grace = (pitch, ...slurs) => ({ pitch, length: '1/16', slurs });
    const main = { ...q('F5'), grace: [grace('C5', start()), grace('D5'), grace('E5', stop())] };
    const song = { timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes: [q('C5'), main, q('C5'), q('C5')] }] };
    expect(slursOf(song)).toHaveLength(1);
  });

  test('instruments that only share a brace never share a slur', () => {
    const song = piano(
      [q('C5'), q('D5'), q('E5', stop()), q('F5')],
      [q('C3', start()), q('D3'), q('E3'), q('F3')],
      { r: { part: 'P1' }, l: { part: 'P2' } },
    );
    expect(slursOf(song)).toEqual([]);
  });

  test('one slur listed twice between the same two notes is drawn once', () => {
    const song = (last) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes: [q('C5', start(1), start(2)), q('D5'), q('E5', stop(1)), last] }] });
    const twice = song(q('F5'));
    twice.voices[0].notes[2].slurs.push(stop(2));
    expect(slursOf(twice)).toEqual([[0, 0, 0, 2]]);
    expect(slursOf(song(q('F5', stop(2))))).toEqual([[0, 0, 0, 2], [0, 0, 0, 3]]);
  });

  test('a grace note that closes a bar keeps its slur into the next line', () => {
    const last = { ...hiddenRest(), graceAfter: [{ pitch: 'D5', length: '1/8', slurs: start() }] };
    const song = { timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes: [q('C5'), q('C5'), q('C5'), last, q('C5', stop()), q('C5'), q('C5'), q('C5')] }] };
    const l = new ScoreRenderer({ lineBreaks: [0, 1] }).setSong(song).layout(900);
    expect(l.body.split('class="system"')[2]).toContain('class="slur"');
  });

  describe('from MusicXML', () => {
    const note = (step, octave, voice, staff, slur) => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>${voice}</voice><type>quarter</type>${staff ? `<staff>${staff}</staff>` : ''}${slur ? `<notations><slur type="${slur}" number="1"/></notations>` : ''}</note>`;
    const bar = (octave, voice, staff, slurs) => ['C', 'D', 'E', 'F'].map((s, i) => note(s, octave, voice, staff, slurs[i])).join('');
    const attributes = (staves) => `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${staves ? `<staves>${staves}</staves>` : ''}</attributes>`;
    const score = (list, parts) => importMusicXml(`<score-partwise><part-list>${list}</part-list>${parts}</score-partwise>`).song;

    test('hands of one part pair within their voice, then across the part', () => {
      const song = (right, left) => score(
        '<score-part id="P1"><part-name>Piano</part-name></score-part>',
        `<part id="P1"><measure number="1">${attributes(2)}${bar(5, 1, 1, right)}<backup><duration>4</duration></backup>${bar(3, 5, 2, left)}</measure></part>`,
      );
      expect(slursOf(song([, 'start', , 'stop'], ['start', , 'stop']))).toEqual([[0, 1, 0, 3], [1, 0, 1, 2]]); // eslint-disable-line no-sparse-arrays
      expect(slursOf(song([, , 'stop'], ['start']))).toEqual([[1, 0, 0, 2]]); // eslint-disable-line no-sparse-arrays
    });

    test('parts in a brace group keep their slurs apart', () => {
      const song = (a, b) => score(
        '<part-group type="start" number="1"><group-symbol>brace</group-symbol></part-group><score-part id="P1"><part-name>A</part-name></score-part><score-part id="P2"><part-name>B</part-name></score-part><part-group type="stop" number="1"/>',
        `<part id="P1"><measure number="1">${attributes()}${bar(5, 1, 0, a)}</measure></part><part id="P2"><measure number="1">${attributes()}${bar(5, 1, 0, b)}</measure></part>`,
      );
      expect(slursOf(song(['start', , 'stop'], [, 'start', , 'stop']))).toEqual([[0, 0, 0, 2], [1, 1, 1, 3]]); // eslint-disable-line no-sparse-arrays
      expect(slursOf(song([, , 'stop'], ['start']))).toEqual([]); // eslint-disable-line no-sparse-arrays
    });
  });
});
