/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const WIDTHS = [375, 1000];
const DIAMOND = { text: [{ glyph: 'noteheadDiamondHalfWide', size: 3.5 }] };
const text = (words, placement = 'below') => ({ text: [{ text: words, size: 1.75 }], placement });
const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const song = (...lists) => ({
  timeSignature: [4, 4],
  voices: lists.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })),
});
const middle = (m) => (m.x0 + m.x1) / 2;

/** The ink of what matters here, in the staff's own coordinates (lines at 0 to 80). */
const draw = (music, width = 1000) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(music, width);
  const num = (el, a) => Number(el.getAttribute(a));
  const glyphs = (css) => [...div.querySelectorAll(css)].map((el) => {
    const b = box(el.getAttribute('href').replace('#rs-', ''));
    return { x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: num(el, 'y') + b.y0, y1: num(el, 'y') + b.y1 };
  });
  const texts = [...div.querySelectorAll('g[transform]')].filter((el) => el.querySelector(':scope > text')).map((el) => {
    const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
    return { name: el.textContent, x, y0: y - 23.5, y1: y };
  });
  return { diamonds: glyphs('.harmonic'), heads: glyphs('.note-head'), dynamics: glyphs('.dynamic use'), named: (name) => texts.filter((t) => t.name === name) };
};

describe('the number of a finger', () => {
  test.each(WIDTHS)('stands under its note, inside the dynamics, at %i px', (width) => {
    const { heads, dynamics, named } = draw(song([text('4'), text('0'), { dynamic: 'mp', placement: 'below' }, q('G4', { stem: 'up' }), q('B4'), q('B4'), q('B4')]), width);
    const [four] = named('4');
    const [zero] = named('0');
    expect(four.y0).toBeGreaterThan(80);
    expect(four.y0).toBeLessThan(80 + 16);
    expect(zero.y0).toBeGreaterThan(four.y1);
    expect(dynamics[0].y0).toBeGreaterThan(zero.y1);
    expect(four.x + 8.75).toBeCloseTo(middle(heads[0]), 0);
  });

  test('keeps the height of its own note, not a row', () => {
    const { named } = draw(song([text('1'), q('G4', { stem: 'up' }), text('2'), q('A3', { stem: 'up' }), q('B4'), q('B4')]));
    expect(named('2')[0].y1 - named('1')[0].y1).toBeGreaterThan(30);
  });

  test('written over the staff goes over it, two in one text in their order', () => {
    const { heads, named } = draw(song([text('4\n0', 'above'), q('A5'), q('B4'), q('B4'), q('B4')]));
    expect(named('0')[0].y1).toBeLessThan(heads[0].y0);
    expect(named('0')[0].y1).toBeGreaterThan(heads[0].y0 - 20);
    expect(named('4')[0].y1).toBeLessThan(named('0')[0].y0);
  });
});

describe('the diamond of the lower voice', () => {
  const stems = (pitches, stem) => pitches.map((p) => q(p, { stem }));
  test.each(WIDTHS)('stands under it where the upper voice has a note too, at %i px', (width) => {
    const high = [DIAMOND, ...stems(['A5', 'A5', 'A5', 'A5'], 'up')];
    const low = [DIAMOND, ...stems(['D5', 'A4', 'A4', 'A4'], 'down')];
    const { diamonds, heads } = draw(song(high, low), width);
    expect(diamonds).toHaveLength(2);
    const [upper, lower] = diamonds.sort((a, b) => a.y0 - b.y0);
    expect(upper.y1).toBeLessThan(Math.min(...heads.map((h) => h.y0)));
    expect(lower.y0).toBeGreaterThan(80);
    expect(lower.y0).toBeLessThan(80 + 20);
  });

  test('stands over the upper one if it comes in the first voice, which carries all that names none', () => {
    const { diamonds } = draw(song([DIAMOND, ...stems(['A4', 'A4', 'A4', 'A4'], 'down')], stems(['D5', 'D5', 'D5', 'D5'], 'up')));
    expect(diamonds).toHaveLength(1);
    expect(diamonds[0].y1).toBeLessThan(0);
  });

  test('stands over a note that sounds alone on its beat, or higher than the other voice', () => {
    const half = { length: '1/2', stem: 'up' };
    const alone = draw(song([{ pitch: 'A5', ...half }, { pitch: 'E5', ...half }], [q('D4', { stem: 'down' }), DIAMOND, q('D5', { stem: 'down' }), DIAMOND, q('A5', { stem: 'down' }), q('A4', { stem: 'down' })]));
    expect(alone.diamonds).toHaveLength(2);
    alone.diamonds.forEach((d) => expect(d.y1).toBeLessThan(0));
  });
});

describe('the letter of a string', () => {
  const line = (type) => ({ line: type, id: 'a', dash: 'dashed', placement: 'above', ...(type === 'stop' ? { end: 'down' } : {}) });
  const music = [text('sul G', 'above'), line('start'), q('F4'), q('F4'), q('F4'), line('stop'), text('D', 'above'), q('D4')];
  test.each(WIDTHS)('that a line leads to is level with its words, over its own note, at %i px', (width) => {
    const { heads, named } = draw(song([...music, ...music]), width);
    named('D').forEach((d, i) => {
      expect(d.y1).toBeCloseTo(named('sul G')[i].y1, 1);
      expect(d.x + 12.6).toBeCloseTo(middle(heads[4 * i + 3]), -0.5);
    });
  });
});

test('a harmonic and a finger number from a MusicXML file go with the voice they name', () => {
  const direction = (content, voice, attrs = '') => `<direction${attrs}><direction-type>${content}</direction-type><voice>${voice}</voice></direction>`;
  const note = (step, octave, voice, stem) => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><voice>${voice}</voice><type>whole</type><stem>${stem}</stem></note>`;
  const { song: music } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>V</part-name></score-part></part-list><part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    ${direction('<symbol font-size="17.4">noteheadDiamondHalfWide</symbol>', 3)}${direction('<words font-size="8.7">0</words>', 3, ' placement="below"')}${direction('<dynamics><f/></dynamics>', 1, ' placement="below"')}
    ${note('A', 5, 1, 'up')}<backup><duration>4</duration></backup>${note('D', 5, 3, 'down')}
  </measure></part></score-partwise>`);
  const { diamonds, dynamics, named } = draw(music);
  expect(diamonds).toHaveLength(1);
  expect(diamonds[0].y0).toBeGreaterThan(80);
  expect(named('0')[0].y0).toBeGreaterThan(diamonds[0].y1);
  expect(dynamics[0].y0).toBeGreaterThan(named('0')[0].y1);
});
