/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const HEAD = 23.6; // a black or hollow notehead, in px
const WHOLE = 33.8;
const n = (pitch, length, stem, more = {}) => ({ pitch, length, ...(stem ? { stem } : {}), ...more });
/** Heads, dots and ties of two voices on one staff, heads left to right. */
const draw = (upper, lower, width = 700, timeSignature = [4, 4]) => {
  const el = document.createElement('div');
  el.innerHTML = new ScoreRenderer().toSvg({
    timeSignature,
    voices: [upper, lower].map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })),
  }, width);
  const all = (selector) => [...el.querySelectorAll(selector)];
  return {
    heads: all('.note-head').map((u) => ({ name: u.getAttribute('href').replace('#rs-notehead', ''), x: Number(u.getAttribute('x')), y: Number(u.getAttribute('y')) })).sort((a, b) => a.x - b.x),
    dots: all('.augmentation-dot').length,
    ties: all('.tie').map((t) => Number(/M([-\d.]+)/.exec(t.getAttribute('d'))[1])).sort((a, b) => a - b),
  };
};
const rest = n('G4', '1/2', 'up');
const low = n('C4', '1/2', 'down');

describe('two voices on one pitch', () => {
  test('a note stated to have no stem takes the head of the longer one', () => {
    const upper = [n('D5', '1/8', 'none', { beam: 'start' }), n('E5', '1/8', 'up', { beam: 'end' }), n('F5', '1/4', 'up'), rest];
    for (const width of [200, 1000]) {
      for (const stem of ['down', 'up']) {
        const { heads: [a, b] } = draw(upper, [n('D5', '1/2', stem), low], width);
        expect([a.name, b.name]).toEqual(['Half', 'Half']);
        expect([b.x, b.y]).toEqual([a.x, a.y]);
      }
    }
  });

  test('two whole notes stand side by side, each with its tie', () => {
    const tied = [n('B4', '1/1', undefined, { tie: 'start' }), n('B4', '1/1', undefined, { tie: 'stop' })];
    const { heads, ties } = draw(tied, tied.map((q) => ({ ...q })));
    expect(heads).toHaveLength(4);
    expect(heads[1].x - heads[0].x).toBeGreaterThan(WHOLE - 1);
    expect(heads[1].x - heads[0].x).toBeLessThan(WHOLE + 2);
    expect(ties).toHaveLength(2);
    expect(ties[1] - ties[0]).toBeGreaterThan(WHOLE / 2);
  });

  test('halves with opposite stems share one head, also if only one is dotted', () => {
    const { heads, dots } = draw([n('E4', '1/2', 'up', { dotted: true })], [n('E4', '1/2', 'down'), n('C4', '1/4', 'down')], 700, [3, 4]);
    expect(heads[1].x).toBe(heads[0].x);
    expect(dots).toBe(1);
  });

  test('a hollow and a black head with stems stay side by side', () => {
    const { heads } = draw([n('D5', '1/4', 'up'), n('E5', '1/4', 'up'), rest], [n('D5', '1/2', 'down'), low]);
    expect(heads.slice(0, 2).map((h) => h.name).sort()).toEqual(['Black', 'Half']);
    expect(heads[1].x - heads[0].x).toBeGreaterThan(HEAD - 1);
  });
});
