/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const start = { tie: 'start' };
const stop = { tie: 'stop' };
const note = (pitch, extra = {}) => ({ pitch, length: '1/1', ...extra });
/** Two bars with these pitches held across the barline into what the second one changes. */
const song = (notes) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }] });
const chord = (pitches, extra) => (pitches.length > 1 ? [pitches.map((p) => note(p, extra))] : [note(pitches[0], extra)]);
const held = (pitches, change) => song([...chord(pitches, start), change, ...chord(pitches, stop)]);

const cubic = ([a, b, c, d], t) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
const read = (score, width = 700) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(score, width);
  const xs = (css) => [...div.querySelectorAll(css)].map((el) => Number(el.getAttribute('x'))).sort((a, b) => a - b);
  const curves = (css) => [...div.querySelectorAll(css)].map((el) => el.getAttribute('d').split('M').slice(1).map((part) => {
    const v = part.match(/-?[\d.]+/g).map(Number);
    const [px, py] = [[v[0], v[2], v[4], v[6]], [v[1], v[3], v[5], v[7]]];
    // A blunt end has a straight edge down to the inner curve.
    const along = (xs1, ys1, n) => Array.from({ length: n + 1 }, (_, i) => [cubic(xs1, i / n), cubic(ys1, i / n)]);
    const back = part.includes('L') ? v.slice(8) : v.slice(6);
    const inner = along([back[0], back[2], back[4], back[6]], [back[1], back[3], back[5], back[7]], 200);
    return { x0: v[0], x1: v[6], blunt: part.includes('L') ? Math.abs(v[9] - v[7]) : 0, points: along(px, py, 40), inner };
  }));
  return { ties: curves('.tie'), slurs: curves('.slur'), digits: xs('.time-digit').slice(2), keys: xs('.key-accidental'), heads: xs('.note-head') };
};
const within = (parts, x0, x1) => parts.flatMap((p) => p.points).filter(([x]) => x > x0 && x < x1);

describe('ties over signatures', () => {
  test.each([500, 700, 1200])('a tie that would run through a new meter stops before it and goes on after it (%i px)', (width) => {
    const { ties: [tie], digits, heads } = read(held(['B4'], { timeSignature: [3, 2] }), width);
    expect(tie).toHaveLength(2);
    const [left, right] = tie;
    expect(digits[0] - left.x1).toBeGreaterThan(6);
    expect(digits[0] - left.x1).toBeLessThan(14);
    expect(left.blunt).toBeGreaterThan(0.8);
    expect(right.x0).toBeGreaterThan(digits[1] + 25);
    expect(right.x1).toBeGreaterThan(right.x0 + 10);
    expect(right.x1).toBeLessThan(heads[1] + 12);
  });

  test('both parts lie on the curve of the whole tie', () => {
    const [cut] = read(held(['B4'], { timeSignature: [3, 2] })).ties;
    const [x0, x1] = [cut[0].x0, cut[1].x1];
    const y = cut[0].points[0][1];
    expect(cut[1].points[40][1]).toBeCloseTo(y, 0);
    // The curve is symmetric: as high so far from its end as from its start.
    const [bx, by] = cut[1].points[0];
    const twin = cut[0].points.reduce((a, b) => (Math.abs(b[0] - x0 - (x1 - bx)) < Math.abs(a[0] - x0 - (x1 - bx)) ? b : a));
    expect(Math.abs(twin[1] - by)).toBeLessThan(1.5);
    expect(by).toBeLessThan(y - 2);
  });

  test('a tie is cut at a new key it would touch', () => {
    const { ties: [tie], keys } = read(held(['B4'], { keySignature: 'E' }));
    expect(tie).toHaveLength(2);
    expect(tie[0].x1).toBeLessThan(keys[0] - 6);
    expect(tie[1].x0).toBeGreaterThan(keys[keys.length - 1] + 20);
  });

  test('a tie that only grazes the foot of the meter is cut too', () => {
    // Its top lies just outside the staff.
    for (const width of [300, 340, 400, 500]) expect(read(held(['A4'], { timeSignature: [3, 2] }), width).ties[0]).toHaveLength(2);
  });

  test('a whole tie leaves white between itself and the staff line on which the figures stand', () => {
    // The signs of the other staff hold the note off, so that the tie is deep where the figures are.
    const signs = [['F#4', 'G#4', 'A#4'].map((pitch) => note(pitch, { length: '3/2' }))];
    const voice = (id, notes) => ({ id, staff: id, clef: 'treble', keySignature: 'C', notes });
    const meter = { timeSignature: [3, 2] };
    let whole = 0;
    for (const pitch of ['A4', 'C5']) for (let width = 560; width < 720; width += 4) {
      const { ties: [tie], digits } = read({ timeSignature: [4, 4], voices: [
        voice('a', [note(pitch, start), meter, note(pitch, { length: '3/2', ...stop })]),
        voice('b', [{ rest: true, length: '1/1' }, meter, ...signs]),
      ] }, width);
      if (tie.length > 1) continue; // eslint-disable-line no-continue
      whole += 1;
      const [x0, x1] = [digits[2], digits[5] + 28];
      for (const [, y] of tie[0].inner.filter(([x]) => x > x0 && x < x1)) expect(Math.max(-y, y - 80)).toBeGreaterThan(3);
    }
    expect(whole).toBeGreaterThan(0);
  });

  test('a tie that all but clears the figures rises a hair and stays whole', () => {
    const voice = (id, notes) => ({ id, staff: id, clef: 'treble', keySignature: 'C', notes });
    const meter = { timeSignature: [3, 2] };
    const signs = ['F#4', 'G#4', 'A#4'].map((pitch) => note(pitch, { length: '3/2' })); // they hold the note off
    const parts = (pitch, width) => read({ timeSignature: [4, 4], voices: [
      voice('a', [note(pitch, start), meter, note(pitch, { length: '3/2', ...stop })]),
      voice('b', [{ rest: true, length: '1/1' }, meter, signs]),
    ] }, width).ties[0].length;
    for (const pitch of ['A4', 'C5']) {
      for (const width of [560, 600, 625]) expect(parts(pitch, width)).toBe(1);
      expect(parts(pitch, 700)).toBe(2); // so near to them it is cut
    }
  });

  test('one gap spans key and meter, also where the tie would touch only one of them', () => {
    // Well below the one sharp on the top line, the tie meets the digits alone.
    const { ties: [tie], keys, digits } = read(held(['A4'], { keySignature: 'G', timeSignature: [3, 2] }));
    expect(tie).toHaveLength(2);
    expect(tie[0].x1).toBeLessThan(keys[0] - 6);
    expect(tie[1].x0).toBeGreaterThan(digits[1] + 25);
  });

  test('in a chord the ties that pass above and below stay whole', () => {
    const { ties } = read(held(['A5', 'B4', 'C4'], { timeSignature: [3, 2] }));
    expect(ties.map((t) => t.length).sort()).toEqual([1, 1, 2]);
  });

  test('a tie beside the only sign of a key stays whole', () => {
    const { ties: [tie], keys } = read(held(['F4'], { keySignature: 'G' }));
    expect(keys).toHaveLength(1);
    expect(tie).toHaveLength(1);
  });

  test('a slur is never cut', () => {
    const { slurs: [slur], digits } = read(song([note('B4', { slur: 'start' }), { timeSignature: [3, 2] }, note('A4', { slur: 'stop' })]));
    expect(slur).toHaveLength(1);
    expect(within(slur, digits[0], digits[1] + 20).length).toBeGreaterThan(0);
  });

  test('a tie runs on through a large time signature', () => {
    const { ties: [tie] } = read({ ...held(['B4'], { timeSignature: [3, 2] }), timeDisplay: 'large' });
    expect(tie).toHaveLength(1);
  });
});
