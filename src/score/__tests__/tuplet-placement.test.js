/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const SP = 20;
const num = (el, a) => Number(el.getAttribute(a));
const n = (pitch, extra = {}) => ({ pitch, length: '1/8', ...extra });
const quarter = (pitch, extra = {}) => n(pitch, { length: '1/4', ...extra });
const rest = (length, extra = {}) => ({ rest: true, length, ...extra });
const triplet = (notes, extra = {}) => ({ tuplet: [3, 2], notes, ...extra });
const from = (id, extra = {}) => ({ slurs: { id, type: 'start' }, ...extra });
const to = (id, extra = {}) => ({ slurs: { id, type: 'stop' }, ...extra });
const staff = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', staff: 1, notes, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices: voices.map((v) => (Array.isArray(v) ? staff(v) : v)) });
const pad = [quarter('B4'), rest('1/2')]; // fills up a bar after one beat

/** The ink in the system's coordinates. */
const draw = (music, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(music, width);
  const tops = [...div.querySelectorAll('.staff')].map((el) => Number(el.getAttribute('transform').match(/translate\(\S+ (-?[\d.]+)\)/)[1]));
  const down = (el) => { const s = el.closest('.staff'); return s ? tops[[...div.querySelectorAll('.staff')].indexOf(s)] : 0; };
  const glyph = (el) => {
    const scale = Number((/scale\(([\d.]+)\)/.exec(el.getAttribute('transform') || '') || [0, 1])[1]);
    const at = /translate\((-?[\d.]+)[ ,](-?[\d.]+)\)/.exec(el.getAttribute('transform') || '');
    const [x, y] = at ? [Number(at[1]), Number(at[2])] : [num(el, 'x'), num(el, 'y')];
    const b = box(el.getAttribute('href').replace('#rs-', ''));
    return { x0: x + b.x0 * scale, x1: x + b.x1 * scale, y0: y + b.y0 * scale + down(el), y1: y + b.y1 * scale + down(el) };
  };
  const around = (p) => ({ x0: Math.min(...p.map((q) => q.x0)), x1: Math.max(...p.map((q) => q.x1)), y0: Math.min(...p.map((q) => q.y0)), y1: Math.max(...p.map((q) => q.y1)) });
  const path = (el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
  const all = (css, make) => [...div.querySelectorAll(css)].map(make);
  return {
    tops,
    staffLine: num(div.querySelector('.staff-lines'), 'stroke-width'),
    numbers: all('.tuplet', (el) => around([...el.querySelectorAll('use')].map(glyph))),
    // M x0 hook V y0 L l yl M r yr L x1 y1 V hook
    brackets: all('.tuplet path', (el) => { const v = path(el); const dy = down(el); return { x0: v[0], hook: v[1] + dy, y0: v[2] + dy, l: v[3], r: v[5], x1: v[7], y1: v[8] + dy, width: num(el, 'stroke-width') }; }),
    beams: all('.beam', (el) => { const v = path(el); const dy = down(el); return { x0: v[0], x1: v[2], y0: Math.min(v[1], v[3]) + dy, y1: Math.max(v[1], v[3]) + v[4] + dy }; }),
    heads: all('.note-head', glyph),
    marks: all('.articulation, .ornament, .breath', glyph),
    dynamics: all('.dynamic', (el) => around([...el.querySelectorAll('use')].map(glyph))),
    slurs: all('path.slur', (el) => {
      const v = path(el); const dy = down(el); // the outer curve: M a C c1 c2 b
      const points = Array.from({ length: 201 }, (_, i) => {
        const t = i / 200; const w = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
        const at = (k) => w.reduce((sum, f, j) => sum + f * v[k + 2 * j], 0);
        return [at(0), at(1) + dy];
      });
      return { x0: v[0], x1: v[6], yAt: (x) => points.reduce((a, b) => (Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a))[1] };
    }),
  };
};
const middle = (b) => (b.x0 + b.x1) / 2;
const touch = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

describe('the number of a beamed tuplet', () => {
  test.each(WIDTHS)('is 1.1 spaces tall, 0.45 from the beam, over the middle of the heads, at %i px', (width) => {
    const { numbers: [three], beams: [beam], heads } = draw(song([triplet([n('A4'), n('A4'), n('A4')]), ...pad]), width);
    expect((three.y1 - three.y0) / SP).toBeCloseTo(1.1, 1);
    expect((beam.y0 - three.y1) / SP).toBeCloseTo(0.45, 1);
    expect(Math.abs(middle(three) - (heads[0].x0 + heads[2].x1) / 2)).toBeLessThan(2);
  });

  test('is smaller over cues', () => {
    const cue = { cue: true };
    const { numbers: [three] } = draw(song([triplet([n('E4', cue), n('E4', cue), n('E4', cue)]), ...pad]), 1000);
    expect((three.y1 - three.y0) / SP).toBeCloseTo(1.1 * 0.75, 1);
  });

  test.each(WIDTHS)('stands inside a slur over the beam, at %i px', (width) => {
    const { numbers: [three], beams: [beam], slurs: [slur] } = draw(song([triplet([n('E4', from(1, { slurSide: 'above' })), n('F4'), n('E4')]), quarter('C5', to(1)), rest('1/2')]), width);
    expect(slur.x0).toBeLessThan(three.x0);
    expect(slur.x1).toBeGreaterThan(three.x1);
    expect(slur.yAt(middle(three))).toBeLessThan(three.y0);
    expect((beam.y0 - three.y1) / SP).toBeLessThan(0.7);
  });
});

describe('the bracket of a tuplet', () => {
  const slope = (b) => (b.y1 - b.y0) / (b.x1 - b.x0);
  const bracketOf = (pitches, width) => draw(song([triplet(pitches.map((p) => quarter(p))), rest('1/2')]), width).brackets[0];

  test.each(WIDTHS)('leans with its notes, 10 degrees at most, at %i px', (width) => {
    expect(slope(bracketOf(['D4', 'F4', 'A4'], width))).toBeLessThan(-0.05);
    expect(slope(bracketOf(['A4', 'F4', 'D4'], width))).toBeGreaterThan(0.05);
    expect(slope(bracketOf(['C4', 'G4', 'A5'], width))).toBeGreaterThan(-Math.tan(Math.PI / 18) - 0.01);
    expect(slope(bracketOf(['F4', 'A4', 'F4'], width))).toBeCloseTo(0, 5);
  });

  test.each(WIDTHS)('climbs 1.5 spaces at most, however long and wide its leap, at %i px', (width) => {
    const long = { tuplet: [3, 2], notes: [{ pitch: 'C4', length: '1/2' }, { pitch: 'G4', length: '1/2' }, { pitch: 'B5', length: '1/2' }] };
    const { brackets: [b] } = draw(song([long]), width);
    expect(b.y0 - b.y1).toBeGreaterThan(SP);
    expect(b.y0 - b.y1).toBeLessThanOrEqual(1.5 * SP + 0.2);
  });

  test('is level under high notes whose stems all end on the middle line', () => {
    const { brackets: [b] } = draw(song([triplet([quarter('F6'), quarter('D6'), quarter('C6')]), rest('1/2')]), 1000);
    expect(b.y1).toBeCloseTo(b.y0, 1);
  });

  test.each(WIDTHS)('is level under high notes although a slanted beam ends their stems apart, at %i px', (width) => {
    const beamed = (pitches) => pitches.map((p, i) => n(p, { length: '1/16', beam: ['start', 'continue', 'end'][i] }));
    const music = song([{ tuplet: [6, 4], bracket: true, notes: [...beamed(['G6', 'A6', 'A6']), ...beamed(['F6', 'F6', 'A6'])] }, ...pad]);
    const { brackets: [b], beams } = draw(music, width);
    expect(beams[0].y0 - beams[2].y0).toBeGreaterThan(0.2 * SP); // the first beam slants, the second does not
    expect(b.y1).toBeCloseTo(b.y0, 1);
  });

  test('climbs like the heads where short stems happen to end level', () => {
    const down = { stem: 'down' };
    const { brackets: [b] } = draw(song([triplet([quarter('B4', down), quarter('B4', down), quarter('G4', down)]), rest('1/2')]), 1000);
    expect((b.y1 - b.y0) / SP).toBeCloseTo(1, 1);
  });

  test('is level where a rest begins it', () => {
    const { brackets: [b] } = draw(song([triplet([rest('1/4'), quarter('D4'), quarter('A4')]), rest('1/2')]), 1000);
    expect(slope(b)).toBeCloseTo(0, 5);
  });

  test('has the weight of a staff line and half a space of hook', () => {
    const { brackets: [b], staffLine } = draw(song([triplet([quarter('F4'), quarter('F4'), quarter('F4')]), rest('1/2')]), 1000);
    expect(b.width).toBe(staffLine);
    expect((b.hook - b.y0) / SP).toBeCloseTo(0.5, 1);
  });

  test.each(WIDTHS)('goes round fermata, tenuto and breath mark, at %i px', (width) => {
    const { brackets: [b], marks, heads } = draw(song([triplet([quarter('E4', { articulation: ['fermata', 'breath'] }), quarter('G4', { articulation: ['tenuto'] }), quarter('E4')], { bracket: true }), rest('1/2')]), width);
    const line = { x0: b.x0, x1: b.x1, y0: Math.min(b.y0, b.y1) - 1, y1: Math.max(b.y0, b.y1) + 1 };
    [...marks, ...heads].forEach((ink) => expect(touch(line, ink)).toBe(false));
    const over = marks.filter((m) => m.x1 > b.x0 && m.x0 < b.x1 && m.y1 < 40);
    expect(over).toHaveLength(2);
    over.forEach((m) => expect(line.y1).toBeLessThan(m.y0));
  });

  test('with as many stems up as down stands where the song says, else on the side of the first', () => {
    const below = (pitches, side) => {
      const [a, b] = pitches;
      const d = draw(song([triplet([quarter(a), n(b)], side && { side }), ...pad]), 375);
      return d.brackets[0].y0 > d.tops[0] + 2 * SP;
    };
    expect(below(['D5', 'E4'], 'below')).toBe(true);
    expect(below(['D5', 'E4'], 'above')).toBe(false);
    expect(below(['E4', 'D5'], 'below')).toBe(true);
    expect(below(['D5', 'E4'])).toBe(true);
    expect(below(['E4', 'D5'])).toBe(false);
  });
});

test.each(['above', 'below'])('a number without beam or bracket stands at the slur over its notes, %s', (slurSide) => {
  const pitch = slurSide === 'above' ? 'D5' : 'G4';
  const { numbers: [three], slurs: [slur], heads } = draw(song([triplet([quarter(pitch, from(1, { slurSide })), quarter(pitch), quarter(pitch, to(1))], { bracket: false }), rest('1/2')]), 1000);
  const y = slur.yAt(middle(three));
  if (slurSide === 'above') expect(three.y1).toBeLessThan(y); else expect(three.y0).toBeGreaterThan(y);
  expect(Math.abs(middle(three) - middle(heads[1]))).toBeLessThan(2);
  expect(Math.min(Math.abs(three.y1 - y), Math.abs(three.y0 - y))).toBeLessThan(SP);
});

test('a tuplet that holds nothing but another of the same number prints it once', () => {
  const inner = triplet([quarter('A4'), quarter('B4')]);
  const drawn = (notes) => draw(song([triplet(notes), rest('1/2')]), 1000).numbers;
  expect(drawn([inner])).toHaveLength(1);
  expect(drawn([inner, quarter('C5')])).toHaveLength(2);
});

describe('a tuplet beamed between two staves', () => {
  const cross = (extra) => song(
    [triplet([n('G4', { beam: 'start' }), n('C3', { staffShift: 1, beam: 'continue' }), n('G4', { beam: 'end' })], extra), ...pad],
    staff([rest('1/1')], { clef: 'bass', staff: 2 }),
  );

  test.each(WIDTHS)('has its number between the staves, on no stem or beam, at %i px', (width) => {
    const { numbers: [three], tops, heads, beams } = draw(cross(), width);
    expect(three.y0).toBeGreaterThan(tops[0] + 80);
    expect(three.y1).toBeLessThan(tops[1]);
    [...heads, ...beams].forEach((ink) => expect(touch(three, ink)).toBe(false));
  });

  test('with as many stems up as down, the file says the side', () => {
    const pair = (side) => draw(song(
      [{ tuplet: [4, 3], side, notes: [n('G4', { beam: 'start' }), n('C3', { staffShift: 1, beam: 'continue' }), n('G4', { beam: 'continue' }), n('C3', { staffShift: 1, beam: 'end' })] }, rest('1/8'), rest('1/2')],
      staff([rest('1/1')], { clef: 'bass', staff: 2 }),
    ), 1000);
    const [over, under] = ['above', 'below'].map(pair);
    expect(over.numbers[0].y1).toBeLessThan(over.beams[0].y0);
    expect(under.numbers[0].y0).toBeGreaterThan(under.beams[0].y1);
  });
});

test.each(WIDTHS)('two voices with the same tuplet print one number at %i px', (width) => {
  const voices = (second) => song([triplet([n('E5'), n('E5'), n('E5')]), ...pad], [second, quarter('E4'), rest('1/2')]);
  expect(draw(voices(triplet([n('F4'), n('F4'), n('F4')])), width).numbers).toHaveLength(1);
  expect(draw(voices({ tuplet: [5, 4], notes: ['F4', 'F4', 'F4', 'F4', 'F4'].map((p) => n(p, { length: '1/16' })) }), width).numbers).toHaveLength(2);
});

test.each(WIDTHS)('a dynamic keeps a space clear of a number beside it, or stands outside it, at %i px', (width) => {
  const { dynamics: [mark], numbers: [three] } = draw(song([triplet(['F5', 'F5', 'F5'].map((p, i) => n(p, { length: '1/16', ...(i ? {} : { dynamics: 'p' }) }))), rest('1/8'), ...pad]), width);
  const aside = Math.max(three.x0 - mark.x1, mark.x0 - three.x1);
  expect(aside >= SP - 1 || mark.y0 >= three.y1).toBe(true);
});
