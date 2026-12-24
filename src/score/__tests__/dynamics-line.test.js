/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const SP = 20;
const num = (el, a) => Number(el.getAttribute(a));

const pitch = (p) => `<pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch>`;
const note = (p, { notations = '', stem = '' } = {}) => `<note>${pitch(p)}<duration>64</duration><voice>1</voice><type>quarter</type>${stem && `<stem>${stem}</stem>`}${notations ? `<notations>${notations}</notations>` : ''}</note>`;
const direction = (inner, placement = 'below') => `<direction placement="${placement}"><direction-type>${inner}</direction-type></direction>`;
const dyn = (name, placement) => direction(`<dynamics><${name}/></dynamics>`, placement);
const wedge = (type, placement) => direction(`<wedge type="${type}"/>`, placement);
const slur = (type) => `<slur type="${type}" number="1" placement="below"/>`;
const tremolo = '<ornaments><tremolo type="single">3</tremolo></ornaments>';
const bar = (...events) => events.join('');
const high = [note('A4'), note('A4'), note('A4'), note('A4')]; // stems up: nothing below the staff
const song = (...bars) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>64</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${b}</measure>`).join('')}</part></score-partwise>`).song;

/** The marks and what they must clear, in the staff's coordinates (top line at 0), system by system. */
const draw = (music, width, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(music, width);
  return [...div.querySelectorAll('.system')].map((system) => {
    const all = (q) => [...system.querySelectorAll(q)];
    const glyph = (el) => {
      const b = box(el.getAttribute('href').replace('#rs-', ''));
      const [x, y] = [num(el, 'x'), num(el, 'y')];
      return { x0: x + b.x0, x1: x + b.x1, y0: y + b.y0, y1: y + b.y1, y };
    };
    const around = (p) => ({ x0: Math.min(...p.map((q) => q.x0)), x1: Math.max(...p.map((q) => q.x1)), y0: Math.min(...p.map((q) => q.y0)), y1: Math.max(...p.map((q) => q.y1)) });
    const dynamics = all('.dynamic').map((el) => { const p = [...el.querySelectorAll('use')].map(glyph); return { text: el.dataset.dynamic, ...around(p), mid: p[0].y - 8 }; });
    const hairpins = all('.hairpin').map((el) => { const v = el.getAttribute('d').match(/-?[\d.]+/g).map(Number); return { x0: v[0], x1: v[2], y0: Math.min(v[1], v[3]), y1: Math.max(v[5], v[7]), mid: (v[1] + v[5]) / 2 }; });
    const stems = all('.note-stem').map((el) => ({ x0: num(el, 'x1'), x1: num(el, 'x1'), y0: Math.min(num(el, 'y1'), num(el, 'y2')), y1: Math.max(num(el, 'y1'), num(el, 'y2')) }));
    return {
      dynamics,
      hairpins,
      marks: [...dynamics, ...hairpins].sort((a, b) => a.x0 - b.x0),
      ink: [...all('.note-head, .tremolo, .articulation, .ornament, .tuplet use').map(glyph), ...stems],
      barlines: all('.barlines line').map((el) => num(el, 'x1')),
    };
  });
};
const touch = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const levels = (marks) => [...new Set(marks.map((m) => Math.round(m.mid)))];

describe('dynamics and hairpins share one line', () => {
  // Low notes in the second bar, high ones elsewhere.
  const uneven = song(
    bar(dyn('p'), wedge('crescendo'), ...high, wedge('stop')),
    bar(dyn('f'), note('E4', { stem: 'down' }), note('C4'), note('C4'), note('C4')),
    bar(wedge('diminuendo'), ...high, wedge('stop')),
    bar(dyn('mp'), ...high),
  );

  test.each(WIDTHS)('every mark of a line stands at the same height at %i px', (width) => {
    const systems = draw(uneven, width);
    expect(systems.flatMap((s) => s.marks).length).toBeGreaterThanOrEqual(5);
    systems.forEach((s) => expect(levels(s.marks)).toHaveLength(1));
  });

  test('marks far apart share it too', () => {
    const [s] = draw(song(bar(dyn('p'), ...high), bar(...high), bar(dyn('mf'), note('A3'), ...high.slice(1))), 1000);
    expect(s.dynamics).toHaveLength(2);
    expect(levels(s.marks)).toHaveLength(1);
  });

  test('the line is one space clear of the lowest ink under it', () => {
    const [s] = draw(song(bar(dyn('p'), note('C4'), note('C4'), note('C4'), dyn('f'), note('A3'))), 1000);
    const f = s.dynamics.find((d) => d.text === 'f');
    const under = Math.max(...s.ink.filter((o) => o.x0 < f.x1 && o.x1 > f.x0).map((o) => o.y1));
    expect(f.y0 - under).toBeGreaterThanOrEqual(SP - 0.1);
    expect(f.y0 - under).toBeLessThan(1.3 * SP);
  });

  test('with nothing in the way it lies 2.5 spaces below the staff', () => {
    const [s] = draw(song(bar(dyn('p'), wedge('crescendo'), ...high, wedge('stop'))), 1000);
    expect(levels(s.marks)).toEqual([80 + 2.5 * SP]);
  });

  test('marks above the staff have a line of their own', () => {
    const [s] = draw(song(bar(dyn('p', 'above'), ...high), bar(dyn('f', 'above'), note('A5'), ...high.slice(1)), bar(dyn('mp'), ...high)), 1000);
    const above = s.dynamics.filter((d) => d.mid < 40);
    expect(above).toHaveLength(2);
    expect(levels(above)).toHaveLength(1);
    s.dynamics.forEach((d) => s.ink.forEach((o) => expect(touch(d, o)).toBe(false)));
  });
});

describe('outliers', () => {
  const low = ['C3', { stem: 'down' }];
  const music = song(bar(dyn('p'), ...high), bar(dyn('mp'), ...high), bar(...high), bar(note('A4'), wedge('crescendo'), note('A4'), wedge('stop'), dyn('f'), note(...low), note('A4')), bar(...high), bar(dyn('mf'), ...high));

  test('one very low note moves its mark and the mark next to it, not the rest', () => {
    const [s] = draw(music, 1600);
    expect(s.marks).toHaveLength(5);
    const of = (t) => s.dynamics.find((d) => d.text === t).mid;
    expect(levels([{ mid: of('p') }, { mid: of('mp') }, { mid: of('mf') }])).toEqual([80 + 2.5 * SP]);
    expect(of('f')).toBeGreaterThan(80 + 5 * SP);
    expect(Math.round(s.hairpins[0].mid)).toBe(Math.round(of('f')));
  });

  test.each(WIDTHS)('nothing touches the notes at %i px', (width) => {
    draw(music, width).forEach((s) => s.marks.forEach((m) => s.ink.forEach((o) => expect(touch(m, o)).toBe(false))));
  });
});

describe('ink the marks have to clear', () => {
  test.each(WIDTHS)('tremolo strokes, by a hairpin that starts beside the stem, at %i px', (width) => {
    const shaken = note('C4', { stem: 'down', notations: tremolo });
    const late = (ticks) => wedge('crescendo').replace('</direction>', `<offset>${ticks}</offset></direction>`);
    for (const offset of [2, 3, 4, 5, 6, 7, 8, 10, 12, 14]) {
      const systems = draw(song(bar(late(offset), shaken, wedge('stop'), ...high.slice(1))), width);
      systems.forEach((s) => s.marks.forEach((m) => s.ink.forEach((o) => expect(touch(m, o)).toBe(false))));
    }
  });

  test('an f keeps clear with its real height', () => {
    const accent = '<articulations><accent/></articulations>';
    const [s] = draw(song(bar(dyn('f'), note('E4', { notations: accent }), ...high.slice(1))), 1000);
    s.ink.forEach((o) => expect(touch(s.dynamics[0], { ...o, y1: o.y1 + 8 })).toBe(false));
  });

  test('a slur under the notes', () => {
    const plain = [note('E4'), note('D4'), note('C4'), note('E4')];
    const slurred = [note('E4', { notations: slur('start') }), note('D4'), note('C4'), note('E4', { notations: slur('stop') })];
    const at = (notes) => draw(song(bar(note('C5'), note('C5'), note('C5'), note('C5')), bar(notes[0], wedge('crescendo'), notes[1], notes[2], wedge('stop'), notes[3])), 1000)[0].hairpins[0].mid;
    expect(at(slurred)).toBeGreaterThan(at(plain) + 5);
  });
});

describe('barlines', () => {
  test.each(WIDTHS)('a dynamic never crosses one at %i px', (width) => {
    const systems = draw(song(
      bar(...high.slice(1), dyn('sffz'), note('C5')),
      bar(dyn('ppp'), ...high),
      bar(dyn('fff'), ...high.slice(1), dyn('ff'), dyn('ppp'), note('C5')),
      bar(dyn('sffz'), ...high),
    ), width);
    expect(systems.flatMap((s) => s.dynamics)).toHaveLength(6);
    systems.forEach((s) => s.dynamics.forEach((d, i) => {
      s.barlines.forEach((x) => expect(d.x0 < x && d.x1 > x).toBe(false));
      s.dynamics.slice(i + 1).forEach((o) => expect(d.x1 <= o.x0 + 9 || o.x1 <= d.x0 + 9).toBe(true)); // an f leans over its neighbour
    }));
  });
});

describe('a dynamic steps aside for a low note that it only grazes', () => {
  const short = (p, alter) => `<note><pitch><step>${p[0]}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${p[1]}</octave></pitch><duration>16</duration><voice>1</voice><type>16th</type>${alter ? '<accidental>sharp</accidental>' : ''}</note>`;
  // An f under a high note, a sharp far below the staff right after it.
  const beside = [dyn('f'), short('A4'), short('A3', 1), short('A4'), short('A4')];
  const widths = Array.from({ length: 21 }, (_, i) => 380 + 20 * i);
  const centre = (d) => (d.x0 + d.x1) / 2;
  const draws = (music) => widths.map((w) => draw(music, w)[0]);

  test('it stands beside the note at every width, near its own', () => {
    for (const s of draws(song(bar(...beside, ...high.slice(1)), bar(...high)))) {
      const [f] = s.dynamics;
      expect(f.mid).toBeCloseTo(80 + 2.5 * SP);
      const own = Math.min(...s.ink.map((o) => o.x0)) + 12;
      expect(Math.abs(centre(f) - own)).toBeLessThan(1.5 * SP);
      s.ink.forEach((o) => expect(touch(f, o)).toBe(false));
    }
  });

  test('it stays under its note where another mark keeps the line low', () => {
    const low = bar(dyn('p'), note('A3'), note('A3'), note('A3'), note('A3'));
    const plain = draws(song(bar(dyn('f'), short('A4'), short('A4'), short('A4'), short('A4'), ...high.slice(1)), low));
    const lowered = draws(song(bar(...beside, ...high.slice(1)), low));
    const offset = (s) => centre(s.dynamics[0]) - Math.min(...s.ink.map((o) => o.x0));
    lowered.forEach((s, i) => {
      expect(levels(s.dynamics)).toHaveLength(1);
      expect(offset(s)).toBeCloseTo(offset(plain[i]), 0);
    });
  });
});
