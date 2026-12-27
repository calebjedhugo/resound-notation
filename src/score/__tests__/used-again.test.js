/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const PITCHES = ['C5', 'E5', 'G4', 'B4'];
const bar = (i, more = {}) => PITCHES.map((pitch, k) => ({ pitch, length: '1/4', ...(k === 3 && { tie: 'start' }), ...(k === 0 && i && { tie: 'stop' }), ...more }));
/** Eight bars of two players and a piano, with ties, slurs, hairpins, dashes, trills and pedal signs that cross the bars. */
const score = ({ key = 'D', name = 'Violin', clef = 'treble', piano = 'brace' } = {}) => {
  const line = (extra) => Array.from({ length: 8 }, (_, i) => extra(i, bar(i))).flat();
  const marked = line((i, notes) => {
    if (i % 3 === 0) {
      notes[1] = { ...notes[1], slurs: [{ id: 1, type: 'start' }] };
      return [{ hairpin: 'crescendo', start: true, id: 'h' }, { text: 'accel.' }, { line: 'start', id: 'l', dash: 'dashed' }, ...notes];
    }
    if (i % 3 === 1) {
      notes[2] = { ...notes[2], slurs: [{ id: 1, type: 'stop' }], ornament: 'trill' };
      return [...notes, { hairpin: 'crescendo', stop: true, id: 'h' }, { line: 'stop', id: 'l' }, { dynamic: 'f' }];
    }
    return notes;
  });
  const pedalled = line((i, notes) => [{ pedal: i % 2 ? 'stop' : 'start' }, ...notes]);
  return {
    title: 'Again', timeSignature: [4, 4], keySignature: key,
    voices: [
      { id: 'a', staff: 'a', clef, name, abbreviation: 'Vl.', notes: marked },
      { id: 'b', staff: 'b', clef: 'alto', name: 'Viola', abbreviation: 'Vla.', notes: Array.from({ length: 8 }, () => ({ rest: true, length: '1/1' })) },
      { id: 'c', staff: 'c', clef: 'treble', name: 'Piano', notes: marked },
      { id: 'd', staff: 'd', clef: 'bass', notes: pedalled },
    ],
    staffGroups: [{ type: 'bracket', voiceIds: ['a', 'b'] }, { type: piano, voiceIds: ['c', 'd'] }],
  };
};
const fresh = (song, width, options) => new ScoreRenderer(options).toSvg(song, width);

describe('a renderer that has drawn before draws like a new one', () => {
  const WIDTHS = [1000, 320, 600, 1000];

  test('at other widths', () => {
    const renderer = new ScoreRenderer().setSong(score());
    for (const width of WIDTHS) expect(renderer.toSvg(null, width)).toBe(fresh(score(), width));
  });

  test('another song', () => {
    const renderer = new ScoreRenderer();
    const songs = [{}, { key: 'Ab' }, { name: 'A much longer name' }, { clef: 'bass' }, { piano: 'bracket' }].map(score);
    for (const song of [...songs, ...songs]) for (const width of [1000, 320]) expect(renderer.toSvg(song, width)).toBe(fresh(song, width));
    expect(new Set(songs.map((song) => fresh(song, 1000))).size).toBe(songs.length);
  });

  test('the same song after a change in it', () => {
    const song = score();
    const renderer = new ScoreRenderer();
    const before = renderer.toSvg(song, 700);
    song.keySignature = 'Eb';
    song.voices[0].name = 'Oboe';
    song.staffGroups.pop();
    Object.assign(song.voices[0].notes.find((n) => n.pitch), { pitch: 'F#6' });
    song.voices[2].notes = song.voices[2].notes.filter((n) => n.pitch);
    const after = renderer.toSvg(song, 700);
    expect(after).not.toBe(before);
    expect(after).toBe(fresh(song, 700));
  });

  test('with other options', () => {
    const renderer = new ScoreRenderer().setSong(score());
    for (const options of [{ hideEmptyStaves: true }, { lineBreaks: [0, 1, 5] }, { lineBreaks: undefined, staffGap: 200 }, { hideEmptyStaves: false, scale: 0.6 }]) {
      Object.assign(renderer.options, options);
      expect(renderer.toSvg(null, 700)).toBe(fresh(score(), 700, { ...renderer.options }));
    }
  });
});

test('a mark over several lines is drawn on each of them, and only there', () => {
  const notes = Array.from({ length: 6 }, (_, i) => bar(0).map((n, k) => ({ ...n, tie: undefined, ...(i === 1 && k === 2 && { slurs: [{ id: 1, type: 'start' }] }), ...(i === 4 && k === 1 && { slurs: [{ id: 1, type: 'stop' }] }) }))).flat();
  notes.splice(6, 0, { hairpin: 'crescendo', start: true, id: 'h' });
  notes.splice(18, 0, { hairpin: 'crescendo', stop: true, id: 'h' });
  const svg = fresh({ timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', notes }] }, 700, { lineBreaks: [0, 1, 2, 3, 4, 5] });
  const lines = svg.split('class="system"').slice(1);
  const count = (name) => lines.map((l) => l.split(`class="${name}"`).length - 1);
  expect(count('slur')).toEqual([0, 1, 1, 1, 1, 0]);
  expect(count('hairpin')).toEqual([0, 1, 1, 1, 1, 0]);
});
