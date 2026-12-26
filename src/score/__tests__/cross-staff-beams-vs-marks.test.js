/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const SP = 20;
const num = (el, a) => Number(el.getAttribute(a));

// A 2/4 bar for piano, the eighths beamed by twos between the staves.
const pitch = (p) => `<pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch>`;
const note = (p, staff, beam, { chord = '', marks = '', voice = 1, type = 'eighth', duration = 2 } = {}) => `<note>${chord && '<chord/>'}${pitch(p)}<duration>${duration}</duration><voice>${voice}</voice><type>${type}</type><staff>${staff}</staff>${beam ? `<beam number="1">${beam}</beam>` : ''}${marks ? `<notations><articulations>${marks}</articulations></notations>` : ''}</note>`;
const direction = (inner, staff, placement) => `<direction placement="${placement}"><direction-type>${inner}</direction-type><staff>${staff}</staff></direction>`;
const dyn = (name, staff, placement = 'below') => direction(`<dynamics><${name}/></dynamics>`, staff, placement);
const wedge = (type, staff, placement = 'below') => direction(`<wedge type="${type}"/>`, staff, placement);
const words = (text, staff, placement) => direction(`<words>${text}</words>`, staff, placement);
const piano = (...events) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1"><measure number="1">
  <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><staves>2</staves>
  <clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
  ${events.join('')}</measure></part></score-partwise>`).song;

/** Everything drawn, in the system's coordinates. */
const draw = (song, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const staves = [...div.querySelectorAll('.staff')].map((el) => Number(el.getAttribute('transform').match(/translate\(\S+ (-?[\d.]+)\)/)[1]));
  const down = (el) => { const s = el.closest('.staff'); return s ? staves[[...div.querySelectorAll('.staff')].indexOf(s)] : 0; };
  const glyph = (el) => {
    const name = el.getAttribute('href').replace('#rs-', '');
    const b = box(name); const y = num(el, 'y') + down(el);
    return { name, x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: y + b.y0, y1: y + b.y1 };
  };
  const around = (parts) => ({ x0: Math.min(...parts.map((p) => p.x0)), x1: Math.max(...parts.map((p) => p.x1)), y0: Math.min(...parts.map((p) => p.y0)), y1: Math.max(...parts.map((p) => p.y1)) });
  const corners = (el) => { const v = el.getAttribute('d').match(/-?[\d.]+/g).map(Number); return [v, down(el)]; };
  const beams = [...div.querySelectorAll('.beam')].map((el) => { const [v, dy] = corners(el); const ys = [v[1], v[3], v[1] + v[4], v[3] + v[4]].map((y) => y + dy); return { x0: v[0], x1: v[2], y0: Math.min(...ys), y1: Math.max(...ys) }; });
  // Stems of a beam between staves are bare lines; barlines stand outside the beams.
  const stems = [...div.querySelectorAll('line')].filter((el) => num(el, 'x1') === num(el, 'x2') && beams.some((b) => num(el, 'x1') > b.x0 - 3 && num(el, 'x1') < b.x1 + 3))
    .map((el) => ({ x0: num(el, 'x1') - 1, x1: num(el, 'x1') + 1, y0: Math.min(num(el, 'y1'), num(el, 'y2')) + down(el), y1: Math.max(num(el, 'y1'), num(el, 'y2')) + down(el) }));
  return {
    staves,
    beams,
    stems,
    heads: [...div.querySelectorAll('.note-head')].map(glyph),
    articulations: [...div.querySelectorAll('.articulation')].map(glyph),
    dynamics: [...div.querySelectorAll('.dynamic')].map((el) => ({ text: el.dataset.dynamic, ...around([...el.querySelectorAll('use')].map(glyph)) })),
    hairpins: [...div.querySelectorAll('.hairpin')].map((el) => { const [v, dy] = corners(el); const ys = [1, 3, 5, 7].map((i) => v[i] + dy); return { x0: v[0], x1: v[2], y0: Math.min(...ys), y1: Math.max(...ys) }; }),
    texts: [...div.querySelectorAll('.text')].map((el) => Number(el.getAttribute('transform').match(/ (-?[\d.]+)\)/)[1]) + down(el)),
  };
};
const touch = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
/** No mark may touch a beam or a stem. */
const expectClear = (d) => [...d.dynamics, ...d.hairpins].forEach((m) => [...d.beams, ...d.stems].forEach((ink) => expect(touch(m, ink)).toBe(false)));
const floor = (d) => d.staves[1] + 80;
const rest = [note('E4', 1, 'begin'), note('E4', 1, 'end')];
const cross = [note('E4', 1, 'begin'), note('C3', 2, 'end')];

describe('marks at a beam between two staves', () => {
  test.each(WIDTHS)('a mark placed above the lower staff goes above the upper one at %i px', (width) => {
    const d = draw(piano(dyn('ff', 2, 'above'), wedge('crescendo', 2, 'above'), ...cross, wedge('stop', 2, 'above'), ...rest), width);
    expect(d.dynamics).toHaveLength(1);
    expect(d.dynamics[0].y1).toBeLessThan(d.staves[0]);
    expect(d.hairpins[0].y1).toBeLessThan(d.staves[0]);
    expectClear(d);
  });

  test.each(WIDTHS)('a hairpin and a text below the upper staff go below the lower one at %i px', (width) => {
    const d = draw(piano(wedge('crescendo', 1), words('sub', 1, 'below'), ...cross, ...cross, wedge('stop', 1)), width);
    expect(d.hairpins[0].y0).toBeGreaterThan(floor(d));
    expect(d.texts[0]).toBeGreaterThan(floor(d));
    expectClear(d);
  });

  test.each(WIDTHS)('a dynamic of the upper hand stays between the staves, close under the beam, at %i px', (width) => {
    const d = draw(piano(dyn('f', 1), ...cross, ...rest), width);
    const [f] = d.dynamics;
    const beam = d.beams.find((b) => b.x1 < d.heads[2].x0);
    expect(f.y1).toBeLessThan(d.staves[1]);
    expect(f.y0).toBeGreaterThan(d.staves[0] + 80);
    expect(f.y0 - beam.y1).toBeGreaterThan(0);
    expect(f.y0 - beam.y1).toBeLessThan(1.5 * SP);
    expectClear(d);
  });

  test.each(WIDTHS)('it moves left of a stem that stands in its way at %i px', (width) => {
    // The lower hand reaches up to a beam between the staves: its stem stands where the mark would be.
    const low = [note('C3', 2, 'begin', { voice: 2 }), note('E4', 1, 'end', { voice: 2 }), note('C3', 2, 'begin', { voice: 2 }), note('C3', 2, 'end', { voice: 2 })];
    const d = draw(piano(dyn('mf', 1), note('C5', 1, '', { type: 'half', duration: 8 }), '<backup><duration>8</duration></backup>', ...low), width);
    const [mf] = d.dynamics;
    expect(mf.y0).toBeGreaterThan(d.staves[0] + 80);
    expect(mf.y1).toBeLessThan(d.staves[1]);
    expect(mf.x1).toBeLessThan(Math.min(...d.beams.map((b) => b.x0)));
    expectClear(d);
  });

  // With room before the first stem it stays between the staves: keyboard-gap-marks.test.js.
  test.each(WIDTHS)('a dynamic that starts the line below the lower staff joins it where the beam before leaves no room at %i px', (width) => {
    const d = draw(piano(...cross, dyn('p', 1), note('E4', 1, 'begin'), wedge('crescendo', 2), note('C3', 2, 'end'), wedge('stop', 2)), width);
    expect(d.dynamics[0].y0).toBeGreaterThan(floor(d));
    expect(d.hairpins[0].y0).toBeGreaterThan(floor(d));
    expectClear(d);
  });
});

describe('a beam with a chord on both staves', () => {
  test.each(WIDTHS)('lies outside the chord, its marks at both ends, at %i px', (width) => {
    const marks = '<strong-accent/>';
    const d = draw(piano(note('D3', 2, 'begin', { marks }), note('F5', 1, '', { chord: true }), note('D3', 2, 'end', { marks }), ...rest), width);
    const beam = d.beams.find((b) => b.x1 < Math.max(...d.heads.map((h) => h.x0)) - 40);
    const chord = d.heads.filter((h) => h.x0 < beam.x1 + 5);
    expect(chord).toHaveLength(3);
    expect(beam.y0).toBeGreaterThan(Math.max(...chord.map((h) => h.y1)));
    // The first chord spans both staves, so its marcato stands over its top head.
    const top = chord.reduce((a, b) => (a.y0 < b.y0 ? a : b));
    const over = d.articulations.reduce((a, b) => (a.y0 < b.y0 ? a : b));
    expect(over.y1).toBeLessThan(top.y0);
    expect(top.y0 - over.y1).toBeLessThan(SP);
    d.articulations.forEach((m) => d.beams.forEach((b) => expect(touch(m, b)).toBe(false)));
  });
});
