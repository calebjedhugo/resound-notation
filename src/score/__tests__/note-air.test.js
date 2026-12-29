/** @jest-environment jsdom */
/** Where a line has room, a short note gets some air before the next ink. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const SP = 20;
const HEAD = 23.6;
const n = (length, extra = {}) => ({ pitch: 'C5', length, ...extra });
const quarters = Array.from({ length: 4 }, () => n('1/4'));
const num = (el, name) => Number(el.getAttribute(name));

/** One line of music: the left edges of its heads, signs and fermatas. */
function draw(voices, width) {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg({ timeSignature: [4, 4], voices }, width);
  const x0 = (query) => [...div.querySelectorAll(query)].map((u) => num(u, 'x') + box(u.getAttribute('href').slice(4)).x0).sort((a, b) => a - b);
  return {
    heads: x0('.note-head'), signs: x0('use[href="#rs-sharp"]'), fermatas: x0('use[href="#rs-fermataAbove"]'),
  };
}
const line = (notes, width) => draw([{ clef: 'treble', keySignature: 'C', notes: [...notes, ...quarters] }], width);

test('0.6 of a space between two chords with a second', () => {
  const second = (length, extra) => [n(length, extra), n(length, { ...extra, pitch: 'D5' })];
  const { heads } = line([second('1/16'), second('1/8', { dotted: true }), n('1/4'), n('1/4'), n('1/4')], 400);
  expect((heads[2] - heads[1] - HEAD) / SP).toBeGreaterThan(0.58);
});

test('0.6 of a space from a head to the sign of the next note', () => {
  const { heads, signs } = line([n('1/16'), n('1/8', { dotted: true, pitch: 'F#5' }), n('1/4'), n('1/4'), n('1/4')], 400);
  expect((signs[0] - heads[0] - HEAD) / SP).toBeGreaterThan(0.58);
});

test('0.6 of a space from the last note of a run to the fermata over a rest', () => {
  const { heads, fermatas } = line([n('1/4'), n('1/4'), ...Array.from({ length: 4 }, () => n('1/16')), { length: '1/4', rest: true, articulation: 'fermata' }], 380);
  expect((fermatas[0] - heads[5] - HEAD) / SP).toBeGreaterThan(0.58);
});

test('the stub of a sixteenth has its length and some air between two stems of a beam from staff to staff', () => {
  const pair = (length, beam, extra) => n(length, { pitch: 'E3', beam, ...extra });
  const left = Array.from({ length: 4 }, () => [pair('1/16', 'start'), pair('1/8', 'end', { dotted: true, pitch: 'E4', staffShift: -1 })]);
  const { heads } = draw([
    { id: 'r', staff: 'r', clef: 'treble', keySignature: 'C', notes: [{ length: '1/1', hidden: true }, ...quarters] },
    { id: 'l', staff: 'l', clef: 'bass', keySignature: 'C', notes: [...left.flat(), { length: '1/1', rest: true }] },
  ], 300);
  expect((heads[1] - heads[0]) / SP).toBeGreaterThan(2);
});

test('equal notes do not open for it, nor move where they meet', () => {
  const sharp = { pitch: 'F#5' };
  const run = [n('1/16'), n('1/16', sharp), n('1/16'), n('1/16')];
  const { heads } = line([...run, n('1/4'), ...run, n('1/4')], 500);
  const gaps = [0, 1, 2, 5, 6, 7].map((i) => heads[i + 1] - heads[i]);
  expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.05);
});

test('the fermata over a rest keeps clear of the last note of a run on a full line too', () => {
  const held = { length: '1/4', rest: true, articulation: 'fermata' };
  for (const width of [200, 240, 280]) {
    const { heads, fermatas } = line([n('1/4'), n('1/4'), ...Array.from({ length: 4 }, () => n('1/16')), held], width);
    expect((fermatas[0] - heads[5] - HEAD) / SP).toBeGreaterThan(0.33);
  }
});

test('the last note of a run has some air before the strokes of a tremolo', () => {
  const { heads } = line([n('1/4', { dotted: true }), n('1/16'), n('1/16'), n('1/2', { pitch: 'D5', tremolo: 3 })], 330);
  expect(heads[3] - heads[2]).toBeGreaterThan(44);
});
