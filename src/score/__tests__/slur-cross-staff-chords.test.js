/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const start = (side) => ({ slurs: { id: 1, type: 'start', side } });
const stop = { slurs: { id: 1, type: 'stop' } };
const low = { staffShift: 1 };
const rest = (length = '1/2') => ({ length, hidden: true });
/** A chord over both staves: its lowest notes stand on the lower one. */
const wide = (length, lowNotes, highNotes, extra) => [...lowNotes.map((pitch) => ({ pitch, ...low })), ...highNotes.map((pitch) => ({ pitch }))].map((n) => ({ ...n, length, ...extra }));
const piano = (right, left = [rest('1/1')], more = []) => ({
  timeSignature: [4, 4],
  staffGroups: [{ type: 'brace', voiceIds: ['r', ...more.map((_, i) => `m${i}`), 'l'] }],
  voices: [
    { id: 'r', staff: 'r', part: 'P1', clef: 'treble', keySignature: 'C', notes: right },
    ...more.map((notes, i) => ({ id: `m${i}`, staff: 'r', part: 'P1', clef: 'treble', keySignature: 'C', notes })),
    { id: 'l', staff: 'l', part: 'P1', clef: 'bass', keySignature: 'C', notes: left },
  ],
});

/** Slurs and noteheads in the system's own coordinates. */
const draw = (song, width = 700) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({}).toSvg(song, width);
  const num = (el, a) => Number(el.getAttribute(a));
  const dy = (el) => { const m = /translate\([^ ,)]+[ ,]+([-\d.]+)\)/.exec(el.closest('.staff')?.getAttribute('transform') || ''); return m ? Number(m[1]) : 0; };
  const sys = div.querySelector('.system');
  const heads = [...sys.querySelectorAll('.note-head')].map((h) => ({ x: num(h, 'x') + 12, y: num(h, 'y') + dy(h) })).sort((a, b) => a.x - b.x || a.y - b.y);
  const slurs = [...sys.querySelectorAll('.slur')].map((p) => {
    const v = p.getAttribute('d').match(/-?[\d.]+/g).map(Number).map((n, i) => (i % 2 ? n + dy(p) : n));
    const at = (t) => [0, 1].map((k) => (1 - t) ** 3 * v[k] + 3 * (1 - t) ** 2 * t * v[2 + k] + 3 * (1 - t) * t * t * v[4 + k] + t ** 3 * v[6 + k]);
    return { xa: v[0], ya: v[1], xz: v[6], yz: v[7], points: Array.from({ length: 41 }, (_, i) => at(i / 40)) };
  });
  return { heads, slurs };
};
const column = (heads, i) => { const xs = [...new Set(heads.map((h) => Math.round(h.x / 20)))]; return heads.filter((h) => Math.round(h.x / 20) === xs.at(i)).map((h) => h.y); };
const meetsHead = (slur, heads) => slur.points.some(([x, y]) => heads.some((h) => ((x - h.x) / 12) ** 2 + ((y - h.y) / 9) ** 2 < 1));

describe('slurs on chords over two staves', () => {
  test.each([375, 1000])('the upper slur lies at the top heads, the lower one at the bottom heads (%i px)', (width) => {
    const song = (side, stem) => piano([wide('1/2', ['G3', 'B3'], ['F4', 'B4'], { stem, ...start(side) }), wide('1/2', ['G3', 'B3'], ['E4', 'G4'], { stem, ...stop })]);
    const over = draw(song('above', 'down'), width);
    const under = draw(song('below', 'up'), width);
    for (const [end, i] of [['ya', 0], ['yz', -1]]) {
      const top = Math.min(...column(over.heads, i)) - over.slurs[0][end];
      const bottom = under.slurs[0][end] - Math.max(...column(under.heads, i));
      expect(top).toBeGreaterThan(14);
      expect(top).toBeLessThan(26);
      expect(bottom).toBeGreaterThan(14);
      expect(bottom).toBeLessThan(26);
    }
    expect(meetsHead(over.slurs[0], over.heads)).toBe(false);
    expect(meetsHead(under.slurs[0], under.heads)).toBe(false);
  });

  test('from a note on the lower staff the slur rises to the top head of the chord', () => {
    const { heads, slurs: [slur] } = draw(piano([rest('1/1')], [{ pitch: 'G3', length: '1/4', stem: 'down', ...start('above') }, { pitch: 'E3', length: '1/4' }, [{ pitch: 'F3', length: '1/2', stem: 'down', ...stop }, { pitch: 'F4', length: '1/2', stem: 'down', staffShift: -1 }]]));
    const last = Math.min(...column(heads, -1));
    expect(last - slur.yz).toBeGreaterThan(14);
    expect(last - slur.yz).toBeLessThan(26);
  });
});

describe('slurs that fall between the hands', () => {
  const eighth = (pitch, beam, extra) => ({ pitch, length: '1/8', beam, ...extra });

  test.each([375, 1000])('to a stem of the beam between the staves they end high over it, no steeper than 45 degrees (%i px)', (width) => {
    const { slurs: [slur], heads } = draw(piano([eighth('D5', 'start', start('above')), eighth('C3', 'end', { ...low, ...stop }), rest('1/4'), rest()]), width);
    expect(slur.yz).toBeGreaterThan(slur.ya);
    expect(slur.yz - slur.ya).toBeLessThanOrEqual(slur.xz - slur.xa + 0.1);
    expect(meetsHead(slur, heads)).toBe(false);
  });

  test('a gentle fall still ends close to the beam', () => {
    const { slurs: [slur], heads } = draw(piano([eighth('C4', 'start', start('above')), eighth('E3', 'continue', low), eighth('E3', 'continue', low), eighth('C3', 'end', { ...low, ...stop }), rest()]), 1000);
    expect(slur.yz - slur.ya).toBeLessThan(slur.xz - slur.xa - 10);
    expect(slur.yz).toBeGreaterThan(heads[0].y + 40);
  });

  test('an accent that stands beyond the notes of another voice does not draw the slur over them', () => {
    const run = (pitches, extra) => pitches.map((pitch, i) => ({ pitch, length: '1/32', beam: i ? (i < pitches.length - 1 ? 'continue' : 'end') : 'start', ...extra(i) }));
    const upper = [...run(['D5', 'F5', 'A5', 'C6', 'E6', 'F6', 'G6', 'A6'], () => ({ stem: 'up' })), rest('1/4'), rest()];
    const lower = [...run(['B4', 'G4', 'E4', 'C4', 'A3', 'F3', 'D3', 'B3'], (i) => ({ ...(i > 3 ? low : {}), ...(i ? {} : { articulation: 'accent', ...start('above') }), ...(i === 7 ? stop : {}) })), rest('1/4'), rest()];
    const { slurs: [slur], heads } = draw(piano(upper, [rest('1/1')], [lower]), 1000);
    const [first] = heads; // the D5 over the B4
    expect(slur.ya).toBeGreaterThan(first.y - 10);
    expect(Math.min(...slur.points.map(([, y]) => y))).toBeGreaterThan(first.y - 12);
  });
});
