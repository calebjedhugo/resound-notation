/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const quarters = (n) => Array.from({ length: n }, () => ({ pitch: 'B4', length: '1/4' }));
const start = (type, extra) => ({ hairpin: type, start: true, id: 'a', ...extra });
const stop = (extra) => ({ hairpin: 'stop', stop: true, id: 'a', ...extra });
const song = (notes) => ({ timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', keySignature: 'C', notes }] });
const draw = (notes, options, width = 900) => new ScoreRenderer(options).toSvg(song(notes), width);
/** { x0, x1, a, z }: the ends of every hairpin and how far each is open. */
const pins = (svg) => [...svg.matchAll(/class="hairpin" d="M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)M[\d.]+ ([\d.]+)L[\d.]+ ([\d.]+)/g)]
  .map((m) => m.slice(1).map(Number)).map(([x0, y0, x1, y1, y2, y3]) => ({ x0, x1, a: y2 - y0, z: y3 - y1 }));

describe('how long a hairpin lasts', () => {
  test('without a stop it ends at the next dynamic, not at the next hairpin', () => {
    const [first] = pins(draw([start('crescendo'), ...quarters(2), { dynamic: 'f' }, ...quarters(6), start('diminuendo'), ...quarters(2), stop(), ...quarters(2)]));
    const [ended] = pins(draw([start('crescendo'), ...quarters(2), stop(), { dynamic: 'f' }, ...quarters(6), start('diminuendo'), ...quarters(2), stop(), ...quarters(2)]));
    expect(first).toEqual(ended);
  });

  test('its own stop outranks a dynamic on the way', () => {
    const [pin] = pins(draw([start('crescendo'), ...quarters(2), { dynamic: 'sfz' }, ...quarters(1), stop(), ...quarters(1)]));
    const [plain] = pins(draw([start('crescendo'), ...quarters(3), stop(), ...quarters(1)]));
    expect(pin.x1).toBeGreaterThan(plain.x1 - 1); // the sfz inside may widen the bar
  });

  test('one hairpin at a time: the nested one goes, the overlapped one is cut', () => {
    const other = { id: 'b' };
    expect(pins(draw([start('diminuendo'), ...quarters(1), start('diminuendo', other), ...quarters(1), stop(other), ...quarters(1), stop(), ...quarters(1)]))).toHaveLength(1);
    const [p, r] = pins(draw([start('crescendo'), ...quarters(1), start('diminuendo', other), ...quarters(1), stop(), ...quarters(1), stop(other), ...quarters(1)]));
    expect(p.x1).toBeLessThan(r.x0);
  });

  test('a stop before its start is a hairpin drawn from right to left', () => {
    const found = pins(draw([...quarters(1), stop(), ...quarters(1), start('crescendo'), ...quarters(6)]));
    expect(found).toHaveLength(1);
    expect(found[0].a).toBeGreaterThan(found[0].z);
  });

  test('tight neighbours never overlap', () => {
    const notes = [];
    for (let i = 0; i < 8; i += 1) notes.push({ dynamic: 'ff' }, start('crescendo', { offset: 0.2 }), stop({ offset: 0.5 }), start('diminuendo', { offset: 0.5 }), stop({ offset: 0.8 }), ...quarters(1));
    for (const width of [375, 1000]) {
      const found = pins(draw(notes, {}, width));
      expect(found.length).toBe(16);
      found.slice(1).forEach((p, i) => { if (p.x0 > found[i].x0 - 100) expect(p.x0).toBeGreaterThan(found[i].x1); });
    }
  });
});

describe('a hairpin that ends just past a line break', () => {
  const over = (by, extra = []) => draw([...quarters(2), start('diminuendo'), ...quarters(2), ...extra, stop({ offset: by }), ...quarters(4)], { lineBreaks: [1] });

  test('goes on to its beat, still open at the break', () => {
    const [before, after] = pins(over(0.2));
    expect(after.a).toBeGreaterThan(before.z / 2);
    expect(after.a).toBeGreaterThan(5);
    expect(after.z).toBeCloseTo(0, 0);
  });

  test('ends at the barline when it is only a hair past it, or a dynamic stands there', () => {
    expect(pins(over(0.02))).toHaveLength(1);
    expect(pins(over(0.2, [{ dynamic: 'p' }]))).toHaveLength(1);
  });
});

describe('a hairpin that ends just past a barline inside a line', () => {
  const dynamic = (box) => Number(/class="dynamic"[^>]*><use[^>]*? x="([\d.]+)"/.exec(box)[1]);
  const across = (by, extra, change = [], width = 900) => new ScoreRenderer().toSvg(song([
    ...quarters(3), start('diminuendo'), ...quarters(1), ...change, stop({ offset: by }), ...extra, ...quarters(4),
  ]), width);
  const barline = (svg) => Number(/class="barlines">.*?x1="([\d.]+)" y1="[-\d.]+" x2="[\d.]+" y2="[-\d.]+" stroke="[^"]*" stroke-width="[\d.]+"/.exec(svg.replace(/<line[^>]*system-barline[^>]*>/g, ''))[1]);

  test('runs to the first note, not to the barline', () => {
    for (const width of [375, 900]) {
      for (const by of [0.02, 0.08]) {
        const svg = across(by, [], [], width);
        expect(pins(svg)[0].x1).toBeGreaterThan(barline(svg) + 8);
      }
    }
  });

  test('runs under a new meter up to the dynamic', () => {
    const svg = across(0.15, [{ dynamic: 'pp' }], [{ timeSignature: [6, 4] }]);
    const [pin] = pins(svg);
    expect(pin.x1).toBeGreaterThan(barline(svg) + 20);
    expect(dynamic(svg) - pin.x1).toBeLessThan(30);
    expect(dynamic(svg)).toBeGreaterThan(pin.x1);
  });
});

test('a bracket under a dynamic is clear of it', () => {
  const svg = draw([{ line: 'start', id: 'p', placement: 'below' }, { dynamic: 'ff' }, ...quarters(3), { line: 'stop', id: 'p', end: 'up' }, ...quarters(1)]);
  const [, y] = /class="dynamic"[^>]*><use[^>]*? y="([\d.]+)"/.exec(svg);
  const [, bracket] = /<line x1="[\d.]+" y1="([\d.]+)" x2="[\d.]+" y2="\1"[^>]*stroke-dasharray/.exec(svg);
  expect(bracket - y).toBeGreaterThan(20); // an f reaches 12 below its baseline
});
