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
const render = (voices, extra = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0, 1] }).toSvg({ timeSignature: [4, 4], ...extra, voices }, 700);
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
        return { xa: v[0], ya: v[1], xz: v[6], yz: v[7], at: (x) => yAt(v, x) };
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
