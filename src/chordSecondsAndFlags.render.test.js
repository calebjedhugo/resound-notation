/** @jest-environment jsdom */

/**
 * Two chord engraving rules a single note never needed:
 *
 * 1. A chord's heads a second apart sit on OPPOSITE sides of the stem
 *    (Gould, "Behind Bars", Chords). Stem up: the lower note of a second
 *    keeps the normal (left) side and the upper one goes right; stem down
 *    mirrors it; a run of seconds alternates from the stem's anchor end.
 *    resound-fe's william-test gate-11 has a C5 D5 E5 F5 cluster on one
 *    stem that stacked all four heads in one column, overlapping. Ledger
 *    lines widen over a displaced head, accidentals clear the leftmost
 *    head, dots the rightmost, a tie leaves from its own head, and the
 *    second column is spaced for, so neighbours and barlines keep their
 *    daylight.
 *
 * 2. An UNBEAMED eighth (or shorter) chord draws its flag(s) at the stem
 *    tip like a single note; it drew none and read as a quarter.
 */

import { createNotationContext } from './__tests__/helpers/testUtils.js';
import { SMUFL_SCALE, NOTEHEAD_BLACK_GLYPH } from './assets/glyphs.js';
import { pitchToStaffY } from './lib/notePositions.js';
import { LINE_SPACING } from './lib/engravingDefaults.js';

const HEAD_W = (NOTEHEAD_BLACK_GLYPH.bbox.xMax - NOTEHEAD_BLACK_GLYPH.bbox.xMin) * SMUFL_SCALE;
const HALF = HEAD_W / 2;

function translateOf(el) {
  const m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)/.exec(el.getAttribute('transform') || '');
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
}

/** A chord's heads in staff coordinates, top to bottom: [{x, y}]. */
function headsOf(chord) {
  const base = translateOf(chord).x;
  return [...chord.querySelectorAll('.note-head')]
    .map((h) => ({ x: base + translateOf(h).x, y: translateOf(h).y }))
    .sort((a, b) => a.y - b.y);
}

function stemOf(entry) {
  const stem = entry.querySelector('.note-stem');
  const t = translateOf(entry);
  return {
    x: t.x + Number(stem.getAttribute('x1')),
    y1: t.y + Number(stem.getAttribute('y1')),
    y2: t.y + Number(stem.getAttribute('y2')),
  };
}

/** Every head of every note/chord in one voice, left to right: [{x, y}]. */
function allHeads(container) {
  const out = [];
  for (const entry of container.querySelectorAll('.note')) {
    const t = translateOf(entry);
    for (const h of entry.querySelectorAll('.note-head')) {
      const ht = translateOf(h);
      out.push({ x: t.x + ht.x, y: entry.classList.contains('chord') ? ht.y : t.y });
    }
  }
  return out.sort((a, b) => a.x - b.x);
}

describe('chord engraving: seconds and flags', () => {
  let ctx;
  beforeEach(() => {
    ctx = createNotationContext();
  });
  afterEach(() => ctx.cleanup && ctx.cleanup());

  const q = (pitch, length = '1/4', extra = {}) => ({ pitch, length, ...extra });
  function render(notes, { timeSignature = [4, 4], width } = {}) {
    if (width) ctx.renderer.setWidth(width);
    ctx.render({ timeSignature, voices: [{ id: 'v', clef: 'treble', notes }] });
    return [...ctx.container.querySelectorAll('.chord')];
  }

  describe('heads a second apart take opposite sides of the stem', () => {
    it("engraves william-test gate-11's C5 D5 E5 F5 cluster in two columns (stem down)", () => {
      const [chord] = render([
        q('E5'),
        q('D5'),
        q('D5'),
        q('E5'),
        [q('C5'), q('D5'), q('E5'), q('F5')],
        q('A4'),
        q('B4'),
        q('B4'),
      ]);
      const stem = stemOf(chord);
      expect(stem.y2).toBeGreaterThan(stem.y1); // stem down (F5 is farthest)
      const [f, e, d, c] = headsOf(chord);
      const normal = translateOf(chord).x;
      // From the anchor (top) end: F normal, E across, D normal, C across
      expect(f.x).toBeCloseTo(normal, 5);
      expect(d.x).toBeCloseTo(normal, 5);
      expect(e.x).toBeCloseTo(normal - HEAD_W, 5);
      expect(c.x).toBeCloseTo(normal - HEAD_W, 5);
      // The displaced column sits on the far side of the stem (its left)
      expect(e.x + HALF).toBeLessThanOrEqual(stem.x + 1e-6);
      // No two heads a second apart overlap
      const heads = headsOf(chord);
      for (let i = 1; i < heads.length; i += 1) {
        expect(Math.abs(heads[i].x - heads[i - 1].x)).toBeGreaterThanOrEqual(HEAD_W - 1e-6);
      }
    });

    it('puts the upper note of a stem-up second on the right of the stem', () => {
      const [chord] = render([[q('G4'), q('A4')], q('B4', '1/2'), q('B4')]);
      const stem = stemOf(chord);
      expect(stem.y2).toBeLessThan(stem.y1); // stem up
      const [a, g] = headsOf(chord);
      const normal = translateOf(chord).x;
      expect(g.x).toBeCloseTo(normal, 5);
      expect(a.x).toBeCloseTo(normal + HEAD_W, 5);
      expect(a.x - HALF).toBeGreaterThanOrEqual(stem.x - 1e-6);
    });

    it('alternates a run of seconds from the anchor end and leaves a third alone', () => {
      // stem up: C4 normal, D4 across, E4 normal, G4 (a third above) normal
      const [chord] = render([[q('C4'), q('D4'), q('E4'), q('G4')], q('B4', '1/2'), q('B4')]);
      const [g, e, d, c] = headsOf(chord);
      const normal = translateOf(chord).x;
      expect(c.x).toBeCloseTo(normal, 5);
      expect(d.x).toBeCloseTo(normal + HEAD_W, 5);
      expect(e.x).toBeCloseTo(normal, 5);
      expect(g.x).toBeCloseTo(normal, 5);
    });

    it('widens a ledger line over a displaced head, one line per ledger position', () => {
      // stem up: B3 normal (below the first ledger line), C4 across (on it)
      const [chord] = render([[q('B3'), q('C4')], q('B4', '1/2'), q('B4')]);
      const normal = translateOf(chord).x;
      const ledgerY = pitchToStaffY('C4', 'treble');
      const lines = [...ctx.getLedgerLines()].filter(
        (l) => Number(l.getAttribute('y1')) === ledgerY
      );
      expect(lines).toHaveLength(1);
      const x1 = Number(lines[0].getAttribute('x1'));
      const x2 = Number(lines[0].getAttribute('x2'));
      // Past both heads' outer edges
      expect(x1).toBeLessThan(normal - HALF);
      expect(x2).toBeGreaterThan(normal + HEAD_W + HALF);
    });

    it("sets an accidental left of a stem-down chord's displaced column", () => {
      // stem down (D5 farthest): D5 normal, C#5 across to the left
      const [chord] = render([[q('C#5'), q('D5')], q('B4', '1/2'), q('B4')]);
      const [, cs] = headsOf(chord);
      expect(cs.x).toBeCloseTo(translateOf(chord).x - HEAD_W, 5);
      const acc = ctx.container.querySelector('.accidental');
      // The accidental is centered on its translate x; a sharp is < 1 head wide
      const accX = translateOf(acc).x;
      expect(accX + HALF).toBeLessThanOrEqual(cs.x - HALF + 1e-6);
    });

    it('dots a stem-up second right of its displaced head', () => {
      const [chord] = render([[q('G4', '1/2', { dotted: true }), q('A4', '1/2', { dotted: true })], q('B4')]);
      const [a] = headsOf(chord);
      const base = translateOf(chord).x;
      expect(a.x).toBeCloseTo(base + HEAD_W, 5); // A4 across the stem
      const dots = [...chord.querySelectorAll('.augmentation-dot, .dot')];
      expect(dots.length).toBeGreaterThan(0);
      for (const dot of dots) {
        expect(base + translateOf(dot).x).toBeGreaterThan(a.x + HALF);
      }
    });

    it('starts a tie from the displaced head it belongs to', () => {
      render([
        [q('G4'), q('A4', '1/4', { tie: 'start' })],
        [q('B4'), q('A4', '1/4', { tie: 'stop' })],
        q('B4', '1/2'),
      ]);
      const [first] = ctx.container.querySelectorAll('.chord');
      const [aHead] = headsOf(first);
      expect(aHead.x).toBeCloseTo(translateOf(first).x + HEAD_W, 5); // across the stem
      const tie = ctx.getTies()[0];
      const startX = Number(tie.getAttribute('d').match(/-?[\d.]+/)[0]);
      expect(startX).toBeCloseTo(aHead.x, 5);
    });

    it('spaces a second column clear of the notes beside it', () => {
      // Sixteenths: 50px apart, less than a displaced head needs
      const s = (p) => q(p, '1/16');
      const notes = [
        s('B4'), [s('G4'), s('A4')], s('B4'), s('B4'),
        s('B4'), [s('D5'), s('E5')], s('B4'), s('B4'),
        q('B4', '1/2'),
      ];
      const chords = render(notes);
      // Each chord has its second column
      for (const chord of chords) {
        expect(new Set(headsOf(chord).map((h) => h.x.toFixed(3))).size).toBe(2);
      }
      const heads = allHeads(ctx.container);
      // Distinct x columns, left to right: every neighbour pair keeps daylight
      const xs = [...new Set(heads.map((h) => h.x.toFixed(3)))].map(Number).sort((p, r) => p - r);
      for (let i = 1; i < xs.length; i += 1) {
        const sameChord = xs[i] - xs[i - 1] <= HEAD_W + 1e-6;
        if (sameChord) continue; // the two columns of one chord meet at the stem
        expect(xs[i] - xs[i - 1] - HEAD_W).toBeGreaterThanOrEqual(LINE_SPACING / 2 - 1e-6);
      }
    });

    it("keeps the barline's daylight from a downbeat chord's left column", () => {
      const [chord] = render([
        q('B4'), q('B4'), q('B4'), q('B4'),
        [q('C5'), q('D5'), q('E5'), q('F5')], q('B4'), q('B4'), q('B4'),
      ]);
      const leftEdge = Math.min(...headsOf(chord).map((h) => h.x)) - HALF;
      // The left column is the displaced one, left of the stem
      expect(leftEdge).toBeCloseTo(translateOf(chord).x - HEAD_W - HALF, 5);
      const barXs = [...ctx.getBarLines()]
        .map((b) => Number((b.querySelector('line') || b).getAttribute('x1')))
        .filter((x) => x < leftEdge);
      const daylight = leftEdge - Math.max(...barXs);
      expect(daylight).toBeGreaterThanOrEqual(40 - 1e-6); // MIN_BARLINE_PADDING
    });

    it('still beams chords with seconds, heads displaced, no flags', () => {
      const groups = (render([
        [q('G4', '1/8'), q('A4', '1/8')],
        [q('A4', '1/8'), q('B4', '1/8')],
        q('B4', '1/4'),
        q('B4', '1/2'),
      ]), [...ctx.getBeamGroups()]);
      expect(groups).toHaveLength(1);
      expect(groups[0].querySelectorAll('.chord')).toHaveLength(2);
      expect(ctx.container.querySelectorAll('.note-flag')).toHaveLength(0);
      for (const chord of groups[0].querySelectorAll('.chord')) {
        const xs = new Set(headsOf(chord).map((h) => h.x.toFixed(3)));
        expect(xs.size).toBe(2);
      }
    });
  });

  describe('an unbeamed eighth-or-shorter chord draws its flag', () => {
    /** The flag href a single note of this length/direction draws. */
    function singleFlagHref(pitch, length) {
      render([q(pitch, length), q('B4', '1/2', {}), q('B4', '1/4')]);
      const flag = ctx.container.querySelector('.note-flag');
      return flag && flag.getAttribute('href');
    }

    it.each([
      ['1/8', 'stem up', ['G4', 'B4'], 'G4'],
      ['1/8', 'stem down', ['D5', 'F5'], 'F5'],
      ['1/16', 'stem up', ['G4', 'B4'], 'G4'],
      ['1/32', 'stem down', ['D5', 'F5'], 'F5'],
    ])('a lone %s chord (%s) flags like a single note', (length, _dir, pitches, single) => {
      const expected = singleFlagHref(single, length);
      expect(expected).toBeTruthy();
      const [chord] = render([pitches.map((p) => q(p, length)), q('B4', '1/2'), q('B4', '1/4')]);
      const flags = chord.querySelectorAll('.note-flag');
      expect(flags).toHaveLength(1);
      expect(flags[0].getAttribute('href')).toBe(expected);
      // Anchored at the stem tip
      const stem = chord.querySelector('.note-stem');
      const t = translateOf(flags[0]);
      expect(t.x).toBeCloseTo(Number(stem.getAttribute('x1')), 5);
      expect(t.y).toBeCloseTo(Number(stem.getAttribute('y2')), 5);
    });

    it('flags an eighth chord inside a tuplet (chords never beam there)', () => {
      const [tupletChord, quarterChord] = render([
        { tuplet: [3, 2], notes: [[q('G4', '1/8'), q('B4', '1/8')], q('A4', '1/8'), q('B4', '1/8')] },
        [q('G4'), q('B4')],
        q('B4', '1/2'),
      ]);
      expect(tupletChord.querySelectorAll('.note-flag')).toHaveLength(1);
      // (a quarter chord has no flag)
      expect(quarterChord.querySelectorAll('.note-flag')).toHaveLength(0);
    });
  });
});
