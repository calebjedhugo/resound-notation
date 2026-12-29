/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const WIDTHS = [375, 1000];
const num = (el, a) => Number(el.getAttribute(a));

const pitch = (p) => `<pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch>`;
const note = (p, staff, { beam, voice = staff, type = 'eighth', duration = 2 } = {}) => `<note>${pitch(p)}<duration>${duration}</duration><voice>${voice}</voice><type>${type}</type><staff>${staff}</staff>${beam ? `<beam number="1">${beam}</beam>` : ''}</note>`;
const quarter = (p, staff) => note(p, staff, { type: 'quarter', duration: 4 });
const direction = (inner, staff, placement) => `<direction${placement ? ` placement="${placement}"` : ''}><direction-type>${inner}</direction-type><staff>${staff}</staff></direction>`;
const dyn = (name, staff, placement) => direction(`<dynamics><${name}/></dynamics>`, staff, placement);
const wedge = (type, staff, placement, id = staff) => direction(`<wedge type="${type}" number="${id}"/>`, staff, placement);
const shift = (type) => direction(`<octave-shift type="${type}" size="8"/>`, 2);
const back = '<backup><duration>16</duration></backup>';
/** Bars of 4/4 for piano, each a list of what the file holds in turn. */
const piano = (...bars) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">${bars.map((events, i) => `<measure number="${i + 1}">
  ${i ? '' : '<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>'}
  ${events.join('')}</measure>`).join('')}</part></score-partwise>`).song;

/** What is drawn, in the system's coordinates; with `line` only that line of music, one bar to a line. */
const draw = (song, width, line) => {
  const page = document.createElement('div');
  page.innerHTML = new ScoreRenderer(line === undefined ? {} : { lineBreaks: song.measures.map((_, i) => i) }).toSvg(song, width);
  const systems = page.querySelectorAll('.system');
  const div = line === undefined ? page : systems[line];
  const staves = [...systems[line || 0].querySelectorAll('.staff')];
  const tops = staves.map((el) => Number(el.getAttribute('transform').match(/translate\(\S+ (-?[\d.]+)\)/)[1]));
  const down = (el) => tops[staves.indexOf(el.closest('.staff'))] || 0;
  const glyph = (el) => {
    const b = box(el.getAttribute('href').replace('#rs-', '')); const y = num(el, 'y') + down(el);
    return { x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: y + b.y0, y1: y + b.y1 };
  };
  const numbers = (el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
  const beams = [...div.querySelectorAll('.beam')].map((el) => { const v = numbers(el); const ys = [v[1], v[3], v[1] + v[4], v[3] + v[4]].map((y) => y + down(el)); return { x0: v[0], x1: v[2], y0: Math.min(...ys), y1: Math.max(...ys) }; });
  const upright = [...div.querySelectorAll('line')].filter((el) => num(el, 'x1') === num(el, 'x2')).map((el) => ({ x0: num(el, 'x1') - 1, x1: num(el, 'x1') + 1, y0: Math.min(num(el, 'y1'), num(el, 'y2')) + down(el), y1: Math.max(num(el, 'y1'), num(el, 'y2')) + down(el) }));
  // Stems of a beam between staves are bare lines; barlines reach from staff to staff.
  const stems = upright.filter((q) => beams.some((b) => q.x0 > b.x0 - 4 && q.x1 < b.x1 + 4));
  const dynamics = [...div.querySelectorAll('.dynamic')].map((el) => {
    const parts = [...el.querySelectorAll('use')].map(glyph);
    return { text: el.dataset.dynamic, middle: num(el.querySelector('use'), 'y') + down(el) - 8, x0: Math.min(...parts.map((p) => p.x0)), x1: Math.max(...parts.map((p) => p.x1)), y0: Math.min(...parts.map((p) => p.y0)), y1: Math.max(...parts.map((p) => p.y1)) };
  });
  const hairpins = [...div.querySelectorAll('.hairpin')].map((el) => {
    const v = numbers(el); const ys = [1, 3, 5, 7].map((i) => v[i] + down(el));
    return { middle: (Math.min(...ys) + Math.max(...ys)) / 2, x0: v[0], x1: v[2], y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  const ottava = div.querySelector('.ottava path');
  const words = [...div.querySelectorAll('.staff .text')].map((el) => { const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number); return { x, y: y + down(el) }; });
  return {
    tops, beams, stems, dynamics, hairpins, words, heads: [...div.querySelectorAll('.note-head')].map(glyph), barlines: upright.filter((q) => q.y0 <= tops[0] + 1 && q.y1 >= tops[1] + 79), octaveLine: ottava && numbers(ottava)[1] + down(ottava),
  };
};
const touch = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const expectClear = (d) => {
  [...d.dynamics, ...d.hairpins].forEach((m) => [...d.beams, ...d.stems].forEach((ink) => expect(touch(m, ink)).toBe(false)));
  d.dynamics.forEach((m) => d.barlines.forEach((ink) => expect(touch(m, ink)).toBe(false)));
};
const expectBetween = (d, m) => {
  expect(m.y0).toBeGreaterThan(d.tops[0] + 80);
  expect(m.y1).toBeLessThan(d.tops[1]);
};
const expectLevel = (...marks) => marks.forEach((m) => expect(m.middle).toBeCloseTo(marks[0].middle, 1));

const right = ['C5', 'C5', 'C5', 'C5'].map((p) => quarter(p, 1));
const left = ['C3', 'C3', 'C3', 'C3'].map((p) => quarter(p, 2));
const plain = [...right, back, ...left];
/** Two eighths of the right hand joined to two of the left one. */
const falling = [note('E4', 1, { beam: 'begin' }), note('D4', 1, { beam: 'continue' }), note('E3', 2, { voice: 1, beam: 'continue' }), note('D3', 2, { voice: 1, beam: 'end' })];
const crossing = [note('C3', 2, { voice: 1, beam: 'begin' }), note('E4', 1, { beam: 'end' })];

describe('the space between two staves is one place', () => {
  test.each(WIDTHS)('marks of both hands stand on one line there at %i px', (width) => {
    const d = draw(piano([dyn('p', 1, 'below'), ...right, back, left[0], wedge('crescendo', 2, 'above'), left[1], left[2], wedge('stop', 2, 'above'), dyn('f', 2, 'above'), left[3]]), width);
    expect(d.dynamics.map((m) => m.text).sort()).toEqual(['f', 'p']);
    expectLevel(...d.dynamics, ...d.hairpins);
    expectBetween(d, d.hairpins[0]);
  });

  test.each(WIDTHS)('hands with hairpins of their own at one time keep them apart at %i px', (width) => {
    const d = draw(piano([wedge('crescendo', 1, 'below'), ...right, wedge('stop', 1, 'below'), back, wedge('diminuendo', 2, 'above'), ...left, wedge('stop', 2, 'above')]), width);
    expect(d.hairpins).toHaveLength(2);
    d.hairpins.forEach((h) => expectBetween(d, h));
    expect(touch(...d.hairpins)).toBe(false);
  });

  test.each(WIDTHS)('the same hairpin for both hands is printed once there at %i px', (width) => {
    const d = draw(piano([wedge('crescendo', 1, 'below'), ...right, wedge('stop', 1, 'below'), back, wedge('crescendo', 2, 'above'), ...left, wedge('stop', 2, 'above')]), width);
    expect(d.hairpins).toHaveLength(1);
  });

  test.each(WIDTHS)('a dynamic of the lower staff without a side belongs there at %i px', (width) => {
    const d = draw(piano([...right, back, dyn('p', 2), ...left]), width);
    expectBetween(d, d.dynamics[0]);
  });

  test.each(WIDTHS)('it goes below where the upper staff has another one at %i px', (width) => {
    const d = draw(piano([dyn('f', 1, 'below'), ...right, back, dyn('p', 2), ...left]), width);
    expectBetween(d, d.dynamics.find((m) => m.text === 'f'));
    expect(d.dynamics.find((m) => m.text === 'p').y0).toBeGreaterThan(d.tops[1] + 80);
  });

  test.each(WIDTHS)('the octave line of the lower staff lies outside its dynamic at %i px', (width) => {
    const d = draw(piano([...right, back, shift('down'), dyn('p', 2, 'above'), ...left, shift('stop')]), width);
    expectBetween(d, d.dynamics[0]);
    expect(d.octaveLine).toBeLessThan(d.dynamics[0].y0);
  });
});

describe('dynamics and hairpins at a beam between two staves', () => {
  test.each(WIDTHS)('a hairpin that ends at the first note of the lower staff stays under the beam at %i px', (width) => {
    const d = draw(piano([wedge('crescendo', 1, 'below'), quarter('E4', 1), quarter('E4', 1), falling[0], falling[1], wedge('stop', 1, 'below'), falling[2], falling[3]]), width);
    expectBetween(d, d.hairpins[0]);
    expectClear(d);
  });

  test.each(WIDTHS)('a hairpin and the dynamic it leads to stand on one line under it at %i px', (width) => {
    const d = draw(piano([quarter('E4', 1), wedge('crescendo', 1, 'below'), quarter('E4', 1), wedge('stop', 1, 'below'), dyn('f', 1, 'below'), ...falling]), width);
    expectBetween(d, d.dynamics[0]);
    expectLevel(d.dynamics[0], d.hairpins[0]);
    expectClear(d);
  });

  test.each(WIDTHS)('a hairpin across stems of the lower staff leaves with its dynamic at %i px', (width) => {
    const d = draw(piano([quarter('E4', 1), quarter('E4', 1), ...crossing, dyn('mf', 1, 'below'), wedge('crescendo', 1, 'below'), note('E4', 1, { beam: 'begin' }), note('C3', 2, { voice: 1, beam: 'end' })], [...crossing, ...crossing, wedge('stop', 1, 'below'), ...crossing, ...crossing]), width);
    [...d.dynamics, d.hairpins[0]].forEach((m) => expect(m.y0).toBeGreaterThan(d.tops[1] + 80));
    expectClear(d);
  });

  test.each(WIDTHS)('a dynamic on its first note stands before it, though a hairpin starts below the lower staff, at %i px', (width) => {
    const d = draw(piano([dyn('p', 1, 'below'), falling[0], wedge('diminuendo', 2, 'below'), ...falling.slice(1), wedge('stop', 2, 'below'), ...falling]), width);
    expectBetween(d, d.dynamics[0]);
    expect(d.dynamics[0].x1).toBeLessThan(Math.min(...d.beams.map((b) => b.x0)));
    expect(d.hairpins[0].y0).toBeGreaterThan(d.tops[1] + 80);
    expectClear(d);
  });

  test.each(WIDTHS)('so does one above the lower staff at %i px', (width) => {
    const d = draw(piano([dyn('p', 2, 'above'), ...falling, ...falling]), width);
    expectBetween(d, d.dynamics[0]);
    expect(d.dynamics[0].x1).toBeLessThan(Math.min(...d.beams.map((b) => b.x0)));
    expectClear(d);
  });

  test.each(WIDTHS)('which goes over the upper one if a barline is in its way at %i px', (width) => {
    const d = draw(piano(plain, [dyn('ff', 2, 'above'), ...falling, ...falling]), width);
    const mark = d.dynamics[0];
    expect(mark.y1).toBeLessThan(d.tops[0]);
    expectClear(d);
  });
});

describe('marks of both hands', () => {
  test.each(WIDTHS)('a dynamic of the left hand less than a beat after one of the right hand does not stand on its line at %i px', (width) => {
    const bar = (...between) => piano([dyn('fff', 1, 'below'), between[0], note('C5', 1), between[1], note('C5', 1), ...right.slice(1), back, note('C3', 2), dyn('mf', 2, 'above'), note('C3', 2), ...left.slice(1)]);
    const of = (d, name) => d.dynamics.find((m) => m.text === name);
    const apart = draw(bar(), width);
    expect(of(apart, 'mf').middle - of(apart, 'fff').middle).toBeGreaterThan(10);
    expectBetween(apart, of(apart, 'mf'));
    // A hairpin from one to the other makes them one gesture, and a beat later it is no next step.
    const one = draw(bar(wedge('diminuendo', 1, 'below'), wedge('stop', 1, 'below')), width);
    expectLevel(...one.dynamics);
    const later = draw(piano([dyn('fff', 1, 'below'), ...right, back, left[0], dyn('mf', 2, 'above'), ...left.slice(1)]), width);
    expectLevel(...later.dynamics);
  });

  test.each(WIDTHS)('dynamics of the two hands with a hairpin from one to the other are level at %i px', (width) => {
    const d = draw(piano([dyn('f', 1, 'below'), wedge('diminuendo', 1, 'below'), note('G4', 1), wedge('stop', 1, 'below'), note('G4', 1), quarter('G4', 1), quarter('G4', 1), quarter('G4', 1), back, note('G3', 2), dyn('p', 2, 'above'), note('G3', 2), quarter('G3', 2), quarter('G3', 2), quarter('G3', 2)]), width);
    expectLevel(...d.dynamics, ...d.hairpins);
  });

  test.each(WIDTHS)('"sub." below the staff and its f above it are one mark, before the stem of a beam between the staves, at %i px', (width) => {
    const sub = direction('<words font-style="italic">sub.</words>', 2, 'below');
    const d = draw(piano(plain, [dyn('f', 2, 'above'), sub, ...falling, ...falling]), width);
    const f = d.dynamics[0];
    expectBetween(d, f);
    expect(d.words[0].y).toBeCloseTo(f.middle + 8, 0);
    expect(d.words[0].x).toBeLessThan(f.x0);
    expect(d.words[0].x).toBeGreaterThan(d.barlines[0].x1);
    expectClear(d);
  });

  test.each(WIDTHS)('marks over the upper staff just before keep a dynamic at such a beam with them at %i px', (width) => {
    const short = (p, staff, beam) => note(p, staff, { voice: 1, beam });
    const rising = [short('C3', 2, 'begin'), dyn('sfz', 2, 'above'), short('E4', 1, 'end')];
    const d = draw(piano([...rising, ...rising, ...rising, ...rising], ['<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>', dyn('ff', 2, 'above'), short('E4', 1, 'begin'), short('C3', 2, 'end'), ...falling]), width);
    d.dynamics.forEach((m) => expect(m.y1).toBeLessThan(d.tops[0]));
  });

  const s16 = (p, staff, beam) => note(p, staff, { voice: 1, beam, type: '16th', duration: 1 });

  test.each(WIDTHS)('a dynamic that finds no room at such a beam takes the hairpin it starts along at %i px', (width) => {
    const own = ['begin', 'continue', 'continue', 'end'].map((b) => s16('D4', 1, b));
    const d = draw(piano([dyn('ff', 2, 'below'), s16('A3', 2, 'begin'), dyn('ppp', 1, 'below'), s16('D4', 1, 'continue'), s16('D4', 1, 'continue'), s16('D4', 1, 'end'), wedge('crescendo', 1, 'below'), ...own, ...own, ...own, wedge('stop', 1, 'below')]), width);
    const ppp = d.dynamics.find((m) => m.text === 'ppp');
    expect(ppp.y0).toBeGreaterThan(d.tops[1] + 80);
    expect(d.hairpins[0].y0).toBeGreaterThan(d.tops[1] + 80);
    expectClear(d);
  });

  test.each(WIDTHS)('a hairpin from the lower staff belongs to the equal dynamic there, so that of the upper one stays at its own at %i px', (width) => {
    const d = draw(piano([dyn('f', 1, 'below'), s16('B4', 1, 'begin'), dyn('p', 2, 'below'), s16('G3', 2, 'continue'), dyn('p', 1, 'below'), s16('B4', 1, 'continue'), wedge('crescendo', 2, 'below'), s16('B4', 1, 'end'), quarter('B4', 1), ...falling, wedge('stop', 2, 'below')]), width);
    expect(d.dynamics.map((m) => m.text).sort()).toEqual(['f', 'p', 'p']);
    expect(d.dynamics.filter((m) => m.y0 > d.tops[1] + 80).map((m) => m.text)).toEqual(['p']);
    d.dynamics.filter((m) => m.y0 < d.tops[1] + 80).forEach((m) => expectBetween(d, m));
    expectClear(d);
  });

  test.each(WIDTHS)('each hand keeps its own f on the first beat of a bar: there is room for one before the stem at %i px', (width) => {
    const d = draw(piano(plain, [dyn('f', 1, 'below'), quarter('E4', 1), ...right.slice(1), back, dyn('f', 2, 'below'), note('D3', 2, { beam: 'begin' }), note('E4', 1, { voice: 2, beam: 'end' }), ...left.slice(1)]), width);
    expect(d.dynamics.map((m) => m.text)).toEqual(['f', 'f']);
    const [up, low] = [...d.dynamics].sort((a, b) => a.y0 - b.y0);
    expectBetween(d, up);
    expect(low.y0).toBeGreaterThan(d.tops[1] + 80);
    expectClear(d);
  });

  test.each(WIDTHS)('a hairpin to a dynamic between the staves runs over a beam whose stem from below would stop it at %i px', (width) => {
    const e = (p, staff, beam) => note(p, staff, { voice: 1, beam });
    const d = draw(piano([...right.slice(1), e('C5', 1, 'begin'), wedge('crescendo', 1, 'below'), e('G2', 2, 'end')], [wedge('stop', 1, 'below'), dyn('f', 1, 'below'), ...plain]), width);
    expect(d.hairpins).toHaveLength(1);
    expectBetween(d, d.hairpins[0]);
    expect(d.hairpins[0].y1).toBeLessThan(Math.min(...d.beams.map((b) => b.y0)) + 1);
    expectClear(d);
  });

  test.each(WIDTHS)('of two hairpins that meet, one that finds no room at a beam takes the other along at %i px', (width) => {
    const pair = (staff, beam) => note(staff === 1 ? 'E4' : 'G2', staff, { voice: 1, beam });
    const last = [note('A2', 2, { voice: 1, beam: 'begin' }), wedge('crescendo', 1, 'below'), note('E4', 1, { beam: 'continue' }), note('E4', 1, { beam: 'continue' }), note('E4', 1, { beam: 'end' }), wedge('stop', 1, 'below')];
    const alone = draw(piano([...right.slice(2), ...last], plain), width);
    expectBetween(alone, alone.hairpins[0]);
    const d = draw(piano([...right.slice(2), ...last], [wedge('diminuendo', 1, 'below'), ...[0, 1, 2, 3].flatMap(() => [pair(2, 'begin'), pair(1, 'end')]), wedge('stop', 1, 'below')]), width);
    expect(d.hairpins).toHaveLength(2);
    d.hairpins.forEach((h) => expect(h.y0).toBeGreaterThan(d.tops[1] + 80));
    expectLevel(...d.hairpins);
    expectClear(d);
  });
});

describe('at the start of a line marks at such a beam stand where they would without the line break', () => {
  const e = (p, staff, beam) => note(p, staff, { voice: 1, beam });
  const rising = [e('C3', 2, 'begin'), dyn('sfz', 2, 'above'), e('E4', 1, 'end')];
  const next = [dyn('ff', 2, 'above'), ...falling, ...falling];

  test.each(WIDTHS)('over the staff after marks over it at %i px', (width) => {
    const over = draw(piano([...rising, ...rising, ...rising, ...rising], next), width, 1);
    expect(over.dynamics[0].y1).toBeLessThan(over.tops[0]);
    const swell = draw(piano([wedge('crescendo', 1, 'above'), ...right, wedge('stop', 1, 'above'), back, ...left], next), width, 1);
    expect(swell.dynamics[0].y1).toBeLessThan(swell.tops[0]);
    const none = draw(piano(plain, next), width, 1);
    expectBetween(none, none.dynamics[0]);
  });

  test.each(WIDTHS)('below the lower staff after a hairpin there at %i px', (width) => {
    const bars = (staff) => piano([...right, back, wedge('crescendo', staff, 'below'), ...left, wedge('stop', staff, 'below')], [dyn('mf', 1, 'below'), ...falling, ...falling]);
    const under = draw(bars(2), width, 1);
    expect(under.dynamics[0].y0).toBeGreaterThan(under.tops[1] + 80);
    const between = draw(bars(1), width, 1);
    expectBetween(between, between.dynamics[0]);
  });
});
