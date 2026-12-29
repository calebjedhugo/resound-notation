/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box, SP } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const [MIDDLE, LIFT] = [40, 3 * SP]; // the usual height of a rest and how far the rests of two voices are from it
const n = (pitch, length = '1/4', extra = {}) => ({ pitch, length, ...extra });
const rest = (length = '1/4', extra = {}) => ({ length, ...extra });
const wholeBar = (extra = {}) => rest('1/1', { fullMeasure: true, ...extra });
const song = (...voices) => ({
  timeSignature: [4, 4],
  voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })),
});

const draw = (music, width = 900) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(music, width);
  // A small glyph has its place in a transform.
  const num = (el, a) => Number(el.getAttribute(a) ?? el.getAttribute('transform').match(/-?[\d.]+/g)[a === 'x' ? 0 : 1]);
  const inkOf = (el) => {
    const b = box(el.getAttribute('href').replace('#rs-', ''));
    return { x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: num(el, 'y') + b.y0, y1: num(el, 'y') + b.y1 };
  };
  const rests = [...div.querySelectorAll('.rest')].map((el) => ({ y: num(el, 'y'), beat: num(el, 'data-beat'), ...inkOf(el) })).sort((a, b) => a.beat - b.beat || a.y - b.y);
  const heads = [...div.querySelectorAll('.note-head')].map(inkOf);
  const stems = [...div.querySelectorAll('.note-stem')].map((el) => {
    const ys = [num(el, 'y1'), num(el, 'y2')];
    return { x0: num(el, 'x1'), x1: num(el, 'x1'), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  return { rests, heads, stems, svg: div };
};
const heights = (music, width) => draw(music, width).rests.map((r) => r.y);
const touch = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const clear = ({ rests, heads, stems }) => rests.every((r) => ![...heads, ...stems].some((k) => touch(r, k)));

describe('rests of two voices on a staff', () => {
  test.each(['1/2', '1/4', '1/8', '1/16'])('%s rests stand three spaces above and below the usual height', (length) => {
    const fill = { '1/2': ['1/2'], '1/4': ['1/4', '1/2'], '1/8': ['1/8', '1/4', '1/2'], '1/16': ['1/16', '1/16', '1/8', '1/4', '1/2'] }[length];
    const notes = (pitch) => fill.map((v) => n(pitch, v));
    expect(heights(song([rest(length), ...notes('B4')], [n('B4', '1/1')]))).toEqual([MIDDLE - LIFT]);
    expect(heights(song([n('B4', '1/1')], [rest(length), ...notes('B4')]))).toEqual([MIDDLE + LIFT]);
  });

  test('a rest of the whole bar too, whichever voice has it', () => {
    const melody = [n('B4'), n('B4'), n('B4'), n('B4')];
    expect(heights(song([wholeBar()], melody))).toEqual([20 - LIFT]);
    expect(heights(song(melody, [wholeBar()]))).toEqual([20 + LIFT]);
  });

  test('both voices print a rest where they rest together', () => {
    const line = [n('B4'), rest(), n('B4', '1/2')];
    expect(heights(song(line, line))).toEqual([MIDDLE - LIFT, MIDDLE + LIFT]);
  });

  test('voices that rest for the whole bar share one rest at the usual height', () => {
    expect(heights(song([wholeBar()], [wholeBar()]))).toEqual([20]);
  });

  test('a third voice, a cue and a rest inside a beam keep the usual height', () => {
    const long = [n('E6', '1/1')];
    expect(heights(song(long, [n('E3', '1/1')], [rest(), n('B4'), n('B4', '1/2')]))).toEqual([MIDDLE]);
    expect(heights(song(long, [rest('1/4', { cue: true }), n('E4', '1/4', { cue: true }), n('E4', '1/2', { cue: true })]))).toEqual([MIDDLE]);
    const beamed = [n('E4', '1/8', { beam: 'start' }), rest('1/8', { beam: 'continue' }), n('E4', '1/8', { beam: 'end' }), n('E4', '1/8'), n('E4', '1/2')];
    expect(heights(song(long, beamed))).toEqual([MIDDLE]);
  });

  test('notes that begin later do not push a rest away', () => {
    const later = [n('B4'), n('C6', '1/4', { stem: 'down' }), n('E6', '1/2')];
    expect(heights(song([rest('1/1')], later))).toEqual([20 - LIFT]);
  });

  test.each(WIDTHS)('a rest steps by whole spaces clear of the other voice in its column (%i px)', (width) => {
    const up = draw(song([rest(), n('E6'), n('E6', '1/2')], [n('A5', '1/1')]), width);
    const down = draw(song([n('D4', '1/1')], [rest(), n('D4'), n('D4', '1/2')]), width);
    for (const [picture, side] of [[up, -1], [down, 1]]) {
      const steps = (side * (picture.rests[0].y - MIDDLE) - LIFT) / SP;
      expect(steps).toBeGreaterThan(0);
      expect(steps).toBe(Math.round(steps));
      expect(clear(picture)).toBe(true);
    }
  });

  test.each(WIDTHS.flatMap((width) => ['A5', 'C6', 'E6'].map((high) => [high, width])))('a rest leaves a slur of the other voice up to %s (%i px)', (high, width) => {
    const slur = (type) => ({ slurs: { id: 1, type, side: 'above' } });
    const group = [n('B4', '1/8', { ...slur('start'), beam: 'start' }), n(high, '1/8', { beam: 'continue' }), n('E4', '1/8', { ...slur('stop'), beam: 'end' })];
    const { rests, svg } = draw(song([rest(), n('G6'), n('G6', '1/2')], [{ tuplet: [3, 2], notes: group }, n('B4'), n('B4', '1/2')]), width);
    const [r] = rests;
    const [x0, y0, x1, y1, x2, y2, x3, y3] = svg.querySelector('.slur').getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const curve = Array.from({ length: 101 }, (_, i) => i / 100).map((t) => {
      const at = (a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;
      return [at(x0, x1, x2, x3), at(y0, y1, y2, y3)];
    });
    expect(curve.some(([x, y]) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1)).toBe(false);
  });
});

describe('a rest with a height of its own', () => {
  test.each([['B4', 40], ['C5', 30], ['E5', 10], ['G5', -10], ['A5', -20], ['E4', 80]])('stands at %s, on a line or between two', (restAt, y) => {
    expect(heights(song([rest('1/4', { restAt }), n('B4'), n('B4', '1/2')], [n('E3', '1/1')]))).toEqual([y]);
    expect(heights(song([rest('1/4', { restAt }), n('B4'), n('B4', '1/2')]))).toEqual([y]);
  });

  test('a whole-bar rest hangs from the line it is given', () => {
    const melody = [n('B4'), n('B4'), n('B4'), n('B4')];
    expect(heights(song(melody, [wholeBar({ restAt: 'C4' })]))).toEqual([100]);
  });

  test.each(WIDTHS)('between the heads of a chord it goes right of the stem at the same height (%i px)', (width) => {
    const half = [[n('E4', '1/2', { stem: 'up' }), n('F5', '1/2', { stem: 'up' })], n('E4', '1/2')];
    const picture = draw(song([rest('1/8', { restAt: 'B4' }), n('B4', '1/8'), n('B4'), n('B4', '1/2')], half), width);
    const [r] = picture.rests;
    const stem = Math.min(...picture.stems.map((s) => s.x0));
    expect(r.y).toBe(MIDDLE);
    expect(r.x0 - stem).toBeGreaterThanOrEqual(0.3 * SP);
    expect(clear(picture)).toBe(true);
  });
});
