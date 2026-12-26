/** How full each line is, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';

const run = (count, length, extra = {}) => Array.from({ length: count }, () => ({ pitch: 'C5', length, ...extra }));
const song = (notes, clef = 'treble') => ({ timeSignature: [4, 4], voices: [{ clef, keySignature: 'C', notes }] });
const quarters = (bars) => run(4 * bars, '1/4');

/** Each line's bars, its right end as a share of the width, and the x of its noteheads. */
function lines(source, width, options = {}) {
  const { body, systems, viewBox } = new ScoreRenderer(options).setSong(source).layout(width);
  const units = Number(viewBox.split(' ')[2]);
  return body.split('<g class="system"').slice(1).map((svg, i) => {
    const barlines = svg.slice(svg.indexOf('<g class="barlines">')).split('</g>')[0];
    const ends = [...barlines.matchAll(/<(?:line x1|rect x)="([\d.-]+)"/g)].map((m) => Number(m[1]));
    const heads = [...svg.matchAll(/<use href="#rs-notehead\w+" x="([\d.-]+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
    return { bars: systems[i].lastBar - systems[i].firstBar + 1, end: Math.max(...ends) / units, heads };
  });
}
const last = (list) => list[list.length - 1];

test('the last of the given lines reaches the margin, however little it holds', () => {
  const [first, second] = lines(song([...quarters(4), ...run(1, '1/1')]), 900, { lineBreaks: [0, 4] });
  expect(second.end).toBeGreaterThan(0.98);
  expect(second.end).toBeCloseTo(first.end, 1);
});

test('in free reflow the last line is filled at every width', () => {
  for (let width = 400; width <= 1400; width += 50) expect(last(lines(song(quarters(17)), width)).end).toBeGreaterThan(0.97);
});

test.each([10, 15, 16])('bars move down so that the last of %i is no emptier than the others', (bars) => {
  const counts = lines(song(quarters(bars)), 900).map((l) => l.bars);
  expect(counts.length).toBeGreaterThan(1);
  expect(last(counts)).toBeGreaterThanOrEqual(Math.max(...counts) - 1);
});

test('a song too short for its line keeps a natural density', () => {
  const [only] = lines(song(quarters(1)), 1400);
  expect(only.end).toBeLessThan(0.6);
});

test('ink that would squeeze a line sends its last bar to the next', () => {
  // Accidentals make the sixteenths wide; the quarters beside them must keep their length.
  const signs = ['C#5', 'Cb5', 'C#5', 'Cb5'].map((pitch) => ({ pitch, length: '1/16' }));
  const bar = [...signs, ...signs, ...run(2, '1/4')];
  const source = song([...bar, ...bar, ...bar, ...bar, ...bar, ...bar]);
  for (let width = 300; width <= 1000; width += 25) {
    for (const { heads, bars } of lines(source, width)) {
      if (bars > 1) expect((heads[9] - heads[8]) / (heads[1] - heads[0])).toBeGreaterThan(1.2);
    }
  }
});

describe('a beam over the barline', () => {
  // Every other bar ends in the middle of a beam.
  const eighth = (beam) => ({ pitch: 'C5', length: '1/8', beam });
  const pair = [...run(3, '1/4'), eighth('start'), eighth('continue'), eighth('continue'), eighth('end'), ...run(3, '1/4')];
  const source = song(Array.from({ length: 8 }, () => pair).flat());

  test('stays in one line where another break is nearly as good', () => {
    const cut = [];
    for (let width = 500; width <= 1400; width += 50) {
      const { systems } = new ScoreRenderer().setSong(source).layout(width);
      cut.push(...systems.filter((s) => s.firstBar % 2));
    }
    expect(cut).toHaveLength(0);
  });

  test('is divided where a line holds only one bar', () => {
    const { systems } = new ScoreRenderer().setSong(source).layout(200);
    expect(systems.some((s) => s.firstBar % 2)).toBe(true);
  });
});
