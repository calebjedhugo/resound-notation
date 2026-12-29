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
const quietBar = () => bar(...high);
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
/** How far a mark lies below the notes over it. */
const clearOf = (s, m) => m.y0 - Math.max(...s.ink.filter((o) => o.x0 < m.x1 && o.x1 > m.x0).map((o) => o.y1));
const levels = (marks) => [...new Set(marks.map((m) => Math.round(m.mid)))];

describe('dynamics and hairpins share one line', () => {
  // Low notes in the second bar, high ones elsewhere.
  const uneven = song(
    bar(dyn('p'), wedge('crescendo'), ...high, wedge('stop')),
    bar(dyn('f'), note('C4'), note('C4'), note('C4'), note('C4')),
    bar(wedge('diminuendo'), ...high, wedge('stop')),
    bar(dyn('mp'), ...high),
  );

  test.each(WIDTHS)('every mark of a line stands at the same height at %i px', (width) => {
    const systems = draw(uneven, width);
    expect(systems.flatMap((s) => s.marks).length).toBeGreaterThanOrEqual(5);
    systems.forEach((s) => expect(levels(s.marks)).toHaveLength(1));
  });

  test('marks far apart share it too', () => {
    const [s] = draw(song(bar(dyn('p'), ...high), bar(...high), bar(dyn('mf'), note('C4'), ...high.slice(1))), 1000);
    expect(s.dynamics).toHaveLength(2);
    expect(levels(s.marks)).toHaveLength(1);
  });

  test('a lone mark is one space clear of the ink over it', () => {
    const [s] = draw(song(bar(dyn('f'), note('A3'), ...high.slice(1))), 1000);
    expect(clearOf(s, s.dynamics[0])).toBeGreaterThanOrEqual(SP - 0.1);
    expect(clearOf(s, s.dynamics[0])).toBeLessThan(1.3 * SP);
  });

  test('at the lowest spot half a space is enough, if that keeps the others nearer to the staff', () => {
    const [s] = draw(song(bar(dyn('p'), note('C4'), note('C4'), note('C4'), dyn('f'), note('A3'))), 1000);
    const [p, f] = s.dynamics;
    expect(f.mid).toBeCloseTo(p.mid);
    expect(clearOf(s, f)).toBeGreaterThanOrEqual(0.5 * SP - 0.1);
    expect(clearOf(s, f)).toBeLessThan(0.8 * SP);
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

  test.each(['A3', 'B3'])('it does so too, by %s, where others would go down with it', (low) => {
    const music = song(bar(dyn('p'), ...high), bar(dyn('f'), short('A4'), short(low, 1), short('A4'), short('A4'), dyn('mp'), ...high.slice(1)));
    for (const w of widths) for (const s of draw(music, w)) expect(levels(s.dynamics)).toEqual([80 + 2.5 * SP]);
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

describe('beside a note', () => {
  const chord = (type, duration, dots = 0) => `<note>${pitch('F3')}<duration>${duration}</duration><voice>1</voice><type>${type}</type>${'<dot/>'.repeat(dots)}</note>`;

  test('an f that steps aside leaves white before a sharp at every width', () => {
    const s16 = (p, alter) => `<note><pitch><step>${p[0]}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${p[1]}</octave></pitch><duration>16</duration><voice>1</voice><type>16th</type>${alter ? '<accidental>sharp</accidental>' : ''}</note>`;
    const music = song(bar(dyn('f'), s16('A4'), s16('A3', 1), s16('A4'), s16('A4'), ...high.slice(1)), bar(...high));
    for (let width = 380; width <= 780; width += 20) {
      const div = document.createElement('div');
      div.innerHTML = new ScoreRenderer().toSvg(music, width);
      const sharp = div.querySelector('.accidental');
      const [f] = draw(music, width)[0].dynamics;
      expect(f.mid).toBeCloseTo(80 + 2.5 * SP);
      expect(num(sharp, 'x') + box(sharp.getAttribute('href').replace('#rs-', '')).x0 - f.x1).toBeGreaterThan(0.2 * SP);
    }
  });

  test('a hairpin right after a low dotted note lies under it, not beside its dot', () => {
    for (let offset = 8; offset <= 48; offset += 4) {
      const late = wedge('diminuendo').replace('</direction>', `<offset>${offset}</offset></direction>`);
      const [s] = draw(song(bar(late, chord('half', 192, 1), wedge('stop'), note('A4'))), 700);
      const [h] = s.hairpins;
      const head = s.ink.reduce((a, b) => (b.y1 > a.y1 ? b : a));
      if (h.x0 - head.x1 < 1.5 * SP) expect(h.y0).toBeGreaterThan(head.y1);
    }
  });

  test('a hairpin keeps clear of the lowest dot of a chord, which can lie lower than its heads', () => {
    const dotted = ['G3', 'A3', 'C4', 'D4'].map((n, i) => `<note>${i ? '<chord/>' : ''}${pitch(n)}<duration>192</duration><voice>1</voice><type>half</type><dot/><stem>up</stem></note>`).join('');
    const music = song(bar(wedge('diminuendo'), dotted, wedge('stop'), note('A4')));
    for (const width of WIDTHS) {
      const [h] = draw(music, width)[0].hairpins;
      const div = document.createElement('div');
      div.innerHTML = new ScoreRenderer().toSvg(music, width);
      const dots = [...div.querySelectorAll('use[href="#rs-dot"]')].map((el) => num(el, 'y'));
      expect(dots).toHaveLength(4);
      expect(h.y0 - Math.max(...dots)).toBeGreaterThan(SP);
    }
  });

  test('a dynamic does not touch the corner of a head beside it', () => {
    for (const name of ['mp', 'f']) {
      for (const low of ['D4', 'C4', 'B3', 'A3']) {
        for (let offset = 0; offset < 64; offset += 2) {
          const late = dyn(name).replace('</direction>', `<offset>${offset}</offset></direction>`);
          const [s] = draw(song(bar(note('A4'), late, note(low), note('A4'), note('A4'))), 700);
          const [d] = s.dynamics;
          const near = s.ink.filter((o) => Math.max(o.x0 - d.x1, d.x0 - o.x1) < 0.2 * SP && Math.abs(d.y0 - o.y1) < 0.2 * SP);
          expect(near).toEqual([]);
        }
      }
    }
  });

  test.each([['quarter', 64], ['whole', 256], ['breve', 512]])('a dynamic stands under the middle of the head of a %s', (type, duration) => {
    const music = song(bar(dyn('p'), chord(type, duration))); // a bar of its own length
    const [s] = draw(music, 1000);
    const [p] = s.dynamics;
    const head = s.ink.reduce((a, b) => (b.y1 > a.y1 ? b : a));
    expect(Math.abs((p.x0 + p.x1) / 2 - (head.x0 + head.x1) / 2)).toBeLessThan(0.15 * SP);
  });
});

describe('gestures', () => {
  const LINE = 80 + 2.5 * SP;
  const quiet = bar(...high);
  const loud = bar(dyn('mf'), ...high);
  const deep = bar(dyn('f'), ...['F3', 'F3', 'F3', 'F3'].map((p) => note(p)));

  test('one that needs much more room goes lower alone, however many there are', () => {
    const [s] = draw(song(loud, quiet, deep, quiet, loud, quiet, deep, quiet, loud), 2600);
    const at = (text) => levels(s.dynamics.filter((d) => d.text === text));
    expect(at('mf')).toEqual([LINE]);
    expect(at('f')).toHaveLength(1);
    expect(at('f')[0]).toBeGreaterThan(LINE + 1.5 * SP);
  });

  test.each(WIDTHS)('no mark goes more than 1.5 spaces lower than its gesture has to at %i px', (width) => {
    const systems = draw(song(loud, quiet, bar(dyn('p'), note('C4'), ...high.slice(1)), quiet, bar(dyn('mp'), note('A3'), ...high.slice(1)), quiet, deep, quiet, loud), width);
    systems.forEach((s) => s.dynamics.forEach((d) => expect(d.mid).toBeLessThanOrEqual(Math.max(LINE, d.mid - clearOf(s, d) + SP) + 1.5 * SP + 10))); // the outline of the ink counts in half spaces
  });

  test.each(WIDTHS)('a hairpin and the dynamics at its ends are level at %i px', (width) => {
    const systems = draw(song(bar(dyn('p'), wedge('crescendo'), ...high, wedge('stop')), deep, bar(wedge('diminuendo'), ...high, wedge('stop')), loud), width);
    let joined = 0;
    systems.forEach((s) => s.marks.slice(1).forEach((m, i) => {
      if (m.x0 - s.marks[i].x1 >= 8 * SP) return;
      joined += 1;
      expect(m.mid).toBeCloseTo(s.marks[i].mid);
    }));
    expect(joined).toBeGreaterThan(0);
  });

  test('neighbours that need nearly the same are level, also where one of them could join marks farther off', () => {
    const [s] = draw(song(loud, quiet, bar(dyn('p'), note('G3'), ...high.slice(1)), bar(...high.slice(1), dyn('mp'), note('B3'))), 1600);
    const at = Object.fromEntries(s.dynamics.map((d) => [d.text, d.mid]));
    expect(at.mf).toBeCloseTo(LINE);
    expect(at.mp).toBeCloseTo(at.p);
    expect(at.p).toBeGreaterThan(LINE + 1.5 * SP);
  });

  test('a hairpin that starts right after a low note does not reach in beside it', () => {
    for (let offset = 8; offset <= 48; offset += 4) {
      const late = wedge('crescendo').replace('</direction>', `<offset>${offset}</offset></direction>`);
      const [s] = draw(song(bar(late, note('F3'), note('A4'), note('A4'), wedge('stop'), note('A4'))), 700);
      const [h] = s.hairpins;
      const near = s.ink.filter((o) => o.x0 < h.x1 + 0.8 * SP && o.x1 > h.x0 - 0.8 * SP);
      expect(h.y0).toBeGreaterThan(Math.max(...near.map((o) => o.y1)));
    }
  });
});

describe('gestures of one bar, or close together', () => {
  const LINE = 80 + 2.5 * SP;
  const gapOf = ([a, b]) => (b.x0 - a.x1) / SP;
  const pair = (music, width) => { const [s] = draw(music, width); expect(s.dynamics).toHaveLength(2); return s; };

  test.each([900, 1300])('two dynamics of one bar are level where one has to go 3 spaces lower at %i px', (width) => {
    for (const notes of [[dyn('ff'), note('F3'), ...high.slice(2), dyn('f'), note('A4')], [dyn('mp'), ...high.slice(1), dyn('ff'), note('F3')]]) {
      const s = pair(song(bar(...notes)), width);
      expect(gapOf(s.dynamics)).toBeGreaterThan(12);
      expect(levels(s.dynamics)).toHaveLength(1);
      expect(s.dynamics[0].mid).toBeGreaterThan(LINE + 1.5 * SP);
      s.dynamics.forEach((m) => s.ink.forEach((o) => expect(touch(m, o)).toBe(false)));
    }
  });

  test('one that needs still more room goes lower alone', () => {
    const [f, ff] = pair(song(bar(dyn('f'), ...high.slice(1), dyn('ff'), note('C3'))), 900).dynamics;
    expect(f.mid).toBeCloseTo(LINE);
    expect(ff.mid).toBeGreaterThan(LINE + 3 * SP);
  });

  test('across a barline this holds for close ones only', () => {
    const from = (beat) => song(bar(...high.slice(0, beat), dyn('p'), ...high.slice(beat)), bar(dyn('f'), note('F3'), ...high.slice(1)));
    const [far, close] = [0, 2].map((beat) => pair(from(beat), 1300).dynamics);
    expect(gapOf(close)).toBeGreaterThan(8);
    expect(gapOf(close)).toBeLessThan(12);
    expect(levels(close)).toHaveLength(1);
    expect(gapOf(far)).toBeGreaterThan(12);
    expect(levels(far)).toHaveLength(2);
  });

  test.each([900, 1300])('one does not leave the height of those before it for a lower one after it at %i px', (width) => {
    const [s] = draw(song(bar(dyn('p'), ...high), bar(...high.slice(2), dyn('mf'), ...high.slice(2)), bar(dyn('f'), note('F3'), ...high.slice(1))), width);
    const [p, mf, f] = s.dynamics;
    expect(p.mid).toBeCloseTo(LINE);
    expect(mf.mid).toBeCloseTo(LINE);
    expect(f.mid).toBeGreaterThan(LINE + 3 * SP);
  });

  test.each([
    ['two dynamics of one bar', [dyn('mf'), ...high.slice(1), dyn('f'), note('F3')], ''],
    ['a hairpin and the dynamic it leads to', [wedge('crescendo'), ...high.slice(2), wedge('stop'), ...high.slice(2)], bar(dyn('f'), note('F3'), ...high.slice(1))],
  ])('but %s stay level', (_, music, next) => {
    const [s] = draw(song(bar(dyn('p'), ...high), bar(...music), ...(next ? [next] : [])), 1300);
    const [p, mark, f] = s.marks;
    expect(gapOf([mark, f])).toBeGreaterThan(8);
    expect(p.mid).toBeCloseTo(LINE);
    expect(mark.mid).toBeGreaterThan(LINE + 2 * SP);
    expect(Math.abs(mark.mid - f.mid)).toBeLessThan(1);
  });

  test('a barline that is not drawn does not part them', () => {
    const open = '<barline location="right"><bar-style>none</bar-style></barline>';
    const bars = (end) => song(bar(dyn('f'), note('F3'), ...high.slice(1), end), bar(note('A4'), dyn('p'), ...high.slice(1)));
    const [drawn, hidden] = ['', open].map((end) => pair(bars(end), 1300).dynamics);
    expect(gapOf(drawn)).toBeGreaterThan(12);
    expect(levels(drawn)).toHaveLength(2);
    expect(levels(hidden)).toHaveLength(1);
  });
});

describe('gestures before and after a whole bar of rest', () => {
  const LINE = 80 + 2.5 * SP;
  const quiet = bar(dyn('p'), ...high);
  const low = (p) => bar(dyn('mf'), ...Array(4).fill(note(p, { stem: 'up' })));
  const pause = `<note><rest measure="yes"/><duration>256</duration><voice>1</voice></note>`;
  const mids = (width, ...bars) => { const [s] = draw(song(...bars), width, { lineBreaks: [0] }); return [s.dynamics[0].mid, s.dynamics[s.dynamics.length - 1].mid]; };

  test.each([700, 1000])('do not send each other lower, as they do with notes between, at %i px', (width) => {
    const [a, b] = mids(width, quiet, quietBar(), quietBar(), low('B3'));
    expect(a).toBeCloseTo(b, 1);
    const [p, mf] = mids(width, quiet, quietBar(), pause, low('B3'));
    expect(p).toBeCloseTo(LINE, 1);
    expect(mf).toBeGreaterThan(p + SP);
  });

  test('are level all the same where that is a matter of a space', () => {
    const [p, mf] = mids(1000, quiet, quietBar(), pause, low('D4'));
    expect(p).toBeGreaterThan(LINE);
    expect(p).toBeCloseTo(mf, 1);
  });
});

describe('"sub." before a dynamic', () => {
  const word = (text, placement) => direction(`<words>${text}</words>`, placement);
  const wordAt = (music, width) => {
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer({}).toSvg(music, width);
    return [...div.querySelectorAll('.text')].map((el) => { const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number); return { x, y, text: el.textContent }; });
  };

  test.each(['below', 'above'])('stands on its baseline, right before it, %s the staff', (placement) => {
    const music = song(quietBar(), bar(word('sub.', placement), dyn('mf', placement), ...high));
    for (const width of WIDTHS) {
      const marks = draw(music, width).flatMap((s) => s.dynamics);
      const [sub] = wordAt(music, width);
      expect(sub.y).toBeCloseTo(marks[0].mid + 8);
      expect(sub.x).toBeLessThan(marks[0].x0 - SP);
      expect(marks[0].x0 - sub.x).toBeLessThan(4 * SP);
    }
  });

  test('neither crosses the barline', () => {
    const music = song(quietBar(), bar(word('sub.'), dyn('ppp'), ...high));
    const [s] = draw(music, 600);
    const [sub] = wordAt(music, 600);
    expect(sub.x).toBeGreaterThan(s.barlines[0]);
  });

  test('other words, and "sub." with no dynamic after it, stay outside', () => {
    const y = (music) => wordAt(music, 1000)[0].y;
    const plain = draw(song(bar(dyn('p'), ...high)), 1000)[0].dynamics[0];
    expect(y(song(bar(word('sempre'), dyn('p'), ...high)))).toBeGreaterThan(plain.mid + 8 + SP);
    expect(draw(song(bar(dyn('p'), ...high.slice(1), word('sub.'), note('A4'))), 1000)[0].dynamics[0].x0).toBeCloseTo(plain.x0);
  });
});

test('a mark that others send lower keeps two spaces from high notes of the next staff', () => {
  const voice = (id, notes) => ({ id, clef: 'treble', keySignature: 'C', notes: notes.flatMap(([pitch, dynamic]) => [...(dynamic ? [{ dynamic }] : []), { pitch, length: '1/4' }]) });
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({}).toSvg({ timeSignature: [4, 4], voices: [voice('up', [['G3', 'mf'], ['B4', 'p'], ['B4'], ['B4']]), voice('low', [['B4'], ['E6'], ['B4'], ['B4']])] }, 420);
  const [up, low] = [...div.querySelectorAll('.staff')].map((el) => ({ el, y: Number(el.getAttribute('transform').match(/translate\(0 (-?[\d.]+)/)[1]) }));
  const inks = ({ el, y }, q) => [...el.querySelectorAll(q)].map((u) => { const b = box(u.getAttribute('href').slice(4)); return { y0: y + num(u, 'y') + b.y0, y1: y + num(u, 'y') + b.y1 }; });
  const [, p] = up.el.querySelectorAll('.dynamic');
  const bottom = inks({ el: p, y: up.y }, 'use')[0].y1;
  const top = Math.min(...inks(low, '.note-head').map((o) => o.y0));
  expect(top - bottom).toBeGreaterThanOrEqual(2 * SP - 0.5);
});

describe('a dynamic written after the last note of a bar', () => {
  const wide = note('A4').replace('<duration>64', '<duration>256').replace('quarter', 'whole');
  const music = song(bar(dyn('p'), wedge('crescendo'), wide, wedge('stop'), dyn('f')), bar(dyn('mp'), ...high), bar(...high, dyn('f')), quietBar());

  test.each(WIDTHS)('stands before the barline, after its hairpin, at %i px', (width) => {
    const systems = draw(music, width);
    const [first] = systems;
    const [line] = first.barlines.filter((x) => x > first.dynamics[0].x1);
    expect(first.dynamics.map((d) => d.text).slice(0, 2)).toEqual(['p', 'f']);
    expect(first.dynamics[1].x1).toBeLessThan(line);
    expect(line - first.dynamics[1].x1).toBeGreaterThan(0.4 * SP);
    expect(line - first.dynamics[1].x1).toBeLessThan(1.5 * SP);
    expect(first.hairpins[0].x1).toBeLessThan(first.dynamics[1].x0);
    expect(systems.flatMap((s) => s.dynamics).map((d) => d.text)).toEqual(['p', 'f', 'mp', 'f']);
  });

  test('is no part of the dynamic on the next beat', () => {
    const [{ dynamics: [, f, mp], barlines }] = draw(music, 1000);
    expect(barlines.some((x) => x > f.x1 && x < mp.x0)).toBe(true);
  });

  test('ends its own line of music, not the next', () => {
    const [first, second] = draw(music, 1000, { lineBreaks: [0, 1] });
    expect(first.dynamics.map((d) => d.text)).toEqual(['p', 'f']);
    expect(second.dynamics[0].text).toBe('mp');
  });
});
