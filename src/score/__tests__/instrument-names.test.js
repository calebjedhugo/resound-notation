/** Names of the instruments, and flats, sharps and naturals in names and words, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { SP, box, textWidth } from '../metrics.js';

const NAME = 2.33 * SP;
const CAPITAL = 0.66;
const NOTES = Array.from({ length: 40 }, () => ({ pitch: 'C5', length: '1/4' }));
const song = (voices, extra = {}) => ({
  voices: voices.map((v, i) => ({
    id: `v${i}`, clef: 'treble', keySignature: 'C', notes: NOTES, ...v,
  })),
  timeSignature: [4, 4],
  ...extra,
});
const systems = (source, width) => new ScoreRenderer().setSong(source).layout(width).body.split('<g class="system"').slice(1);
const num = (tag, name) => Number(new RegExp(` ${name}="(-?[\\d.]+)"`).exec(tag)[1]);

/** The letters of the names in one system, and the signs among them, with their ink. */
const labels = (svg) => {
  const head = svg.slice(0, svg.indexOf('class="staff"'));
  return {
    texts: [...head.matchAll(/(<text class="instrument-name"[^>]*>)([^<]*)/g)].map(([, tag, text]) => {
      const size = num(tag, 'font-size');
      const right = num(tag, 'x');
      return { text, size, right, left: right - textWidth(text, size), y: num(tag, 'y'), anchor: /text-anchor="end"/.test(tag) };
    }),
    signs: signs(head),
  };
};

function signs(svg) {
  return [...svg.matchAll(/<use href="#rs-(flat|sharp|natural)"([^>]*)>/g)].map(([, name, rest]) => {
    const moved = /translate\((-?[\d.]+) (-?[\d.]+)\) scale\(([\d.]+)\)/.exec(rest);
    const [x, y, k] = moved ? moved.slice(1).map(Number) : [num(rest, 'x'), num(rest, 'y'), 1];
    const b = box(name);
    return { name, k, x0: x + b.x0 * k, x1: x + b.x1 * k, top: y + b.y0 * k, foot: y + b.y1 * k };
  });
}

describe('names of the instruments', () => {
  test.each([1, 0.75, 1.1])('are 2.33 spaces of the page tall beside a staff of size %f, centred on it', (size) => {
    const [first, second] = systems(song([{ name: 'Horn in F', abbreviation: 'Hn.', size }]), 900).map(labels);
    expect(first.texts.map((t) => t.text)).toEqual(['Horn in F']);
    expect(second.texts.map((t) => t.text)).toEqual(['Hn.']);
    for (const { texts: [t] } of [first, second]) {
      expect(t.size).toBeCloseTo(NAME, 1);
      expect(t.anchor).toBe(true);
      // The middle of the staff runs through the letters.
      expect(t.y).toBeGreaterThan(40 * size);
      expect(t.y - CAPITAL * t.size).toBeLessThan(40 * size);
    }
  });

  test('two lines of a name share the middle of the staff', () => {
    const [{ texts }] = systems(song([{ name: 'Soprano\nSaxophone' }]), 900).map(labels);
    const [{ texts: [one] }] = systems(song([{ name: 'Soprano' }]), 900).map(labels);
    expect(texts[1].y - texts[0].y).toBeCloseTo(NAME, 1);
    expect((texts[0].y + texts[1].y) / 2).toBeCloseTo(one.y, 1);
  });

  test('a flat stands tight at its letter, as high as a capital', () => {
    const [{ texts: [before, after], signs: [flat] }] = systems(song([{ name: 'Clarinet in B♭ 1' }]), 900).map(labels);
    expect(before.text).toBe('Clarinet in B');
    expect(after.text).toBe(' 1');
    expect(flat.x0 - before.right).toBeGreaterThan(0.05 * NAME);
    expect(flat.x0 - before.right).toBeLessThan(0.1 * NAME);
    expect(after.left - flat.x1).toBeGreaterThan(-0.1);
    expect(after.left - flat.x1).toBeLessThan(0.05 * NAME);
    expect(Math.abs(flat.foot - before.y)).toBeLessThan(0.05 * NAME);
    expect((flat.foot - flat.top) / (CAPITAL * NAME)).toBeCloseTo(1, 0.8);
  });

  test('all end on one vertical, with or without a sign', () => {
    const [{ texts, signs: [, last] }] = systems(song([{ name: 'B♭ Trumpet' }, { name: 'Horn' }, { name: 'Clarinet in B♭' }]), 900).map(labels);
    const right = texts.find((t) => t.text === 'Horn').right;
    expect(texts.find((t) => t.text === ' Trumpet').right).toBeCloseTo(right, 1);
    expect(last.x1).toBeCloseTo(right, 1);
  });

  test.each([375, 700, 1000])('no name is cut off at %i px', (width) => {
    for (const { texts } of systems(song([{ name: 'Contrabass Clarinet in B♭ 1', abbreviation: 'Cb. Cl. 1' }, { name: 'Tuba' }]), width).map(labels)) {
      for (const t of texts) expect(t.left).toBeGreaterThanOrEqual(-0.1);
    }
  });
});

describe('a narrow window', () => {
  // One bar that just fits beside the abbreviation.
  const wide = song([{ name: 'Contrabass Clarinet', abbreviation: 'Cb. Cl.', notes: Array.from({ length: 32 }, () => ({ pitch: 'C5', length: '1/16' })) }, { name: 'Tuba' }], { timeSignature: [4, 4] });
  const at = (width) => {
    const renderer = new ScoreRenderer().setSong(wide);
    const layout = renderer.layout(width);
    return { k: layout.k, names: labels(layout.body.split('<g class="system"')[1]).texts.map((t) => t.text) };
  };
  const full = at(2000);

  test('shortens the names on the first line before it makes the music smaller', () => {
    expect(full.names).toEqual(['Contrabass Clarinet', 'Tuba']);
    const widths = Array.from({ length: 45 }, (_, i) => 1000 - i * 20).map(at);
    const shrunk = widths.filter((l) => l.k < full.k - 1e-9);
    expect(shrunk.length).toBeGreaterThan(0);
    // A part without an abbreviation keeps its name.
    for (const l of shrunk) expect(l.names).toEqual(['Cb. Cl.', 'Tuba']);
    expect(widths.some((l) => l.k === full.k && l.names[0] === 'Cb. Cl.')).toBe(true);
  });

  test('shortens names that would take more than a quarter of the line', () => {
    const quarters = song([{ name: 'Clarinet in B♭ 1', abbreviation: 'B♭ Cl. 1' }]);
    const share = (width) => {
      const [first] = systems(quarters, width);
      return { name: labels(first).texts.map((t) => t.text).join('♭'), part: Number(/class="staff-lines" d="M([\d.]+)/.exec(first)[1]) / (width / new ScoreRenderer().setSong(quarters).layout(width).k) };
    };
    const shares = [300, 375, 450, 600, 800, 1000].map(share);
    expect(shares[0].name).toBe('B♭ Cl. 1');
    expect(shares[5].name).toBe('Clarinet in B♭ 1');
    for (const { part } of shares) expect(part).toBeLessThan(0.26);
  });

  test('gives the full names back when it is wide again', () => {
    const renderer = new ScoreRenderer().setSong(wide);
    const names = (width) => labels(renderer.layout(width).body.split('<g class="system"')[1]).texts[0].text;
    expect([2000, 300, 2000].map(names)).toEqual(['Contrabass Clarinet', 'Cb. Cl.', 'Contrabass Clarinet']);
  });
});

describe('signs in words', () => {
  const words = (text) => {
    const source = song([{ notes: [{ text, placement: 'above' }, ...NOTES] }]);
    const [svg] = systems(source, 900);
    const [, item] = /<g class="text"[^>]*>(.*?)<\/g>/.exec(svg);
    const texts = [...item.matchAll(/(<text[^>]*>)([^<]*)/g)].map(([, tag, t]) => ({ text: t, left: num(tag, 'x'), right: num(tag, 'x') + textWidth(t, num(tag, 'font-size')) }));
    return { texts, signs: signs(item) };
  };

  test.each(['♭', '♯', '♮'])('%s in a line of text is a music sign of the size of the text', (c) => {
    const { texts: [before, after], signs: [sign] } = words([{ text: `29: B${c} - G`, size: 2 }]);
    expect([before.text, after.text]).toEqual(['29: B', ' - G']);
    expect(sign.k).toBeCloseTo(0.5, 2);
    expect(sign.x0 - before.right).toBeCloseTo(0.06 * 40, 1);
    expect(after.left - sign.x1).toBeCloseTo(0, 1);
    // Half way up the capitals.
    expect((sign.top + sign.foot) / 2).toBeCloseTo((-CAPITAL * 40) / 2, 0);
  });

  test('a sign set as a symbol keeps its own size, tight at its letter, whatever blank the file has between them', () => {
    // As a timpani tuning: a large blank in the music font before each flat.
    const flat = { glyph: 'accidentalFlat', size: 4 };
    const { texts, signs: found } = words([{ text: '23: G', size: 2 }, { text: ' ', size: 4 }, flat, { text: ' | 26: E', size: 2 }, { text: ' ', size: 4 }, flat, { text: ' | 32: E', size: 2 }]);
    expect(texts.map((t) => t.text)).toEqual(['23: G', ' | 26: E', ' | 32: E']);
    found.forEach((sign, i) => {
      expect((sign.foot - sign.top) / SP).toBeCloseTo(2.46, 1);
      expect((sign.x0 - texts[i].right) / 80).toBeCloseTo(0.06, 2);
      expect(texts[i + 1].left - sign.x1).toBeCloseTo(0, 1);
      // Slightly below the baseline, no lower than the descenders of the text.
      expect(sign.foot).toBeGreaterThan(0);
      expect(sign.foot).toBeLessThanOrEqual(7.01);
    });
  });
});
