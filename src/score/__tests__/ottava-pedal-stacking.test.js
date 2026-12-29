/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const SP = 20;
const num = (el, a) => Number(el.getAttribute(a));

const note = (p, staff = 2) => `<note><pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch><duration>64</duration><voice>${staff}</voice><type>quarter</type><staff>${staff}</staff></note>`;
const direction = (inner, staff = 2) => `<direction placement="below"><direction-type>${inner}</direction-type><staff>${staff}</staff></direction>`;
const ped = (type, staff) => direction(`<pedal type="${type}"/>`, staff);
const bracket = (type) => direction(`<bracket type="${type}" number="1" line-end="up" line-type="solid"/>`);
const octave = (type, staff) => direction(`<octave-shift type="${type}" size="8" number="1"/>`, staff);
const dyn = (name, staff) => direction(`<dynamics><${name}/></dynamics>`, staff);
const wedge = (type) => direction(`<wedge type="${type}" number="1"/>`);
const words = (text, staff) => direction(`<words>${text}</words>`, staff);
const attributes = (staves) => `<attributes><divisions>64</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>${staves > 1 ? '<staves>2</staves>' : ''}<clef number="1"><sign>G</sign><line>2</line></clef>${staves > 1 ? '<clef number="2"><sign>F</sign><line>4</line></clef>' : ''}</attributes>`;
const score = (bars, staves) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : attributes(staves)}${b}</measure>`).join('')}</part></score-partwise>`).song;
const right = [1, 2, 3, 4].map(() => note('B4', 1)).join('');
/** Bars of the left hand under a right hand of plain notes. */
const piano = (...bars) => score(bars.map((b) => `${right}<backup><duration>256</duration></backup>${b}`), 2);

const shift = (el) => (el.getAttribute('transform').match(/-?[\d.]+/g) || []).map(Number);
const ink = (el, name, x, y, k = 1) => { const b = box(name); return { el, name, x0: x + b.x0 * k, x1: x + b.x1 * k, y0: y + b.y0 * k, y1: y + b.y1 * k, y }; };
const nameOf = (el) => el.getAttribute('href').slice(4);

/** What stands at each staff of each system, in the staff's coordinates. */
const draw = (music, width, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(music, width);
  return [...div.querySelectorAll('.system')].map((sys) => {
    const staves = [...sys.querySelectorAll('.staff')];
    const all = (q) => [...sys.querySelectorAll(q)];
    const staff = (el) => staves.indexOf(el.closest('.staff'));
    const lines = all('.staff > line').map((el) => ({ staff: staff(el), x0: num(el, 'x1'), x1: num(el, 'x2'), y0: Math.min(num(el, 'y1'), num(el, 'y2')), y1: Math.max(num(el, 'y1'), num(el, 'y2')) }));
    return {
      heads: all('.note-head').map((el) => ({ ...ink(el, nameOf(el), num(el, 'x'), num(el, 'y')), staff: staff(el) })),
      dynamics: all('.dynamic').map((el) => { const u = el.querySelector('use'); return { ...ink(u, nameOf(u), num(u, 'x'), num(u, 'y')), staff: staff(el) }; }),
      hairpins: all('.hairpin').map((el) => { const ys = [...el.getAttribute('d').matchAll(/[ML ]?(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => Number(m[2])); return { staff: staff(el), y1: Math.max(...ys) }; }),
      signs: all('.pedal').map((el) => { const [x, y, k] = shift(el); return { ...ink(el, nameOf(el), x, y, k), staff: staff(el) }; }),
      octaves: all('.ottava').map((el) => { const [, x0, y, x1] = el.querySelector('path').getAttribute('d').match(/M(-?[\d.]+) (-?[\d.]+)H(-?[\d.]+)/).map(Number); return { staff: staff(el), x0, x1, y }; }),
      texts: all('.text').map((el) => { const [x, y] = shift(el); return { text: el.textContent, x, y, staff: staff(el) }; }),
      rules: lines.filter((l) => l.y0 === l.y1 && l.staff >= 0), hooks: lines.filter((l) => l.y0 !== l.y1),
    };
  });
};
const same = (values) => values.forEach((v) => expect(v).toBeCloseTo(values[0], 1));

describe('under a keyboard staff', () => {
  test.each(WIDTHS)('a bracket that stops after a barline holds the graces there, one that stops before it does not, at %i px', (width) => {
    const grace = note('D3').replace('<note>', '<note><grace/>').replace('<duration>64</duration>', '');
    const three = [1, 2, 3].map(() => note('E3')).join('');
    for (const [before, after] of [['', bracket('stop')], [bracket('stop'), '']]) {
      const [{ heads, hooks }] = draw(piano(`${bracket('start')}${note('E3')}${three}${before}`, `${after}${grace}${grace}${note('F3')}${three}`), width, { lineBreaks: [2] });
      const [last, main] = heads.filter((h) => h.staff === 1 && num(h.el, 'x')).slice(3); // the graces have no x of their own
      const end = Math.max(...hooks.filter((h) => h.staff === 1).map((h) => h.x0));
      expect(end).toBeGreaterThan(last.x1);
      if (after) expect(main.x0 - end).toBeCloseTo(0.5 * SP, 0); else expect(main.x0 - end).toBeGreaterThan(3 * SP);
    }
  });

  const full = piano(
    `${dyn('f')}${octave('up')}${ped('start')}${note('E2')}${wedge('crescendo')}${note('G2')}${note('C2')}${wedge('stop')}${note('E2')}`,
    `${dyn('p')}${note('E2')}${note('G2')}${octave('stop')}${ped('stop')}${note('B2')}${note('D3')}`,
  );

  test.each(WIDTHS)('come notes, dynamics, the octave line, the pedal, at %i px', (width) => {
    for (const s of draw(full, width)) {
      const lower = (q) => q.staff === 1;
      const notes = Math.max(...s.heads.filter(lower).map((h) => h.y1));
      const top = Math.min(...s.dynamics.map((d) => d.y0));
      const bottom = Math.max(...s.dynamics.map((d) => d.y1), ...s.hairpins.map((h) => h.y1));
      expect(top).toBeGreaterThan(notes);
      for (const o of s.octaves) expect(o.y).toBeGreaterThan(bottom + 0.5 * SP);
      for (const p of s.signs) for (const o of s.octaves) if (p.x1 > o.x0 - 60 && p.x0 < o.x1) expect(p.y0).toBeGreaterThan(o.y + 0.5 * SP);
    }
  });

  test('octave lines of a system share one height', () => {
    const [s] = draw(piano(`${octave('up')}${note('C3')}${note('C3')}${octave('stop')}${note('C3')}${octave('up')}${note('C2')}${octave('stop')}${note('C3')}`), 1000);
    expect(s.octaves).toHaveLength(2);
    same(s.octaves.map((o) => o.y));
  });

  test('an octave line above keeps its place over the notes', () => {
    const [s] = draw(piano(`${octave('down')}${note('C4')}${note('E4')}${octave('stop')}${note('C3')}${note('C3')}`), 1000);
    expect(s.octaves[0].y).toBeLessThan(0);
  });
});

test('under a single staff the octave line stays between the notes and the dynamics', () => {
  const [s] = draw(score([`${octave('up', 1)}${dyn('f', 1)}${note('C4', 1)}${note('C4', 1)}${note('C4', 1)}${octave('stop', 1)}${note('C4', 1)}`], 1), 1000);
  expect(s.octaves[0].y).toBeGreaterThan(Math.max(...s.heads.map((h) => h.y1)));
  expect(s.dynamics[0].y0).toBeGreaterThan(s.octaves[0].y);
});

describe('the row of pedalling', () => {
  const uneven = piano(
    `${ped('start')}${note('E2')}${note('E3')}${note('E3')}${ped('stop')}${note('E3')}`,
    `${ped('start')}${dyn('f')}${note('E3')}${note('E3')}${note('C2')}${ped('stop')}${note('E3')}`,
  );

  test.each(WIDTHS)('has one baseline for its signs at %i px', (width) => {
    const systems = draw(uneven, width);
    expect(systems.flatMap((s) => s.signs)).toHaveLength(4);
    for (const s of systems) same(s.signs.map((p) => p.y));
  });

  test('signs written for the upper staff stand under the lower one', () => {
    const [s] = draw(score([`${ped('start', 1)}${right}<backup><duration>256</duration></backup>${note('C3')}${note('C3')}${ped('stop')}${note('C3')}${note('C3')}`], 2), 1000);
    expect(s.signs.map((p) => p.staff)).toEqual([1, 1]);
    same(s.signs.map((p) => p.y));
  });

  test.each(WIDTHS)('a release and the next sign on the same beat stand side by side at %i px', (width) => {
    const music = piano(`${ped('start')}${note('E3')}${note('E3')}${ped('stop')}${ped('start')}${note('E3')}${note('E3')}`);
    const signs = draw(music, width).flatMap((s) => s.signs).sort((a, b) => a.x0 - b.x0);
    expect(signs.map((p) => p.name)).toEqual(['keyboardPedalPed', 'keyboardPedalUp', 'keyboardPedalPed']);
    signs.slice(1).forEach((p, i) => expect(p.x0).toBeGreaterThan(signs[i].x1));
    same(signs.map((p) => p.y));
  });

  const brackets = piano(
    `${bracket('start')}${note('C3')}${note('C3')}${bracket('stop')}${bracket('start')}${note('C2')}${wedge('crescendo')}${note('C3')}`,
    `${note('C3')}${wedge('stop')}${bracket('stop')}${dyn('ff')}${note('C3')}${note('C3')}${note('C3')}`,
  );

  test.each(WIDTHS)('holds the brackets, outside dynamics and hairpins, at %i px', (width) => {
    for (const s of draw(brackets, width)) {
      expect(s.rules.length).toBeGreaterThan(0);
      same(s.rules.map((r) => r.y0));
      const marks = Math.max(0, ...s.dynamics.map((d) => d.y1), ...s.hairpins.map((h) => h.y1), ...s.heads.filter((h) => h.staff === 1).map((h) => h.y1));
      expect(s.rules[0].y0).toBeGreaterThan(marks + 0.5 * SP);
      const row = [...s.rules].sort((a, b) => a.x0 - b.x0);
      row.slice(1).forEach((r, i) => expect(r.x0 - row[i].x1).toBeGreaterThanOrEqual(0.4 * SP));
    }
  });

  /** A pedal under high notes, plain bars, and another one under deep notes. */
  const high = `${ped('start')}${note('A3').repeat(3)}${ped('stop')}${note('A3')}`;
  const deep = `${ped('start')}${note('C1').repeat(3)}${ped('stop')}${note('C1')}`;
  const deepest = `${bracket('start')}${note('A3')}${note('C1')}${note('A3')}${bracket('stop')}${note('A3')}`;
  const plain = note('A3').repeat(4);
  const oneLine = (bars, width) => draw(piano(...bars), width, { lineBreaks: [0] })[0];

  test.each(WIDTHS)('has a step where a pedal far away stands under much deeper notes, but none between a sign and its release, at %i px', (width) => {
    const { signs } = oneLine([high, plain, plain, deep], width);
    expect(signs).toHaveLength(4);
    same(signs.slice(0, 2).map((g) => g.y));
    same(signs.slice(2).map((g) => g.y));
    expect(signs[2].y - signs[0].y).toBeGreaterThan(3 * SP);
    expect(signs[0].y).toBeCloseTo(oneLine([high, plain, plain, plain], width).signs[0].y, 1);
  });

  test('has none for a small difference, none between pedals that follow closely, and none while the pedal is down', () => {
    same(oneLine([high, plain, plain, deep.replaceAll('C</step><octave>1', 'E</step><octave>2')], 1000).signs.map((g) => g.y));
    same(oneLine([high.replace(ped('stop'), '') + ped('stop'), deep], 1000).signs.map((g) => g.y));
    same(oneLine([`${ped('start')}${plain}`, plain, plain, `${note('C1').repeat(3)}${ped('stop')}${note('C1')}`], 1000).signs.map((g) => g.y));
  });

  test.each(WIDTHS)('has none between words that ask for a pedal and the release after them, at %i px', (width) => {
    const row = (bar, end) => {
      const { signs, texts } = oneLine([bar, plain, plain, end], width);
      return [texts.find((t) => /pedal/.test(t.text)).y, ...signs.map((g) => g.y)];
    };
    const asked = `${words('Sostenuto pedal')}${note('C1')}${note('A3').repeat(3)}`;
    same(row(asked, `${ped('stop')}${plain}`));
    same(row(`${ped('stop')}${asked}`, `${ped('stop')}${plain}`));
    const [text, sign] = row(asked, `${ped('start')}${plain}`); // the next pedal is another one
    expect(text - sign).toBeGreaterThan(3 * SP);
  });

  test.each(WIDTHS)('keeps a bracket whole at the height of its deepest note, others stand by theirs, at %i px', (width) => {
    const s = oneLine([deepest, plain, plain, deepest.replace('C</step><octave>1', 'A</step><octave>3')], width);
    expect(s.rules).toHaveLength(2);
    const [low, up] = s.rules.sort((a, b) => a.x0 - b.x0);
    expect(low.y0).toBeGreaterThan(Math.max(...s.heads.filter((h) => h.staff === 1).map((h) => h.y1)));
    expect(low.y0 - up.y0).toBeGreaterThan(3 * SP);
  });

  test('takes in words about the pedal, beside the sign', () => {
    const [s] = draw(piano(`${dyn('p')}${ped('start')}${words('do not lift pedal')}${note('C2')}${note('C3')}${note('C3')}${note('C3')}`, note('C3').repeat(4)), 1000);
    const [text] = s.texts.filter((t) => /pedal/.test(t.text));
    expect(text.y).toBeCloseTo(s.signs[0].y, 1);
    expect(text.x).toBeGreaterThan(s.signs[0].x1);
    expect(s.signs[0].y0).toBeGreaterThan(s.dynamics[0].y1);
  });

  test('has its sign give way to the left if the words after it would just miss the end of the line', () => {
    const last = `${ped('start')}${words('do not lift pedal')}${note('C3').replace('>64<', '>256<').replace('quarter', 'whole')}`;
    let moved = 0;
    const bar = note('C3').repeat(4);
    for (let width = 360; width <= 800; width += 4) {
      const s = draw(piano(bar, bar, bar, last), width, { lineBreaks: [0] })[0];
      const [text] = s.texts;
      const [sign] = s.signs;
      const under = s.heads.filter((h) => h.staff === 1).pop();
      if (sign.x0 < under.x0 - 2) {
        moved += 1;
        expect(under.x0 - sign.x0).toBeLessThanOrEqual(1.6 * SP);
        expect(text.y).toBeCloseTo(sign.y, 1);
        expect(text.x).toBeGreaterThan(sign.x1);
      }
    }
    expect(moved).toBeGreaterThan(0);
  });

  test('leaves words about the pedal between the staves where they are written', () => {
    const [s] = draw(score([`${words('hold pedal', 1)}${right}<backup><duration>256</duration></backup>${ped('start')}${note('C3').repeat(4)}`], 2), 1000);
    expect(s.texts.filter((t) => t.text === 'hold pedal').map((t) => t.staff)).toEqual([0]);
  });

  test.each(WIDTHS)('but takes them in where a dynamic or hairpin stands there, at %i px', (width) => {
    const upper = (el) => el.replace('<staff>2', '<staff>1');
    for (const [mark, end] of [[dyn('mp', 1), ''], [upper(wedge('crescendo')), upper(wedge('stop'))]]) {
      const [s] = draw(score([`${mark}${words('hold pedal', 1)}${right}${end}<backup><duration>256</duration></backup>${note('C3').repeat(4)}`], 2), width);
      expect(s.texts.filter((t) => t.text === 'hold pedal').map((t) => t.staff)).toEqual([1]);
    }
  });
});

describe('a bracket for the pedal of one staff', () => {
  const bar = (...pitches) => `${bracket('start')}${pitches.map((p) => note(p)).join('')}${bracket('stop')}`.replace(/<staff>2/g, '<staff>1');

  test.each(WIDTHS)('stands as far below it as under a piano, level with the next one, at %i px', (width) => {
    for (const s of draw(score([bar('A4', 'A4', 'A4', 'A4'), bar('C4', 'A4', 'A4', 'C4')], 1), width)) {
      expect(s.rules.length).toBeGreaterThan(0);
      s.rules.forEach((r) => expect(r.y0).toBeGreaterThan(80 + 2.4 * SP));
      same(s.rules.map((r) => r.y0));
    }
  });
});
