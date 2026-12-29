/** Bar numbers at line starts and at every bar, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { SP, box, textWidth } from '../metrics.js';

const WIDTHS = [375, 1000];
const quarters = (n, pitch = 'C5') => Array.from({ length: n }, () => ({ pitch, length: '1/4' }));
const song = (top, bottom, extra = {}) => ({
  voices: [top, bottom].map((notes, i) => ({ id: `v${i}`, clef: 'treble', keySignature: 'C', notes })),
  timeSignature: [4, 4],
  staffGroups: [{ type: 'bracket', voiceIds: ['v0', 'v1'] }],
  ...extra,
});

/** Every system: x of its system line, y of its staves and x of its barlines, and the numbers with their boxes. */
const draw = (source, width, options) => new ScoreRenderer(options).setSong(source).layout(width).body.split('<g class="system"').slice(1).map((svg) => {
  const staves = [...svg.matchAll(/data-staff-id="[^"]*" transform="translate\(0 ([\d.-]+)\)/g)].map((m) => Number(m[1]));
  const numbers = [...svg.matchAll(/<text class="measure-number" x="([\d.-]+)" y="([\d.-]+)" font-size="([\d.]+)"([^>]*)>(\d+)</g)].map(([, x, y, size, rest, n]) => {
    const w = textWidth(n, Number(size));
    const x0 = Number(x) - (rest.includes('middle') ? w / 2 : 0);
    return { n: Number(n), x0, x1: x0 + w, y: Number(y), size: Number(size) / SP, rest };
  });
  const [first] = /data-start-measure="\d+"/.exec(svg);
  return { svg, first: Number(first.match(/\d+/)[0]), x0: Number(/class="staff-lines" d="M([\d.]+)/.exec(svg)[1]), staves, numbers };
});

describe('bar numbers', () => {
  test.each(WIDTHS)('at a line start: upright, right of the system line, over the hook of the bracket, at %i px', (width) => {
    const systems = draw(song(quarters(64), quarters(64)), width);
    expect(systems.length).toBeGreaterThan(1);
    expect(systems[0].numbers).toEqual([]);
    for (const { numbers, first, x0 } of systems.slice(1)) {
      expect(numbers).toHaveLength(1);
      expect(numbers[0].n).toBe(first + 1);
      expect(numbers[0].size).toBeCloseTo(1.67, 2);
      expect(numbers[0].rest).not.toMatch(/italic/);
      expect((numbers[0].x0 - x0) / SP).toBeCloseTo(0.25, 2);
      expect(numbers[0].y / SP).toBeCloseTo(-1.8, 2);
    }
  });

  test('at a line start: higher over a clef that reaches up there', () => {
    const source = song(quarters(64), quarters(64));
    source.voices[0].clef = 'treble-8va';
    const { numbers } = draw(source, 375)[1];
    expect(numbers[0].y / SP).toBeLessThan(-2);
  });

  test.each(WIDTHS)('for every bar: one row under the lowest staff, in the middle of the bars, at %i px', (width) => {
    const rests = Array.from({ length: 16 }, () => ({ length: '1/1', fullMeasure: true }));
    const systems = draw(song(quarters(64), rests, { measureNumbers: 'below' }), width);
    expect(systems.flatMap((s) => s.numbers.map((q) => q.n))).toEqual(Array.from({ length: 15 }, (_, i) => i + 2));
    for (const { svg, numbers } of systems) {
      expect(svg).toMatch(/data-staff-id="v1"[\s\S]*measure-number/);
      for (const q of numbers) {
        expect(q.y / SP).toBeCloseTo(4 + 7, 2);
        expect(q.size).toBeCloseTo(2.67, 2);
      }
      // The whole-bar rests of the lower staff stand on the same middle.
      const lower = svg.split('data-staff-id="v1"')[1];
      const middles = [...lower.matchAll(/href="#rs-rest-[^"]*" x="([\d.]+)"/g)].map((m) => Number(m[1])).slice(-numbers.length);
      numbers.forEach((q, i) => expect(Math.abs((q.x0 + q.x1) / 2 - middles[i])).toBeLessThan(1.2 * SP));
    }
  });

  test.each(['above', 'below'])('%s: nearer to their own system than to the next one', (place) => {
    const source = song(quarters(64), quarters(64), { measureNumbers: place, staffGroups: [] });
    const { systems } = new ScoreRenderer().setSong(source).layout(600);
    const [upper, lower] = draw(source, 600).slice(1, 3);
    const top = systems[2].y + lower.staves[0];
    const bottom = systems[1].y + upper.staves[1] + 4 * SP;
    const y = place === 'above' ? top + lower.numbers[0].y : systems[1].y + upper.staves[1] + upper.numbers[0].y;
    const [toUpper, toLower] = [y - 0.66 * 2.67 * SP - bottom, top - y];
    if (place === 'above') expect(toUpper).toBeGreaterThan(toLower); else expect(toLower).toBeGreaterThan(toUpper);
  });

  test('a low note moves the whole row of its line down, and no other', () => {
    const low = quarters(64);
    for (let i = 4; i < 8; i += 1) low[i] = { pitch: 'C3', length: '1/4', stem: 'down' };
    const systems = draw(song(quarters(64), low, { measureNumbers: 'below' }), 600);
    const heights = systems.map((s) => [...new Set(s.numbers.map((q) => q.y / SP))]);
    for (const h of heights) expect(h).toHaveLength(1);
    expect(heights[0][0]).toBeGreaterThan(12);
    expect(heights[heights.length - 1][0]).toBeCloseTo(11, 2);
  });

  test('above: over the top staff, clear of its texts', () => {
    const marked = [{ text: [{ text: Array(5).fill('a rather long word about how to play it').join('\n'), size: 2 }], placement: 'above' }, ...quarters(64)];
    const systems = draw(song(marked, quarters(64), { measureNumbers: 'above' }), 1000);
    const rows = systems.map((s) => s.numbers[0].y / SP);
    expect(rows[0]).toBeLessThan(-6.5);
    expect(rows[rows.length - 1]).toBeCloseTo(-6, 2);
    for (const { svg } of systems) expect(svg.split('data-staff-id="v1"')[1]).not.toMatch(/measure-number/);
  });

  test.each(WIDTHS)('stay 1 space apart where the bars are shorter than their numbers, at %i px', (width) => {
    const short = Array.from({ length: 240 }, () => ({ pitch: 'C5', length: '1/32' }));
    const systems = draw(song(short, short, { measureNumbers: 'below', timeSignature: [1, 32] }), width);
    expect(systems.some((s) => s.numbers.length > 1)).toBe(true);
    for (const { numbers } of systems) {
      for (let i = 1; i < numbers.length; i += 1) expect(numbers[i].x0 - numbers[i - 1].x1).toBeGreaterThanOrEqual(SP - 0.1);
    }
  });

  test('measureNumbers: false leaves out both kinds', () => {
    for (const extra of [{}, { measureNumbers: 'below' }]) {
      for (const s of draw(song(quarters(64), quarters(64), extra), 600, { measureNumbers: false })) expect(s.numbers).toEqual([]);
    }
  });
});

describe('measure-numbering in MusicXML', () => {
  const part = (print) => `<measure number="1">${print}<attributes><divisions>1</divisions></attributes><note><rest measure="yes"/><duration>4</duration></note></measure><measure number="2"><note><rest measure="yes"/><duration>4</duration></note></measure>`;
  const numbering = (value, system) => `<print><measure-numbering${system ? ` system="${system}"` : ''}>${value}</measure-numbering></print>`;
  const read = (...prints) => importMusicXml(`<score-partwise><part-list>${prints.map((_, i) => `<score-part id="P${i}"><part-name>P</part-name></score-part>`).join('')}</part-list>${prints.map((p, i) => `<part id="P${i}">${part(p)}</part>`).join('')}</score-partwise>`).song.measureNumbers;

  test('one part that numbers its bars does so for the system', () => {
    expect(read(numbering('none'), numbering('measure', 'only-bottom'))).toBe('below');
    expect(read(numbering('measure', 'also-bottom'), numbering('none'))).toBe('below');
    expect(read(numbering('measure', 'also-top'), numbering('none'))).toBe('above');
    expect(read(numbering('measure'), numbering('none'))).toBe('above');
  });

  test('numbers at line starts, none at all, or no word about it: the default', () => {
    expect(read(numbering('system', 'also-top'), numbering('none'))).toBeUndefined();
    expect(read(numbering('none'), numbering('none'))).toBeUndefined();
    expect(read('', '')).toBeUndefined();
  });

  test('a bar with a number to print of its own shows that one', () => {
    const bar = (attrs) => `<measure ${attrs}><attributes><divisions>1</divisions></attributes><note><rest measure="yes"/><duration>4</duration></note></measure>`;
    const { song: music } = importMusicXml(`<score-partwise><part-list><score-part id="P"><part-name>P</part-name></score-part></part-list><part id="P">${bar('number="1" implicit="yes"')}${bar('number="2" text="1"')}${bar('number="3" text="2"')}</part></score-partwise>`);
    expect(draw(music, 600, { lineBreaks: [0, 1, 2] }).flatMap((s) => s.numbers.map(({ n }) => n))).toEqual([1, 2]);
  });
});

describe('the row of the numbers and other marks', () => {
  const low = (n) => quarters(n, 'F3');

  test('stands under all dynamics of the line, also those beside a number', () => {
    const bottom = [...quarters(4), { dynamic: 'ff', placement: 'below' }, ...low(1), ...quarters(11)];
    const [{ numbers, svg }] = draw(song(quarters(16), bottom, { measureNumbers: 'below' }), 1200, { lineBreaks: [0] });
    const dynamic = Number(svg.match(/class="dynamic"[^>]*><use[^>]* y="([\d.-]+)"/)[1]);
    expect(dynamic).toBeGreaterThan(80 + 4 * SP);
    for (const { y, size } of numbers) expect(y - size * SP * 0.66).toBeGreaterThan(dynamic);
  });

  test.each(WIDTHS)('stands 1.6 spaces under the marks of low notes, at %i px', (width) => {
    const accented = quarters(16, 'E3').map((n) => ({ ...n, articulation: 'accent', stem: 'up' }));
    for (const { numbers, svg } of draw(song(quarters(16), accented, { measureNumbers: 'below' }), width)) {
      const marks = [...svg.matchAll(/<use[^>]*class="articulation"[^>]*>/g)].map(([el]) => Number(/ y="([\d.-]+)"/.exec(el)[1]) + box(/#rs-([^"]+)/.exec(el)[1]).y1);
      expect(marks.length).toBeGreaterThan(0);
      for (const { y, size } of numbers) expect(y - size * SP * 0.66 - Math.max(...marks)).toBeGreaterThan(1.55 * SP);
    }
  });
});
