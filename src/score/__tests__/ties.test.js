/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const start = { tie: 'start' };
const stop = { tie: 'stop' };
const one = (notes, extra = {}) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes, ...extra }] });
const chord = (pitches, extra = {}) => pitches.map((pitch) => q(pitch, extra));

const read = (html) => {
  const div = document.createElement('div');
  div.innerHTML = html;
  const num = (el, a) => Number(el.getAttribute(a));
  const byX = (a, b) => a.x - b.x || a.y - b.y;
  return {
    heads: [...div.querySelectorAll('.note-head')].map((h) => ({ x: num(h, 'x'), y: num(h, 'y') })).sort(byX),
    stems: [...div.querySelectorAll('.note-stem')].map((l) => ({ x: num(l, 'x1') })).sort(byX),
    marks: [...div.querySelectorAll('.articulation')].map((l) => ({ x: num(l, 'x'), y: num(l, 'y') })).sort(byX),
    rests: [...div.querySelectorAll('.rest')].map((l) => ({ x: num(l, 'x'), y: num(l, 'y') })).sort(byX),
    ties: [...div.querySelectorAll('.tie')].map((p) => {
      const v = p.getAttribute('d').match(/-?[\d.]+/g).map(Number);
      const up = v[3] < v[1];
      return { x: v[0], y: v[1], x1: v[6], y1: v[7], up, top: v[1] + 0.75 * (v[3] - v[1]), under: v[1] + 0.75 * (v[9] - v[1]) };
    }).sort(byX),
  };
};
const draw = (song, width = 700) => read(new ScoreRenderer().toSvg(song, width));

describe('ties', () => {
  test.each([['stem up', 'A4', false], ['stem down', 'C5', true]])('a tie leaves one head and reaches the next, clear of both (%s)', (_, pitch, up) => {
    const { heads: [a, b], ties: [tie] } = draw(one([q(pitch, start), q(pitch, stop), q('B4'), q('B4')]));
    expect(tie.up).toBe(up);
    // Right of the first head's middle, left of the second's, and off their ink.
    expect(tie.x).toBeGreaterThan(a.x + 14);
    expect(tie.x1).toBeLessThan(b.x + 9);
    expect(Math.abs(tie.y - a.y)).toBeGreaterThan(14);
    expect(Math.abs(tie.y - a.y)).toBeLessThan(18);
  });

  test.each(['E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F5'])('the top of its arc stands between the staff lines (%s)', (pitch) => {
    for (const width of [375, 700, 1400]) {
      const { ties } = draw(one([q(pitch, { length: '1/2', ...start }), q(pitch, { length: '1/2', ...stop })]), width);
      for (const { top, under } of ties) {
        for (const line of [0, 20, 40, 60, 80]) {
          const clear = Math.min(top, under) > line + 3 || Math.max(top, under) < line - 3;
          expect(clear).toBe(true);
        }
      }
    }
  });

  test('a long tie is deeper than a short one', () => {
    const song = one([q('A5', { length: '1/8', ...start }), q('A5', { length: '1/8', ...stop }), q('A5', { length: '1/2', ...start }), q('A5', stop)]);
    song.voices.push({ clef: 'treble', keySignature: 'C', notes: Array.from({ length: 16 }, () => q('B4', { length: '1/16' })) });
    const [short, long] = draw(song, 1000).ties.map((t) => Math.abs(t.top - t.y));
    expect(long).toBeGreaterThan(short * 1.4);
  });

  test('in a chord the outer ties go outward and no two share a gap', () => {
    const { ties } = draw(one([chord(['F4', 'A4', 'C5', 'E5'], start), chord(['F4', 'A4', 'C5', 'E5'], stop), q('B4'), q('B4')]));
    expect([...ties].sort((a, b) => a.y - b.y).map((t) => t.up)).toEqual([true, true, false, false]);
    const wide = draw(one([chord(['A4', 'B4', 'E5'], start), chord(['A4', 'B4', 'E5'], stop), q('B4'), q('B4')])).ties;
    expect([...wide].sort((a, b) => a.y - b.y).map((t) => t.up)).toEqual([true, true, false]);
  });

  test('a tie on the stem side stands clear of the stem', () => {
    const voice = (id, pitch) => ({ id, staff: 's', clef: 'treble', keySignature: 'C', notes: [q(pitch, start), q(pitch, stop), q(pitch), q(pitch)] });
    const { ties, stems, heads } = draw({ timeSignature: [4, 4], voices: [voice('a', 'E5'), voice('b', 'F4')] });
    const upper = ties.find((t) => t.up);
    const lower = ties.find((t) => !t.up);
    const [s1, s2] = [stems.filter((s) => s.x > heads[0].x + 12), stems.filter((s) => s.x <= heads[0].x + 12 || s.x > heads[2].x - 6)];
    expect(upper.x).toBeGreaterThan(s1[0].x + 8);
    expect(lower.x1).toBeLessThan(s2.find((s) => s.x > heads[1].x + 30).x - 8);
  });

  test('it starts beside a tenuto in a space of the staff, and passes under one above the staff', () => {
    const mark = (pitch) => draw(one([q(pitch, { ...start, articulation: 'tenuto' }), q(pitch, stop), q('B4'), q('B4')]));
    const inside = mark('C5');
    expect(inside.ties[0].x).toBeGreaterThan(inside.marks[0].x + 27);
    const above = mark('A5');
    expect(above.marks[0].y).toBeLessThan(above.ties[0].y - 3);
  });

  test.each([['C4', 'D4'], ['D4', 'E4'], ['B4', 'C5'], ['C5', 'D5']])('from the left head of a whole-note second it starts beside that head, clear of the accent (%s-%s)', (low, high) => {
    const whole = (extra) => ({ timeSignature: [4, 4], voices: [
      { id: 'a', staff: 's', clef: 'treble', keySignature: 'C', notes: [q('A5'), q('A5'), q('A5'), q('A5')] },
      { id: 'b', staff: 's', clef: 'treble', keySignature: 'C', notes: [[{ pitch: low, length: '1/1', letRing: true, ...extra }, { pitch: high, length: '1/1', letRing: true }]] },
    ] });
    for (const width of [375, 700]) {
      const { heads: [left], marks: [accent], ties } = draw(whole({ articulation: 'accent' }), width);
      const under = ties.reduce((m, t) => (t.y > m.y ? t : m));
      expect(ties).toHaveLength(2);
      expect(under.up).toBe(false);
      expect(under.x).toBeGreaterThan(left.x + 34); // right of the whole note's ink
      expect(under.y - left.y).toBeLessThan(8);
      expect(accent.y - under.y).toBeGreaterThan(5);
      // Without a mark it leaves from under the head, like any outer tie.
      const plain = draw(whole({}), width).ties.reduce((m, t) => (t.y > m.y ? t : m));
      expect(plain.x).toBeLessThan(left.x + 34);
      expect(plain.y - left.y).toBeGreaterThan(14);
    }
  });

  test.each([300, 375, 700])('ties between close chords stay long enough to see (%i px)', (width) => {
    const notes = Array.from({ length: 16 }, (_, i) => chord(['G4', 'B4', 'D5'], { ...(i % 2 ? stop : start), length: '1/16' }));
    const { ties } = draw(one(notes), width);
    expect(ties).toHaveLength(24);
    ties.forEach((t) => expect(t.x1 - t.x).toBeGreaterThan(16));
  });

  test('a let-ring tie reaches toward what comes next, or the barline', () => {
    const song = one([q('C5', { letRing: true, length: '1/2' }), { rest: true, length: '1/2' }, { pitch: 'C5', length: '1/1', letRing: true }, { pitch: 'C5', length: '1/1' }]);
    const { ties: [a, b], rests: [rest], heads } = draw(song, 1400);
    expect(a.x1).toBeLessThan(rest.x - 4);
    expect(a.x1).toBeGreaterThan(rest.x - 24);
    expect(b.x1).toBeLessThan(heads[2].x);
    expect(b.x1).toBeGreaterThan(heads[2].x - 60);
  });

  test('a tie over a line break starts after the signatures and ends at the barline', () => {
    const r = new ScoreRenderer({ lineBreaks: [0, 1] }).setSong(one([{ pitch: 'C5', length: '1/1', ...start }, { pitch: 'C5', length: '1/1', ...stop }]));
    const { ties, heads } = read(r.toSvg(null, 700));
    expect(ties).toHaveLength(2);
    const [inn, out] = ties;
    expect(inn.x1).toBeGreaterThan(heads[0].x);
    expect(inn.x1 - inn.x).toBeGreaterThan(20);
    expect(out.x1).toBeGreaterThan(640);
  });

  test('a hidden rest between two tied notes does not lose the tie', () => {
    const { ties } = draw(one([q('C5', start), { rest: true, hidden: true, length: '1/4' }, q('C5', { ...stop, length: '1/2' })]));
    expect(ties).toHaveLength(1);
  });

  test('MusicXML: a note that ends a tie may ring on', () => {
    const note = (tied) => `<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><notations>${tied}</notations></note>`;
    const { song } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${note('<tied type="start"/>')}${note('<tied type="stop"/><tied type="let-ring"/>')}</measure></part></score-partwise>`);
    const { ties, heads } = draw(song);
    expect(ties).toHaveLength(2);
    expect(ties[1].x).toBeGreaterThan(heads[1].x);
  });
});
