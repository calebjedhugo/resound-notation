/** Slurs and ties have one weight, whatever their length and the size of the staff. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { SP } from '../metrics.js';

const n = (pitch, length = '1/4', extra = {}) => ({ pitch, length, ...extra });
const from = (id = 1) => ({ slurs: { id, type: 'start', side: 'above' } });
const to = (id = 1) => ({ slurs: { id, type: 'stop' } });

/** In staff spaces of the staff itself: ink over the middle of an arc from tip to tip, and at its tips. */
const arcs = (voice) => {
  const svg = new ScoreRenderer({ pixelRatio: 8 }).toSvg({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', ...voice }] }, 900);
  return [...svg.matchAll(/<path class="(slur|tie)" d="([^"]*)" stroke="currentColor" stroke-width="([\d.]+)"/g)].map(([, kind, d, w]) => {
    const v = d.match(/-?[\d.]+/g).map(Number);
    const [y1, y2, y3, y4] = [v[3], v[5], v[9], v[11]];
    return { kind, length: (v[6] - v[0]) / SP, middle: ((3 / 8) * Math.abs(y1 + y2 - y3 - y4) + Number(w)) / SP, tip: Number(w) / SP };
  });
};

test.each([1, 0.7])('slurs, ties and grace slurs of any length are 0.19 thick in the middle and end in fine tips (staff size %d)', (size) => {
  const list = arcs({
    size,
    notes: [
      n('B4', '1/4', from(1)), n('B4', '1/4', to(1)), n('B4', '1/2', { grace: { pitch: 'C5', length: '1/8', slurs: { id: 2, type: 'start', side: 'below' } }, ...to(2) }),
      n('B4', '1/4', from(3)), n('B4'), n('B4'), n('B4'), n('B4', '1/2'), n('B4', '1/2', to(3)),
      n('E5', '1/4', { tie: 'start' }), n('E5', '1/4', { tie: 'stop' }), n('E5', '1/2', { tie: 'start' }), n('E5', '1/1', { tie: 'stop' }),
    ],
  });
  expect(list.filter((a) => a.kind === 'slur')).toHaveLength(3);
  expect(list.filter((a) => a.kind === 'tie')).toHaveLength(2);
  expect(Math.max(...list.map((a) => a.length))).toBeGreaterThan(5 * Math.min(...list.map((a) => a.length)));
  for (const { middle, tip } of list) {
    expect(middle).toBeGreaterThan(0.175);
    expect(middle).toBeLessThan(0.205);
    expect(tip).toBeLessThanOrEqual(0.04);
  }
});
