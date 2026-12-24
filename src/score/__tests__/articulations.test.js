/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const e8 = (pitch, extra = {}) => ({ pitch, length: '1/8', ...extra });
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices });
const num = (el, a) => Number(el.getAttribute(a));

/** The ink of everything drawn, each in its own staff's coordinates (lines at 0 to 80). */
const draw = (music, width = 900) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(music, width);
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
  return { marks: glyphs('.articulation'), heads: glyphs('.note-head'), brackets: glyphs('[href^="#rs-accidentalParens"]'), slurs: arcs('.slur'), ties: arcs('.tie'), beams };
};
const crosses = (arc, m) => arc.points.some((p) => p.x > m.x0 && p.x < m.x1 && p.y > m.y0 && p.y < m.y1);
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

  test.each(WIDTHS)('with less room the slur goes over the stack at %i px', (width) => {
    for (const pitch of ['D5', 'F5', 'A5']) {
      const { marks, slurs } = draw(slurred(pitch, 'E5'), width);
      marks.forEach((m) => { expect(crosses(slurs[0], m)).toBe(false); expect(m.y0).toBeGreaterThan(slurs[0].ya); });
    }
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
      expect(crosses(ties[0], marks[0])).toBe(false);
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
      expect((dot.y0 + dot.y1) / 2).toBeCloseTo(wedge.y1, 0);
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
