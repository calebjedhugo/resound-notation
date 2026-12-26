/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const start = (side) => ({ slurs: { id: 1, type: 'start', side } });
const stop = { slurs: { id: 1, type: 'stop' } };
const n = (pitch, length, stem, extra = {}) => ({ pitch, length, stem, ...extra });
const up = (pitch, length = '1/4', extra) => n(pitch, length, 'up', extra);
const down = (pitch, length = '1/4', extra) => n(pitch, length, 'down', extra);
const two = (upper, lower) => ({
  timeSignature: [4, 4],
  voices: [{ id: 'a', notes: upper }, { id: 'b', notes: lower }].map((v) => ({ staff: 's', part: 'P1', clef: 'treble', keySignature: 'C', ...v })),
});

/** Slurs and noteheads of each line, left to right. */
const draw = (song, width = 700, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(song, width);
  const num = (el, a) => Number(el.getAttribute(a));
  return [...div.querySelectorAll('.system')].map((sys) => ({
    heads: [...sys.querySelectorAll('.note-head')].map((h) => ({ x: num(h, 'x') + 12, y: num(h, 'y') })).sort((a, b) => a.x - b.x || a.y - b.y),
    stems: [...sys.querySelectorAll('.note-stem')].map((l) => ({ x: num(l, 'x1'), y0: Math.min(num(l, 'y1'), num(l, 'y2')), y1: Math.max(num(l, 'y1'), num(l, 'y2')) })),
    slurs: [...sys.querySelectorAll('.slur')].map((p) => {
      const v = p.getAttribute('d').match(/-?[\d.]+/g).map(Number);
      const at = (t) => [0, 1].map((k) => (1 - t) ** 3 * v[k] + 3 * (1 - t) ** 2 * t * v[2 + k] + 3 * (1 - t) * t * t * v[4 + k] + t ** 3 * v[6 + k]);
      return { xa: v[0], ya: v[1], xz: v[6], yz: v[7], points: Array.from({ length: 101 }, (_, i) => at(i / 100)) };
    }),
  }));
};
const meets = (slur, heads) => slur.points.some(([x, y]) => heads.some((h) => ((x - h.x) / 12) ** 2 + ((y - h.y) / 9) ** 2 < 1));
const deepest = (slur) => Math.max(...slur.points.map(([x, y]) => y - (slur.ya + ((slur.yz - slur.ya) * (x - slur.xa)) / (slur.xz - slur.xa))));

describe('slurs from one voice to another', () => {
  test.each([375, 1000])('the start stays at its low note under the note the other voice holds (%i px)', (width) => {
    const song = two([up('A5', '1/2'), up('G5', '1/2', stop)], [down('F4', '1/4', start('above')), down('C5'), down('G4'), down('E4')]);
    const [{ heads, slurs: [slur] }] = draw(song, width);
    const [held, first] = heads;
    expect(first.y - slur.ya).toBeGreaterThan(14);
    expect(first.y - slur.ya).toBeLessThan(26);
    expect(slur.ya).toBeGreaterThan(held.y + 20);
    expect(meets(slur, heads)).toBe(false);
  });

  test('so does the end at a low note that sounds with a note of the first voice', () => {
    const song = two([up('G5', '1/2', start('above')), up('A5', '1/2')], [down('C5'), down('B4'), down('E4', '1/2', stop)]);
    const [{ heads, slurs: [slur] }] = draw(song);
    const last = heads[heads.length - 1];
    expect(last.y - slur.yz).toBeGreaterThan(14);
    expect(last.y - slur.yz).toBeLessThan(26);
  });
});

describe('a slur beside the other voice', () => {
  test('is no deeper for a note of the other voice on its first beat', () => {
    const upper = [up('F4', '1/4', start('below')), up('E4'), up('E4'), up('C4', '1/4', stop)];
    const [alone] = draw(two(upper, [{ length: '1/1', hidden: true }]))[0].slurs;
    const { heads, slurs: [slur] } = draw(two(upper, [down('C4', '1/4'), { length: '1/4', hidden: true }, { length: '1/2', hidden: true }]))[0];
    expect(Math.abs(slur.ya - heads[0].y)).toBeLessThan(26);
    expect(deepest(slur)).toBeLessThan(deepest(alone) + 4);
  });

  test.each([375, 1000])('comes from the line before level and close under its note, over the chord of the other voice (%i px)', (width) => {
    const upper = [up('E4', '1/1', start('below')), up('Ab4', '1/1', stop)];
    const lower = [{ length: '1/1', hidden: true }, ['C#4', 'Bb3', 'G#3'].map((pitch) => down(pitch, '1/1'))];
    const [, { heads, slurs: [half] }] = draw(two(upper, lower), width, { lineBreaks: [0, 1] });
    const own = heads.reduce((a, b) => (b.y < a.y ? b : a));
    expect(half.yz - own.y).toBeLessThan(26);
    expect(half.ya).toBeLessThan(92);
    expect(meets(half, heads.filter((h) => h !== own))).toBe(false);
  });

  test.each([375, 1000])('a slur over the lower note leaves the dotted chord at its left, so that it does not cross the stem (%i px)', (width) => {
    const upper = [['F4', 'Bb4'].map((pitch) => up(pitch, '1/2', { dotted: 1 })), up('C5')];
    const lower = (extra) => [down('E4', '1/4', extra), down('D4', '1/4', extra ? stop : {}), down('C4', '1/2')];
    const [{ heads, stems, slurs: [slur] }] = draw(two(upper, lower(start('above'))), width);
    expect(slur.points.some(([x, y], i, all) => i > 0 && stems.some((t) => t.x > all[i - 1][0] && t.x <= x && y > t.y0 && y < t.y1))).toBe(false);
    expect(heads[0].y).toBeLessThan(80);
    const [plain] = draw(two(upper, lower()), width);
    expect(plain.heads[0].y).toBe(80); // without it the dots stand clear at the right
  });
});
