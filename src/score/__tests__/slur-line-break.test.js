/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const q = (pitch, ...slurs) => ({ pitch, length: '1/4', ...(slurs.length ? { slurs } : {}) });
const start = (extra) => ({ id: 1, type: 'start', ...extra });
const stop = () => ({ id: 1, type: 'stop' });
const bar = (p) => [q(p), q(p), q(p), q(p)];

/** Height of the curve's outer edge at x. */
const yAt = ([x0, y0, x1, y1, x2, y2, x3, y3], x) => {
  const at = (a, b, c, d, t) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
  let t = 0;
  while (t < 1 && at(x0, x1, x2, x3, t) < x) t += 0.005;
  return at(y0, y1, y2, y3, t);
};

/** Two lines of one bar each; a slur joins them. */
const render = (voices, extra = {}, width = 700) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0, 1] }).toSvg({ timeSignature: [4, 4], ...extra, voices }, width);
  const num = (el, a) => Number(el.getAttribute(a));
  return [...div.querySelectorAll('.system')].map((sys) => [...sys.querySelectorAll('.staff')].map((st) => {
    const heads = [...st.querySelectorAll('.note-head')].map((h) => ({ x: num(h, 'x'), y: num(h, 'y') })).sort((a, b) => a.x - b.x);
    // The staff lines run on past the barline when a courtesy signature follows.
    const barlines = [...sys.querySelectorAll('.barlines line, .barlines path')].map((l) => num(l, 'x1')).filter(Number.isFinite);
    const k = Number((/scale\(([\d.]+)\)/.exec(st.getAttribute('transform')) || [0, 1])[1]);
    return {
      heads,
      keyEnd: Math.max(...[...st.querySelectorAll('.key-accidental, .clef, .time-digit')].map((g) => num(g, 'x'))),
      end: Math.max(...barlines) / k,
      slurs: [...st.querySelectorAll('.slur')].map((p) => {
        const v = p.getAttribute('d').match(/-?[\d.]+/g).map(Number);
        return { xa: v[0], ya: v[1], x1: v[2], y1: v[3], x2: v[4], y2: v[5], xz: v[6], yz: v[7], at: (x) => yAt(v, x) };
      }),
    };
  }));
};
const voice = (id, notes, extra = {}) => ({ id, staff: id, clef: 'treble', keySignature: 'D', notes, ...extra });

describe('slurs across a line break', () => {
  test.each([1, 0.75, 1.1])('a staff of size %d: from the note to the barline, then from after the key to the note', (size) => {
    const small = voice('a', [q('B4'), q('C5'), q('C5', start()), q('C5'), q('C5'), q('C5', stop()), q('C5'), q('C5')], { size });
    const [[one], [two]] = render([small, voice('b', [...bar('C5'), ...bar('C5')])]);
    const [out] = one.slurs;
    expect(Math.abs(out.xa - one.heads[2].x)).toBeLessThan(20);
    expect(one.end - out.xz).toBeGreaterThanOrEqual(0);
    expect(one.end - out.xz).toBeLessThan(8);
    const [into] = two.slurs;
    expect(into.xa).toBeGreaterThan(two.keyEnd + 20);
    expect(into.xa).toBeLessThan(two.heads[0].x);
    expect(Math.abs(into.xz - two.heads[1].x)).toBeLessThan(20);
  });

  test('a slur ending on the first note of a line is still long enough to read', () => {
    const [, [two]] = render([voice('a', [q('C5'), q('C5'), q('C5'), q('C5', start()), q('C5', stop()), q('C5'), q('C5'), q('C5')])]);
    const [s] = two.slurs;
    expect(s.xa).toBeGreaterThan(two.keyEnd + 20);
    expect(s.xz - s.xa).toBeGreaterThanOrEqual(24);
  });

  test('a slur on the last note of a line, stem up, is still long enough to read', () => {
    const [[one]] = render([voice('a', [q('E4'), q('E4'), q('E4'), { ...q('E4', start()), stem: 'up' }, q('E4', stop()), q('E4'), q('E4'), q('E4')], { size: 0.75 }), voice('b', [...bar('C5'), ...bar('C5')])]);
    expect(one.slurs[0].xz - one.slurs[0].xa).toBeGreaterThanOrEqual(20);
  });

  test('both open ends stay just outside the staff and the note ends stay by their notes', () => {
    const [[one], [two]] = render([voice('a', [q('B4'), q('B4'), q('B4', start()), q('B4'), q('B4'), q('B4', stop()), q('B4'), q('B4')])]);
    const [out] = one.slurs;
    const [into] = two.slurs;
    for (const y of [out.yz, into.ya]) { expect(y).toBeLessThanOrEqual(-5); expect(y).toBeGreaterThan(-12); }
    expect(Math.abs(out.ya - one.heads[2].y)).toBeLessThan(24);
    expect(Math.abs(into.yz - two.heads[1].y)).toBeLessThan(24);
  });

  test.each([['up', 'C5', 'G6'], ['down', 'A4', 'A3']])('half a slur (%s) clears the notes on its way to the barline', (side, note, far) => {
    const [[one]] = render([voice('a', [q(note, start()), q(note), q(far), q(far), q(note, stop()), q(note), q(note), q(note)], { size: 0.75 }), voice('b', [...bar('C5'), ...bar('C5')])]);
    const [s] = one.slurs;
    for (const h of one.heads.slice(1)) {
      const gap = s.at(h.x + 12) - h.y;
      expect(side === 'up' ? -gap : gap).toBeGreaterThan(10);
    }
  });

  test('a short steep half is one even arc, not a hook', () => {
    const line = bar('C5').slice(1).map((n) => ({ ...n, stem: 'down' }));
    const [, [{ slurs: [{ xa, ya, x1, y1, x2, y2, xz, yz }] }]] = render([voice('a', [...line, q('C4', start({ side: 'above' })), { ...q('G3', stop()), stem: 'down' }, ...line])]);
    const len = Math.hypot(xz - xa, yz - ya);
    const [ux, uy] = [(xz - xa) / len, (yz - ya) / len];
    expect(uy).toBeGreaterThan(ux);
    // Both control points stand equally far off the line between the ends, and from the end beside them.
    const off = (x, y) => (x - xa) * uy - (y - ya) * ux;
    const along = (x, y) => (x - xa) * ux + (y - ya) * uy;
    expect(Math.abs(off(x1, y1) - off(x2, y2))).toBeLessThan(2);
    expect(Math.abs(along(x1, y1) - (len - along(x2, y2)))).toBeLessThan(2);
    expect(off(x1, y1)).toBeGreaterThan(0.15 * len);
    expect(off(x1, y1)).toBeLessThan(0.35 * len);
  });

  test.each([
    ['above the staff, slur below', ['F6', 'B5', 'E6'], 'below', ['G4', 'E4'], 'down'],
    ['in the staff, slur below', ['E5', 'D5', 'F5'], 'below', ['E4', 'D4'], 'down'],
    ['below the staff, slur above', ['G3', 'B3', 'A3'], 'above', ['C5', 'E5'], 'up'],
  ])('half a slur does not cross the notes of the other voice: %s', (_, [a, b, c], side, [low, lower], other) => {
    const own = [q(a), q(b), q(c, start({ side })), q(b), q(b), q(a), q(c, stop()), q(b)].map((n) => ({ ...n, stem: other === 'down' ? 'up' : 'down' }));
    const rest = [low, lower, low, lower, low, lower, low, lower].map((p) => ({ ...q(p), stem: other }));
    const lines = render([voice('a', own, { id: 'v1', staff: 'a' }), voice('a', rest, { id: 'v2', staff: 'a' })]);
    const d = side === 'below' ? 1 : -1;
    for (const [staff] of lines) {
      const [s] = staff.slurs;
      const others = staff.heads.filter((h) => d * (h.y - 10 * d) > d * Math[side === 'below' ? 'max' : 'min'](s.ya, s.yz));
      expect(others).toHaveLength(4);
      for (const h of staff.heads) if (h.x + 12 > s.xa + 10 && h.x + 12 < s.xz - 10) expect(d * (s.at(h.x + 12) - h.y) * (others.includes(h) ? -1 : 1)).toBeGreaterThan(9);
    }
  });

  /** A line of sixteenths, `tail` the last of them, slurred to the next line; the first of these has an articulation. */
  const sixteenths = (tail, width, articulation) => {
    const first = 16 - tail.length;
    const notes = [...Array(first).fill('G4'), ...tail].map((pitch, i) => ({ pitch, length: '1/16', stem: 'up', ...(i === first && { slurs: [start({ side: 'below' })], articulation }) }));
    return render([voice('a', [...notes, q('G4', stop()), q('G4'), q('G4'), q('G4')])], {}, width)[0][0];
  };

  test.each([380, 420])('a low note more than a space from an open end does not pull it down, and the half goes round it, %i px', (width) => {
    const { slurs: [s], heads } = sixteenths(['G4', 'G4', 'G4', 'G4', 'G4', 'C4'], width);
    expect(s.yz).toBeCloseTo(sixteenths(Array(6).fill('G4'), width).slurs[0].yz, 0);
    expect(s.at(heads[15].x + 12) - heads[15].y).toBeGreaterThan(10);
  });

  test.each([380, 420])('nor does the half then leave an accented note at its other end: rather the open end goes down, %i px', (width) => {
    const { slurs: [s], heads } = sixteenths(['B4', 'E4', 'B3'], width, 'accent');
    expect(s.ya - heads[13].y).toBeLessThan(30);
    expect(s.yz).toBeGreaterThan(heads[15].y);
    expect(s.at(heads[15].x + 12) - heads[15].y).toBeGreaterThan(10);
  });

  test('half of a slur between two hands lies on the staff of its own note', () => {
    const rest = { length: '1/4', hidden: true };
    const [one, two] = render([
      voice('r', [rest, rest, q('C5', start()), q('C5'), ...bar('C5')], { part: 'p' }),
      voice('l', [...bar('E3'), q('E3', stop()), q('E3'), q('E3'), q('E3')], { clef: 'bass', part: 'p' }),
    ], { staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }] });
    expect(one.map((s) => s.slurs.length)).toEqual([1, 0]);
    expect(two.map((s) => s.slurs.length)).toEqual([0, 1]);
    const [s] = two[1].slurs;
    expect(Math.abs(s.yz - two[1].heads[0].y)).toBeLessThan(60);
    expect(Math.abs(s.ya - s.yz)).toBeLessThan(80);
  });
});
