/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const num = (el, a) => Number(el.getAttribute(a));

const n = (pitch, length, more = {}) => ({ pitch, length, ...more });
const up = (pitch, length, more = {}) => n(pitch, length, { staffShift: -1, ...more }); // printed on the upper staff
const rest = (length) => ({ length });
/** A 2/4 bar for piano: the right hand, and the left hand, whose chords reach over. */
const piano = (right, left, time = [2, 4]) => ({
  timeSignature: time,
  staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
  voices: [{ id: 'r', staff: 1, part: 'P', clef: 'treble', notes: right }, { id: 'l', staff: 2, part: 'P', clef: 'bass', notes: left }],
});

/** Heads, stems, beams and marks as boxes in the system's coordinates. */
const draw = (song, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const groups = [...div.querySelectorAll('.staff')];
  const staves = groups.map((el) => Number(el.getAttribute('transform').match(/translate\(\S+ (-?[\d.]+)\)/)[1]));
  const down = (el) => { const s = el.closest('.staff'); return s ? staves[groups.indexOf(s)] : 0; };
  const glyph = (el) => {
    const b = box(el.getAttribute('href').replace('#rs-', ''));
    const y = num(el, 'y') + down(el);
    return { x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: y + b.y0, y1: y + b.y1, y };
  };
  const all = (selector) => [...div.querySelectorAll(selector)];
  const path = (el) => { const v = el.getAttribute('d').match(/-?[\d.]+/g).map(Number); return { v, dy: down(el) }; };
  const around = (parts) => ({ x0: Math.min(...parts.map((p) => p.x0)), x1: Math.max(...parts.map((p) => p.x1)), y0: Math.min(...parts.map((p) => p.y0)), y1: Math.max(...parts.map((p) => p.y1)) });
  const outline = (el, ys) => { const { v, dy } = path(el); return { x0: v[0], x1: v[2], y0: Math.min(...ys(v)) + dy, y1: Math.max(...ys(v)) + dy }; };
  return {
    staves,
    heads: all('.note-head').map(glyph).sort((a, b) => a.x0 - b.x0 || a.y - b.y),
    stems: all('.note-stem').map((el) => { const y = [num(el, 'y1'), num(el, 'y2')].map((v) => v + down(el)); return { x: num(el, 'x1'), x0: num(el, 'x1') - 1, x1: num(el, 'x1') + 1, y0: Math.min(...y), y1: Math.max(...y) }; }),
    beams: all('.beam').map((el) => outline(el, (v) => [v[1], v[3], v[1] + v[4], v[3] + v[4]])),
    flags: all('.flag').map(glyph),
    dots: all('.augmentation-dot').map(glyph),
    accidentals: all('.accidental').map(glyph),
    dynamics: all('.dynamic').map((el) => around([...el.querySelectorAll('use')].map(glyph))),
    hairpins: all('.hairpin').map((el) => outline(el, (v) => [v[1], v[3], v[5], v[7]])),
  };
};
const touch = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
/** The one stem that touches these heads runs through all of them. */
const stemThrough = (d, heads) => {
  const at = d.stems.filter((s) => heads.some((h) => s.x > h.x0 - 2 && s.x < h.x1 + 2));
  expect(at).toHaveLength(1);
  heads.forEach((h) => { expect(at[0].y0).toBeLessThanOrEqual(h.y + 2); expect(at[0].y1).toBeGreaterThanOrEqual(h.y - 2); });
  return at[0];
};

describe.each(WIDTHS)('a chord on both staves at %i px', (width) => {
  test('one stem runs through it to a beam below, where no stem is stated', () => {
    const d = draw(piano([rest('1/2')], [n('E3', '1/8', { beam: 'start' }), [n('E3', '1/8', { beam: 'end' }), up('F4', '1/8'), up('A4', '1/8')], rest('1/4')]), width);
    const chord = d.heads.slice(-3);
    const stem = stemThrough(d, chord);
    const [beam] = d.beams;
    expect(beam.y0).toBeGreaterThan(Math.max(...chord.map((h) => h.y1)));
    expect(stem.y1).toBeGreaterThanOrEqual(beam.y0);
  });

  test('a stated stem up takes the beam above the upper notes', () => {
    const up1 = { stem: 'up' };
    const d = draw(piano([rest('1/2')], [[up('B3', '1/8', { beam: 'start', ...up1 }), up('E4', '1/8')], [n('E3', '1/8', { beam: 'end', ...up1 }), up('B3', '1/8'), up('E4', '1/8')], rest('1/4')]), width);
    const stem = stemThrough(d, d.heads.slice(-3));
    const [beam] = d.beams;
    expect(beam.y1).toBeLessThan(Math.min(...d.heads.map((h) => h.y0)));
    expect(stem.y0).toBeLessThanOrEqual(beam.y1);
  });

  test('a head that doubles the other hand is printed once, and the beam lies between the staves', () => {
    const left = [[n('C3', '1/8', { beam: 'start' }), up('F4', '1/8')], n('E3', '1/8', { beam: 'continue' }), up('G4', '1/8', { beam: 'continue' }), n('E3', '1/8', { beam: 'end' })];
    const d = draw(piano([n('F4', '1/4', { stem: 'up' }), { ...rest('1/4'), hidden: true }], left), width);
    expect(d.heads).toHaveLength(5);
    const [beam] = d.beams;
    expect(beam.y0).toBeGreaterThan(d.staves[0] + 80);
    expect(beam.y1).toBeLessThan(d.staves[1]);
  });

  test('without a beam it has a whole stem and its flag', () => {
    const d = draw(piano([rest('1/2')], [[n('B3', '1/8'), n('E4', '1/8'), up('A4', '1/8'), up('D5', '1/8')], rest('1/8'), rest('1/4')]), width);
    const stem = stemThrough(d, d.heads);
    expect(d.flags).toHaveLength(1);
    // Past the lowest head, and at least to the middle line of the staff there.
    expect(stem.y1).toBeGreaterThanOrEqual(d.staves[1] + 40);
    expect(Math.abs(d.flags[0].y - stem.y1)).toBeLessThan(1);
    expect(d.flags[0].x0).toBeLessThan(stem.x1);
  });

  test('marks between the staves keep clear of its stem', () => {
    const right = [{ dynamic: 'mf', placement: 'below' }, { hairpin: 'crescendo', start: true, placement: 'below' }, rest('1/4'), rest('1/4'), { hairpin: 'crescendo', stop: true }];
    const d = draw(piano(right, [[n('B3', '1/4'), up('A4', '1/4')], [n('B3', '1/4'), up('A4', '1/4')]]), width);
    expect(d.dynamics).toHaveLength(1);
    expect(d.hairpins).toHaveLength(1);
    expect(d.stems).toHaveLength(2);
    [...d.dynamics, ...d.hairpins].forEach((m) => d.stems.forEach((s) => expect(touch(m, s)).toBe(false)));
  });

  test('its dots print on both staves', () => {
    const d = draw(piano([rest('1/2')], [[n('A2', '1/4', { dotted: true }), n('E3', '1/4'), up('A4', '1/4'), up('C5', '1/4')], rest('1/8')]), width);
    expect(d.dots).toHaveLength(4);
    d.heads.forEach((h) => expect(d.dots.some((dot) => Math.abs(dot.y - h.y) <= 10)).toBe(true));
  });

  test('seconds are arranged on each staff by itself', () => {
    const whole = (p) => n(p, '1/1');
    const d = draw(piano([rest('1/1')], [[whole('G3'), whole('B3'), whole('D4'), up('F4', '1/1'), up('A4', '1/1'), up('B4', '1/1')]], [4, 4]), width);
    const [b, a, f, ...low] = [...d.heads].sort((p, q) => p.y - q.y);
    expect(a.x0).toBeCloseTo(f.x0, 1);
    expect(b.x0).toBeGreaterThan(a.x1 - 5);
    low.forEach((h) => expect(h.x0).toBeCloseTo(f.x0, 1));
  });

  test('a displaced head on one staff leaves the accidentals of the other in place', () => {
    const d = draw(piano([rest('1/2')], [[n('D3', '1/4'), n('E3', '1/4'), up('A#4', '1/4'), up('D5', '1/4')], rest('1/4')]), width);
    const sharp = d.accidentals[0];
    const own = d.heads.find((h) => Math.abs(h.y - sharp.y) < 1);
    const second = Math.min(...d.heads.map((h) => h.x0));
    expect(second).toBeLessThan(own.x0 - 10);
    expect(own.x0 - sharp.x1).toBeGreaterThan(0);
    expect(own.x0 - sharp.x1).toBeLessThan(10);
  });
});
