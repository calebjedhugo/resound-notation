/** @jest-environment jsdom */
/** White between a fermata or trill sign and the note it belongs to. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box, SP } from '../metrics.js';

const draw = (notes, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }] }, width);
  const y = (el, a = 'y') => Number(el.getAttribute(a));
  const use = (css) => [...div.querySelectorAll(css)].map((el) => {
    const b = box(el.getAttribute('href').replace('#rs-', ''));
    return { y0: y(el) + b.y0, y1: y(el) + b.y1 };
  });
  return {
    signs: use('.ornament'), heads: use('.note-head'), stems: [...div.querySelectorAll('.note-stem')].map((el) => [y(el, 'y1'), y(el, 'y2')].sort((a, b) => a - b)),
  };
};

describe.each([['fermata', { articulation: 'fermata' }], ['trill', { ornament: 'trill' }]])('a %s', (_, mark) => {
  test.each([375, 1000])('stands about a space clear of a head at the top of the staff or above it, at %i px', (width) => {
    for (const pitch of ['E5', 'F5', 'A5', 'C6']) {
      const { signs, heads } = draw([{ pitch, length: '1/2', stem: 'down', ...mark }, { pitch: 'G4', length: '1/2' }], width);
      expect((heads[0].y0 - signs[0].y1) / SP).toBeGreaterThan(0.8);
      expect((heads[0].y0 - signs[0].y1) / SP).toBeLessThan(1.1);
    }
  });

  test('and of a stem that rises over the staff', () => {
    const { signs, stems } = draw([{ pitch: 'B4', length: '1/2', stem: 'up', ...mark }, { pitch: 'G4', length: '1/2' }], 1000);
    expect((stems[0][0] - signs[0].y1) / SP).toBeGreaterThan(0.8);
    expect((stems[0][0] - signs[0].y1) / SP).toBeLessThan(1.1);
  });

  test('over a note inside the staff it stays close to the staff', () => {
    const { signs } = draw([{ pitch: 'A4', length: '1/2', stem: 'down', ...mark }, { pitch: 'G4', length: '1/2' }], 1000);
    expect(-signs[0].y1 / SP).toBeGreaterThan(0.2);
    expect(-signs[0].y1 / SP).toBeLessThan(0.5);
  });
});

test('a fermata below keeps the same distance', () => {
  const { signs, heads } = draw([{ pitch: 'C4', length: '1/2', stem: 'up', articulation: 'fermata', fermataSide: 'below' }, { pitch: 'G4', length: '1/2' }], 1000);
  expect((signs[0].y0 - heads[0].y1) / SP).toBeGreaterThan(0.8);
  expect((signs[0].y0 - heads[0].y1) / SP).toBeLessThan(1.1);
});

describe('a slur from the left hand to a note of the right one with a fermata', () => {
  /** Ink in the system's own coordinates. */
  const hands = (last, width) => {
    const div = document.createElement('div');
    const n = (pitch, length, extra) => ({ pitch, length, ...extra });
    const eighths = ['G2', 'B2', 'D3', 'G3'].map((pitch, i) => n(pitch, '1/8', { stem: 'up', beam: ['start', 'continue', 'continue', 'end'][i], ...(i ? {} : { slurs: { id: 1, type: 'start', side: 'above' } }) }));
    const staff = (id, clef, notes) => ({ id, staff: id, part: 'P1', clef, keySignature: 'C', notes });
    div.innerHTML = new ScoreRenderer().toSvg({
      timeSignature: [4, 4],
      staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
      voices: [
        staff('r', 'treble', [{ length: '1/4' }, n('A4', '1/4', { stem: 'up' }), n(last, '1/2', { stem: 'down', articulation: 'fermata', slurs: { id: 1, type: 'stop' } })]),
        staff('l', 'bass', [...eighths, n('G3', '1/2')]),
      ],
    }, width);
    const num = (el, a) => Number(el.getAttribute(a));
    const down = (el) => Number(/translate\([^ ,)]+[ ,]+([-\d.]+)\)/.exec(el.closest('.staff')?.getAttribute('transform') || '')?.[1] ?? 0);
    const ink = (el) => {
      const b = box(el.getAttribute('href').replace('#rs-', ''));
      return { x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: num(el, 'y') + b.y0 + down(el), y1: num(el, 'y') + b.y1 + down(el) };
    };
    const el = div.querySelector('.slur');
    const v = el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const at = (t, k) => (1 - t) ** 3 * v[k] + 3 * (1 - t) ** 2 * t * v[2 + k] + 3 * (1 - t) * t * t * v[4 + k] + t ** 3 * v[6 + k];
    const sign = ink(div.querySelector('.ornament'));
    const mid = (sign.x0 + sign.x1) / 2;
    const head = [...div.querySelectorAll('.staff')[0].querySelectorAll('.note-head')].map(ink).find((h) => h.x0 < mid && h.x1 > mid);
    return { sign, head, points: Array.from({ length: 201 }, (_, i) => [at(i / 200, 0), at(i / 200, 1) + down(el)]) };
  };

  test.each([375, 1000])('ends at its note, clear under the fermata, at %i px', (width) => {
    for (const last of ['F4', 'A4', 'B5', 'D6']) {
      const { sign, head, points } = hands(last, width);
      expect((head.y0 - points[200][1]) / SP).toBeGreaterThan(0.3);
      expect((head.y0 - points[200][1]) / SP).toBeLessThan(1);
      // Its feet stand at both ends of the sign, the highest ink over the slur.
      points.filter(([x]) => x > sign.x0 - 4 && x < sign.x1).forEach(([, y]) => expect(y - sign.y1).toBeGreaterThan(0.15 * SP));
    }
  });
});

describe('a fermata in the middle of a slur', () => {
  const phrase = (middle) => [
    { pitch: 'E5', length: '1/4', stem: 'down', slurs: { id: 1, type: 'start', side: 'above' } }, { pitch: 'C6', length: '1/4', stem: 'down' },
    { pitch: middle, length: '1/4', stem: 'down', articulation: 'fermata' }, { pitch: 'C6', length: '1/8', stem: 'down' }, { pitch: 'E5', length: '1/8', stem: 'down', slurs: { id: 1, type: 'stop' } },
  ];
  const arc = (width, middle) => {
    const { signs: [sign], heads } = draw(phrase(middle), width);
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer().toSvg({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes: phrase(middle) }] }, width);
    const [, y0, , y1, , y2, , y3] = div.querySelector('.slur').getAttribute('d').match(/-?[\d.]+/g).map(Number);
    return { sign, head: heads[2], middle: (y0 + 3 * y1 + 3 * y2 + y3) / 8 };
  };

  test.each([375, 1000])('stands under it, near its note, where there is room, at %i px', (width) => {
    const { sign, middle } = arc(width, 'A4');
    expect(sign.y0).toBeGreaterThan(middle + 0.3 * SP);
    expect(sign.y1).toBeLessThan(0);
  });

  test.each([375, 1000])('stands over it where there is none, at %i px', (width) => {
    const { sign, middle } = arc(width, 'C6');
    expect(sign.y1).toBeLessThan(middle);
  });
});
