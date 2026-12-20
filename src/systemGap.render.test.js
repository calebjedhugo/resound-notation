/** @jest-environment jsdom */
import { NotationRenderer } from './NotationRenderer.js';

const ty = (g) => Number(/translate\(\s*[-\d.]+[ ,]+([-\d.]+)/.exec(g.getAttribute('transform'))[1]);

function systemTops(systemGap) {
  const notes = Array.from({ length: 24 }, () => ({ pitch: 'C5', length: '1/4' }));
  const r = new NotationRenderer({ width: 500, ...(systemGap !== undefined ? { systemGap } : {}) });
  const svg = r.render({ timeSignature: [4, 4], voices: [{ id: 'a', clef: 'treble', notes }] });
  return [...svg.querySelectorAll('.staff[data-system-index]')].map(ty);
}

describe('systemGap option', () => {
  it('widens the space between systems by exactly the extra gap', () => {
    const base = systemTops();
    const wide = systemTops(220);
    expect(base.length).toBeGreaterThan(1);
    expect(wide.length).toBe(base.length);
    expect((wide[1] - wide[0]) - (base[1] - base[0])).toBeCloseTo(100);
  });
});

describe('minStaffGap option', () => {
  it('sets the floor between the staves of one system', () => {
    const tops = (opt) => {
      const notes = [{ pitch: 'B4', length: '1/1' }];
      const r = new NotationRenderer({ width: 500, ...opt });
      const svg = r.render({
        timeSignature: [4, 4],
        voices: [{ id: 'a', clef: 'treble', notes }, { id: 'b', clef: 'treble', notes }],
        staffGroups: [{ type: 'bracket', voiceIds: ['a', 'b'] }],
      });
      return [...svg.querySelectorAll('.staff[data-system-index]')].map(ty);
    };
    const base = tops({});
    const wide = tops({ minStaffGap: 140 });
    expect((wide[1] - wide[0]) - (base[1] - base[0])).toBeCloseTo(60);
  });
});
