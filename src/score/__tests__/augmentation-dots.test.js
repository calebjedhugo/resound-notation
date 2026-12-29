/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const SP = 20;
const HEAD = 23.6; // a black or hollow notehead, in px
const n = (pitch, length, stem, more = {}) => ({ pitch, length, ...(stem ? { stem } : {}), ...more });
const dotted = (pitch, length, stem, more = {}) => n(pitch, length, stem, { dotted: true, ...more });

/** Heads and dots of one treble staff, left to right; `pos` counts half spaces up from the middle line. */
const draw = (timeSignature, voices, width = 600) => {
  const el = document.createElement('div');
  el.innerHTML = new ScoreRenderer().toSvg({
    timeSignature,
    voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })),
  }, width);
  const all = (selector) => [...el.querySelectorAll(selector)]
    .map((u) => ({ x: Number(u.getAttribute('x')), pos: Math.round(4 - Number(u.getAttribute('y')) / (SP / 2)) }))
    .sort((a, b) => a.x - b.x || b.pos - a.pos);
  return { heads: all('.note-head'), dots: all('.augmentation-dot') };
};
const headAt = ({ heads }, pos) => heads.find((h) => h.pos === pos);
/** White between a head and a dot, in staff spaces. */
const gap = (head, dot) => (dot.x - head.x - HEAD) / SP;

describe('a dot stands beside its own head', () => {
  test('in a second, a dotted head goes right of the undotted one that its dot would stand behind', () => {
    const score = draw([3, 8], [[dotted('A4', '1/4', 'up')], [n('G4', '1/4', 'down'), n('G4', '1/8', 'down')]]);
    const [own, other] = [headAt(score, -1), headAt(score, -2)];
    expect(own.x).toBeGreaterThan(other.x + HEAD - 5);
    expect(score.dots).toHaveLength(1);
    expect(score.dots[0].pos).toBe(-1);
    expect(gap(own, score.dots[0])).toBeCloseTo(0.35, 1);
  });

  test('a dotted head on a line stays left: its dot passes over the other head', () => {
    const score = draw([3, 8], [[dotted('G4', '1/4', 'up')], [n('F4', '1/4', 'down'), n('F4', '1/8', 'down')]]);
    const [own, other] = [headAt(score, -2), headAt(score, -3)];
    expect(own.x).toBeLessThan(other.x);
    expect(score.dots[0].pos).toBe(-1);
    expect(gap(own, score.dots[0])).toBeCloseTo(0.35, 1);
  });

  test('two single dotted heads a second apart have both dots in one column', () => {
    const pair = (upper, lower) => draw([3, 4], [[dotted(upper, '1/2', 'up')], [dotted(lower, '1/2', 'down')]]);
    const inSpace = pair('A4', 'G4');
    inSpace.dots.forEach((d) => expect(gap(headAt(inSpace, -2), d)).toBeCloseTo(0.35, 1));
    const onLine = pair('G4', 'F4');
    expect(onLine.dots.map((d) => d.pos)).toEqual([-1, -3]);
    onLine.dots.forEach((d) => expect(gap(headAt(onLine, -3), d)).toBeCloseTo(0.35, 1));
  });

  test('over a chord with a second the other voice keeps its own column of dots', () => {
    const score = draw([3, 4], [[dotted('G4', '1/2', 'up')], [[dotted('D4', '1/2', 'down'), dotted('F4', '1/2', 'down')]]]);
    expect(gap(headAt(score, -2), score.dots.find((d) => d.pos === -1))).toBeCloseTo(0.35, 1);
  });

  test.each([375, 1000])('dots stand beyond the stem of a note between the notes of their chord (%i px)', (width) => {
    const score = draw([3, 4], [[[dotted('F4', '1/2', 'none'), dotted('E5', '1/2', 'none')]], [dotted('A4', '1/2', 'down')]], width);
    const between = headAt(score, -1);
    expect(between.x).toBeGreaterThan(headAt(score, 3).x + HEAD);
    expect(score.dots.map((d) => d.pos).sort()).toEqual([-1, -3, 3].sort());
    score.dots.forEach((d) => expect(gap(between, d)).toBeCloseTo(0.35, 1));
  });

  test.each([375, 600, 1000])('a second in the other voice far above leaves the dot alone (%i px)', (width) => {
    const score = draw([3, 4], [[[n('E5', '1/4', 'up'), n('F5', '1/4', 'up')], n('B4', '1/4', 'up'), n('B4', '1/4', 'up')], [dotted('E4', '1/2', 'down')]], width);
    expect(gap(headAt(score, -4), score.dots[0])).toBeCloseTo(0.35, 1);
  });
});

describe('the space of a dot', () => {
  const lower = (stem) => draw([3, 4], [
    [n('D5', '1/4', 'up'), n('D5', '1/4', 'up'), n('D5', '1/4', 'up')],
    [dotted('E4', '1/2', stem)],
  ]).dots.map((d) => d.pos);

  test('below the line for a lower voice with its stem down', () => expect(lower('down')).toEqual([-5]));

  test('above the line for a lower voice with its stem up', () => {
    const score = draw([4, 4], [
      [{ rest: true, length: '1/2' }, n('D5', '1/4', 'up'), n('D5', '1/4', 'up')],
      [dotted('E4', '1/2', 'up'), n('E4', '1/4', 'down')],
    ]);
    expect(score.dots.map((d) => d.pos)).toEqual([-3]);
  });

  test('a cluster has one dot in each space, none twice', () => {
    const { dots } = draw([3, 4], [[['C5', 'D5', 'E5', 'F5', 'G5', 'A5'].map((p) => dotted(p, '1/2'))]]);
    expect(dots.map((d) => d.pos)).toEqual([7, 5, 3, 1, -1]);
  });
});

describe('the end of a column of dots', () => {
  const lowest = (...pitches) => draw([3, 4], [
    [n('D5', '1/4', 'up'), n('D5', '1/4', 'up'), n('D5', '1/4', 'up')],
    [pitches.map((p) => dotted(p, '1/2', 'down'))],
  ]).dots.map((d) => d.pos);

  test('no dot is farther than a space from its head', () => {
    expect(lowest('E4', 'F4', 'A4')).toEqual([-1, -3, -5]);
    expect(lowest('C4', 'D4', 'F4', 'G4')).toEqual([-3, -5, -7]);
  });
});

describe('double dots', () => {
  test.each([375, 600, 1000])('stand a space apart, clear of each other and of the next note (%i px)', (width) => {
    const double = n('A4', '1/4', null, { dotted: 2 });
    const { heads, dots } = draw([4, 4], [[double, n('A4', '1/16'), double, n('A4', '1/16')]], width);
    expect(dots).toHaveLength(4);
    [0, 2].forEach((i) => {
      expect((dots[i + 1].x - dots[i].x) / SP).toBeCloseTo(0.95, 1);
      expect(heads[i + 1].x - dots[i + 1].x - 8).toBeGreaterThan(3);
    });
  });
});
