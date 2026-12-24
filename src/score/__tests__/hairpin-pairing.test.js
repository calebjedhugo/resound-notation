/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const quarters = (n) => Array.from({ length: n }, () => ({ pitch: 'B4', length: '1/4' }));
const draw = (notes, width = 900) => new ScoreRenderer().toSvg({ timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', keySignature: 'C', notes }] }, width);
/** Every letter of the dynamics, with its x. */
const letters = (svg) => [...svg.matchAll(/href="#rs-dyn-(\w)" x="([\d.]+)"/g)].map((m) => ({ c: m[1], x: Number(m[2]) }));
const read = (svg) => letters(svg).sort((a, b) => a.x - b.x).map((l) => l.c).join('');
const headX = (svg) => Number(/href="#rs-noteheadBlack" x="([\d.]+)"/.exec(svg)[1]);

describe('two dynamics on one beat', () => {
  test('keep the order of the song and stand together, centred on the beat', () => {
    for (const width of [375, 1000]) {
      const svg = draw([{ dynamic: 'f' }, { dynamic: 'mp' }, ...quarters(4)], width);
      expect(read(svg)).toBe('fmp');
      const [f, m] = letters(svg);
      expect(f.x).toBeLessThan(headX(svg));
      expect(m.x - f.x).toBeLessThan(30);
    }
  });

  test('an accent comes before the level', () => {
    expect(read(draw([{ dynamic: 'ppp' }, { dynamic: 'sffz' }, ...quarters(4)]))).toBe('sffzppp');
  });

  test('the same one twice is printed once', () => {
    expect(read(draw([{ dynamic: 'p' }, { dynamic: 'p' }, ...quarters(4)]))).toBe('p');
    expect(read(draw([{ dynamic: 'p' }, ...quarters(1), { dynamic: 'p' }, ...quarters(3)]))).toBe('pp');
  });
});

test('a hairpin that starts and stops at one point runs from the note before to the next dynamic', () => {
  const svg = draw([...quarters(3), { hairpin: 'diminuendo', start: true, id: 'a' }, { hairpin: 'stop', stop: true, id: 'a' }, { dynamic: 'p' }, ...quarters(5)]);
  const [, x0, x1] = /class="hairpin" d="M([\d.]+) [\d.]+L([\d.]+)/.exec(svg).map(Number);
  expect(x1 - x0).toBeGreaterThan(20);
  expect(x1).toBeLessThan(letters(svg)[0].x);
});
