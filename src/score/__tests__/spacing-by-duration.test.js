/** Distances between notes by their length, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';

const run = (count, length, extra = {}) => Array.from({ length: count }, () => ({ pitch: 'C5', length, ...extra }));
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices });
// The bars in question stand between others, so that the line is stretched as usual.
const filler = [...run(4, '1/4'), ...run(4, '1/4')];

/** One line: the x of its noteheads and of its barlines. */
function line(source, width = 1000) {
  const { body } = new ScoreRenderer({ lineBreaks: [0, 2] }).setSong(source).layout(width);
  const [, svg] = body.split('<g class="system"').slice(1);
  const heads = [...new Set([...svg.matchAll(/<use href="#rs-notehead\w+" x="([\d.-]+)"/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  const drawn = svg.slice(svg.indexOf('<g class="barlines">')).split('</g>')[0];
  const barlines = [...drawn.matchAll(/<line x1="([\d.-]+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
  return { heads, gaps: heads.slice(1).map((x, i) => x - heads[i]), barlines };
}

test('twice the length takes 1.618 times the room', () => {
  const { gaps } = line(song(voice([...filler, ...run(1, '1/2'), ...run(1, '1/4'), ...run(2, '1/8'), ...filler])));
  for (const i of [0, 1]) {
    expect(gaps[i] / gaps[i + 1]).toBeGreaterThan(1.55);
    expect(gaps[i] / gaps[i + 1]).toBeLessThan(1.7);
  }
});

test('a note after a hidden rest stands as far from the long note as after a printed one', () => {
  const long = voice([...filler, ...run(1, '1/1'), ...filler], { staff: 's' });
  const late = voice([...filler, { length: '1/4', hidden: true }, ...run(1, '1/2', { pitch: 'E4' }), ...run(1, '1/4', { pitch: 'E4' })], { staff: 's' });
  const { gaps } = line(song(long, late));
  expect(gaps[1] / gaps[0]).toBeGreaterThan(1.55);
  expect(gaps[1] / gaps[0]).toBeLessThan(1.7);
});

test('a hidden rest at the head of a bar keeps its room', () => {
  const pickup = (hidden) => line(song(voice([...filler, { length: '1/2', hidden }, ...run(2, '1/4'), ...filler]))).heads[0];
  expect(pickup(true)).toBeCloseTo(pickup(false), 0);
});

test('a triplet stays even against straight eighths', () => {
  const triplet = [{ tuplet: [3, 2], notes: run(3, '1/8') }];
  const { gaps } = line(song(voice([...filler, ...run(8, '1/8'), ...filler]), voice([...filler, ...triplet, ...run(3, '1/4'), ...filler])));
  const thirds = [gaps[0], gaps[1] + gaps[2], gaps[3]];
  expect(Math.max(...thirds) / Math.min(...thirds)).toBeLessThan(1.1);
});

test.each([500, 1000])('a bar with one long note keeps 0.6 of the bars beside it at %i px', (width) => {
  const { barlines } = line(song(voice([...filler, ...run(16, '1/16'), ...run(1, '1/1'), ...filler.slice(4), ...run(16, '1/16')])), width);
  const widths = barlines.slice(1).map((x, i) => x - barlines[i]); // the bars after the first
  const [whole, quarters, sixteenths] = widths;
  expect(whole / ((quarters + 2 * sixteenths) / 3)).toBeGreaterThan(0.59);
});

test('on a stretched line a bar gives back half of the width that its ink no longer needs', () => {
  // The signs widen this bar at the natural distances, and need less and less of that on a longer line.
  const wide = Array.from({ length: 16 }, (_, i) => ({ pitch: i % 2 ? 'C5' : 'C#5', length: '1/16' }));
  const share = (width) => {
    const { barlines: [a, b, c] } = line(song(voice([...filler, ...run(4, '1/4'), ...wide, ...run(4, '1/4'), ...filler.slice(4)])), width);
    return (c - b) / (b - a); // the quarters against the bar of signs before them
  };
  const [tight, loose] = [share(700), share(2400)];
  expect(loose / tight).toBeGreaterThan(1.1);
  expect(loose).toBeLessThan(0.6); // by the law of the distances alone 0.65
});
