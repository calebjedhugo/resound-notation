/** @jest-environment jsdom */
import { NotationRenderer } from './NotationRenderer.js';

// Points along a slur's outer curve: the first cubic of its path.
function outerCurve(path) {
  const n = path.getAttribute('d').match(/-?[\d.]+/g).map(Number);
  const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = n;
  return (t) => {
    const u = 1 - t;
    return {
      x: u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1,
      y: u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1,
    };
  };
}
const yAtX = (curve, x) => {
  let best = curve(0);
  for (let t = 0; t <= 1; t += 0.01) {
    const p = curve(t);
    if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
  }
  return best.y;
};
const tx = (g) => Number(/translate\(\s*([-\d.]+)/.exec(g.getAttribute('transform'))[1]);
const ty = (g) => Number(/translate\(\s*[-\d.]+[ ,]+([-\d.]+)/.exec(g.getAttribute('transform'))[1]);

function render(notes, ts = [6, 8]) {
  const r = new NotationRenderer({ width: 1200 });
  return r.render({ timeSignature: ts, voices: [{ id: 'a', clef: 'treble', notes }] });
}

describe('slurs clear the notes they span (Gould: never through a note)', () => {
  it('rises over a high interior note between two low ends (stems down group, slur above)', () => {
    const svg = render([
      { pitch: 'F5', length: '1/4', slur: 'start' }, { pitch: 'C6', length: '1/8' },
      { pitch: 'A5', length: '1/4' }, { pitch: 'F5', length: '1/8', slur: 'stop' },
    ]);
    const curve = outerCurve(svg.querySelector('.slur'));
    const notes = [...svg.querySelectorAll('.note')];
    const high = notes[1];
    const headTop = ty(high) - 10;
    expect(yAtX(curve, tx(high))).toBeLessThan(headTop - 5);
  });

  it('goes below an all-stems-up group and clears its lowest interior head', () => {
    const svg = render([
      { pitch: 'B4', length: '1/8', slur: 'start' }, { pitch: 'G4', length: '1/8' },
      { pitch: 'E4', length: '1/8' }, { pitch: 'F4', length: '1/4', dotted: true, slur: 'stop' },
    ]);
    const curve = outerCurve(svg.querySelector('.slur'));
    const low = [...svg.querySelectorAll('.note')][2];
    const y = yAtX(curve, tx(low));
    expect(y).toBeGreaterThan(ty(low) + 10 + 5);
  });

  it('starts beyond a beam when the first stem points toward the slur', () => {
    // C5 G4 C5 (stems up, beamed) then E5 D5 C5 (stems down): mixed -> above
    const n = (p, x = {}) => ({ pitch: p, length: '1/8', ...x });
    const svg = render([n('C5', { slur: 'start' }), n('G4'), n('C5'), n('E5'), n('D5'), n('C5', { slur: 'stop' })]);
    const d = svg.querySelector('.slur').getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const startY = d[1];
    const firstStem = svg.querySelector('.note .note-stem');
    const stemTop = ty(firstStem.closest('.note')) + Number(firstStem.getAttribute('y2'));
    expect(startY).toBeLessThan(stemTop);
  });
});
