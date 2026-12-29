/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { SP, box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const e8 = (pitch, extra = {}) => ({ pitch, length: '1/8', ...extra });
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices });
const num = (el, a) => Number(el.getAttribute(a));

/** The ink of everything drawn, each in its own staff's coordinates (lines at 0 to 80). */
const draw = (music, width = 900, options) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(music, width);
  const glyphs = (css) => [...div.querySelectorAll(css)].map((el) => {
    const name = el.getAttribute('href').replace('#rs-', '');
    const b = box(name);
    return { name, group: el.closest('.staff').dataset.staffId, x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: num(el, 'y') + b.y0, y1: num(el, 'y') + b.y1 };
  }).sort((a, b) => a.x0 - b.x0);
  // Points along the outer edge of a slur or tie.
  const arcs = (css) => [...div.querySelectorAll(css)].map((el) => {
    const [xa, ya, x1, y1, x2, y2, xz, yz] = el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const mix = (t, a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
    const points = Array.from({ length: 201 }, (_, i) => ({ x: mix(i / 200, xa, x1, x2, xz), y: mix(i / 200, ya, y1, y2, yz) }));
    return { xa, ya, xz, yz, points };
  });
  const beams = [...div.querySelectorAll('.beam')].map((el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number));
  return { marks: glyphs('.articulation'), heads: glyphs('.note-head'), dots: [...div.querySelectorAll('.augmentation-dot')].map((el) => ({ x: num(el, 'x') + 4, y: num(el, 'y') })), brackets: glyphs('[href^="#rs-accidentalParens"]'), slurs: arcs('.slur'), ties: arcs('.tie'), beams };
};
const crosses = (arc, m) => arc.points.some((p) => p.x > m.x0 && p.x < m.x1 && p.y > m.y0 && p.y < m.y1);
/** The same, but past the closed end of an accent, toward its note, there is room. */
const cuts = (arc, m) => arc.points.some((p) => {
  const free = /^accent/.test(m.name) ? ((p.x - m.x0) / (m.x1 - m.x0)) * 0.4 * (m.y1 - m.y0) : 0;
  const [y0, y1] = /Above$/.test(m.name) ? [m.y0, m.y1 - free] : [m.y0 + free, m.y1];
  return p.x > m.x0 && p.x < m.x1 && p.y > y0 && p.y < y1;
});
const middle = (m) => (m.x0 + m.x1) / 2;
const outside = (m) => m.y1 < 0 || m.y0 > 80;
const slur = (type) => ({ slurs: { id: 1, type } });

describe('accent and tenuto on one note', () => {
  test.each(WIDTHS)('make one tight stack outside the staff, tenuto next to the note, at %i px', (width) => {
    for (const pitch of ['F4', 'A4', 'B4', 'D5', 'F5', 'A5']) {
      const { marks, heads } = draw(song(voice([q(pitch, { articulation: ['accent', 'tenuto'] }), q('B4'), q('B4'), q('B4')])), width);
      expect(marks).toHaveLength(2);
      const tenuto = marks.find((m) => /^tenuto/.test(m.name));
      const accent = marks.find((m) => /^accent/.test(m.name));
      const above = /Above/.test(accent.name);
      expect(outside(tenuto)).toBe(true);
      expect(outside(accent)).toBe(true);
      const between = above ? tenuto.y0 - accent.y1 : accent.y0 - tenuto.y1;
      expect(between).toBeGreaterThan(0);
      expect(between).toBeLessThanOrEqual(4);
      expect(above ? heads[0].y0 - tenuto.y1 : tenuto.y0 - heads[0].y1).toBeGreaterThan(4);
      expect(middle(tenuto)).toBeCloseTo(middle(accent), 1);
    }
  });

  // C4 and A5 are the first notes outside the staff, B3 is in the space beyond the ledger line.
  test.each([['C4', 'down', 70], ['A5', 'up', 10], ['B3', 'down', 90], ['A3', 'down', 90], ['C6', 'up', -10], ['G3', 'down', 90], ['E3', 'down', 90], ['F6', 'up', -10]])('a mark alone between %s and the staff stands in a space, on no line', (pitch, stem, at) => {
    for (const articulation of ['tenuto', 'staccato']) {
      const { marks } = draw(song(voice([q(pitch, { stem, articulation }), q('B4'), q('B4'), q('B4')])));
      expect(marks).toHaveLength(1);
      expect(middle({ x0: marks[0].y0, x1: marks[0].y1 })).toBeCloseTo(at, 0);
    }
  });

  test('a tenuto alone stays beside its note inside the staff', () => {
    const { marks } = draw(song(voice([q('B4', { articulation: 'tenuto' }), q('B4'), q('B4'), q('B4')])));
    expect(outside(marks[0])).toBe(false);
  });
});

describe('accents, slurs and ties', () => {
  const down = { stem: 'down' };
  const slurred = (a, b) => song(voice([q(a, { ...down, articulation: ['accent', 'tenuto'], ...slur('start') }), q(b, { ...down, ...slur('stop') }), q('B4'), q('B4')]));

  test.each(WIDTHS)('with two spaces free in the staff a slur starts at the note, under its stack, at %i px', (width) => {
    for (const pitch of ['A4', 'F4', 'D4']) {
      const { marks, heads, slurs } = draw(slurred(pitch, 'G4'), width);
      expect(slurs).toHaveLength(1);
      expect(marks).toHaveLength(2);
      marks.forEach((m) => {
        expect(outside(m)).toBe(true);
        expect(crosses(slurs[0], m)).toBe(false);
        expect(m.y1).toBeLessThan(slurs[0].ya);
      });
      expect(heads[0].y0 - slurs[0].ya).toBeLessThan(20);
    }
  });

  // How far a slur's end stands from the middle of its note, sideways and up.
  const from = (x, y, head) => ({ dx: x - middle(head), up: (head.y0 + head.y1) / 2 - y });

  test.each(WIDTHS)('with less room the slur still starts at the note, beside the stack in its usual place, at %i px', (width) => {
    for (const pitch of ['D5', 'F5', 'A5', 'C6']) {
      for (const articulation of ['accent', ['accent', 'tenuto'], ['accent', 'staccato'], 'marcato', 'staccatissimo']) {
        const music = (extra) => song(voice([q(pitch, { ...down, articulation, ...extra }), q('E5', down), q('E5', down), q('E5', { ...down, ...(extra.slurs ? slur('stop') : {}) })]));
        const { marks, heads, slurs } = draw(music(slur('start')), width);
        expect(slurs).toHaveLength(1);
        marks.forEach((m) => expect(cuts(slurs[0], m)).toBe(false));
        const { dx, up } = from(slurs[0].xa, slurs[0].ya, heads[0]);
        expect(dx).toBeGreaterThanOrEqual(0);
        expect(dx).toBeLessThan(24);
        expect(up).toBeGreaterThan(10);
        expect(up).toBeLessThan(26);
        // The marks do not make way.
        expect(marks.map((m) => m.y0)).toEqual(draw(music({}), width).marks.map((m) => m.y0));
      }
    }
  });

  test.each(WIDTHS)('a slur that climbs to an accented note ends there, one that comes down to it ends outside the accent, at %i px', (width) => {
    const music = (first, last) => song(voice([q(first, { ...down, ...slur('start') }), q(last, { ...down, articulation: 'accent', ...slur('stop') }), q('B4'), q('B4')]));
    for (const [first, last] of [['B4', 'D5'], ['C5', 'F5'], ['E5', 'A5']]) {
      const { marks, heads, slurs } = draw(music(first, last), width);
      expect(cuts(slurs[0], marks[0])).toBe(false);
      const { dx, up } = from(slurs[0].xz, slurs[0].yz, heads[1]);
      expect(Math.abs(dx)).toBeLessThan(26);
      expect(up).toBeLessThan(26);
    }
    for (const [first, last] of [['A5', 'D5'], ['F5', 'F5'], ['C6', 'A5']]) {
      const { marks, slurs } = draw(music(first, last), width);
      expect(slurs[0].yz).toBeLessThan(marks[0].y0);
    }
  });

  test.each(WIDTHS)('a slur below to a higher note ends under an accent with a tenuto or a dot, outside an accent alone, at %i px', (width) => {
    const up = { stem: 'up' };
    const draws = (first, last, articulation) => draw(song(voice([q(first, { ...up, ...slur('start') }), q(last, { ...up, articulation, ...slur('stop') }), q('B4'), q('B4')])), width);
    for (const [first, last] of [['G4', 'A4'], ['E4', 'G4'], ['C4', 'F4']]) {
      for (const other of ['tenuto', 'staccato']) {
        const { marks, heads, slurs } = draws(first, last, ['accent', other]);
        expect(marks).toHaveLength(2);
        marks.forEach((m) => expect(cuts(slurs[0], m)).toBe(false));
        const { dx, up: rise } = from(slurs[0].xz, slurs[0].yz, heads[1]);
        expect(Math.abs(dx)).toBeLessThan(26);
        expect(-rise).toBeLessThan(26);
      }
      const { marks, slurs } = draws(first, last, 'accent');
      expect(slurs[0].yz).toBeGreaterThan(marks[0].y1);
    }
    // Level with the note it stays outside.
    for (const [first, last] of [['G4', 'G4'], ['A4', 'A4']]) {
      const { marks, slurs } = draws(first, last, ['accent', 'tenuto']);
      expect(slurs[0].yz).toBeGreaterThan(Math.max(...marks.map((m) => m.y1)));
    }
  });

  test.each([260, 280, 320])('a short slur to a flat starts inside the accent too, from 3.6 spaces between the notes, at %i px', (width) => {
    const notes = (pitch) => [e8(pitch, { articulation: 'accent', ...slur('start') }), e8(`${pitch[0]}b5`, slur('stop')), ...Array.from({ length: 6 }, () => e8('D5'))];
    for (const pitch of ['F5', 'G5', 'A5']) {
      const { marks, heads, slurs } = draw(song(voice(notes(pitch))), width);
      expect(cuts(slurs[0], marks[0])).toBe(false);
      expect(from(slurs[0].xa, slurs[0].ya, heads[0]).up).toBeLessThan(26);
      expect(slurs[0].ya).toBeGreaterThan(marks[0].y0);
    }
  });

  test('where the next note leaves no clean way beside the accent the slur goes over it', () => {
    const run = ['D4', 'C#4', 'D4', 'C#4', 'D4', 'C#4', 'D4', 'C#4'].map((p, i) => ({ pitch: p, length: '1/32', stem: 'up', beam: i === 0 ? 'start' : i === 7 ? 'end' : 'continue', ...(i ? {} : { articulation: 'accent', ...slur('start') }), ...(i === 1 ? slur('stop') : {}) }));
    const { marks, heads, slurs } = draw(song(voice([...run, q('B4'), q('B4'), q('B4')])), 420);
    expect(cuts(slurs[0], marks[0])).toBe(false);
    heads.forEach((h) => expect(crosses(slurs[0], { x0: h.x0 + 3, x1: h.x1 - 3, y0: h.y0 + 3, y1: h.y1 - 3 })).toBe(false));
    expect(slurs[0].ya).toBeGreaterThan(marks[0].y1);
  });

  test('nor does it run steeply down along the accent to a note far below', () => {
    const run = ['F4', 'G3', 'F4', 'G3', 'F4', 'G3', 'F4', 'G3'].map((p, i) => ({ pitch: p, length: '1/32', stem: 'up', beam: i === 0 ? 'start' : i === 7 ? 'end' : 'continue', ...(i ? {} : { articulation: 'accent', ...slur('start') }), ...(i === 1 ? slur('stop') : {}) }));
    const { marks, slurs } = draw(song(voice([...run, q('B4'), q('B4'), q('B4')])), 420);
    expect(slurs[0].ya).toBeGreaterThan(marks[0].y1);
  });

  test.each([280, 320])('a steep short slur beside an accent does not graze its point, at %i px', (width) => {
    // The least distance from the slur to the two strokes of the accent, which meet at its right end.
    const near = (arc, m) => Math.min(...[m.y0, m.y1].flatMap((y0) => arc.points.map((p) => {
      const [dx, dy] = [m.x1 - m.x0, (m.y0 + m.y1) / 2 - y0];
      const t = Math.max(0, Math.min(1, ((p.x - m.x0) * dx + (p.y - y0) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(p.x - m.x0 - t * dx, p.y - y0 - t * dy);
    })));
    for (const [first, last] of [['F4', 'B3'], ['D4', 'G3'], ['E4', 'B3'], ['F4', 'C4']]) {
      const notes = [e8(first, { articulation: 'accent', ...slur('start') }), e8(last, slur('stop')), ...Array.from({ length: 6 }, () => e8('B4'))];
      const { marks, slurs } = draw(song(voice(notes)), width);
      expect(near(slurs[0], marks[0])).toBeGreaterThan(0.2 * SP);
    }
  });

  test('over a run with an accent on every note the slur goes outside them all', () => {
    const notes = ['C5', 'D5', 'E5'].map((pitch, i) => q(pitch, { ...down, articulation: 'accent', ...(i === 1 ? {} : slur(i ? 'stop' : 'start')) }));
    const { marks, slurs } = draw(song(voice([...notes, q('B4')])));
    expect(marks).toHaveLength(3);
    expect(Math.max(slurs[0].ya, slurs[0].yz)).toBeLessThan(Math.min(...marks.map((m) => m.y0)));
  });

  test('half a slur into an accented note keeps its ends level when it goes outside the accent', () => {
    const notes = [q('B4'), q('B4'), q('B4'), q('C6', { ...down, ...slur('start') }), q('F5', { ...down, articulation: 'accent', ...slur('stop') }), q('B4'), q('B4'), q('B4')];
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer({ lineBreaks: [0, 1] }).toSvg(song(voice(notes)), 700);
    const [, incoming] = [...div.querySelectorAll('.slur')].map((el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number));
    const accent = div.querySelector('[href^="#rs-accent"]');
    expect(incoming[7]).toBeLessThan(num(accent, 'y') + box('accentAbove').y0);
    expect(Math.abs(incoming[1] - incoming[7])).toBeLessThan(8);
  });

  test.each([['C5', 'C5', 'accent'], ['E5', 'C5', 'accent'], ['F5', 'F5', ['accent', 'staccato']], ['A5', 'F5', ['accent', 'staccato']]])('the short half of a slur at the start of a line ends inside the accent of its note (%s to %s, %s)', (first, last, articulation) => {
    const notes = [q('B4'), q('B4'), q('B4'), q(first, { ...down, ...slur('start') }), q(last, { ...down, articulation, ...slur('stop') }), q('B4'), q('B4'), q('B4')];
    const { marks, slurs } = draw(song(voice(notes)), 500, { lineBreaks: [0, 1] });
    expect(slurs).toHaveLength(2);
    const half = slurs[1];
    expect(half.xz - half.xa).toBeGreaterThan(24);
    expect(half.xz - half.xa).toBeLessThan(60);
    marks.forEach((m) => expect(cuts(half, m)).toBe(false));
    expect(half.yz).toBeGreaterThan(marks.find((m) => /^accent/.test(m.name)).y1 - 5);
  });

  test.each(WIDTHS)('beside a tenuto and an accent the slur starts over the dot of its note, at %i px', (width) => {
    const { marks, slurs, dots } = draw(song(voice([q('C6', { ...down, dotted: true, articulation: ['accent', 'tenuto'], ...slur('start') }), e8('B5', down), q('A5', { ...down, ...slur('stop') }), q('B4')])), width);
    marks.forEach((m) => expect(cuts(slurs[0], m)).toBe(false));
    expect(slurs[0].ya).toBeGreaterThan(marks.find((m) => /^accent/.test(m.name)).y0);
    slurs[0].points.filter((p) => Math.abs(p.x - dots[0].x) < 6).forEach((p) => expect(p.y).toBeLessThan(dots[0].y - 6));
  });

  describe('beside a tenuto and an accent, with an accidental before the next note', () => {
    const pair = (length, stem, first, last) => {
      const n = Number(length.slice(2));
      const rest = Array.from({ length: n - 2 }, (_, i) => ({ pitch: 'B4', length, beam: i === 0 ? 'start' : i === n - 3 ? 'end' : 'continue' }));
      return song(voice([{ pitch: first, length, stem, beam: 'start', articulation: ['accent', 'tenuto'], ...slur('start') }, { pitch: last, length, stem, beam: 'end', ...slur('stop') }, ...rest]));
    };
    const height = (s) => Math.max(...s.points.map((p) => Math.abs(p.y - s.ya - ((s.yz - s.ya) * (p.x - s.xa)) / (s.xz - s.xa))));

    test.each(WIDTHS)('the slur starts over the accidental, still inside the accent, at %i px', (width) => {
      for (const [first, last] of [['F5', 'Eb5'], ['E5', 'Db5'], ['A5', 'Gb5']]) {
        const { marks, slurs } = draw(pair('1/16', 'down', first, last), width);
        const accent = marks.find((m) => /^accent/.test(m.name));
        marks.forEach((m) => expect(cuts(slurs[0], m)).toBe(false));
        expect(slurs[0].ya).toBeGreaterThan(accent.y0);
        expect(slurs[0].xa).toBeGreaterThan(middle(accent));
        expect(height(slurs[0])).toBeLessThan(0.5 * (slurs[0].xz - slurs[0].xa));
      }
    });

    test.each(WIDTHS)('below the staff it is a small arc outside the marks, not a dip round the accidental, at %i px', (width) => {
      for (const [first, last] of [['G4', 'E#4'], ['F4', 'D#4'], ['E4', 'C#4']]) {
        const { marks, slurs } = draw(pair('1/8', 'up', first, last), width);
        expect(slurs[0].ya).toBeGreaterThan(Math.max(...marks.map((m) => m.y1)));
        expect(height(slurs[0])).toBeLessThan(0.35 * (slurs[0].xz - slurs[0].xa));
      }
    });
  });

  test('a slur whose end would have to stop at the note before the accented one goes over the accent instead', () => {
    const run = ['E5', 'F5', 'G5', 'E5', 'F5', 'G5', 'E5', 'F5'].map((pitch, i) => ({ pitch, length: '1/32', stem: 'down', beam: i === 0 ? 'start' : i === 7 ? 'end' : 'continue', ...(i === 0 ? slur('start') : {}), ...(i === 2 ? { articulation: 'accent', ...slur('stop') } : {}) }));
    const { marks, heads, slurs } = draw(song(voice([...run, q('B4'), q('B4'), q('B4')])), 500);
    expect(Math.abs(slurs[0].xz - middle(heads[2]))).toBeLessThan(Math.abs(slurs[0].xz - middle(heads[1])));
    expect(cuts(slurs[0], marks[0])).toBe(false);
  });

  test.each(WIDTHS)('a grace slur into an accented note and a slur out of it are both clear of the accent at %i px', (width) => {
    const notes = [q('B4'), q('F5', { ...down, articulation: 'accent', slurs: [{ id: 1, type: 'stop' }, { id: 2, type: 'start', side: 'above' }], grace: [{ pitch: 'D5', length: '1/8', slurs: { id: 1, type: 'start', side: 'above' } }] }), q('E5', { ...down, slurs: { id: 2, type: 'stop' } }), q('B4')];
    const { marks, slurs } = draw(song(voice(notes)), width);
    expect(slurs).toHaveLength(2);
    slurs.forEach((s) => expect(cuts(s, marks[0])).toBe(false));
  });

  test.each(WIDTHS)('a slur over an accented note does not cut its accent at %i px', (width) => {
    for (const mid of ['F5', 'A5', 'C6']) {
      const notes = [q('F5', slur('start')), q(mid, { articulation: 'accent' }), q('F5', slur('stop')), q('B4')];
      const { marks, slurs } = draw(song(voice(notes)), width);
      expect(slurs).toHaveLength(1);
      expect(crosses(slurs[0], marks[0])).toBe(false);
    }
  });

  test.each(WIDTHS)('an accent clears the tie on its note at %i px', (width) => {
    for (const pitch of ['F4', 'B4', 'E5', 'F5', 'A5']) {
      const { marks, ties } = draw(song(voice([q(pitch, { articulation: 'accent', tie: 'start' }), q(pitch, { tie: 'stop' }), q('B4'), q('B4')])), width);
      expect(ties).toHaveLength(1);
      expect(cuts(ties[0], marks[0])).toBe(false);
    }
  });
});

describe('what stands beside a mark does not push it away', () => {
  const marksOf = (d, name) => d.marks.filter((m) => m.name.startsWith(name));

  test.each(WIDTHS)('accents over dense repeated notes stand in one level row at %i px', (width) => {
    for (const pitch of ['A4', 'D5', 'A5', 'C6', 'F4']) {
      const run = Array.from({ length: 32 }, (_, i) => ({ pitch, length: '1/32', articulation: i % 4 === 3 ? ['accent', 'tenuto'] : 'accent', beam: i % 8 === 0 ? 'start' : i % 8 === 7 ? 'end' : 'continue' }));
      const drawn = draw(song(voice(run)), width);
      const accents = marksOf(drawn, 'accent');
      expect(accents).toHaveLength(32);
      const ys = (list) => new Set(list.map((m) => Math.round(m.y0)));
      expect(ys(accents.filter((_, i) => i % 4 !== 3)).size).toBe(1);
      expect(ys(accents.filter((_, i) => i % 4 === 3)).size).toBe(1);
      // An accent over its tenuto is that much higher and no more.
      expect(Math.abs(accents[3].y0 - accents[0].y0)).toBeLessThan(10);
    }
  });

  test.each(WIDTHS)('a mark is as near to a note with an accidental as to one without at %i px', (width) => {
    for (const [plain, altered] of [['E6', 'E#6'], ['A5', 'A#5'], ['A5', 'Ab5'], ['C4', 'C#4']]) {
      for (const [articulation, accidental] of [['accent'], ['marcato'], [['accent', 'tenuto']], ['accent', 'parenthesized']]) {
        const { marks, heads } = draw(song(voice([q(altered, { articulation, accidental }), q('B4'), q(plain, { articulation: 'accent' }), q('B4')])), width);
        const { marks: same } = draw(song(voice([q(plain, { articulation }), q('B4'), q(plain, { articulation: 'accent' }), q('B4')])), width);
        expect(heads).toHaveLength(4);
        expect(marks.map((m) => [m.name, m.y0])).toEqual(same.map((m) => [m.name, m.y0]));
      }
    }
  });

  test.each(WIDTHS)('an accent keeps clear of the bracketed accidental of the next note at %i px', (width) => {
    const run = Array.from({ length: 32 }, (_, i) => ({ pitch: i % 2 ? 'C#4' : 'G4', length: '1/32', articulation: i % 2 ? [] : 'accent', ...(i % 2 ? { accidental: 'parenthesized' } : {}) }));
    const { marks, brackets } = draw(song(voice(run)), width);
    expect(marks).toHaveLength(16);
    expect(brackets).toHaveLength(32);
    marks.forEach((m) => brackets.forEach((b) => expect(m.x0 < b.x1 - 0.5 && m.x1 > b.x0 + 0.5 && m.y0 < b.y1 - 0.5 && m.y1 > b.y0 + 0.5).toBe(false)));
  });
});

describe('marcato', () => {
  const both = ['marcato', 'staccato'];

  test('holds a staccato dot in its open end', () => {
    for (const pitch of ['B4', 'D5', 'A5']) {
      const { marks } = draw(song(voice([q(pitch, { articulation: both }), q('B4'), q('B4'), q('B4')])));
      const wedge = marks.find((m) => /^marcato/.test(m.name));
      const dot = marks.find((m) => /^staccato/.test(m.name));
      expect(dot.x0).toBeGreaterThan(wedge.x0);
      expect(dot.x1).toBeLessThan(wedge.x1);
      const middle = (m) => (m.y0 + m.y1) / 2;
      expect(middle(dot)).toBeGreaterThan(middle(wedge));
      expect(middle(dot)).toBeLessThan(wedge.y1);
    }
  });

  test('stands above an ordinary beam, dot included', () => {
    const { marks, beams } = draw(song(voice([e8('E4', { articulation: both, beam: 'start' }), e8('E4', { beam: 'end' }), q('B4'), q('B4'), q('B4')])));
    const beamTop = Math.min(...beams.map((b) => Math.min(b[1], b[3])));
    expect(marks).toHaveLength(2);
    marks.forEach((m) => { expect(m.name).toMatch(/Above$/); expect(m.y1).toBeLessThan(beamTop); });
  });

  test.each(WIDTHS)('under a beam between two staves it goes to the notehead side at %i px', (width) => {
    const note = (step, octave, staff, stem, beam) => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>${stem}</stem><staff>${staff}</staff><beam number="1">${beam}</beam><notations><articulations><strong-accent/><staccato/></articulations></notations></note>`;
    const xml = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1"><measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>1</beats><beat-type>4</beat-type></time><staves>2</staves>
      <clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      ${note('C', 3, 2, 'up', 'begin')}${note('B', 4, 1, 'down', 'end')}</measure></part></score-partwise>`;
    const { marks, heads } = draw(importMusicXml(xml).song, width);
    expect(marks.map((m) => m.name).sort()).toEqual(['marcatoAbove', 'marcatoBelow', 'staccatoAbove', 'staccatoBelow']);
    const low = marks.filter((m) => /Below$/.test(m.name));
    const high = marks.filter((m) => /Above$/.test(m.name));
    low.forEach((m) => { expect(m.group).toBe(heads[0].group); expect(m.y0).toBeGreaterThan(heads[0].y1); expect(outside(m)).toBe(true); });
    high.forEach((m) => { expect(m.group).toBe(heads[1].group); expect(m.y1).toBeLessThan(heads[1].y0); });
    expect(heads[1].y0 - Math.max(...high.map((m) => m.y1))).toBeLessThan(12);
  });
});

describe('the small slur of a grace note', () => {
  test.each(WIDTHS)('ends at an accented note, under its stack, at %i px', (width) => {
    for (const [pitch, grace] of [['G4', 'A4'], ['E4', 'F4'], ['C6', 'F5']]) {
      const notes = [q('B4'), q(pitch, { articulation: ['accent', 'tenuto'], ...slur('stop'), grace: [{ pitch: grace, length: '1/8', ...slur('start') }] }), q('B4'), q('B4')];
      const { marks, heads, slurs } = draw(song(voice(notes)), width);
      const note = heads.reduce((a, b) => (Math.abs(middle(b) - slurs[0].xz) < Math.abs(middle(a) - slurs[0].xz) ? b : a));
      const gap = Math.max(note.y0 - slurs[0].yz, slurs[0].yz - note.y1);
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThan(20);
      expect(marks).toHaveLength(2);
      marks.forEach((m) => { expect(outside(m)).toBe(true); expect(crosses(slurs[0], m)).toBe(false); });
    }
  });
});

describe('a single stem that points away from the staff', () => {
  // The head's side is the far side of the staff: E4 stands on its lowest line, F5 on its highest.
  test.each([['E4', 'down'], ['C4', 'down'], ['F5', 'up'], ['A5', 'up']])('takes an accent and its tenuto along from %s, stem %s', (pitch, stem) => {
    for (const width of WIDTHS) {
      for (const articulation of [['accent'], ['accent', 'tenuto']]) {
        const { marks, heads } = draw(song(voice([{ pitch, length: '1/2', stem, articulation }, q('B4'), q('B4')])), width);
        expect(marks).toHaveLength(articulation.length);
        marks.forEach((m) => {
          expect(outside(m)).toBe(true);
          if (stem === 'down') expect(m.y0).toBeGreaterThan(heads[0].y1 + 2 * SP); else expect(m.y1).toBeLessThan(heads[0].y0 - 2 * SP);
        });
      }
    }
  });

  test('leaves them at the head nearer than that, and under a beam', () => {
    const above = (notes) => draw(song(voice(notes))).marks.map((m) => /Above$/.test(m.name));
    expect(above([{ pitch: 'F4', length: '1/2', stem: 'down', articulation: 'accent' }, { pitch: 'E5', length: '1/2', stem: 'up', articulation: 'accent' }])).toEqual([true, false]);
    expect(above([e8('E4', { stem: 'down', articulation: 'accent' }), e8('E4', { stem: 'down' }), q('B4'), q('B4'), q('B4')])).toEqual([true]);
  });
});

describe('a slur that climbs steeply to a note with marks', () => {
  test.each(WIDTHS)('leaves each of them only the white it needs over its own width, at %i px', (width) => {
    const pair = (articulation) => draw(song(voice([e8('G3', { stem: 'up', beam: 'start', slurs: { id: 1, type: 'start', side: 'below' } }), e8('C5', { stem: 'up', beam: 'end', articulation, slurs: { id: 1, type: 'stop' } }), q('B4'), q('B4'), q('B4')])), width);
    const { marks, slurs: [arc] } = pair(['staccato', 'accent']);
    const [accent, dot] = ['accent', 'staccato'].map((name) => marks.find((m) => m.name.startsWith(name)));
    const white = (m) => m.y0 - Math.max(...arc.points.filter((p) => p.x > m.x0 && p.x < m.x1).map((p) => p.y));
    expect(crosses(arc, accent) || crosses(arc, dot)).toBe(false);
    expect(Math.min(white(accent), white(dot)) / SP).toBeGreaterThan(0.3);
    expect(Math.min(white(accent), white(dot)) / SP).toBeLessThan(0.75);
  });
});

test.each(WIDTHS)('a slur out of an accented note starts at the note, also where that of its grace note ends there, at %i px', (width) => {
  const { marks: [accent], slurs } = draw(song(voice([
    e8('B4', { stem: 'up', beam: 'start', articulation: 'accent', grace: [{ pitch: 'A4', length: '1/8', type: 'acciaccatura', slurs: { id: 2, type: 'start', side: 'below' } }], slurs: [{ id: 2, type: 'stop' }, { id: 1, type: 'start', side: 'below' }] }),
    e8('F4', { stem: 'up', beam: 'end', slurs: { id: 1, type: 'stop' } }), q('B4'), q('B4'), q('B4')])), width);
  expect(slurs).toHaveLength(2);
  slurs.forEach((arc) => expect(cuts(arc, accent)).toBe(false));
  const out = slurs.find((arc) => arc.xa > accent.x0);
  expect(out.ya).toBeLessThan(accent.y0);
});

// Lines of one bar each, full of short notes or not: the slur down from the accent is shorter in some than in others.
test.each([['A3', [1, 0, 0], 'under'], ['F3', [0, 1, 1], 'beyond']])('like figures have like slurs in every line, however wide it is: down to %s, dense lines %j, they start %s the accent', (low, lines, place) => {
  const bar = (dense) => [
    q('E4', { articulation: 'accent', slurs: { id: 1, type: 'start', side: 'below' } }), q(low, { slurs: { id: 1, type: 'stop' } }),
    ...(dense ? Array.from({ length: 16 }, () => ({ pitch: 'B4', length: '1/32' })) : [q('B4'), q('B4')]),
  ];
  const { marks, slurs } = draw(song(voice(lines.flatMap(bar))), 260, { lineBreaks: lines.map((_, i) => i) });
  const lengths = slurs.map((arc) => arc.xz - arc.xa);
  expect(Math.max(...lengths)).toBeGreaterThan(1.3 * Math.min(...lengths));
  expect(slurs.map((arc) => (arc.ya < marks[0].y1 ? 'under' : 'beyond'))).toEqual([place, place, place]);
});

// Of two far apart neither is usual, and beside both marks there is no room for a slur so short.
test.each([[[1, 0], 'beyond'], [[1, 0, 0], 'under']])('of like slurs over two marks, one much shorter than the others, a second one follows it and more do not: dense lines %j, they start %s the marks', (lines, place) => {
  const bar = (dense) => [
    e8('F5', { stem: 'down', beam: 'start', articulation: ['tenuto', 'accent'], slurs: { id: 1, type: 'start', side: 'above' } }), e8('E5', { stem: 'down', beam: 'end', slurs: { id: 1, type: 'stop' } }), q('B4'),
    ...(dense ? Array.from({ length: 16 }, () => ({ pitch: 'B4', length: '1/32' })) : [q('B4'), q('B4')]),
  ];
  const { marks, slurs } = draw(song(voice(lines.flatMap(bar))), 260, { lineBreaks: lines.map((_, i) => i) });
  const accent = marks.find((m) => m.name.startsWith('accent'));
  expect(slurs.map((arc) => (arc.ya < accent.y0 ? 'beyond' : 'under'))).toEqual(lines.map(() => place));
});
