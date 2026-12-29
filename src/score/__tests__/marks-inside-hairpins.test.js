/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box, textWidth } from '../metrics.js';

const SP = 20;
const WIDTHS = [320, 375, 1000];
const num = (el, a) => Number(el.getAttribute(a));
const n = (length = '1/4', extra = {}) => ({ pitch: 'B4', length, ...extra });
const start = (type, extra) => ({ hairpin: type, start: true, id: 'a', ...extra });
const stop = (extra) => ({ hairpin: 'stop', stop: true, id: 'a', ...extra });
const word = (text, extra) => ({ text: [{ text, italic: true }], placement: 'below', ...extra });
const around = (p) => ({ x0: Math.min(...p.map((q) => q.x0)), x1: Math.max(...p.map((q) => q.x1)), y0: Math.min(...p.map((q) => q.y0)), y1: Math.max(...p.map((q) => q.y1)) });

/** The hairpins, texts, dynamics (their real ink) and barlines, system by system. */
const draw = (notes, width = 900, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ measureNumbers: false, ...options }).toSvg({ timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', keySignature: 'C', notes }] }, width);
  return [...div.querySelectorAll('.system')].map((system) => {
    const all = (q) => [...system.querySelectorAll(q)];
    return {
      pins: all('.hairpin').map((el) => { const [x0, a, x1, b, , c, , d] = el.getAttribute('d').match(/-?[\d.]+/g).map(Number); return { x0, x1, left: (c - a) / 2, right: (d - b) / 2, mid: (a + c) / 2 }; }),
      texts: all('.text').map((el) => {
        const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
        const size = Number(el.querySelector('text, tspan').closest('text').getAttribute('font-size'));
        return { text: el.textContent, x0: x, x1: x + textWidth(el.textContent, size, { italic: true }), y0: y - 0.72 * size, y1: y };
      }),
      dynamics: all('.dynamic').map((el) => ({
        text: el.dataset.dynamic,
        ...around([...el.querySelectorAll('use')].map((u) => { const b = box(u.getAttribute('href').slice(4)); return { x0: num(u, 'x') + b.x0, x1: num(u, 'x') + b.x1, y0: num(u, 'y') + b.y0, y1: num(u, 'y') + b.y1 }; })),
      })),
      heads: all('use[href="#rs-noteheadHalf"], use[href="#rs-noteheadBlack"]').map((el) => num(el, 'x')),
      barlines: all('.barlines line').map((el) => num(el, 'x1')),
    };
  });
};
const halfAt = (pin, x) => pin.left + ((pin.right - pin.left) * (x - pin.x0)) / (pin.x1 - pin.x0);
/** The lines of a hairpin pass above and below some ink, with a gap. */
const holds = (pin, ink) => {
  expect(ink.x0).toBeGreaterThan(pin.x0);
  expect(ink.x1).toBeLessThan(pin.x1);
  for (const x of [ink.x0, ink.x1]) {
    expect(ink.y0 - (pin.mid - halfAt(pin, x))).toBeGreaterThan(0.25 * SP);
    expect(pin.mid + halfAt(pin, x) - ink.y1).toBeGreaterThan(0.25 * SP);
  }
};

describe('a word at a hairpin', () => {
  test.each(WIDTHS)('stands in the opening of a crescendo, at its end and before the barline, at %i px', (width) => {
    for (const text of ['molto', 'molto.', 'much vib.']) {
      const systems = draw([word(text), start('crescendo'), n('1/2'), n('1/4'), stop(), n(), ...[1, 2, 3, 4].map(() => n())], width);
      const { pins: [pin], texts: [ink], barlines } = systems[0];
      holds(pin, ink);
      expect(pin.x1 - ink.x1).toBeLessThan(0.7 * SP);
      expect(Math.min(...barlines.filter((x) => x > pin.x0))).toBeGreaterThan(ink.x1);
    }
  });

  test.each(WIDTHS)('may be "cresc." or "dim.", which then stands on its side of the barline, at %i px', (width) => {
    for (const [text, type] of [['cresc.', 'crescendo'], ['dim.', 'diminuendo']]) {
      const { pins: [pin], texts: [ink], barlines } = draw([n('1/2'), n(), start(type), word(text, { offset: 0.5 }), n(), stop(), { barline: 'double' }, { keySignature: 'A' }, n('1/1')], width)[0];
      holds(pin, ink);
      expect(barlines.filter((x) => x > ink.x0 - 0.2 * SP && x < ink.x1 + 0.2 * SP)).toEqual([]);
    }
  });

  test.each(WIDTHS)('has room between the note where its hairpin starts and the barline, at %i px', (width) => {
    const run = [1, 2, 3, 4].map(() => n('1/16'));
    const notes = [...run, ...run, ...run, start('crescendo', { offset: 0.25 }), word('cresc.', { offset: 0.8 }), n(), stop({ atEnd: true }), ...[1, 2, 3, 4].map(() => n('1/1'))];
    const [{ pins: [pin], texts: [ink], heads }] = draw(notes, width);
    holds(pin, ink);
    expect(pin.x0).toBeGreaterThan(heads[12] - 1);
  });

  test('"cresc." at a diminuendo is no word for its opening', () => {
    const [{ pins: [pin], texts: [ink] }] = draw([start('diminuendo'), n('1/2'), word('cresc.'), n('1/2'), stop(), n('1/1')]);
    expect(2 * pin.left).toBeCloseTo(1.5 * SP, 0);
    expect(ink.y0 > pin.mid || ink.x0 > pin.x1).toBe(true);
  });

  test.each(WIDTHS)('and its hairpin end before the note that it leads to, at %i px', (width) => {
    const notes = [{ dynamic: 'sffz' }, n('1/2'), start('crescendo', { offset: -1.6 }), word('molto.', { offset: -1 }), stop({ offset: -0.2 }), n('1/4', { pitch: 'C6' }), n(), ...[1, 2, 3, 4, 5, 6].map(() => n('1/1'))];
    const [{ pins: [pin], texts: [ink], heads }] = draw(notes, width);
    holds(pin, ink);
    expect(pin.x1).toBeLessThan(heads[1] + 1);
  });

  test('which it stands beside, so that a low stem there does not send the row down', () => {
    const notes = [{ dynamic: 'sffz' }, n('1/2', { pitch: 'D4', stem: 'down' }), start('crescendo', { offset: -1.6 }), word('molto.', { offset: -1 }), stop({ offset: -0.2 }), n('1/4', { pitch: 'D4', stem: 'down' }), n(), ...[1, 2, 3].map(() => n('1/1'))];
    const [{ pins: [pin], heads }] = draw(notes, 1000);
    expect(pin.x1).toBeLessThan(heads[1] - 0.35 * SP);
    expect(pin.mid).toBeLessThan(80 + 5.4 * SP);
  });

  test('is not stopped by a barline that is not drawn', () => {
    const notes = [word('much vib.'), start('crescendo'), n(), n(), n(), n(), { barline: 'none' }, n(), stop(), n('1/2'), n()];
    const [{ pins: [pin], texts: [ink] }] = draw(notes, 700);
    holds(pin, ink);
    expect(pin.x1 - ink.x1).toBeLessThan(0.7 * SP);
  });

  test('stands at the start of a diminuendo, where that is open', () => {
    const [{ pins: [pin], texts: [ink] }] = draw([word('whimper'), start('diminuendo'), n('1/2'), n('1/2'), stop(), n('1/1')]);
    holds(pin, ink);
    expect(ink.x0 - pin.x0).toBeLessThan(0.7 * SP);
  });

  test('may come with the dynamic before the hairpin', () => {
    const [{ pins: [pin], texts: [ink], dynamics: [f] }] = draw([{ dynamic: 'f' }, word('molto'), n('1/8'), start('crescendo'), n('1/8'), n(), n('1/2'), stop(), n('1/1')], 375);
    holds(pin, ink);
    expect(f.x1).toBeLessThan(pin.x0);
  });

  test('tempo words, ways to play and longer texts stay outside, and the hairpin is as open as ever', () => {
    for (const text of ['rit.', 'pizz.', 'with a lot of air']) {
      const [{ pins: [pin], texts: [ink] }] = draw([word(text), start('crescendo'), n('1/2'), n('1/2'), stop(), n('1/1')]);
      expect(ink.y0).toBeGreaterThan(pin.mid + 0.75 * SP);
      expect(2 * Math.max(pin.left, pin.right)).toBeCloseTo(1.5 * SP, 0);
    }
  });
});

describe('a dynamic inside a hairpin', () => {
  const louder = (dynamic) => [{ dynamic: 'mp' }, n('1/8'), start('crescendo'), n('1/8'), n('1/8'), n('1/8'), n(), { dynamic }, n(), stop({ offset: -0.12 }), n('1/1')];

  test.each([...WIDTHS, 300, 340, 440, 600])('near the open end stands in the opening, and the hairpin goes on past it, at %i px', (width) => {
    const [{ pins: [pin], dynamics: [mp, f] }] = draw(louder('f'), width);
    expect(f.y1).toBeCloseTo(mp.y1, -0.5);
    holds(pin, { ...f, x0: (f.x0 + f.x1) / 2 });
  });

  test('a sforzando belongs to its note, not into the opening', () => {
    for (const { pins } of draw(louder('sffz'), 375)) for (const pin of pins) expect(2 * pin.right).toBeLessThan(1.6 * SP);
  });

  test('just after the start of a diminuendo is where that starts', () => {
    for (const width of WIDTHS) {
      const [{ pins, dynamics: [f] }] = draw([start('diminuendo'), n('1/8'), { dynamic: 'f' }, n('1/8'), n(), n('1/2'), stop(), n('1/1')], width);
      expect(pins).toHaveLength(1);
      expect(pins[0].x0 - f.x1).toBeGreaterThan(0.45 * SP);
      expect(pins[0].left).toBeCloseTo(0.75 * SP, 0);
    }
  });

  test.each(WIDTHS)('that comes a moment after the start of a crescendo is where that starts too, at %i px', (width) => {
    const [{ pins, dynamics: [f] }] = draw([start('crescendo', { offset: 0.92 }), n('1/4', { rest: true }), { dynamic: 'f' }, n('1/2'), stop(), n(), n('1/1')], width, { lineBreaks: [1] });
    expect(pins).toHaveLength(1);
    expect(pins[0].x0 - f.x1).toBeGreaterThan(0.45 * SP);
    expect(pins[0].mid).toBeLessThan(f.y1);
  });

  test('nearer the middle they stand next to their notes, and the hairpin outside them is whole', () => {
    for (const type of ['crescendo', 'diminuendo']) {
      const [{ pins, dynamics }] = draw([start(type), n(), n('1/8'), { dynamic: 'p' }, n('1/8'), { dynamic: 'mp' }, n(), n(), stop(), n('1/1')]);
      expect(pins).toHaveLength(1);
      for (const p of dynamics) {
        expect(p.x0).toBeGreaterThan(pins[0].x0);
        expect(p.x1).toBeLessThan(pins[0].x1);
        expect(p.y0).toBeGreaterThan(80);
        expect(p.y1).toBeLessThan(pins[0].mid - 0.75 * SP);
      }
    }
  });

  test.each(WIDTHS)('near the narrow end it stands between the notes and the hairpin, at %i px', (width) => {
    const [{ pins, dynamics: [sfz] }] = draw([start('crescendo'), n('1/16'), { dynamic: 'sfz' }, n('1/16'), n('1/8'), n(), n('1/2'), stop(), n('1/1')], width);
    expect(pins).toHaveLength(1);
    expect(pins[0].x0).toBeLessThan(sfz.x1);
    expect(sfz.y0).toBeGreaterThan(80); // below the staff
    expect(sfz.y1).toBeLessThan(pins[0].mid - 0.75 * SP); // the hairpin is outside it
  });

  test.each([375, 1000])('there it stands before a very low note, so that the hairpin stays near the staff, at %i px', (width) => {
    const low = n('1/8', { pitch: 'G3', articulation: ['staccato', 'accent'] });
    const [{ pins, dynamics }] = draw([n('1/8'), { dynamic: 'p' }, start('crescendo', { offset: 0.42 }), n(), { dynamic: 'sfz' }, low, n(), n('1/8'), n('1/8'), stop(), n('1/1')], width);
    expect(pins).toHaveLength(1);
    const [p, sfz] = dynamics.sort((a, b) => a.x0 - b.x0);
    expect(sfz.x0).toBeGreaterThan(p.x1);
    expect(sfz.y1).toBeLessThan(pins[0].mid);
    expect(pins[0].mid).toBeLessThan(80 + 7.5 * SP);
  });
});
