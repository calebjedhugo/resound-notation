/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const SP = 20;
const WIDTHS = [320, 375, 1000];
const num = (el, a) => Number(el.getAttribute(a) || 0);
const chord = (pitches, length, extra) => ({ pitch: pitches[0], length, ...(pitches[1] ? { chord: pitches.slice(1).map((pitch) => ({ pitch })) } : {}), ...extra });
/** Two notes or chords in tremolo; `more` goes on both. */
const pair = (a, b, length, more = {}, strokes = 3) => [[a, 'start'], [b, 'stop']].map(([p, type]) => chord([].concat(p), length, { tremolo: { strokes, type }, ...more }));
const treble = (notes, extra = {}) => ({ timeSignature: [4, 4], voices: [{ id: 'v', staff: 's', clef: 'treble', keySignature: 'C', notes, ...extra }] });
const hidden = (length) => ({ length, hidden: true });

/** Each line's ink in the coordinates it is drawn in. `bars` are the strokes between two notes. */
const draw = (song, width = 1000, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(song, width);
  return [...div.querySelectorAll('.system')].map((system) => {
    const all = (query) => [...system.querySelectorAll(query)];
    const strokes = (query) => all(query).map((el) => {
      const [x0, y0, x1, y1, h] = el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
      return { x0, x1, y0, y1, top: Math.min(y0, y1, y0 + h, y1 + h), bottom: Math.max(y0, y1, y0 + h, y1 + h), staff: el.closest('.staff') };
    });
    const ink = (query) => all(query).map((el) => {
      const [x, y, k] = el.hasAttribute('transform') ? el.getAttribute('transform').match(/-?[\d.]+/g).map(Number) : [num(el, 'x'), num(el, 'y'), 1];
      const b = box(el.getAttribute('href').slice(4));
      return { x0: x + b.x0 * k, x1: x + b.x1 * k, y0: y + b.y0 * k, y1: y + b.y1 * k, staff: el.closest('.staff') };
    }).sort((a, b) => a.x0 - b.x0);
    const stems = all('.note-stem').map((l) => ({ x: num(l, 'x1'), from: num(l, 'y1'), tip: num(l, 'y2') })).sort((a, b) => a.x - b.x);
    return { system, bars: strokes('path.tremolo'), beams: strokes('.beam'), heads: ink('.note-head'), signs: ink('.accidental'), flags: all('.flag').length, stems, ties: all('.tie') };
  });
};
const rise = ({ y0, y1 }) => Math.abs(y1 - y0) / SP;

describe('two half notes in tremolo', () => {
  test.each([['E4', 'E6'], ['F6', 'A3'], [['C4', 'E4'], ['A5', 'C6']], ['A4', 'B4']])('%s and %s: level bars that join two stems on one side', (a, b) => {
    for (const width of WIDTHS) {
      const [{ bars, stems, heads }] = draw(treble([...pair(a, b, '1/2')]), width);
      expect(bars).toHaveLength(3);
      const [s, t] = stems;
      expect(Math.sign(s.tip - s.from)).toBe(Math.sign(t.tip - t.from));
      for (const k of bars) {
        expect(rise(k)).toBeLessThan(0.52); // with half a stem on either side
        expect([k.x0, k.x1].map(Math.round)).toEqual([Math.round(s.x - 1.46), Math.round(t.x + 1.46)]);
        heads.forEach((h) => expect(h.x1 < k.x0 + 2.5 || h.x0 > k.x1 - 2.5 || h.y1 < k.top || h.y0 > k.bottom).toBe(true));
      }
      const tops = bars.map((k) => k.top).sort((p, q) => p - q);
      expect((tops[1] - tops[0]) / SP).toBeCloseTo(0.75, 2);
      // The outer bar lies at the tips.
      expect(Math.min(...bars.flatMap((k) => [k.top, k.bottom]).map((y) => Math.abs(y - s.tip)))).toBeLessThan(0.51 * SP);
    }
  });
});

describe('two shorter notes in tremolo', () => {
  test('quarters: short bars, clear of both stems, also with a sign before the second', () => {
    for (const width of WIDTHS) {
      const [{ bars, beams, stems: [s, t] }] = draw(treble([...pair('C4', 'F#4', '1/4'), hidden('1/2')]), width);
      expect(beams).toHaveLength(0);
      expect(bars).toHaveLength(3);
      for (const k of bars) {
        expect(k.x0 - s.x).toBeGreaterThanOrEqual(0.5 * SP - 0.1);
        expect(t.x - k.x1).toBeCloseTo(k.x0 - s.x, 0);
        expect(k.x1 - k.x0).toBeGreaterThanOrEqual(1.5 * SP - 0.1);
        expect(rise(k)).toBeLessThanOrEqual(0.5);
      }
    }
  });

  test('eighths: one beam, the other bars short, no flags', () => {
    const [{ bars, beams, flags, stems: [s, t] }] = draw(treble([...pair('A4', 'E5', '1/8', { stem: 'down' }, 2), hidden('1/2'), hidden('1/4')]));
    expect(flags).toBe(0);
    expect(beams).toHaveLength(1);
    expect(beams[0].x1 - beams[0].x0).toBeCloseTo(t.x - s.x + 2.92, 0);
    expect(bars).toHaveLength(2);
    bars.forEach((k) => { expect(k.x0 - s.x).toBeGreaterThan(9.9); expect(t.x - k.x1).toBeGreaterThan(9.9); expect(k.bottom).toBeLessThan(beams[0].bottom); });
  });

  test('they are a beam of their own where the meter would part them', () => {
    const plain = { pitch: 'A4', length: '1/8' };
    const [{ beams, stems }] = draw(treble([plain, plain, plain, ...pair('A4', 'C5', '1/8', {}, 2), plain, plain, plain]));
    const own = beams.filter((k) => k.x0 > stems[3].x - 3 && k.x1 < stems[4].x + 3);
    expect(own).toHaveLength(1);
    expect(own[0].x1 - own[0].x0).toBeCloseTo(stems[4].x - stems[3].x + 2.92, 0);
  });
});

describe('two notes without stems in tremolo', () => {
  const clearOf = (k, list) => list.forEach((h) => {
    const beside = Math.max(h.x0 - k.x1, k.x0 - h.x1);
    const apart = Math.max(h.y0 - k.bottom, k.top - h.y1);
    expect(Math.max(beside, apart)).toBeGreaterThanOrEqual(0.5 * SP - 0.2);
  });

  test.each([
    [['D3', 'E3', 'G3'], ['A4', 'C#5', 'F5']], [['A5', 'C6'], ['E4', 'G4']], ['E4', 'G#4'], ['Bb5', 'Ab5'],
  ])('%s and %s: bars float between the ink of both, almost level', (a, b) => {
    for (const width of WIDTHS) {
      const [{ bars, heads, signs, stems }] = draw({ ...treble([...pair(a, b, '1/1')]), timeSignature: [8, 4] }, width);
      expect(stems).toHaveLength(0);
      expect(bars).toHaveLength(3);
      for (const k of bars) {
        clearOf(k, [...heads, ...signs]);
        expect(k.x1 - k.x0).toBeGreaterThanOrEqual(1.5 * SP - 0.1);
        expect(rise(k)).toBeLessThanOrEqual(0.351);
      }
    }
  });

  test('in a crowded line they keep the length that tells them from the strokes of one note', () => {
    const bar = pair('E4', 'G4', '1/1', { beats: 2 });
    const [{ bars }] = draw(treble([bar, bar, bar, bar].flat()), 320, { lineBreaks: [0] });
    expect(bars).toHaveLength(12);
    bars.forEach((k) => expect(k.x1 - k.x0).toBeGreaterThanOrEqual(2.5 * SP - 0.1));
    expect(Math.min(...bars.map((k) => k.x1 - k.x0))).toBeLessThan(3 * SP); // crowded indeed
  });

  test('level with the outermost head on the side the stems would take', () => {
    const edges = (a, b) => { const [{ bars, heads }] = draw({ ...treble([...pair(a, b, '1/1')]), timeSignature: [8, 4] }); return { top: Math.min(...bars.map((k) => k.top)), bottom: Math.max(...bars.map((k) => k.bottom)), heads }; };
    const low = edges('C4', 'E4');
    expect(Math.abs(low.top - Math.min(...low.heads.map((h) => h.y0))) / SP).toBeLessThan(0.3);
    const high = edges('F5', 'A5');
    expect(Math.abs(high.bottom - Math.max(...high.heads.map((h) => h.y1))) / SP).toBeLessThan(0.3);
  });

  test('make way for another voice', () => {
    const two = (more) => ({ timeSignature: [4, 4], voices: [
      { id: 'a', staff: 's', clef: 'treble', keySignature: 'C', notes: [...pair('E4', 'G4', '1/1', { beats: 2 })] },
      ...(more ? [{ id: 'b', staff: 's', clef: 'treble', keySignature: 'C', notes: [hidden('1/4'), { pitch: 'E4', length: '1/4' }, hidden('1/2')] }] : []),
    ] });
    for (const width of WIDTHS) {
      const [{ bars, heads }] = draw(two(true), width);
      expect(heads).toHaveLength(3);
      bars.forEach((k) => clearOf(k, heads));
    }
  });

  test('a tie that rings on from another voice ends before them', () => {
    const [{ bars, ties }] = draw({ timeSignature: [4, 4], voices: [
      { id: 'a', staff: 's', clef: 'treble', keySignature: 'C', notes: [{ pitch: 'G4', length: '1/4', letRing: true, stem: 'up' }, hidden('1/4'), hidden('1/2')] },
      { id: 'b', staff: 's', clef: 'treble', keySignature: 'C', notes: [...pair('D4', 'F4', '1/1', { beats: 2 })] },
    ] });
    expect(ties).toHaveLength(1);
    const end = Math.max(...ties[0].getAttribute('d').match(/-?[\d.]+ /g).map(Number));
    const left = Math.min(...bars.map((k) => k.x0));
    expect(left).toBeGreaterThan(Number(ties[0].getAttribute('d').match(/M(-?[\d.]+)/)[1]));
    expect(end).toBeLessThan(left);
  });
});

test.each(['1/2', '1/4', '1/1'])('between two staves the bars of a %s stand between them, close together', (length) => {
  const [low, high] = pair(['E3', 'A3'], 'C5', length);
  const song = { timeSignature: [8, 4], voices: [
    { id: 'r', staff: 'r', clef: 'treble', keySignature: 'C', notes: [{ length: '1/1' }, { length: '1/1' }] },
    { id: 'l', staff: 'l', clef: 'bass', keySignature: 'C', notes: [low, { ...high, staffShift: -1 }] },
  ], staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }] };
  for (const width of WIDTHS) {
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer().toSvg(song, width);
    const [top, bottom] = [...div.querySelectorAll('.staff')].map((el) => Number(el.getAttribute('transform').match(/translate\(0 (-?[\d.]+)/)[1]));
    const ys = [...div.querySelectorAll('path.tremolo')].map((el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number)).flatMap(([, y0, , y1]) => [y0, y1]);
    expect(ys).toHaveLength(6);
    expect(Math.min(...ys)).toBeGreaterThan(top + 80);
    expect(Math.max(...ys)).toBeLessThan(bottom);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual((0.5 + 1.5 + 0.5) * SP);
  }
});

describe('a tremolo over a barline', () => {
  const bar = ['1/4', '1/4', '1/4', '1/4'].map((length) => ({ pitch: 'A4', length }));
  const over = (length, before = 1) => treble([
    ...Array.from({ length: before }, () => bar).flat(), { pitch: 'A4', length: '1/2' }, ...pair('E4', 'A4', length, { beats: 2 }), { pitch: 'A4', length: '1/2' }, ...bar, ...bar,
  ]);

  test.each(['1/2', '1/1'])('of a %s stays on one line', (length) => {
    for (const before of [1, 2, 3, 4]) {
      for (const width of [375, 480, 600]) expect(draw(over(length, before), width).flatMap((l) => l.bars)).toHaveLength(3);
    }
  });

  test.each(['1/2', '1/1'])('of a %s goes on in the next line where the song breaks it', (length) => {
    const lines = draw(over(length), 600, { lineBreaks: [0, 2] });
    expect(lines.map((l) => l.bars.length)).toEqual([3, 3]);
  });
});
