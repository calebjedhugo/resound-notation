import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const SP = 20;
const n = (length = '1/4', extra = {}) => ({ pitch: 'B4', length, ...extra });
const start = (type) => ({ hairpin: type, start: true, id: 'a' });
const stop = { hairpin: 'stop', stop: true, id: 'a' };
const draw = (notes, width = 900, options = {}) => new ScoreRenderer({ measureNumbers: false, ...options })
  .toSvg({ timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', keySignature: 'C', notes }] }, width);
const pins = (svg) => [...svg.matchAll(/class="hairpin" d="M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)M[-\d.]+ ([-\d.]+)L[-\d.]+ ([-\d.]+)/g)]
  .map((m) => m.slice(1).map(Number)).map(([x0, a, x1, b, c, d]) => ({ x0, x1, opening: Math.max(c - a, d - b) }));
/** The real ink of the dynamics, with the lean of an f. */
const letters = (svg) => [...svg.matchAll(/<g class="dynamic" data-dynamic="(\w+)">(.*?)<\/g>/g)].map(([, text, uses]) => {
  const inks = [...uses.matchAll(/href="#rs-(dyn-\w)" x="([-\d.]+)"/g)].map(([, glyph, x]) => [Number(x) + box(glyph).x0, Number(x) + box(glyph).x1]);
  return { text, x0: Math.min(...inks.map((i) => i[0])), x1: Math.max(...inks.map((i) => i[1])) };
});
const barlines = (svg) => [...svg.slice(svg.indexOf('class="barlines"')).matchAll(/x1="([-\d.]+)" y1="[-\d.]+" x2="\1"/g)].map((m) => Number(m[1]));
const head = (svg, i) => Number([...svg.matchAll(/href="#rs-noteheadBlack" x="([-\d.]+)"/g)][i][1]);
const widths = [320, 600, 1100];

test('a hairpin opens one and a half spaces', () => {
  for (const type of ['crescendo', 'diminuendo']) expect(pins(draw([start(type), n(), n(), n(), stop, n()]))[0].opening).toBeCloseTo(1.5 * SP, 1);
});

test.each(['f', 'ff', 'mp'])('%s is clear of the hairpin after it, and of the one before it', (text) => {
  for (const width of widths) {
    const after = draw([{ dynamic: text }, start('diminuendo'), n(), n(), stop, n(), n()], width);
    expect(pins(after)[0].x0 - letters(after)[0].x1).toBeGreaterThan(0.79 * SP);
    const before = draw([n(), start('crescendo'), n(), n(), stop, { dynamic: text }, n()], width);
    expect(letters(before)[0].x0 - pins(before)[0].x1).toBeGreaterThan(0.99 * SP);
  }
});

test('two dynamics side by side read as two, and the first one makes way', () => {
  for (const width of widths) {
    const svg = draw([n(), { dynamic: 'f' }, n('1/16'), { dynamic: 'mp' }, n('1/16'), n('1/8'), n(), n()], width);
    const [f, mp] = letters(svg);
    expect(mp.x0 - f.x1).toBeGreaterThan(0.79 * SP);
    const off = (mark, i, lean) => (mark.x0 + mark.x1 - lean) / 2 - head(svg, i) - box('noteheadBlack').x1 / 2;
    expect(off(f, 1, 8)).toBeLessThan(0);
    expect(off(f, 1, 8)).toBeGreaterThan(-1.1 * SP);
    expect(off(mp, 2, 0)).toBeLessThan(1.1 * SP);
  }
});

test('a hairpin that ends with its bar stops short of the barline', () => {
  for (const width of widths) {
    const svg = draw([n(), n(), start('crescendo'), n(), n(), { ...stop, atEnd: true }, ...Array.from({ length: 4 }, () => n())], width, { lineBreaks: [0] });
    const [pin] = pins(svg);
    const line = barlines(svg).find((x) => x > pin.x0);
    expect(line - pin.x1).toBeGreaterThan(0.45 * SP);
    expect(line - pin.x1).toBeLessThan(0.8 * SP);
  }
});

test('one that stops at the first note of the next bar runs on to it, or to the dynamic there', () => {
  const pin = (mark, change = []) => {
    const svg = draw([n(), n(), start('crescendo'), n(), n(), ...change, stop, ...mark, n('1/1')], 600);
    const [{ x0, x1 }] = pins(svg);
    return { end: x1, past: x1 - barlines(svg).find((x) => x > x0), dynamic: (letters(svg)[0] || {}).x0 };
  };
  expect(pin([]).past).toBeGreaterThan(0.45 * SP);
  const meter = pin([{ dynamic: 'f' }], [{ timeSignature: [6, 4] }]);
  expect(meter.past).toBeGreaterThan(0.45 * SP);
  expect(meter.dynamic - meter.end).toBeGreaterThan(0.99 * SP);
  // At a line break it ends with its line.
  const broken = draw([n(), n(), start('crescendo'), n(), n(), stop, { dynamic: 'f' }, n('1/1')], 600, { lineBreaks: [1] });
  expect(pins(broken)).toHaveLength(1);
});

test('it ends before the barline if the next bar begins with silence, unless a dynamic or a hairpin comes at once', () => {
  const past = (next, width) => {
    const svg = draw([n(), n(), start('diminuendo'), n(), n(), { timeSignature: [2, 2] }, stop, ...next], width, { lineBreaks: [0] });
    const [{ x0, x1 }] = pins(svg);
    return x1 - barlines(svg).find((x) => x > x0);
  };
  const rest = (length) => ({ rest: true, length });
  const again = [{ ...start('crescendo'), id: 'b' }, rest('1/1'), { ...stop, id: 'b', atEnd: true }];
  for (const width of widths) {
    for (const next of [[rest('1/1')], [rest('1/4'), { dynamic: 'f' }, n('1/2'), n()]]) expect(past(next, width)).toBeLessThan(-0.45 * SP);
    for (const next of [[n('1/1')], [rest('1/8'), n('1/8'), n('1/2'), n()], [{ dynamic: 'p' }, rest('1/1')], again]) expect(past(next, width)).toBeGreaterThan(0.45 * SP);
  }
});

test('one that runs on to a low note ends beside it where there is room, so that the row stays near the staff', () => {
  const middle = (svg) => Number(/class="hairpin" d="M[-\d.]+ ([-\d.]+)L/.exec(svg)[1]);
  for (const width of [500, 900]) {
    const [high, low] = ['B4', 'C3'].map((pitch) => draw([n(), n(), start('diminuendo'), n(), n(), { timeSignature: [2, 2] }, stop, n('1/1', { pitch }), n('1/1')], width, { lineBreaks: [0] }));
    expect(middle(low)).toBeCloseTo(middle(high), 1);
    const [pin] = pins(low);
    expect(pin.x1 - barlines(low).find((x) => x > pin.x0)).toBeGreaterThan(0.45 * SP);
    expect(pin.x1).toBeLessThan(pins(high)[0].x1);
  }
});

test('a clef before the barline does not shorten the hairpin of another staff', () => {
  const song = (clef) => ({
    timeSignature: [4, 4],
    voices: [
      { id: 'a', clef: 'treble', keySignature: 'C', notes: [start('crescendo'), n('1/1'), { ...stop, atEnd: true }, n('1/1')] },
      { id: 'b', clef: 'bass', keySignature: 'C', notes: [n('1/1'), ...clef, n('1/1')] },
    ],
  });
  const short = (clef) => {
    const svg = new ScoreRenderer({ measureNumbers: false }).toSvg(song(clef), 600);
    const [pin] = pins(svg);
    return barlines(svg).find((x) => x > pin.x0 + SP) - pin.x1;
  };
  expect(short([{ clef: 'treble' }])).toBeCloseTo(short([]), 0);
});

describe('a hairpin to a dynamic behind grace notes', () => {
  const graced = n('1/1', { grace: ['C5', 'D5', 'E5', 'F5'].map((pitch) => ({ pitch, length: '1/16' })) });
  const notes = [{ dynamic: 'p' }, n('1/2'), start('crescendo'), n('1/2'), stop, { dynamic: 'f' }, graced];

  test('runs on under them, over the barline', () => {
    const svg = draw(notes);
    const gap = letters(svg)[1].x0 - pins(svg)[0].x1;
    expect(gap).toBeGreaterThan(0.99 * SP);
    expect(gap).toBeLessThan(1.1 * SP);
  });

  test('ends before the barline if its stop is there, and leaves no tail on a new line', () => {
    for (const early of [{ atEnd: true }, { offset: -0.1 }]) {
      const bar = [{ dynamic: 'p' }, n('1/2'), start('crescendo'), n('1/2')];
      const before = early.atEnd ? [...bar, { ...stop, ...early }] : [...bar.slice(0, 3), { ...stop, offset: 1.9 }, bar[3]];
      const svg = draw([...before, { dynamic: 'f' }, graced]);
      const [pin] = pins(svg);
      expect(barlines(svg).find((x) => x > pin.x0) - pin.x1).toBeGreaterThan(0.45 * SP);
      expect(pins(draw([...before, { dynamic: 'f' }, graced], 900, { lineBreaks: [1] }))).toHaveLength(1);
    }
  });

  test('also on a new line', () => {
    const svg = draw(notes, 900, { lineBreaks: [1] });
    expect(pins(svg)).toHaveLength(2);
    expect(letters(svg)[1].x0 - pins(svg)[1].x1).toBeLessThan(1.1 * SP);
  });
});
