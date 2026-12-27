/** Bars in which one voice is longer than the meter, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';

const run = (count, length, extra = {}) => Array.from({ length: count }, () => ({ pitch: 'C5', length, ...extra }));
const hidden = (length) => ({ length, hidden: true });
/** Two staves in 4/4: a run, and one long note, in a bar of so many beats between two ordinary ones. */
const song = (beats, upper, lower, bar = {}) => ({
  measures: [{ time: [4, 4], beats: 4 }, { beats, ...bar }, { beats: 4 }],
  voices: [upper, lower].map((notes, i) => ({ staff: String(i), clef: 'treble', notes: [...run(8, '1/8'), ...notes, ...run(8, '1/8')] })),
});

function layout(source, width = 1000) {
  const { body } = new ScoreRenderer({ lineBreaks: [0] }).setSong(source).layout(width);
  const heads = [...new Set([...body.matchAll(/<use href="#rs-notehead\w+" x="([\d.-]+)"/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  const drawn = body.slice(body.indexOf('<g class="barlines">')).split('</g>')[0];
  const barlines = [...new Set([...drawn.matchAll(/<line x1="([\d.-]+)"/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  return { body, heads, barlines };
}

test.each([375, 1000])('a note longer than its bar opens no hole in the other staves at %i px', (width) => {
  const full = layout(song(4, run(8, '1/8'), run(1, '1/1')), width);
  const over = layout(song(6, [...run(8, '1/8'), hidden('1/2')], run(1, '1/1', { dotted: true })), width);
  expect(over.barlines).toHaveLength(full.barlines.length);
  over.barlines.forEach((x, i) => expect(x).toBeCloseTo(full.barlines[i], 0));
});

test('a run goes on evenly over a barline that is not drawn, whatever hangs over it', () => {
  const { heads } = layout(song(7, [...run(8, '1/8'), hidden('3/4')], [...run(1, '1/2'), { pitch: 'E4', length: '1/1', beats: 5 }], { barline: 'none' }));
  const gaps = heads.slice(8, 24).map((x, i, all) => all[i + 1] - x).slice(0, -1);
  expect(gaps[7] / gaps[6]).toBeLessThan(1.6); // from the last eighth of the bar to the next one
});

test('a hairpin to the end of the meter ends at the barline', () => {
  const notes = [{ hairpin: 'crescendo', start: true }, ...run(8, '1/8'), { hairpin: 'crescendo', stop: true }, hidden('1/2')];
  const { body, barlines } = layout(song(6, notes, run(1, '1/1', { dotted: true })));
  const [d] = body.match(/<path[^>]*class="hairpin[^>]*>/);
  const end = Number(d.match(/ d="([^"]*)"/)[1].match(/-?[\d.]+/g)[2]);
  expect(barlines.find((b) => b > end) - end).toBeLessThan(20);
});

test('where all voices are longer than the meter, the last note has the room of its own length', () => {
  const gap = (last, beats) => { const { heads, barlines } = layout(song(beats, [...run(4, '1/8'), ...last], [...run(4, '1/8'), ...last])); return barlines.find((b) => b > heads[12]) - heads[12]; };
  expect(gap(run(1, '1/2', { dotted: true }), 5)).toBeGreaterThan(1.1 * gap(run(1, '1/2'), 4));
});
