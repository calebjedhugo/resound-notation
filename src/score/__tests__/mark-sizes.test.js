/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const WIDTHS = [375, 1000];
const SP = 20;
const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const song = (notes, extra = {}) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes, ...extra }] });

/** The ink of each glyph as it is drawn, scaled or not, in its staff's coordinates. */
const draw = (music, width = 900) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(music, width);
  return (css) => [...div.querySelectorAll(css)].map((el) => {
    const name = el.getAttribute('href').replace('#rs-', '');
    const b = box(name);
    const [, dx, dy, k] = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/.exec(el.getAttribute('transform') || 'translate(0 0) scale(1)').map(Number);
    const [x, y] = ['x', 'y'].map((a) => Number(el.getAttribute(a) || 0));
    return {
      name, x0: dx + k * (x + b.x0), x1: dx + k * (x + b.x1), y0: dy + k * (y + b.y0), y1: dy + k * (y + b.y1),
    };
  }).sort((a, b) => a.x0 - b.x0);
};
const wide = (m) => (m.x1 - m.x0) / SP;
const high = (m) => (m.y1 - m.y0) / SP;
const middle = (m) => (m.x0 + m.x1) / 2;
const SIZES = { accent: [1.58, 1.2], tenuto: [1.15, 0.14], staccato: [0.42, 0.42], staccatissimo: [0.5, 0.92] };

test.each(Object.entries(SIZES))('%s has the size of the ink in the printed scores, above and below', (articulation, [w, h]) => {
  for (const pitch of ['A5', 'D4']) {
    const [mark] = draw(song([n(pitch, '1/2', { articulation }), n('B4', '1/2')]))('.articulation');
    expect(wide(mark)).toBeCloseTo(w, 1);
    expect(high(mark)).toBeCloseTo(h, 2);
  }
});

test('a tenuto is no longer than a black head', () => {
  const glyphs = draw(song([n('A5', '1/4', { articulation: 'tenuto' }), n('B4', '1/4'), n('B4', '1/2')]));
  expect(wide(glyphs('.articulation')[0])).toBeLessThanOrEqual(wide(glyphs('.note-head')[0]));
});

test('marks on small notes are as small as these, over the middle of their heads', () => {
  for (const [articulation, [w]] of Object.entries(SIZES)) {
    const glyphs = draw(song([n('A5', '1/2', { articulation, cue: true }), n('B4', '1/2')]));
    const [mark] = glyphs('.articulation');
    expect(wide(mark)).toBeCloseTo(0.75 * w, 1);
    expect(middle(mark)).toBeCloseTo(middle(glyphs('.note-head')[0]), 0);
  }
});

test('a marcato grows round its dot, which is small and stands inside, clear of its legs', () => {
  for (const [pitch, stem] of [['A5', 'down'], ['B4', 'down']]) {
    const marks = draw(song([n(pitch, '1/2', { stem, articulation: ['marcato', 'staccato'] }), n('B4', '1/2')]))('.articulation');
    const dot = marks.find((m) => /^staccato/.test(m.name));
    const wedge = marks.find((m) => /^marcato/.test(m.name));
    expect(wide(dot)).toBeCloseTo(0.27, 1);
    expect(wide(wedge)).toBeCloseTo(1.14, 1);
    expect((middle(wedge) - middle(dot)) / SP).toBeCloseTo(0.16, 1);
    expect(dot.y1).toBeCloseTo(wedge.y1, 0);
  }
});

test.each(WIDTHS)('an accent stays at its note though the next one is right beside its tip, at %i px', (width) => {
  const run = Array.from({ length: 16 }, (_, i) => n(i % 2 ? 'E6' : 'F5', '1/16', { stem: 'down', beam: ['start', 'continue', 'continue', 'end'][i % 4], ...(i % 2 ? {} : { articulation: 'accent' }) }));
  const glyphs = draw(song(run), width);
  const marks = glyphs('.articulation');
  expect(marks).toHaveLength(8);
  marks.forEach((m) => expect(m.y1).toBeGreaterThan(-1.5 * SP));
});

test('accents of neighbouring notes do not touch', () => {
  const marks = draw(song(Array.from({ length: 16 }, (_, i) => n('C5', '1/16', { articulation: 'accent', beam: ['start', 'continue', 'continue', 'end'][i % 4] }))), 375)('.articulation');
  marks.slice(1).forEach((m, i) => { if (m.x0 > marks[i].x0) expect(m.x0).toBeGreaterThanOrEqual(marks[i].x1); });
});

test('the release of the pedal is 1.73 wide beside a sign Ped of 3.26', () => {
  const pedal = draw({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes: [n('C5', '1/2', { pedal: 'start' }), n('C5', '1/2', { pedal: 'stop' })] }] })('.pedal');
  const sign = (name) => pedal.find((p) => p.name === name);
  expect(wide(sign('keyboardPedalUp'))).toBeCloseTo(1.73, 1);
  expect(wide(sign('keyboardPedalPed'))).toBeCloseTo(3.26, 1);
});
