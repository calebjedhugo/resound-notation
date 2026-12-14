/** @jest-environment jsdom */
import { NotationRenderer } from './NotationRenderer.js';

// Sixteen measures of quarters: enough to need several systems at width 1000.
const song = {
  timeSignature: [4, 4],
  voices: [{ id: 'm', clef: 'treble', notes: Array.from({ length: 64 }, (_, i) => ({ pitch: ['C5', 'D5', 'E5', 'F5'][i % 4], length: '1/4' })) }],
};

const systemStarts = (opts) => {
  const r = new NotationRenderer({ width: 1000, ...opts });
  const svg = r.render(song);
  return [...new Set([...svg.querySelectorAll('[data-start-measure]')].map((g) => g.getAttribute('data-start-measure')))];
};

describe('spacingScale option', () => {
  it('defaults to the legacy layout', () => {
    expect(systemStarts({ spacingScale: 1 })).toEqual(systemStarts({}));
  });

  it('packs more measures per system when below 1', () => {
    expect(systemStarts({ spacingScale: 0.6 }).length).toBeLessThan(systemStarts({}).length);
  });

  it('does not leak into the next renderer', () => {
    const before = systemStarts({});
    systemStarts({ spacingScale: 0.5 });
    expect(systemStarts({})).toEqual(before);
  });
});
