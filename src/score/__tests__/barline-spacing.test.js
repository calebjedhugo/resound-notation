/** Room around barlines and signatures, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box, SP } from '../metrics.js';

const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const quarters = (first = {}, last = {}) => [n('C5', '1/4', first), n('D5', '1/4'), n('E5', '1/4'), n('F5', '1/4', last)];
const repeat = (count, make) => Array.from({ length: count }, (_, i) => make(i)).flat();
const song = (notes, voice = {}) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes, ...voice }] });

/** Ink of each line by glyph name, as [x0, x1] left to right, in score units. */
function lines(source, width, options = {}) {
  const { body } = new ScoreRenderer(options).setSong(source).layout(width);
  return body.split('<g class="system"').slice(1).map((svg) => {
    const ink = (pattern) => [...svg.matchAll(/<use href="#rs-([\w-]+)" (?:x="([\d.-]+)" y="[\d.-]+"|transform="translate\(([\d.-]+) [\d.-]+\) scale\(([\d.]+)\)")/g)]
      .filter((m) => pattern.test(m[1]))
      .map(([, name, x, tx, k = 1]) => [Number(x ?? tx) + box(name).x0 * k, Number(x ?? tx) + box(name).x1 * k])
      .sort((a, b) => a[0] - b[0]);
    const drawn = svg.slice(svg.indexOf('<g class="barlines">')).split('</g>')[0];
    const barlines = [...drawn.matchAll(/<line x1="([\d.-]+)"[^>]*stroke-width="([\d.]+)"/g)].map((m) => [m[1] - m[2] / 2, Number(m[1]) + m[2] / 2]).sort((a, b) => a[0] - b[0]);
    return { ink, barlines, inner: barlines.filter((b) => ink(/^notehead/).some((h) => h[0] > b[1])) };
  });
}
/** Spaces from x to the next ink after it, and from the last ink before it. */
const toNext = (list, x) => (list.find((g) => g[0] > x)[0] - x) / SP;
const fromLast = (list, x) => (x - list.filter((g) => g[0] < x).pop()[1]) / SP;

describe.each([375, 1000])('at %i px', (width) => {
  test('a first note stands 1.3 to 1.5 spaces after the barline', () => {
    const gaps = lines(song(repeat(16, () => quarters())), width).flatMap((l) => l.inner.map((b) => toNext(l.ink(/^notehead/), b[1])));
    expect(gaps.length).toBeGreaterThan(4);
    for (const gap of gaps) { expect(gap).toBeGreaterThan(1.3); expect(gap).toBeLessThan(1.5); }
  });

  test.each([['an accidental', { pitch: 'C#5' }], ['a grace note', { grace: [{ pitch: 'D5', length: '1/8' }] }]])('%s stands one space after it', (_, first) => {
    const gaps = lines(song(repeat(16, () => quarters(first))), width).flatMap((l) => l.inner.map((b) => toNext(l.ink(/^(notehead|sharp)/), b[1])));
    for (const gap of gaps) { expect(gap).toBeGreaterThan(0.9); expect(gap).toBeLessThan(1.2); }
  });

  test('key and time signatures are clear of barline, note and each other', () => {
    const notes = [...quarters(), { timeSignature: [3, 4] }, { keySignature: 'D' }, ...quarters().slice(1), ...quarters().slice(1)];
    const [l] = lines(song(notes), width, { lineBreaks: [0] });
    const [bar] = l.inner;
    const digits = l.ink(/^time-/).filter((g) => g[0] > bar[1]);
    const end = Math.max(...digits.map((g) => g[1]));
    expect(toNext(l.ink(/^sharp/), bar[1])).toBeGreaterThan(0.9);
    expect(fromLast(l.ink(/^sharp/), digits[0][0])).toBeGreaterThan(1.2);
    expect(toNext(l.ink(/^notehead/), end)).toBeGreaterThan(1.5);
  });

  test('a clef change between two notes stands one space after the first', () => {
    const run = repeat(8, () => n('C5', '1/16'));
    const [l] = lines(song([...run, { clef: 'bass' }, ...run.map((e) => ({ ...e, pitch: 'E3' }))]), width);
    const [x0] = l.ink(/^fClef/)[0];
    expect(fromLast(l.ink(/^notehead/), x0)).toBeGreaterThan(0.95);
    expect(fromLast(l.ink(/^notehead/), x0)).toBeLessThan(1.6);
  });

  test('dynamics and fermatas stay on their own side of the barline', () => {
    const run = repeat(16, (i) => n('C6', '1/16', i === 0 || i === 15 ? { dynamics: ['sffz'], articulation: ['fermata'] } : {}));
    for (const l of lines(song(repeat(4, () => run)), width)) {
      for (const [x0, x1] of [...l.ink(/^dyn-/), ...l.ink(/^fermata/)]) for (const b of l.barlines) expect(x1 < b[0] || x0 > b[1]).toBe(true);
    }
  });

  test.each(['double', 'final', 'repeat-end'])('a %s barline keeps clear of the last note', (barline) => {
    const run = repeat(32, () => n('A5', '1/32'));
    const [l] = lines(song([...run, { barline }, ...run]), width, { lineBreaks: [0] });
    const first = l.barlines.find((b) => b[0] > l.ink(/^notehead/)[31][0]);
    const edge = Math.min(first[0], ...l.ink(/^dot/).map((d) => d[0]));
    expect(fromLast(l.ink(/^notehead/).slice(0, 32), edge)).toBeGreaterThan(0.5);
  });
});

test('clef, key and time open the line with clear gaps', () => {
  const [bare] = lines(song(repeat(12, () => quarters())), 500).slice(1);
  expect(toNext(bare.ink(/^notehead/), bare.ink(/^gClef/)[0][1])).toBeGreaterThan(1.3);
  const [first, second] = lines(song(repeat(12, () => quarters()), { keySignature: 'D' }), 500);
  const time = first.ink(/^time-/)[0];
  expect(toNext(first.ink(/^sharp/), first.ink(/^gClef/)[0][1])).toBeGreaterThan(0.9);
  expect(fromLast(first.ink(/^sharp/), time[0])).toBeGreaterThan(1.2);
  expect(toNext(first.ink(/^notehead/), time[1])).toBeGreaterThan(1.5);
  expect(toNext(second.ink(/^notehead/), second.ink(/^sharp/)[1][1])).toBeGreaterThan(1.8);
});

test('a bar of rests is about half as wide as its neighbours', () => {
  const eighths = repeat(8, () => n('C5', '1/8'));
  const [l] = lines(song([...eighths, ...eighths, { length: '1/1', fullMeasure: true }, ...eighths]), 1000);
  const x = l.barlines.map((b) => b[1]);
  const ratio = (x[2] - x[1]) / (x[1] - x[0]);
  expect(ratio).toBeGreaterThan(0.4);
  expect(ratio).toBeLessThan(0.65);
});
