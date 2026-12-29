/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const DIAMOND = { text: [{ glyph: 'noteheadDiamondHalfWide', size: 3.5 }] };
const n = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const slur = (type, side) => ({ slurs: { id: 1, type, side } });
const staff = (...voices) => ({
  timeSignature: [4, 4],
  voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })),
});

const draw = (song, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const num = (el, a) => Number(el.getAttribute(a));
  const glyphs = (css) => [...div.querySelectorAll(css)].map((el) => {
    const b = box(el.getAttribute('href').replace('#rs-', ''));
    const [x, y] = [num(el, 'x'), num(el, 'y')];
    return { x0: x + b.x0, x1: x + b.x1, y0: y + b.y0, y1: y + b.y1, middle: x + (b.x0 + b.x1) / 2 };
  }).sort((a, b) => a.x0 - b.x0);
  const arcs = (css) => [...div.querySelectorAll(css)].map((el) => {
    const v = el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const at = (t, i) => (1 - t) ** 3 * v[i] + 3 * (1 - t) ** 2 * t * v[i + 2] + 3 * (1 - t) * t * t * v[i + 4] + t ** 3 * v[i + 6];
    return Array.from({ length: 101 }, (_, k) => ({ x: at(k / 100, 0), y: at(k / 100, 1) }));
  });
  const beams = [...div.querySelectorAll('.beam')].map((el) => [...el.getAttribute('d').matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) })));
  return { beams, diamonds: glyphs('.harmonic'), heads: glyphs('.note-head'), slurs: arcs('.slur'), ties: arcs('.tie') };
};
const ends = (arc) => [arc[0], arc[arc.length - 1]];
/** Does an arc run through a diamond (which is pointed) or through a head? */
const through = (arc, m, power) => arc.some((p) => (Math.abs(p.x - m.middle) / ((m.x1 - m.x0) / 2)) ** power + (Math.abs(p.y - (m.y0 + m.y1) / 2) / ((m.y1 - m.y0) / 2)) ** power < 1);
const clean = ({ diamonds, heads, slurs, ties }) => {
  for (const arc of [...slurs, ...ties]) {
    for (const d of diamonds) expect(through(arc, d, 1)).toBe(false);
    for (const h of heads) expect(through(arc, h, 2)).toBe(false);
  }
};

describe('slurs and ties of harmonics', () => {
  test.each(WIDTHS)('a slur spans both notes, over the middle of their diamonds, at %i px', (width) => {
    const song = staff([DIAMOND, n('A5', slur('start')), DIAMOND, n('D6', slur('stop')), n('B4'), n('B4')]);
    const { diamonds, slurs: [arc], ...rest } = draw(song, width);
    ends(arc).forEach((p, i) => {
      expect(Math.abs(p.x - diamonds[i].middle)).toBeLessThan(4);
      expect(diamonds[i].y0 - p.y).toBeGreaterThan(6);
    });
    expect(diamonds[1].y0 - arc[100].y).toBeLessThan(16);
    clean({ diamonds, slurs: [arc], ...rest });
  });

  test.each(WIDTHS)('one that would be too steep from over a diamond starts at its note, under the diamond, at %i px', (width) => {
    const eighth = (pitch, extra) => n(pitch, { stem: 'down', length: '1/8', beam: false, ...extra });
    const from = (note) => draw(staff([DIAMOND, { ...note, ...slur('start', 'above') }, eighth('D4', slur('stop')), ...Array.from({ length: 5 }, () => eighth('B4'))]), width);
    for (const note of [eighth('C6'), n('A5', { stem: 'up' })]) {
      const drawn = from(note);
      const [first] = drawn.slurs[0];
      expect(first.y).toBeGreaterThan(drawn.diamonds[0].y0 + 10);
      expect(first.y).toBeLessThan(drawn.heads[0].y0);
      clean(drawn);
    }
    // A flag leaves no room there.
    clean(from(eighth('A5', { stem: 'up' })));
  });

  test.each(WIDTHS)('at a beamed note without a stem the diamond stands at the head, and the slur goes round the beam from beside it, at %i px', (width) => {
    const eighth = (pitch, extra) => n(pitch, { stem: 'up', length: '1/8', ...extra });
    const bare = (i, extra) => eighth('A5', { ...slur(i ? 'stop' : 'start', 'above'), ...extra });
    const other = eighth('F6');
    const pair = (i, extra) => (i ? [{ ...other, ...slur('start', 'above') }, DIAMOND, bare(1, extra)] : [DIAMOND, bare(0, extra), { ...other, ...slur('stop') }]);
    const low = { id: 'v1', staff: 's', clef: 'treble', keySignature: 'C', notes: ['A5', 'B4', 'B4', 'B4'].map((p) => n(p, { stem: 'down' })) };
    for (const i of [0, 1]) {
      const drawnWith = (extra) => {
        const song = staff([...pair(i, extra), n('B4', { stem: 'up' }), n('B4', { stem: 'up' }), n('B4', { stem: 'up' })]);
        song.voices.push(low);
        return draw(song, width);
      };
      const { diamonds: [d], heads, slurs: [arc], beams: [beam] } = drawnWith({ stem: 'none' });
      const head = heads.filter((h) => Math.abs(h.middle - d.middle) < 3).sort((a, b) => a.y0 - b.y0)[0];
      expect(head.y0 - d.y1).toBeGreaterThan(4);
      expect(head.y0 - d.y1).toBeLessThan(12);
      expect(d.y0).toBeGreaterThan(Math.max(...beam.map((p) => p.y)));
      const end = ends(arc)[i];
      expect(i ? end.x - d.x1 : d.x0 - end.x).toBeGreaterThan(2);
      expect(end.y).toBeLessThan(d.y0);
      const [from, to] = beam; // its upper edge
      const over = arc.filter((p) => p.x > from.x && p.x < to.x);
      expect(over.length).toBeGreaterThan(20);
      for (const p of over) expect(p.y).toBeLessThan(from.y + ((to.y - from.y) * (p.x - from.x)) / (to.x - from.x) - 2);
      // With a stem it stays over the beam.
      const usual = drawnWith({});
      expect(usual.diamonds[0].y1).toBeLessThan(Math.max(...usual.beams[0].map((p) => p.y)));
    }
  });

  test.each(WIDTHS)('a tie runs from head to head, and the diamonds stay level, at %i px', (width) => {
    const tied = (stem) => staff([DIAMOND, n('A5', { tie: 'start', stem }), DIAMOND, n('A5', { tie: 'stop', stem }), DIAMOND, n('A5', { stem }), n('B4')]);
    const { diamonds, heads, ties: [arc], slurs } = draw(tied('down'), width);
    const [a, z] = ends(arc);
    expect(a.x - heads[0].middle).toBeLessThan(10);
    expect(heads[1].middle - z.x).toBeLessThan(10);
    expect(heads[0].y0 - a.y).toBeGreaterThan(3);
    for (const d of diamonds) expect(d.y0).toBeCloseTo(diamonds[2].y0, 1);
    clean({ diamonds, heads, ties: [arc], slurs });
  });

  test.each(WIDTHS)('a slur starts outside the diamond of another voice and goes round it, at %i px', (width) => {
    const drawn = draw(staff(
      [DIAMOND, n('A5', { stem: 'up' }), n('B5', { stem: 'up' }), n('B5', { stem: 'up', length: '1/2' })],
      [n('E5', { stem: 'down', length: '1/8', ...slur('start', 'above') }), n('E6', { stem: 'down', length: '1/8', ...slur('stop') }), n('E4', { stem: 'down' }), n('E4', { stem: 'down', length: '1/2' })],
    ), width);
    expect(drawn.slurs).toHaveLength(1);
    expect(drawn.slurs[0][0].x).toBeLessThan(drawn.diamonds[0].x0);
    clean(drawn);
  });

  test.each(WIDTHS)('it goes under a diamond where another voice\'s head leaves no way over it, at %i px', (width) => {
    const { diamonds, heads, slurs: [arc] } = draw(staff(
      [n('B5', { stem: 'up' }), n('B5', { stem: 'up' }), n('B5', { stem: 'up' }), DIAMOND, n('A5', { stem: 'up' })],
      [n('C5', { stem: 'down', length: '1/2' }), n('C5', { stem: 'down' }), n('F4', { stem: 'down', length: '1/8', ...slur('start', 'above') }), DIAMOND, n('D5', { stem: 'down', length: '1/8', ...slur('stop') })],
    ), width);
    const last = heads[heads.length - 1];
    expect(arc[100].y).toBeLessThan(last.y0);
    expect(arc[100].y).toBeGreaterThan(diamonds[diamonds.length - 1].y0);
    for (const h of heads) expect(through(arc, h, 2)).toBe(false);
    for (const d of diamonds) expect(through(arc, d, 1)).toBe(false);
  });
});
