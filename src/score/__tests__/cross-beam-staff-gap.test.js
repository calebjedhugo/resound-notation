/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const SP = 20;
const WIDTHS = [320, 375, 1000];
const num = (el, a) => Number(el.getAttribute(a));
const e = (pitch, beam, extra = {}) => ({ pitch, length: '1/8', beam, ...extra });
const up = { staffShift: -1 }; // printed on the treble staff
const rest = (length = '1/2') => ({ length, hidden: true });
/** Two beamed eighths, the first on the upper staff, the second on the lower. */
const pair = (high, low, extra) => [e(high, 'start', { ...up, ...extra }), e(low, 'end')];

/** Bars for piano. The beams between the staves are the left hand's. */
const piano = (left, right = left.map(() => [rest('1/1')]), others = []) => ({
  timeSignature: [4, 4],
  staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
  voices: [
    { id: 'r', staff: 'r', clef: 'treble', keySignature: 'C', notes: right.flat() },
    { id: 'l', staff: 'l', clef: 'bass', keySignature: 'C', notes: left.flat() },
    ...others,
  ],
});

/** Per system, in its own coordinates and from the upper staff's last line: the gap, the beams between the staves, all heads, stems and dynamics. */
const draw = (song, width = 1000, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(song, width);
  return [...div.querySelectorAll('.system')].map((sys) => {
    const down = (el) => { const s = el.closest('.staff'); return (s ? Number(s.getAttribute('transform').match(/translate\(0 (-?[\d.]+)/)[1]) : 0) - 80; };
    const glyphs = (query) => [...sys.querySelectorAll(query)].map((u) => { const b = box(u.getAttribute('href').slice(4)); const [x, y] = [num(u, 'x'), num(u, 'y') + down(u)]; return { x0: x + b.x0, x1: x + b.x1, y0: y + b.y0, y1: y + b.y1 }; });
    const stems = [...sys.querySelectorAll('.note-stem')].map((l) => ({ x: num(l, 'x1'), y0: Math.min(num(l, 'y1'), num(l, 'y2')) + down(l), y1: Math.max(num(l, 'y1'), num(l, 'y2')) + down(l) }));
    const beams = [...sys.querySelectorAll('.beam')].filter((b) => !b.closest('.staff')).map((b) => {
      const v = b.getAttribute('d').match(/-?[\d.]+/g).map(Number);
      const ys = [v[1], v[3], v[1] + v[4], v[3] + v[4]].map((y) => y - 80);
      return { x0: v[0], x1: v[2], y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    const [, lower] = sys.querySelectorAll('.staff');
    return { gap: down(lower.firstElementChild), beams, stems, heads: glyphs('.note-head'), dynamics: glyphs('.dynamic use') };
  });
};

describe('staves joined by a beam', () => {
  test.each(WIDTHS)('stand 8 spaces apart at %i px, other systems of the piece do not', (width) => {
    const plain = ['C3', 'C3', 'C3', 'C3'].map((pitch) => ({ pitch, length: '1/4' }));
    const [joined, other] = draw(piano([[...pair('B4', 'D3'), rest('1/4'), rest()], plain]), width, { lineBreaks: [0, 1] });
    expect(joined.gap).toBeCloseTo(8 * SP, 0);
    expect(other.gap).toBeLessThan(5 * SP);
  });

  /** The white over the dashes of an octave line of the lower hand, and the drawing. */
  const octave = (left, width) => {
    const [sys] = draw(piano(left), width, { lineBreaks: [0] });
    const svg = new ScoreRenderer({ lineBreaks: [0] }).toSvg(piano(left), width);
    return { ...sys, over: sys.gap + Number(/class="ottava".*?<path d="M-?[\d.]+ (-?[\d.]+)H/.exec(svg)[1]) };
  };

  test.each(WIDTHS)('open farther for an octave line of the lower hand in another bar, with the beam still midway, at %i px', (width) => {
    const high = ['A5', 'A5', 'A5', 'A5'].map((pitch) => ({ pitch, length: '1/4' }));
    const { gap, over, beams: [beam] } = octave([[...pair('B4', 'D3'), rest('1/4'), rest()], [{ ottava: '8va' }, ...high, { ottava: 'stop' }]], width);
    expect(over).toBeGreaterThan(Math.min(gap - over - SP, 4 * SP) - 0.2 * SP);
    expect(over).toBeLessThan(5 * SP);
    expect(Math.abs((beam.y0 + beam.y1) / 2 - gap / 2)).toBeLessThan(0.1 * SP);
  });

  test.each(WIDTHS)('but not for one that runs over the beam itself, at %i px', (width) => {
    const { gap } = octave([[{ ottava: '8va' }, ...pair('B4', 'D3'), { ottava: 'stop' }, rest('1/4'), rest()]], width);
    expect(gap).toBeCloseTo(8 * SP, 0);
  });

  test.each(WIDTHS)('the beams float at one height, clear of both staves, at %i px', (width) => {
    const bar = [...pair('B4', 'D3'), ...pair('E4', 'A2'), ...pair('F5', 'E3'), ...pair('G4', 'F2')];
    const systems = draw(piano([bar]), width);
    const beams = systems.flatMap((s) => s.beams);
    expect(beams).toHaveLength(4);
    for (const { gap, beams: list } of systems) {
      for (const b of list) {
        expect(b.y0).toBeGreaterThanOrEqual(1.5 * SP);
        expect(gap - b.y1).toBeGreaterThanOrEqual(1.5 * SP);
        expect(Math.abs((b.y0 + b.y1) / 2 - gap / 2)).toBeLessThan(0.1 * SP);
      }
    }
  });

  test('sixteenths are centred as a whole', () => {
    const [{ gap, beams }] = draw(piano([[e('B4', 'start', { ...up, length: '1/16' }), e('D3', 'end', { length: '1/16' }), rest('1/8'), rest('1/4'), rest()]]));
    expect(beams).toHaveLength(2);
    expect((Math.min(...beams.map((b) => b.y0)) + Math.max(...beams.map((b) => b.y1))) / 2).toBeCloseTo(gap / 2, 0);
  });

  test.each(WIDTHS)('a stem of another voice does not reach the beam at %i px', (width) => {
    const other = { id: 'x', staff: 'l', clef: 'bass', keySignature: 'C', notes: [rest('1/8'), { pitch: 'E4', length: '1/4', stem: 'up' }, rest('1/8'), rest()] };
    const low = [e('B4', 'start', up), e('D3', 'continue'), e('B4', 'continue', up), e('D3', 'end'), rest()];
    const [{ beams: [beam], stems }] = draw(piano([low], undefined, [other]), width);
    const [stem] = stems.filter((s) => s.x > beam.x0 && s.x < beam.x1);
    expect(stem.y0 - beam.y1).toBeGreaterThanOrEqual(0.5 * SP - 0.5);
  });

  test.each(WIDTHS)('notes on ledger lines open the staves further at %i px', (width) => {
    const [{ gap, beams: [beam], heads }] = draw(piano([[...pair('G3', 'E4'), rest('1/4'), rest()]]), width);
    const middle = (h) => (h.y0 + h.y1) / 2;
    const [high, low] = heads.map(middle).sort((a, b) => a - b);
    expect(gap).toBeGreaterThan(8 * SP);
    expect(beam.y0 - high).toBeGreaterThanOrEqual(2 * SP - 0.5);
    expect(low - beam.y1).toBeGreaterThanOrEqual(2 * SP - 0.5);
  });

  test.each(WIDTHS)('a dynamic under the beam fits in without more room at %i px', (width) => {
    const right = [{ dynamic: 'p', placement: 'below' }, rest('1/1')];
    const [{ gap, beams: [beam], dynamics: [p] }] = draw(piano([[...pair('B4', 'D3'), rest('1/4'), rest()]], [right]), width);
    expect(gap).toBeCloseTo(8 * SP, 0);
    expect(p.y0).toBeGreaterThan(beam.y1);
    expect(p.y1).toBeLessThan(gap);
  });
});
