/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const WIDTHS = [375, 1000];
const SP = 20;
const num = (el, a) => Number(el.getAttribute(a));

const TYPES = { 1: 'eighth', 2: 'quarter', 4: 'half', 8: 'whole' };
const pitch = (p) => `<pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch>`;
const note = (p, eighths = 2, staff = 1, voice = staff) => `<note>${pitch(p)}<duration>${eighths}</duration><voice>${voice}</voice><type>${TYPES[eighths]}</type><staff>${staff}</staff></note>`;
const direction = (inner, placement = 'above', staff = 1) => `<direction placement="${placement}"><direction-type>${inner}</direction-type><staff>${staff}</staff></direction>`;
const shift = (type, size = 8) => direction(`<octave-shift type="${type}" size="${size}" number="1"/>`);
const back = '<backup><duration>8</duration></backup>';
const attributes = (staves) => `<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>${staves}</staves><clef number="1"><sign>G</sign><line>2</line></clef>${staves > 1 ? '<clef number="2"><sign>F</sign><line>4</line></clef>' : ''}</attributes>`;
const score = (bars, staves = 1) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : attributes(staves)}${b}</measure>`).join('')}</part></score-partwise>`).song;
const four = (p = 'B4') => [p, p, p, p].map((q) => note(q)).join('');

/** The heads, barlines and octave lines of each system, in the coordinates of the first staff. */
const draw = (music, width, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(music, width);
  return [...div.querySelectorAll('.system')].map((sys) => ({
    heads: [...sys.querySelector('.staff').querySelectorAll('.note-head')].map((el) => { const b = box(el.getAttribute('href').slice(4)); return { x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y: num(el, 'y') }; }),
    octaves: [...sys.querySelectorAll('.ottava')].map((el) => {
      const path = el.querySelector('path');
      const [, x0, y, x1] = path.getAttribute('d').match(/M(-?[\d.]+) (-?[\d.]+)H(-?[\d.]+)/).map(Number);
      const hook = el.querySelector('line');
      return {
        x0, x1, y, dash: Number(path.getAttribute('stroke-dasharray')), weight: num(path, 'stroke-width'), hook: hook && num(hook, 'x1'),
        signs: [...el.querySelectorAll('use')].map((u) => {
          const name = u.getAttribute('href').slice(4);
          const [x, at, k] = u.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
          return { name, x0: x + box(name).x0 * k, x1: x + box(name).x1 * k, y0: at + box(name).y0 * k, y1: at + box(name).y1 * k, k };
        }),
        text: el.textContent,
      };
    }),
  }));
};
const only = (systems) => { const all = systems.flatMap((s) => s.octaves.map((o) => ({ ...o, heads: s.heads }))); expect(all).toHaveLength(1); return all[0]; };

describe('an octave line runs', () => {
  test.each(WIDTHS)('from the head of its first note, to the barline under a long note, at %i px', (width) => {
    const o = only(draw(score([`${note('B4', 4)}${shift('down')}${note('C6', 4)}${shift('stop')}`, four()]), width));
    const next = o.heads[2];
    expect(Math.abs(o.signs[0].x0 - o.heads[1].x0)).toBeLessThan(0.3 * SP);
    expect(o.x1).toBeGreaterThan(o.heads[1].x1 + SP);
    expect(o.x1).toBeLessThan(next.x0 - SP / 2);
    expect(o.hook).toBeCloseTo(o.x1, 1);
    // The barline is halfway or later between the two notes; the hook stands just before it.
    expect(next.x0 - o.x1).toBeLessThan(3 * SP);
  });

  test.each(WIDTHS)('past its last note and short of the next one at %i px', (width) => {
    const o = only(draw(score([`${shift('down')}${note('C6')}${note('C6')}${shift('stop')}${note('C5')}${note('C5')}`]), width));
    expect(o.x1).toBeGreaterThan(o.heads[1].x1);
    expect(o.x1).toBeLessThan(o.heads[2].x0);
  });

  test.each(WIDTHS)('higher than a note right after it that it does not cover, at %i px', (width) => {
    const o = only(draw(score([`${shift('down')}${note('A6', 1)}${note('A6', 1)}${shift('stop')}${note('G6', 1)}${note('G6', 1)}${note('C5')}${note('C5')}`]), width));
    const [, last, next] = o.heads;
    expect(last.y).toBeGreaterThan(next.y); // printed an octave lower
    expect(next.x0 - o.x1).toBeLessThan(2 * SP);
    expect(o.y).toBeLessThan(next.y - 0.9 * SP);
  });

  test.each(WIDTHS)('0.8 of a space clear of its notes, figure and all, at %i px', (width) => {
    const o = only(draw(score([`${shift('down')}${four('C7')}${shift('stop')}`]), width));
    const foot = o.y + 24; // of the figure
    expect(Math.min(...o.heads.map((h) => h.y)) + box('noteheadBlack').y0 - foot).toBeGreaterThan(0.79 * SP);
  });

  test.each(WIDTHS)('for a dash and a hook at least, over one short note, at %i px', (width) => {
    const eighths = ['C5', 'C5', 'C5', 'C5', 'C5', 'C5'].map((p) => note(p, 1)).join('');
    const o = only(draw(score([`${note('C5', 1)}${shift('down')}${note('C6', 1)}${shift('stop')}${eighths}`]), width));
    expect(o.x1 - o.x0).toBeGreaterThan(0.75 * SP);
    expect(o.x1 - o.x0).toBeGreaterThanOrEqual(2 * o.dash - 0.2);
    expect(o.x0).toBeGreaterThan(o.signs[0].x1);
    expect(o.x1).toBeLessThanOrEqual(o.heads[2].x0 + 0.1);
  });

  test.each(WIDTHS)('no further than the barline after a short last note at %i px', (width) => {
    const run = Array(7).fill(note('C5', 1)).join('');
    const div = document.createElement('div');
    const music = score([`${run}${shift('down')}${note('C6', 1)}${shift('stop')}`, four(), four()]);
    div.innerHTML = new ScoreRenderer().toSvg(music, width);
    const o = draw(music, width)[0].octaves[0];
    const bar = Math.min(...[...div.querySelector('.system').querySelectorAll('.barlines line')].map((el) => num(el, 'x1')).filter((x) => x > o.signs[0].x0));
    expect(bar).toBeLessThan(width * 3);
    expect(o.x1).toBeLessThan(bar);
    expect(o.x1 - o.x0).toBeGreaterThan(0.75 * SP);
  });
});

test('its dashes are as long as the gaps, and end on a gap before the hook', () => {
  const o = only(draw(score([`${shift('down')}${four('C6')}`, `${four('C6')}${shift('stop')}`]), 1000));
  expect(o.dash / SP).toBeGreaterThan(0.65);
  expect(o.dash / SP).toBeLessThan(0.85);
  const parts = (o.x1 - o.x0) / o.dash;
  expect(Math.abs(parts - Math.round(parts))).toBeLessThan(0.2);
  expect(Math.round(parts) % 2).toBe(0);
  expect(o.weight / SP).toBeCloseTo(0.146, 3);
});

test('after a line break it says so in brackets', () => {
  const systems = draw(score([`${shift('down')}${four('C6')}`, `${four('C6')}${shift('stop')}`]), 1000, { lineBreaks: [0, 1] });
  const [first, again] = systems.map((s) => s.octaves[0]);
  expect(first.signs.map((g) => g.name)).toEqual(['ottavaAlta']);
  expect(first.hook).toBeNull();
  expect(again.signs.map((g) => g.name)).toEqual(['accidentalParensLeft', 'ottavaAlta', 'accidentalParensRight']);
  const [left, figure, right] = again.signs;
  expect(left.x1).toBeLessThan(figure.x0 + 2);
  expect(figure.x1).toBeLessThan(right.x0 + 2);
  expect(again.x0).toBeGreaterThan(right.x1);
  expect(again.hook).toBeCloseTo(again.x1, 1);
});

test.each(WIDTHS)('its brackets are as tall as the figure, stand clear of it and reach below it, at %i px', (width) => {
  const systems = draw(score([`${shift('down')}${four('C6')}`, `${four('C6')}${shift('stop')}`]), width, { lineBreaks: [0, 1] });
  const [left, figure, right] = systems[1].octaves[0].signs;
  for (const bracket of [left, right]) {
    expect((bracket.y1 - bracket.y0) / (figure.y1 - figure.y0)).toBeCloseTo(1, 1);
    expect(bracket.y1).toBeGreaterThan(figure.y1 + 0.05 * SP);
  }
  expect(figure.x0 - left.x1).toBeGreaterThan(0.1 * SP);
  expect(right.x0 - figure.x1).toBeGreaterThan(0.1 * SP);
});

describe('a note that crosses over from the other staff', () => {
  // The left hand plays C6 on the upper staff, under the octave line of the right hand.
  const left = `${note('C3', 2, 2, 2)}${note('C6', 2, 1, 2)}${note('C3', 2, 2, 2)}${note('C3', 2, 2, 2)}`;
  const [system] = draw(score([`${shift('down')}${note('C6', 8)}${shift('stop')}${back}${left}`], 2), 1000);

  test('keeps its pitch, an octave above that of the line', () => {
    const [mine, crossed] = system.heads;
    expect(mine.y - crossed.y).toBe(70);
  });

  test('does not count for the length of the line', () => {
    const rest = '<note><rest/><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>';
    const o = only(draw(score([`${shift('down')}${rest}${note('C6', 4)}${shift('stop')}${back}${note('C6', 2, 1, 2)}${note('C3', 2, 2, 2)}${note('C3', 4, 2, 2)}`], 2), 1000));
    const [crossed, mine] = [...o.heads].sort((a, b) => a.x0 - b.x0);
    expect(o.signs[0].x0).toBeGreaterThan(crossed.x1);
    expect(Math.abs(o.signs[0].x0 - mine.x0)).toBeLessThan(0.3 * SP);
  });
});

test('two octaves are 15ma above and 15mb below', () => {
  const o = only(draw(score([`${shift('down', 15)}${four('C7')}${shift('stop')}`]), 1000));
  expect(o.text).toBe('15ma');
  expect(only(draw(score([`${shift('up', 15)}${four('C3')}${shift('stop')}`]), 1000)).text).toBe('15mb');
});

describe('an octave sign written as text', () => {
  const sign = direction('<symbol>ottavaAlta</symbol>');
  const baseline = (el) => Number(el.getAttribute('transform').match(/-?[\d.]+/g)[1]);
  const show = (bar) => { const div = document.createElement('div'); div.innerHTML = new ScoreRenderer().toSvg(score([bar]), 1000); return div; };

  test('is as large as that of a line', () => {
    const line = only(draw(score([`${shift('down')}${four('C6')}${shift('stop')}`]), 1000)).signs[0];
    const use = show(`${sign}${four('C6')}`).querySelector('.text use');
    expect(Number(use.getAttribute('transform').match(/scale\((-?[\d.]+)/)[1])).toBeCloseTo(line.k, 3);
  });

  test.each([['over its staff', 'above', 2], ['under the staff over it', 'below', 1]])('has loose dashes after it at the height of a line, also those stored %s', (where, place, on) => {
    const dashes = (type) => direction(`<dashes type="${type}" number="1"/>`, place, on);
    const run = (between) => `${note('B4')}${between('start')}${note('B4')}${note('B4')}${between('stop')}${note('B4')}`;
    const bar = `${run(dashes)}${back}${direction('<symbol>ottavaAlta</symbol>', 'above', 2)}${note('C4', 8, 2)}`;
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer().toSvg(score([bar], 2), 1000);
    const lower = div.querySelectorAll('.staff')[1];
    const line = lower.querySelector(':scope > line[stroke-dasharray]');
    const b = box('ottavaAlta');
    const figure = baseline([...lower.querySelectorAll('.text')].find((t) => t.querySelector('use')));
    expect(num(line, 'y1')).toBeLessThan(figure + (b.y0 + b.y1) * 0.4);
    expect(num(line, 'y1')).toBeGreaterThan(figure + b.y0 * 0.8);
  });

  test('stands nearer its note than other words there', () => {
    const div = show(`${direction('<words>dolce</words>')}${sign}${four('C6')}`);
    const texts = [...div.querySelectorAll('.text')];
    const octave = texts.find((t) => t.querySelector('use'));
    const word = texts.find((t) => t.textContent === 'dolce');
    expect(baseline(octave)).toBeGreaterThan(baseline(word));
  });
});
