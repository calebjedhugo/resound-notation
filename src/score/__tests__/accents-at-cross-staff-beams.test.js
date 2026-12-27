/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const SP = 20;
const WIDTHS = [320, 375, 1000];
const num = (el, a) => Number(el.getAttribute(a));
const hidden = [{ length: '1/1', hidden: true }];
const accent = { articulation: ['accent'] };
const both = { articulation: ['accent', 'tenuto'] };
const slur = (type) => ({ slurs: { id: 1, type } });
/** Pairs of eighths, each beamed from a note of the right hand to one of the left. */
const pairs = (...notes) => notes.flatMap(([pitch, extra = accent, low = {}]) => [
  { pitch, length: '1/8', beam: 'start', ...extra }, { pitch: 'C3', length: '1/8', beam: 'end', staffShift: 1, ...low },
]);
const piano = (right, left = hidden) => ({
  timeSignature: [4, 4],
  staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
  voices: [
    { id: 'r', staff: 'r', clef: 'treble', keySignature: 'C', notes: right },
    { id: 'l', staff: 'l', clef: 'bass', keySignature: 'C', notes: left },
  ],
});

/** Marks and heads of one hand, left to right, the staff's lines at 0 to 80; and the slurs in the system's coordinates. */
const draw = (song, width = 1000, hand = 0) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const staff = div.querySelectorAll('.staff')[hand];
  const top = Number(staff.getAttribute('transform').match(/translate\(\S+ (-?[\d.]+)\)/)[1]);
  const glyphs = (css) => [...staff.querySelectorAll(css)].map((el) => {
    const name = el.getAttribute('href').replace('#rs-', '');
    const b = box(name);
    return { name, x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: num(el, 'y') + b.y0, y1: num(el, 'y') + b.y1 };
  }).sort((a, b) => a.x0 - b.x0);
  const slurs = [...div.querySelectorAll('.slur')].map((el) => {
    const [xa, ya, x1, y1, x2, y2, xz, yz] = el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const mix = (t, a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
    const down = el.closest('.staff') ? 0 : top;
    return Array.from({ length: 101 }, (_, i) => ({ x: mix(i / 100, xa, x1, x2, xz), y: mix(i / 100, ya, y1, y2, yz) - down }));
  });
  const marks = glyphs('.articulation');
  return { accents: marks.filter((m) => /^accent/.test(m.name)), tenutos: marks.filter((m) => /^tenuto/.test(m.name)), heads: glyphs('.note-head'), slurs };
};
const gaps = ({ accents, heads }) => accents.map((m, i) => (heads[i].y0 - m.y1) / SP);
const outside = (m) => m.y1 < 0 || m.y0 > 80;

describe('an accent at a beam between two staves', () => {
  test.each(WIDTHS)('stands at a head in the far space of the staff or beyond, at %i px', (width) => {
    for (const pitch of ['F4', 'E4', 'D4', 'C4', 'B3']) {
      const d = draw(piano(pairs([pitch])), width);
      expect(gaps(d)).toEqual([expect.closeTo(0.4, 1)]);
    }
  });

  test('stands outside the staff over a higher note', () => {
    for (const pitch of ['G4', 'B4', 'D5']) expect(draw(piano(pairs([pitch]))).accents.every(outside)).toBe(true);
  });

  test('stands between the staff and the ledger line of a note farther out', () => {
    const [mark] = draw(piano(pairs(['G3']))).accents;
    expect(mark.y1).toBeLessThan(80 + SP);
    expect(mark.y1).toBeGreaterThan(80);
  });

  test('stands under the head in the left hand', () => {
    const left = [{ pitch: 'B3', length: '1/8', beam: 'start', ...accent }, { pitch: 'B4', length: '1/8', beam: 'end', staffShift: -1 }];
    const { accents: [mark], heads: [head] } = draw(piano(hidden, left), 1000, 1);
    expect(mark.y0 - head.y1).toBeCloseTo(0.4 * SP, 0);
  });

  test('with an ordinary beam stays outside the staff', () => {
    const { accents } = draw(piano([{ pitch: 'F4', length: '1/8', beam: 'start', stem: 'down', ...accent }, { pitch: 'G4', length: '1/8', beam: 'end', stem: 'down' }]));
    expect(accents.every(outside)).toBe(true);
  });
});

describe('the accents of one bar at such beams go together', () => {
  test.each([
    ['at the heads if half of the notes lie so far', ['F4', 'A4'], false],
    ['at the head if one lies wholly beyond the staff', ['A4', 'A4', 'D4'], false],
    ['outside if most lie higher', ['A4', 'A4', 'F4'], true],
  ])('%s', (_, pitches, out) => {
    const d = draw(piano(pairs(...pitches.map((p) => [p]))));
    expect(d.accents).toHaveLength(pitches.length);
    expect(d.accents.map(outside)).toEqual(pitches.map(() => out));
    if (!out) gaps(d).forEach((gap) => expect(gap).toBeCloseTo(0.4, 1));
  });
});

describe('an accent with a tenuto there', () => {
  test.each(['F4', 'E4', 'D4', 'B3'])('stands at the head too, the tenuto in a space: %s', (pitch) => {
    const { accents: [top], tenutos: [line], heads: [head] } = draw(piano(pairs([pitch, both])));
    expect(((line.y0 + line.y1) / 2 / SP) % 1).toBeCloseTo(0.5, 1);
    expect(line.y1).toBeLessThan(head.y0);
    expect(head.y0 - line.y1).toBeLessThan(1.2 * SP);
    expect(line.y0 - top.y1).toBeCloseTo(0.15 * SP, 0);
  });

  test('stays outside over the start of a slur, and keeps the bar in one row', () => {
    const { accents, tenutos } = draw(piano(pairs(['D4', { ...both, ...slur('start') }, slur('stop')], ['D4'])));
    expect(accents).toHaveLength(2);
    expect([...accents, ...tenutos].every(outside)).toBe(true);
  });
});

describe('an accent with a tenuto beside a bar where such a stack starts a slur', () => {
  const figure = (pitch) => pairs([pitch, { ...both, ...slur('start') }, slur('stop')], ['C5', {}], ['C5', {}], ['C5', {}]);
  const lone = (extra) => pairs(['C4', extra], ['C5', {}], ['C5', {}], ['C5', {}]);
  const out = (notes, width) => draw(piano(notes), width).accents.map(outside);

  test.each([...WIDTHS, 180])('stays outside like it, also over a line break, at %i px', (width) => {
    const systems = (notes) => { const div = document.createElement('div'); div.innerHTML = new ScoreRenderer().toSvg(piano(notes), width); return div.querySelectorAll('.system').length; };
    if (width === 180) expect(systems([...figure('C4'), ...lone(both)])).toBe(2);
    for (const notes of [[...figure('C4'), ...lone(both)], [...lone(both), ...figure('C4')]]) {
      const div = document.createElement('div');
      div.innerHTML = new ScoreRenderer().toSvg(piano(notes), width);
      const marks = [...div.querySelectorAll('.articulation')].map((el) => num(el, 'y') + box(el.getAttribute('href').replace('#rs-', '')).y1);
      expect(marks).toHaveLength(4);
      marks.forEach((y) => expect(y).toBeLessThan(0));
    }
  });

  test('goes to its head if it is an accent alone, two bars off, or if the other stands over a higher note', () => {
    expect(out([...figure('C4'), ...lone(accent)])).toEqual([true, false]);
    expect(out([...figure('C4'), ...lone({}), ...lone(both)])).toEqual([true, false]);
    expect(out([...figure('G4'), ...lone(both)])).toEqual([true, false]);
  });
});

test.each(WIDTHS)('a slur that starts under such an accent leaves it free at %i px', (width) => {
  const { accents: [mark], heads: [head], slurs: [curve] } = draw(piano(pairs(['D4', { ...accent, ...slur('start') }, slur('stop')])), width);
  expect(head.y0 - mark.y1).toBeCloseTo(0.4 * SP, 0);
  // Under the closed end of an accent there is room.
  const cut = curve.some(({ x, y }) => x > mark.x0 && x < mark.x1 && y > mark.y0 && y < mark.y1 - ((x - mark.x0) / (mark.x1 - mark.x0)) * 0.4 * (mark.y1 - mark.y0));
  expect(cut).toBe(false);
});
