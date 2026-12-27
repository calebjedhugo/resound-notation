/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const HEAD = 23.6; // a black notehead, in px at 20 px to a space
const n = (pitch, length, more = {}) => ({ pitch, length, ...more });
const up = (pitch, length) => n(pitch, length, { stem: 'up' });
const down = (pitch, length) => n(pitch, length, { stem: 'down' });
const above = (note) => ({ ...note, staffShift: -1 });

/** One bar of 2/4: the right hand's melody over two voices of the left hand. */
const heads = (lower, inner, width = 500) => {
  const box = document.createElement('div');
  box.innerHTML = new ScoreRenderer().toSvg({
    timeSignature: [2, 4],
    staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
    voices: [
      { id: 'r', staff: 'rh', clef: 'treble', notes: [n('A5', '1/4'), n('A5', '1/4')] },
      { id: 'l', staff: 'lh', clef: 'bass', notes: lower },
      { id: 'l2', staff: 'lh', clef: 'bass', notes: inner },
    ],
  }, width);
  return [...box.querySelectorAll('.staff')].map((staff) => [...staff.querySelectorAll('.note-head')]
    .map((h) => ({ x: Number(h.getAttribute('x')), y: Number(h.getAttribute('y')) })).sort((a, b) => a.x - b.x));
};
const eighths = (...pitches) => pitches.map((p) => down(p, '1/8'));
const columns = (staves) => [...new Set(staves.flat().map((h) => Math.round(h.x)))].sort((a, b) => a - b);

describe('notes of one beat stand in one column on all staves', () => {
  test.each([375, 500, 1000])('a voice that visits the next staff leaves the notes of its own staff alone (%i px)', (width) => {
    // D4 is low on the upper staff, A3 high on the lower one: only their numbers cross.
    const [upper, lower] = heads([above(up('D4', '1/4')), above(up('D4', '1/4'))], eighths('A3', 'G3', 'F3', 'A3'), width);
    expect(columns([upper, lower])).toHaveLength(4);
    const gaps = lower.slice(1).map((h, i) => h.x - lower[i].x);
    gaps.forEach((g) => expect(g).toBeCloseTo(gaps[0], 0));
  });

  test('the same with the stem-down voice on the upper staff', () => {
    const [upper, lower] = heads([above(down('C5', '1/4')), above(down('C5', '1/4'))], [up('D2', '1/4'), up('D2', '1/4')]);
    expect(columns([upper, lower])).toHaveLength(2);
  });

  test('voices that cross on one staff still step aside', () => {
    const [upper, lower] = heads([up('D3', '1/2')], [down('A3', '1/2')]);
    expect(upper).toHaveLength(2);
    const [low, high] = lower;
    expect(low.y).toBeGreaterThan(high.y);
    expect(high.x - low.x).toBeGreaterThan(HEAD);
  });

  test('without stems nothing meets: a note between the notes of the other voice stays in their column', () => {
    const bare = (...pitches) => pitches.map((p) => n(p, '1/8', { stem: 'none' }));
    const [, lower] = heads(bare('G3', 'F3', 'G3', 'F3'), [[n('B2', '1/2', { stem: 'none' }), n('C4', '1/2', { stem: 'none' })]]);
    const [first, ...rest] = columns([lower]);
    expect(lower.filter((h) => Math.round(h.x) === first)).toHaveLength(3);
    expect(rest).toHaveLength(3);
    // Next to a head there is no room for it.
    const [, beside] = heads(bare('B3', 'F3', 'G3', 'F3'), [[n('B2', '1/2', { stem: 'none' }), n('C4', '1/2', { stem: 'none' })]]);
    expect(columns([beside])).toHaveLength(5);
  });

  test('a chord on both staves is measured against the notes on the shared staff only', () => {
    // Its E4 is low on the upper staff, but its B3 is well above the E3.
    const [upper, lower] = heads([[up('B3', '1/2'), above(up('E4', '1/2'))]], [down('E3', '1/2')]);
    expect(upper).toHaveLength(3);
    expect(lower).toHaveLength(2);
    expect(columns([upper, lower])).toHaveLength(2);
  });
});
