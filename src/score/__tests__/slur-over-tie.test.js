/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const SP = 20;
const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const slur = (type) => ({ slurs: { id: 1, type } });
const song = (notes) => ({ timeSignature: [5, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }] });

const cubic = ([a, b, c, d], t) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
const draw = (notes, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(song(notes), width);
  const [slur, tie] = ['.slur', '.tie'].map((css) => {
    const v = div.querySelector(css).getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const points = Array.from({ length: 201 }, (_, i) => [cubic([v[0], v[2], v[4], v[6]], i / 200), cubic([v[1], v[3], v[5], v[7]], i / 200)]);
    return { x0: v[0], y0: v[1], x1: v[6], y1: v[7], up: v[3] < v[1], at: (x) => points.reduce((p, q) => (Math.abs(q[0] - x) < Math.abs(p[0] - x) ? q : p))[1] };
  });
  // How far outside the tie the slur lies, in staff spaces, at a part of the tie's length.
  const gap = (k) => { const x = tie.x0 + k * (tie.x1 - tie.x0); return (tie.up ? 1 : -1) * (tie.at(x) - slur.at(x)) / SP; };
  return { slur, tie, gap, tip: (end) => (tie.up ? 1 : -1) * (tie[end] - slur[end]) / SP, heads: [...div.querySelectorAll('.note-head')].map((h) => ({ x: Number(h.getAttribute('x')), y: Number(h.getAttribute('y')) })) };
};

const into = (pitch, before, extra = {}) => [n(before, '1/4', { ...slur('start'), ...extra }), n(pitch, '1/2', { dotted: true, tie: 'start' }), n(pitch, '1/4', { tie: 'stop', ...slur('stop') })];
const outOf = (pitch, after, extra = {}) => [n(pitch, '1/2', { dotted: true, tie: 'start', ...slur('start'), ...extra }), n(pitch, '1/4', { tie: 'stop' }), n(after, '1/4', { ...slur('stop') })];

describe('a slur that shares a note with a tie', () => {
  test.each([
    ['ends with it, above', into('B5', 'A5'), 1, 260],
    ['ends with it, above', into('B5', 'A5'), 1, 320],
    ['ends with it, below', into('D4', 'E4'), 1, 260],
    ['ends with it, below', into('D4', 'E4'), 1, 320],
    ['starts with it, above', outOf('B5', 'A5'), 0, 260],
    ['starts with it, above', outOf('B5', 'A5'), 0, 320],
    ['starts with it, below', outOf('D4', 'E4'), 0, 260],
    ['starts with it, below', outOf('D4', 'E4'), 0, 320],
  ])('nests close round the tie (%s, %#)', (_, notes, end, width) => {
    const { slur, tie, gap, tip } = draw(notes, width);
    expect(slur.up).toBe(tie.up);
    expect(tip(end ? 'y1' : 'y0')).toBeGreaterThan(0.15);
    expect(tip(end ? 'y1' : 'y0')).toBeLessThan(0.4);
    // Near the shared note it runs almost parallel, over the middle it lies about a space off.
    expect(gap(end ? 0.85 : 0.15)).toBeGreaterThan(0.3);
    expect(gap(end ? 0.85 : 0.15)).toBeLessThan(0.75);
    expect(gap(0.5)).toBeGreaterThan(0.5);
    expect(gap(0.5)).toBeLessThan(1.25);
    for (let k = 0.05; k < 0.96; k += 0.05) expect(gap(k)).toBeGreaterThan(0.25);
  });

  test.each([500, 700, 900])('it keeps that distance also where it falls so far that no modest bow will do (%i px)', (width) => {
    const { gap } = draw([n('E6', '1/2', { tie: 'start', ...slur('start') }), n('E6', '1/4', { tie: 'stop' }), n('C5', '1/4'), n('C5', '1/4', slur('stop'))], width);
    for (const k of [0.2, 0.4, 0.5, 0.6, 0.8]) expect(gap(k)).toBeGreaterThan(0.5);
  });

  test('it also starts between the tie and an accent', () => {
    const { slur, gap, heads: [head] } = draw(outOf('B5', 'A5', { articulation: 'accent' }), 700);
    expect(head.y - slur.y0).toBeLessThan(1.3 * SP);
    expect(gap(0.15)).toBeGreaterThan(0.25);
  });

  test('under a tenuto and an accent there is no room for it beside the tie: it goes outside them', () => {
    const { slur, heads: [head] } = draw(outOf('B5', 'E5', { articulation: ['accent', 'tenuto'] }), 500);
    expect(head.y - slur.y0).toBeGreaterThan(2 * SP);
  });

  test('a tie inside it that shares no note with it keeps the usual distance', () => {
    const { gap } = draw([n('A5', '1/4', { ...slur('start') }), n('B5', '1/2', { dotted: true, tie: 'start' }), n('B5', '1/8', { tie: 'stop' }), n('A5', '1/8', { ...slur('stop') })], 700);
    expect(gap(0.5)).toBeGreaterThan(0.7);
  });

  test.each([400, 500, 700])('a tie that shares no note with it is as far from it where no modest bow will do (%i px)', (width) => {
    const { gap } = draw([n('C5', '1/8', slur('start')), n('C5', '1/8'), n('E6', '1/2', { tie: 'start' }), n('E6', '1/4', { tie: 'stop' }), n('C5', '1/8'), n('C5', '1/8', slur('stop'))], width);
    for (const k of [0.2, 0.4, 0.5, 0.6, 0.8]) expect(gap(k)).toBeGreaterThan(0.5);
  });

  test('the longer it is, the higher it arches over ties', () => {
    const over = (width) => draw([n('A5', '1/4', slur('start')), n('B5', '1/2', { dotted: true, tie: 'start' }), n('B5', '1/4', { tie: 'stop', ...slur('stop') })], width);
    const depth = ({ slur: c }) => ((c.y0 + c.y1) / 2 - c.at((c.x0 + c.x1) / 2)) / SP;
    const [short, long, longest] = [260, 500, 1000].map(over);
    expect(depth(long)).toBeGreaterThan(depth(short) + 0.4);
    expect(depth(longest)).toBeGreaterThan(depth(long) + 0.4);
    expect(depth(longest)).toBeLessThan(4);
  });

  test('it starts under a tenuto and an accent if the tie is on later notes', () => {
    const { slur: arc, heads: [head] } = draw([n('E5', '1/4', { articulation: ['accent', 'tenuto'], ...slur('start') }), n('C6', '1/4', { tie: 'start' }), n('C6', '1/2', { tie: 'stop' }), n('C6', '1/4', slur('stop'))], 700);
    expect(head.y - arc.y0).toBeLessThan(1.5 * SP);
  });
});
