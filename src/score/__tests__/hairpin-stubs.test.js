import { ScoreRenderer } from '../ScoreRenderer.js';

const LEAST = 2.5 * 20;
const n = (length = '1/4') => ({ pitch: 'B4', length });
const rests = (count) => Array.from({ length: count }, () => ({ rest: true, length: '1/1' }));
const start = (type, id = 'a') => ({ hairpin: type, start: true, id });
const stop = (id = 'a', extra = {}) => ({ hairpin: 'stop', stop: true, id, ...extra });
const layout = (notes, width, options = {}) => new ScoreRenderer({ measureNumbers: false, ...options })
  .setSong({ timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', keySignature: 'C', notes }] }).layout(width);
/** The hairpin pieces of every line of music: ends, and half-openings there. */
const lines = ({ body }) => body.split('<g class="system"').slice(1).map((svg) => [...svg.matchAll(/class="hairpin" d="M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)M[-\d.]+ ([-\d.]+)L[-\d.]+ ([-\d.]+)/g)]
  .map((m) => m.slice(1).map(Number)).map(([x0, a, x1, b, c, d]) => ({ x0, x1, length: x1 - x0, a: (c - a) / 2, z: (d - b) / 2 })));
const quarters = (count) => Array.from({ length: count }, () => n());

test('between two dynamics close together a hairpin keeps its least length', () => {
  for (const width of [320, 500, 900]) {
    const [[pin]] = lines(layout([{ dynamic: 'mf' }, start('diminuendo'), n('1/8'), stop(), { dynamic: 'pp' }, n('1/8'), n(), n('1/2')], width));
    expect(pin.length).toBeGreaterThan(LEAST - 0.1);
  }
});

test('so do several in a row', () => {
  const notes = [
    { dynamic: 'p' }, start('crescendo'), n('1/8'), stop(), start('diminuendo', 'b'), n('1/8'), stop('b'), start('crescendo'), n('1/8'), stop(), { dynamic: 'f' }, n('1/8'), n('1/2'),
  ];
  for (const width of [320, 900]) {
    const [row] = lines(layout(notes, width));
    expect(row).toHaveLength(3);
    row.forEach((pin, i) => {
      expect(pin.length).toBeGreaterThan(LEAST - 0.1);
      if (i) expect(pin.x0 - row[i - 1].x1).toBeGreaterThan(5);
    });
  }
});

test.each([['before a dynamic', [{ dynamic: 'p', offset: 0.3 }], 0.28], ['alone', [], 0.2]])('a tail that would be a crumb on the new line is left out: %s', (_, mark, offset) => {
  const next = [...mark, stop('a', { offset }), ...Array.from({ length: 64 }, () => n('1/16'))];
  const [first, second] = lines(layout([...quarters(2), start('diminuendo'), ...quarters(2), ...next], 700, { lineBreaks: [1] }));
  expect(first).toHaveLength(1);
  expect(first[0].z).toBeCloseTo(0, 1);
  expect(second).toHaveLength(0);
});

test('one that would begin with a crumb begins on the next line, with its point', () => {
  const notes = [...quarters(3), n('1/8'), n('1/16'), { dynamic: 'mp' }, start('crescendo'), n('1/16'), ...quarters(3), stop(), n()];
  const [first, second] = lines(layout(notes, 320, { lineBreaks: [1] }));
  expect(first).toHaveLength(0);
  expect(second).toHaveLength(1);
  expect(second[0].a).toBeCloseTo(0, 1);
  expect(second[0].z).toBeCloseTo(15, 1);
});

test('a hair before or after the end of a line counts for nothing', () => {
  const ends = (next, offset) => lines(layout([...quarters(2), start('diminuendo'), ...quarters(2), { timeSignature: [2, 2] }, stop('a', { offset }), ...next], 900, { lineBreaks: [1] }));
  const rest = [{ rest: true, length: '1/4' }, ...quarters(3)];
  const [first, second] = ends(rest, 0.04);
  expect([first.length, second.length]).toEqual([1, 0]);
  expect(first[0].z).toBeCloseTo(0, 1);
  // Under a note that is held over, or later, there is something to see.
  expect(ends(quarters(4), 0.04)[1]).toHaveLength(1);
  expect(ends(rest, 0.5)[1]).toHaveLength(1);

  const begins = (offset) => lines(layout([...quarters(3), { ...start('crescendo'), offset }, n(), ...quarters(3), stop(), n()], 900, { lineBreaks: [1] }));
  const [before, after] = begins(0.99);
  expect([before.length, after.length]).toEqual([0, 1]);
  expect(after[0].a).toBeCloseTo(0, 1);
  expect(begins(0.5).map((row) => row.length)).toEqual([1, 1]);
});

test('a swell on one held note divides its room evenly where one half would be a crumb', () => {
  const swell = (turn, notes = [n('1/1')]) => {
    const marks = [start('crescendo'), stop('a', { offset: turn }), { ...start('diminuendo', 'b'), offset: turn + 0.05 }, { ...stop('b'), offset: 3.8 }];
    return lines(layout([{ dynamic: 'p' }, ...marks, ...notes], 600))[0];
  };
  const [up, down] = swell(0.5);
  expect(Math.abs(up.length - down.length)).toBeLessThan(2);
  expect(down.x0 - up.x1).toBeGreaterThan(11);
  // Not over several notes, nor where there is room for both.
  const [a, b] = swell(0.5, quarters(4));
  expect(b.length).toBeGreaterThan(2 * a.length);
  const [wide, narrow] = swell(2.6);
  expect(wide.length).toBeGreaterThan(1.2 * narrow.length);
});

test('one that could begin here if it or its dynamic made way shows its start', () => {
  for (const offset of [0, 0.6]) {
    const notes = [...quarters(3), { dynamic: 'mp' }, { ...start('crescendo'), offset }, n(), ...quarters(3), stop(), n()];
    for (const width of [205, 230, 260]) {
      const [first, second] = lines(layout(notes, width, { lineBreaks: [1] }));
      expect(first).toHaveLength(1);
      expect(first[0].a).toBeCloseTo(0, 1);
      expect(first[0].length).toBeGreaterThan(LEAST - 0.1);
      expect(second).toHaveLength(1);
    }
  }
});

test('no piece is shorter wherever the lines break, and none passes the end of its line', () => {
  const bar = (k) => [n('1/8'), start('crescendo', `c${k}`), n('1/8'), n(), stop(`c${k}`), { dynamic: 'f' }, n(), n('1/8'), n('1/16'), start('diminuendo', `d${k}`), n('1/16')];
  const notes = Array.from({ length: 10 }, (_, k) => [...bar(k), stop(`d${k}`, { offset: 0.3 })]).flat();
  for (let width = 320; width <= 1200; width += 110) {
    const l = layout([...notes, n('1/1')], width);
    lines(l).flatMap((row, i) => row.map((pin) => ({ ...pin, end: l.systems[i].right }))).forEach((pin) => {
      expect(pin.length).toBeGreaterThan(LEAST - 0.1);
      expect(pin.x1).toBeLessThan(pin.end);
    });
  }
});

test('empty bars are as wide as their marks need', () => {
  const marks = [{ dynamic: 'mp' }, start('crescendo'), stop('a', { offset: 1.2 }), { ...start('diminuendo', 'b'), offset: 1.4 }, { ...stop('b'), offset: 3 }];
  for (const width of [320, 700]) {
    const l = layout([...quarters(4), ...marks, ...rests(1), ...quarters(4)], width);
    const all = lines(l).flat();
    expect(all).toHaveLength(2);
    for (const pin of all) expect(pin.length).toBeGreaterThan(LEAST - 0.1);
  }
});
