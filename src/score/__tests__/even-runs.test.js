/** Equal notes in one run stand at equal distances, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { gapWidth, liftAt } from '../spacing.js';
import { box, width as glyphWidth } from '../metrics.js';

const run = (count, length, extra = {}) => Array.from({ length: count }, () => ({ pitch: 'C5', length, ...extra }));
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices });
const swap = (notes, i, note) => notes.map((n, k) => (k === i ? { ...n, ...note } : n));
const ratio = (list) => Math.max(...list) / Math.min(...list);

/** All bars on one line of this width: the drawing, its scale, and the gaps between the noteheads of a staff. */
function draw(source, width) {
  const { body } = new ScoreRenderer({ lineBreaks: [0] }).setSong(source).layout(width);
  const xs = [...new Set([...body.matchAll(/<use href="#rs-notehead\w+" x="([\d.-]+)"/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  return { body, xs, gaps: xs.slice(1).map((x, i) => x - xs[i]) };
}

test.each([300, 340, 1000])('an accidental opens the whole run at %i px, not one gap', (width) => {
  const notes = [...run(1, '1/2'), ...swap(run(4, '1/16'), 2, { pitch: 'C#5' }), ...run(1, '1/4')];
  const { gaps } = draw(song(voice([...notes, ...run(4, '1/4')])), width);
  expect(ratio(gaps.slice(1, 4))).toBeLessThan(1.05);
});

const grace = { grace: [{ pitch: 'D#5', length: '1/8' }] };

test('a grace note in a short beam opens all of it', () => {
  const bars = (extra) => draw(song(voice([{ tuplet: [5, 4], notes: swap(run(5, '1/16'), 4, extra) }, ...run(3, '1/4'), ...run(4, '1/4')])), 600).gaps;
  const [plain, crowded] = [bars({}), bars(grace)];
  for (const i of [0, 1, 2, 4]) expect(crowded[i] / plain[i]).toBeGreaterThan(1.3);
});

test('a tie from a long note finds its room over the notes that move under it', () => {
  const long = (extra) => voice([...run(1, '1/2', { pitch: 'E5', stem: 'up', ...extra }), ...run(1, '1/2', { pitch: 'E5', stem: 'up' })], { staff: 's' });
  const moving = voice(run(16, '1/16', { pitch: 'E4', stem: 'down' }), { staff: 's' });
  const free = draw(song(long({}), moving), 520);
  const tied = draw(song(long({ tie: 'start' }), moving), 520);
  expect(tied.xs).toEqual(free.xs);
});

test('ledger lines of neighbouring notes keep a quarter space between them', () => {
  const notes = [...run(8, '1/32', { pitch: 'C6' }), ...run(3, '1/4')];
  const { gaps } = draw(song(voice([...notes, ...notes])), 520);
  const head = 23.6; // a black notehead; each ledger line reaches 7 past it on both sides
  for (const gap of gaps.slice(0, 7)) expect(gap - head - 14).toBeGreaterThan(4.5);
});

test.each([520, 900])('a ledger line keeps a quarter space from the accidental of the next note too, but only where the sign reaches it (%i px)', (width) => {
  const white = (pitch) => {
    const notes = [...run(1, '1/32', { pitch: 'A5' }), ...run(1, '1/32', { pitch }), ...run(6, '1/32', { pitch: 'E5' }), ...run(3, '1/4')];
    const { body, xs } = draw(song(voice([...notes, ...notes])), width);
    return Number(/<use href="#rs-sharp" x="([\d.-]+)"/.exec(body)[1]) + box('sharp').x0 - xs[0] - 23.6 - 7;
  };
  expect(white('G#5')).toBeGreaterThan(4.5);
  expect(white('C#5')).toBeLessThan(white('G#5'));
});

test('a long run opens a little for one crowded grace note, and does not swell', () => {
  const bars = (extra) => draw(song(voice([...swap(run(16, '1/16'), 9, extra), ...run(4, '1/4')])), 900).gaps;
  const [plain, crowded] = [bars({}), bars(grace)];
  expect(crowded[2] / plain[2]).toBeLessThan(1.3);
  expect(crowded[8] / crowded[2]).toBeLessThan(1.8);
});

test.each([['accent', 'accentAbove'], ['tenuto', 'tenutoAbove']])('the %ss of neighbouring notes do not run together', (articulation, glyph) => {
  const { gaps } = draw(song(voice([...run(16, '1/16', { articulation }), ...run(2, '1/2')])), 300);
  for (const gap of gaps.slice(0, 14)) expect(gap - glyphWidth(glyph)).toBeGreaterThan(4.5);
});

// Tested on the numbers of a real bar: a full line with runs like these takes several staves to build.
test('on a tight line too, an opened run makes its bar at most a tenth wider', () => {
  const bar = { ideal: [...Array(4).fill(55), ...Array(8).fill(34)], min: [55, 43, 43, 43, 29, 29, 43, 43, 43, 29, 29, 38], rise: Array(12).fill(1.6), even: 2 };
  const wide = (f, lift) => bar.ideal.reduce((sum, _, i) => sum + gapWidth(bar, i, f, lift), 0);
  for (const f of [0.4, 0.62, 0.8]) expect(wide(f, liftAt(bar, f))).toBeLessThanOrEqual(1.101 * wide(f, f));
  expect(liftAt(bar, 1)).toBeCloseTo(2); // with room again: up to twice the stretch of the line
  // Between the two it grows without a jump, else some lines could not be filled exactly.
  const widths = Array.from({ length: 1001 }, (_, i) => wide(0.4 + i / 1000, liftAt(bar, 0.4 + i / 1000)));
  widths.slice(1).forEach((w, i) => { expect(w).toBeGreaterThanOrEqual(widths[i] - 0.01); expect(w / widths[i]).toBeLessThan(1.01); });
});

describe('a bar too full for its line', () => {
  const low = (extra = {}) => run(32, '1/32', { pitch: 'A3', ...extra });
  const head = 23.6;
  /** Alone on a line: the drawing, the gaps between its heads, and the white between its ledger lines. */
  const alone = (notes, width) => {
    const score = new ScoreRenderer({ minScale: 1 }).setSong(song(voice(notes)));
    const { systems, body } = score.layout(width);
    const xs = [...new Set([...body.matchAll(/<use href="#rs-noteheadBlack" x="([\d.-]+)"/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
    const lines = [...body.matchAll(/<line x1="([\d.-]+)" y1="100" x2="([\d.-]+)" y2="100"/g)].map((m) => [Number(m[1]), Number(m[2])]);
    return { scale: systems[0].scale, gaps: xs.slice(1).map((x, i) => x - xs[i]), lines, needed: score.barNeeds(0), xs };
  };

  test('shortens its ledger lines before its staff gets smaller, and keeps the white between them', () => {
    const { needed } = alone(low(), 400);
    const plain = alone(run(32, '1/32'), 400).needed;
    // 0.15 spaces of line on each side of a head and 0.25 between them, against 0.25 between plain heads.
    expect(needed - plain).toBeLessThan(31 * 6 + 1);
    const { scale, gaps, lines, xs } = alone(low(), needed * 0.3473);
    expect(scale).toBe(1);
    expect(ratio(gaps)).toBeLessThan(1.05);
    expect(lines).toHaveLength(32);
    lines.forEach(([a, b], i) => {
      expect(xs[i] - a).toBeGreaterThan(2.5);
      expect(b - xs[i] - head).toBeGreaterThan(2.5);
      if (i) expect(a - lines[i - 1][1]).toBeGreaterThan(4.5);
    });
  });

  test('has ledger lines of full length again as soon as there is room', () => {
    const { lines, xs } = alone(low(), 900);
    expect(xs[0] - lines[0][0]).toBeCloseTo(7, 0);
  });
});

describe('chords with seconds that hang from a beam between two staves', () => {
  const chord = (pitches, beam, extra = {}) => pitches.map((pitch) => ({ pitch, length: '1/16', beam, ...extra }));
  const left = (first, third) => [0, 1, 2, 3].flatMap(() => ['start', 'continue', 'continue', 'end'].map((beam, i) => (i % 2 ? chord(['D3', 'F3', 'G3'], beam) : chord(i ? third : first, beam, { staffShift: -1 }))));
  const piano = (first, third) => song(voice(run(1, '1/1', { hidden: true }), { id: 'r', staff: 'r' }), voice(left(first, third), { id: 'l', staff: 'l', clef: 'bass' }));
  /** Where the stems stand, from left to right. */
  const stems = (first, third = first) => {
    const { body } = new ScoreRenderer({ lineBreaks: [0] }).setSong(piano(first, third)).layout(1000);
    // From either staff to the beam: they end between the staves, where no barline does.
    return [...body.matchAll(/<line x1="([\d.-]+)" y1="[\d.-]+" x2="\1" y2="([\d.-]+)"/g)].filter((m) => m[2] > 80 && m[2] < 200).map((m) => Number(m[1])).sort((a, b) => a - b);
  };

  test('stand by their left heads, so that the stems from both sides are even', () => {
    const xs = stems(['A4', 'B4']);
    expect(xs).toHaveLength(16);
    expect(ratio(xs.slice(1).map((x, i) => x - xs[i]))).toBeLessThan(1.1);
  });

  test('stand by their regular heads where one without a second hangs beside them', () => {
    const mixed = stems(['A4', 'B4'], ['A4', 'C5']);
    expect(mixed[1] - mixed[0]).toBeGreaterThan(1.2 * (mixed[2] - mixed[1]));
  });
});
