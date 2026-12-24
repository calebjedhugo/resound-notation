/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const WIDTHS = [375, 1000];
const SP = 20;
const DASH = 0.75 * SP;
const RISE = 9; // a rule stands at the middle of the small letters

const note = (p = 'A4') => `<note><pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch><duration>64</duration><voice>1</voice><type>quarter</type></note>`;
const direction = (inner, { place = 'above', at = 0, attrs = '' } = {}) => `<direction placement="${place}"${attrs}><direction-type>${inner}</direction-type>${at ? `<offset>${at * 64}</offset>` : ''}</direction>`;
const words = (text, options) => direction(`<words>${text}</words>`, options);
const dashed = (type, { n = 1, end = 'none', ...options } = {}) => direction(`<bracket type="${type}" number="${n}" line-end="${end}" line-type="dashed" dash-length="7.5" space-length="7.5"/>`, options);
const song = (...bars) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>64</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${b}</measure>`).join('')}</part></score-partwise>`).song;
const bar = (...marks) => [0, 1, 2, 3].map((i) => (marks[i] || '') + note()).join('');

const num = (el, a) => Number(el.getAttribute(a));
/** The texts and the level lines of the first system, by position. */
const draw = (music, width = 1000, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(music, width);
  const sys = div.querySelector('.system');
  const texts = [...sys.querySelectorAll('.text, .system-text')].map((el) => { const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number); return { text: el.textContent, x, y }; });
  const lines = [...sys.querySelectorAll('.staff > line')].map((el) => ({ x0: num(el, 'x1'), x1: num(el, 'x2'), y0: num(el, 'y1'), y1: num(el, 'y2'), dash: num(el, 'stroke-dasharray'), stroke: num(el, 'stroke-width') }));
  return { y: (t) => texts.find((q) => q.text.includes(t)).y, x: (t) => texts.find((q) => q.text.includes(t)).x, rules: lines.filter((l) => l.y0 === l.y1).sort((a, b) => a.x0 - b.x0) };
};

describe('which word the dashes continue', () => {
  test.each([['sul G', 'fast and light bow'], ['ricochet', 'ad lib number of notes'], ['con sord.', 'dolce']])('"%s", not "%s" on the same beat', (playing, other) => {
    const { y, rules } = draw(song(bar(words(playing) + words(other), dashed('start')), bar('', '', dashed('stop'))));
    expect(rules).toHaveLength(1);
    expect(rules[0].y0).toBeCloseTo(y(playing) - RISE, 1);
    expect(y(other)).not.toBeCloseTo(y(playing), 0);
  });

  test('any text, if none there is about playing', () => {
    const { y, rules } = draw(song(bar(words('stretch slightly'), '', dashed('start')), bar('', '', dashed('stop'))));
    expect(rules[0].y0).toBeCloseTo(y('stretch') - RISE, 1);
  });

  test('not a mark of the whole system that asks for no change', () => {
    const { y, rules } = draw(song(bar('', '', '', words('sul A')), bar(words('Warmly', { attrs: ' system="only-top"' }), dashed('start')), bar('', '', dashed('stop'))));
    expect(rules[0].y0).toBeCloseTo(y('sul A') - RISE, 1);
    expect(y('Warmly')).toBeLessThan(y('sul A') - SP);
  });

  test('a line about playing does not lead to a new tempo', () => {
    const { y, rules } = draw(song(`${words('sul A')}${note()}${dashed('start')}${note('E6')}${note()}${note()}`, bar('', '', dashed('stop', { end: 'down' }), words('a tempo'))));
    expect(rules[0].y0).toBeCloseTo(y('sul A') - RISE, 1);
    expect(y('a tempo')).toBeGreaterThan(y('sul A') + SP);
  });
});

describe('two lines at the same time', () => {
  const music = song(
    bar(words('sul G'), dashed('start', { at: 0.95 }), words('rit.') + dashed('start', { n: 2, at: 0.9 })),
    bar('', '', dashed('stop', { at: 0.7, end: 'down' }) + dashed('stop', { n: 2, at: 0.8 }), words('a tempo') + words('with vib.')),
  );

  test.each([...WIDTHS, 330, 500, 700])('have a row each, tempo above playing, at %i px', (width) => {
    const { y, rules } = draw(music, width, { lineBreaks: [0] });
    expect(rules).toHaveLength(2);
    expect(rules.map((r) => r.y0).sort((a, b) => a - b)).toEqual([expect.closeTo(y('rit.') - RISE, 1), expect.closeTo(y('sul G') - RISE, 1)]);
    expect(y('rit.')).toBeLessThan(y('sul G') - SP);
    expect(y('a tempo')).toBeCloseTo(y('rit.'), 1);
    expect(y('with vib.')).toBeCloseTo(y('sul G'), 1);
  });

  test('also where the line about playing starts later', () => {
    const { y, rules } = draw(song(bar(words('rit.') + dashed('start', { at: 0.9 }), '', words('sul G') + dashed('start', { n: 2, at: 0.9 })), bar('', '', dashed('stop') + dashed('stop', { n: 2 }))));
    expect(rules).toHaveLength(2);
    expect(y('rit.')).toBeLessThan(y('sul G') - SP);
  });
});

describe('a line in pieces', () => {
  // High notes under the second piece only.
  const pieces = (gap, mark = '') => song(
    `${words('rit.')}${note()}${dashed('start')}${note()}${note()}${note()}`,
    `${dashed('stop')}${note()}${dashed('start', { at: gap - 1 })}${mark}${note()}${note()}${note('E6')}`,
    `${note('E6')}${note()}${note()}${dashed('stop')}${note()}`,
  );

  test.each(WIDTHS)('stays on one height at %i px', (width) => {
    const { y, rules } = draw(pieces(1.5), width, { lineBreaks: [0] });
    expect(rules).toHaveLength(2);
    expect(rules[0].x1).toBeLessThan(rules[1].x0 - SP);
    rules.forEach((r) => expect(r.y0).toBeCloseTo(y('rit.') - RISE, 1));
  });

  test('a piece much later stands by itself', () => {
    const { rules } = draw(pieces(2.5));
    expect(rules[1].y0).toBeLessThan(rules[0].y0 - SP);
  });

  test('a piece with a word of its own belongs to that word', () => {
    const { y, rules } = draw(pieces(1.5, words('sul D')));
    expect(rules[1].y0).toBeCloseTo(y('sul D') - RISE, 1);
    expect(rules[0].y0).toBeCloseTo(y('rit.') - RISE, 1);
  });
});

describe('the dashes', () => {
  test.each([330, 375, 600, 1000, 1400])('are 0.75 on and off, and begin and end with a dash, at %i px', (width) => {
    const { rules: [r] } = draw(song(bar(words('rit.'), dashed('start')), bar('', '', dashed('stop'))), width, { lineBreaks: [0] });
    const parts = (r.x1 - r.x0) / r.dash;
    expect(Math.abs(parts - Math.round(parts))).toBeLessThan(0.05);
    expect(Math.round(parts) % 2).toBe(1);
    expect(Math.abs(r.dash - DASH)).toBeLessThan(0.15 * DASH);
    expect(r.stroke / SP).toBeCloseTo(0.146, 3);
  });
});
