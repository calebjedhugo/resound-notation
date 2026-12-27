/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const SP = 20;
const WIDTHS = [320, 375, 1000];
const num = (el, a) => Number(el.getAttribute(a));
const rest = (length) => ({ length, hidden: true });
/** A beamed group: [pitch, length, extra] each. */
const beam = (...notes) => notes.map(([pitch, length = '1/16', extra = {}], i) => ({
  pitch, length, beam: i === 0 ? 'start' : i === notes.length - 1 ? 'end' : 'continue', ...extra,
}));
const toLower = { staffShift: 1 };
const toUpper = { staffShift: -1 };
const full = [rest('1/1')];
const piano = (right, left = full, others = []) => ({
  timeSignature: [4, 4],
  staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
  voices: [
    { id: 'r', staff: 'r', clef: 'treble', keySignature: 'C', notes: right },
    { id: 'l', staff: 'l', clef: 'bass', keySignature: 'C', notes: left },
    ...others,
  ],
});

/** The strokes and stems of the beams between the staves, left to right, in the system's coordinates. */
const draw = (song, width = 1000) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const outside = (query) => [...div.querySelectorAll(query)].filter((el) => !el.closest('.staff'));
  const strokes = outside('.beam').map((b) => {
    const v = b.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    return { x0: v[0], x1: v[2], low: [v[1], v[3]], high: [v[1] + v[4], v[3] + v[4]], rise: (v[1] - v[3]) / SP };
  });
  const stems = outside('line').filter((l) => num(l, 'x1') === num(l, 'x2')).map((l) => ({ x: num(l, 'x1'), head: num(l, 'y1'), tip: num(l, 'y2') }))
    .filter((l) => strokes.some((s) => l.x > s.x0 - 1 && l.x < s.x1 + 1)).sort((a, b) => a.x - b.x);
  return { strokes, stems, div };
};
/** How far a stroke lies under the main beam, which is drawn first. */
const under = ({ strokes: [main, ...others] }) => others.map((s) => {
  const slope = (main.low[1] - main.low[0]) / (main.x1 - main.x0);
  return Math.round(((s.low[0] - main.low[0] - slope * (s.x0 - main.x0)) / SP) * 100) / 100;
});

describe('further beams between the staves', () => {
  test.each(WIDTHS)('those of notes from one staff lie on their stems\' side at %i px', (width) => {
    // Two sixteenths from below, then two from above.
    const group = beam(['C3', '1/16', toLower], ['E3', '1/16', toLower], ['D4', '1/16', { beamBreak: 1 }], ['C4']);
    const drawn = draw(piano([...group, rest('1/4'), rest('1/2')]), width);
    expect(under(drawn)).toEqual([0.75, -0.75]);
  });

  test.each(WIDTHS)('a hook hangs on its own stem\'s side at %i px', (width) => {
    const low = draw(piano([...beam(['C3', '1/16', toLower], ['D4', '3/16']), rest('1/4'), rest('1/2')]), width);
    expect(under(low)).toEqual([0.75]);
    const high = draw(piano([...beam(['D4', '1/16'], ['C3', '3/16', toLower]), rest('1/4'), rest('1/2')]), width);
    expect(under(high)).toEqual([-0.75]);
  });

  test('one that joins both staves lies under the beam of the right hand and over that of the left', () => {
    const fill = [rest('1/4'), rest('1/2')];
    for (const first of [0, 1]) { // whichever staff the group starts on
      const right = [['D4'], ['C3', '1/16', toLower], ['E4'], ['E3', '1/16', toLower]];
      const left = [['D4', '1/16', toUpper], ['C3'], ['E4', '1/16', toUpper], ['E3']];
      const turned = (list) => (first ? [...list].reverse() : list);
      expect(under(draw(piano([...beam(...turned(right)), ...fill])))).toEqual([0.75]);
      expect(under(draw(piano(full, [...beam(...turned(left)), ...fill])))).toEqual([-0.75]);
    }
  });

  test('a stated stem turns it to the other side', () => {
    const fill = [rest('1/4'), rest('1/2')];
    expect(under(draw(piano([...beam(['D4', '1/16', { stem: 'down' }], ['C3', '1/16', toLower], ['E4'], ['E3', '1/16', toLower]), ...fill])))).toEqual([-0.75]);
    expect(under(draw(piano(full, [...beam(['D4', '1/16', toUpper], ['C3', '1/16', { stem: 'up' }], ['E4', '1/16', toUpper], ['E3']), ...fill])))).toEqual([0.75]);
  });

  /** Each stem's tip, left to right: how far it is from the lower and from the upper edge of a stroke, in spaces. */
  const reach = (stems, stroke) => stems.map(({ x, tip }) => {
    const along = (x - stroke.x0) / (stroke.x1 - stroke.x0);
    return [stroke.low, stroke.high].map(([a, b]) => (tip - a - (b - a) * along) / SP);
  });

  test.each(WIDTHS)('stems from either staff run through all of them to the outermost at %i px', (width) => {
    for (const length of ['1/16', '1/32']) {
      const { strokes, stems } = draw(piano([...beam(['D4', length], ['C3', length, toLower], ['E4', length], ['G3', length, toLower]), rest('1/4'), rest('1/2')]), width);
      expect(strokes).toHaveLength(length === '1/16' ? 2 : 3);
      expect(stems).toHaveLength(4);
      const lowest = reach(stems, strokes[strokes.length - 1]);
      const highest = reach(stems, strokes[0]);
      stems.forEach(({ head, tip }, i) => {
        expect(Math.abs(tip - head)).toBeGreaterThanOrEqual(2 * SP);
        expect(tip > head).toBe(i % 2 === 0);
        expect(i % 2 ? highest[i][1] : lowest[i][0]).toBeCloseTo(0, 1);
      });
    }
  });

  test.each(WIDTHS)('a stem ends at the main beam where the further ones are not its own at %i px', (width) => {
    // A hook under the beam on the first note, a pair of sixteenths over it, then an eighth from below.
    const { strokes: [main], stems } = draw(piano([...beam(['C3', '1/16', toLower], ['D4', '1/8'], ['E4', '1/16'], ['F4', '1/16'], ['C3', '1/8', toLower]), rest('1/2')]), width);
    const tips = reach(stems, main);
    expect(stems).toHaveLength(5);
    [1, 2, 3].forEach((i) => expect(tips[i][0]).toBeCloseTo(0, 1));
    [0, 4].forEach((i) => expect(tips[i][1]).toBeCloseTo(0, 1));
  });

  test.each(WIDTHS)('nor does a stem run on to the strokes of a tremolo at %i px', (width) => {
    const pair = [['E3', 'start'], ['C5', 'stop']].map(([pitch, type]) => ({ pitch, length: '1/2', tremolo: { strokes: 3, type } }));
    const { div } = draw(piano(full, [pair[0], { ...pair[1], ...toUpper }]), width);
    const bars = [...div.querySelectorAll('path.tremolo')].map((b) => b.getAttribute('d').match(/-?[\d.]+/g).map(Number));
    expect(bars).toHaveLength(3);
    const [[x0, left, x1, right, thick]] = bars; // the main one, first; its lower edge
    const stem = (x) => [...div.querySelectorAll('line')].find((l) => num(l, 'x1') === num(l, 'x2') && Math.abs(num(l, 'x1') - x) < 3 && !l.closest('.staff'));
    expect(Math.abs(num(stem(x0), 'y2') - left - thick)).toBeLessThan(1);
    expect(Math.abs(num(stem(x1), 'y2') - right)).toBeLessThan(1);
  });
});

describe('the slope of a beam between the staves', () => {
  const slope = (notes) => draw(piano([...beam(...notes), rest('1/2')])).strokes[0].rise;
  const low = (pitch) => [pitch, '1/8', toLower];
  const high = (pitch) => [pitch, '1/8'];

  test('it follows the notes, by half a space at most', () => {
    expect(slope([high('F4'), low('E3')])).toBeCloseTo(-0.5, 1);
    expect(slope([high('C4'), low('A3')])).toBeCloseTo(0.5, 1);
    expect(slope([low('A2'), high('A4')])).toBeCloseTo(0.25, 1);
    expect(slope([low('A3'), high('C4')])).toBeCloseTo(-0.25, 1);
  });

  test('it is level where an inner note is as near to the beam as the ends', () => {
    expect(slope([low('C3'), high('A4'), high('A4')])).toBeCloseTo(0, 2);
    expect(slope([high('E4'), low('C3'), high('G4'), low('C3')])).toBeCloseTo(0, 2);
  });
});

test.each(WIDTHS)('a flagged note beside the beam does not touch it at %i px', (width) => {
  const other = { id: 'x', staff: 'l', clef: 'bass', keySignature: 'C', notes: [{ pitch: 'E3', length: '1/8', stem: 'up' }, rest('1/8'), rest('1/4'), rest('1/2')] };
  const { strokes: [main], div } = draw(piano(full, [...beam(['B3', '1/8', toUpper], ['G2', '1/8']), rest('1/4'), rest('1/2')], [other]), width);
  const flag = div.querySelector('.flag');
  const down = Number(flag.closest('.staff').getAttribute('transform').match(/translate\(0 (-?[\d.]+)/)[1]);
  expect(num(flag, 'y') + down - Math.max(...main.low)).toBeGreaterThanOrEqual(0.25 * SP);
});

test('the part of such a beam that a line break leaves on one staff lies at the ends of its stems', () => {
  const [d, c, low, lower] = beam(['D4', '1/8'], ['C4', '1/8'], ['C3', '1/8', toLower], ['D3', '1/8', toLower]);
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0, 1] }).toSvg(piano([rest('1/2'), rest('1/4'), d, c, low, lower, rest('1/4'), rest('1/2')], [...full, ...full]), 1000);
  const groups = [...div.querySelectorAll('.beam-group')];
  expect(groups).toHaveLength(2);
  const heads = [...div.querySelectorAll('.note-head')].map((h) => num(h, 'x'));
  groups.forEach((g, i) => {
    const hangs = i === 0;
    [...g.querySelectorAll('.note-stem')].forEach((l, j) => {
      expect(num(l, 'y2') > num(l, 'y1')).toBe(hangs);
      expect(num(l, 'x1') - heads[2 * i + j] < 12).toBe(hangs); // left of a hanging note, right of a standing one
    });
  });
});
