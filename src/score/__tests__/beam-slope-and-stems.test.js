/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const SPACE = 20;
const MIDDLE = 40;

/** Beam edges (the side away from the notes) and stem tips, in staff spaces above the middle line. */
const draw = (song, width = 700) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const above = (y) => (MIDDLE - y) / SPACE;
  const beams = [...div.querySelectorAll('.beam')].map((el) => {
    const [, y0, , y1] = el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    return [above(y0), above(y1)];
  });
  // A stem is drawn from its farthest head to its tip.
  const tips = [...div.querySelectorAll('.note-stem')].sort((a, b) => a.getAttribute('x1') - b.getAttribute('x1')).map((el) => above(Number(el.getAttribute('y2'))));
  return { beams, tips };
};

const rest = (length) => ({ length, hidden: true });
const note = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const beamed = (pitches, length = '1/8', extra = {}) => pitches.map((pitch, i) => note(pitch, length, { beam: i === 0 ? 'start' : i === pitches.length - 1 ? 'end' : 'continue', ...extra }));
const treble = (...voices) => ({ timeSignature: [4, 4], voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })) });
const expectEdges = ([edge], [first, last]) => {
  expect(edge[0]).toBeCloseTo(first, 1);
  expect(edge[1]).toBeCloseTo(last, 1);
};

describe('the slope and height of a beam', () => {
  test.each([
    ['equal ends: level', ['E5', 'E5'], [-2, -2]],
    ['a step inside the staff', ['E5', 'D5'], [-2, -2.25]],
    ['a step inside the staff, stems up', ['F4', 'E4'], [1.5, 1.25]],
    ['a step that ends outside the staff', ['C5', 'B4'], [-3, -3.5]],
    ['a wide leap rises no more than a third does', ['A5', 'C5'], [-2.5, -3]],
    ['an inner note past both ends: level', ['E5', 'C5', 'D5'], [-3, -3]],
    ['an inner note level with the nearer end: level', ['F4', 'A4', 'A4'], [3, 3]],
    ['the same, once the beam lies outside the staff: it keeps its slope', ['C5', 'A4', 'B4'], [-3.75, -4.25]],
    ['notes on ledger lines: to the middle line', ['C6', 'C6'], [0, 0]],
    ['a leap from ledger lines', ['E6', 'C6'], [0, -0.25]],
  ])('%s', (_, pitches, edges) => {
    expectEdges(draw(treble([...beamed(pitches), rest('1/8'), rest('1/2')])).beams, edges);
  });

  test.each([320, 375, 1000])('never rises more than half a space at %i px', (width) => {
    const runs = [['C4', 'G4', 'C5', 'G5'], ['A5', 'E5', 'A4', 'D4'], ['E4', 'C6'], ['A3', 'E5'], ['G5', 'B3']];
    const bars = runs.flatMap((p) => [...beamed(p, '1/16'), rest(`${16 - p.length}/16`)]);
    const { beams } = draw(treble(bars), width);
    expect(beams.length).toBeGreaterThanOrEqual(runs.length);
    beams.forEach(([a, b]) => expect(Math.abs(a - b)).toBeLessThan(0.55));
  });

  test('a third beam lengthens the stems by its own width', () => {
    const edge = (length) => draw(treble([...beamed(['E5', 'E5'], length), rest('1/2')])).beams.map((b) => b[0]).sort((a, b) => a - b)[0];
    expect(edge('1/16')).toBeCloseTo(-2, 1);
    expect(edge('1/32')).toBeCloseTo(-2.75, 1);
  });

  test('reaches the middle line in a bar with two voices too', () => {
    const { beams } = draw(treble([...beamed(['A3', 'A3'], '1/8', { stem: 'up' }), rest('1/4'), rest('1/2')], [note('F3', '1/1')]));
    expectEdges(beams, [0, 0]);
  });
});

describe('the length of a stem without a beam', () => {
  const tip = (pitch, length, extra) => draw(treble([note(pitch, length, extra), rest('1/2')])).tips[0];

  test('3.5 spaces, also with a flag and at the edge of the staff', () => {
    expect(tip('G4', '1/4')).toBeCloseTo(2.5, 1);
    expect(tip('E4', '1/4')).toBeCloseTo(1.5, 1);
    expect(tip('F5', '1/8')).toBeCloseTo(-1.5, 1);
    expect(tip('D5', '1/8', { stem: 'up' })).toBeCloseTo(4.5, 1);
  });

  test('2.5 spaces where a plain stem points away from the middle line', () => {
    expect(tip('C5', '1/4', { stem: 'up' })).toBeCloseTo(3, 1);
    expect(tip('F5', '1/4', { stem: 'up' })).toBeCloseTo(4.5, 1);
    expect(tip('G4', '1/2', { stem: 'down' })).toBeCloseTo(-3.5, 1);
    expect(tip('B4', '1/4', { stem: 'up' })).toBeCloseTo(3.5, 1);
  });

  test('to the middle line from ledger lines, also in a bar with two voices', () => {
    expect(tip('F3', '1/4')).toBeCloseTo(0, 1);
    expect(tip('E6', '1/8')).toBeCloseTo(0, 1);
    const { tips } = draw(treble([note('F3', '1/4', { stem: 'up' }), rest('1/4'), rest('1/2')], [note('C3', '1/1')]));
    expect(tips[0]).toBeCloseTo(0, 1);
  });
});
