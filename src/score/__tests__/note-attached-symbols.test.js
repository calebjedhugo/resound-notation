/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const DIAMOND = { text: [{ glyph: 'noteheadDiamondHalfWide', size: 3.5 }] };
const letter = (name, placement = 'below') => ({ text: [{ text: name, size: 1.75 }], placement });
const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const chord = (pitches, extra = {}) => pitches.map((pitch) => q(pitch, extra));
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices });
const slur = (type) => ({ slurs: { id: 1, type } });
const middle = (m) => (m.x0 + m.x1) / 2;

/** The ink of what matters here, in the staff's own coordinates (lines at 0 to 80). */
const draw = (music, width = 900) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(music, width);
  const num = (el, a) => Number(el.getAttribute(a));
  const system = (el) => [...div.querySelectorAll('.system')].indexOf(el.closest('.system'));
  const glyphs = (css) => [...div.querySelectorAll(css)].map((el) => {
    const b = box(el.getAttribute('href').replace('#rs-', ''));
    return {
      name: el.getAttribute('href').replace('#rs-', ''), system: system(el), x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: num(el, 'y') + b.y0, y1: num(el, 'y') + b.y1,
    };
  });
  const arcs = [...div.querySelectorAll('.slur, .tie')].map((el) => {
    const [xa, ya, x1, y1, x2, y2, xz, yz] = el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const mix = (t, a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
    return { system: system(el), points: Array.from({ length: 201 }, (_, i) => ({ x: mix(i / 200, xa, x1, x2, xz), y: mix(i / 200, ya, y1, y2, yz) })) };
  });
  // A text's box: capitals are two thirds of the size high.
  const texts = [...div.querySelectorAll('.string-name, .text')].map((el) => {
    const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
    return { name: el.textContent, system: system(el), x, y0: y - 23.5, y1: y };
  });
  const text = (name) => texts.filter((t) => t.name === name);
  return {
    diamonds: [...div.querySelectorAll('[href="#rs-noteheadDiamondWhite"]')].length, harmonics: glyphs('.harmonic'), heads: glyphs('.note-head'), marks: glyphs('.articulation'), ornaments: glyphs('.ornament'), dynamics: glyphs('.dynamic use'), arcs, text,
  };
};
/** Does an arc run through a diamond? Its corners point up, down and to the sides. */
const meets = (arc, m) => arc.system === m.system && arc.points.some((p) => Math.abs(p.x - middle(m)) / (m.x1 - m.x0) + Math.abs(p.y - (m.y0 + m.y1) / 2) / (m.y1 - m.y0) < 0.5);

/** A diamond is centred on its head, 0.4 to 0.6 spaces above it. */
const sitsOn = (diamond, head) => {
  expect(middle(diamond)).toBeCloseTo(middle(head), 0);
  expect(head.y0 - diamond.y1).toBeGreaterThanOrEqual(7.9);
  expect(head.y0 - diamond.y1).toBeLessThanOrEqual(12);
};

describe('the diamond of a harmonic', () => {
  test.each(WIDTHS)('sits just above its notehead, whatever else stands there, at %i px', (width) => {
    const { harmonics, heads, ornaments, text } = draw(song(voice([
      DIAMOND, { text: 'a tempo', placement: 'above' }, q('A5', { articulation: 'fermata' }),
      DIAMOND, q('D6'), DIAMOND, { dynamic: 'mf', placement: 'above' }, q('F5'), q('B4'),
    ])), width);
    expect(harmonics).toHaveLength(3);
    harmonics.forEach((d, i) => sitsOn(d, heads[i]));
    expect(ornaments[0].y1).toBeLessThan(harmonics[0].y0);
    expect(text('a tempo')[0].y1).toBeLessThan(ornaments[0].y0);
  });

  test('stands outside the staff over a low head, and over the stem of a stem-up note', () => {
    const { harmonics, heads } = draw(song(voice([DIAMOND, q('D5'), DIAMOND, q('F4', { stem: 'up' }), q('B4'), q('B4')])));
    expect(harmonics[0].y1).toBeLessThan(0);
    expect(harmonics[1].y1).toBeLessThan(0);
    expect(middle(harmonics[1])).toBeCloseTo(middle(heads[1]), 0);
  });

  test('goes over a tenuto and under an accent', () => {
    const { harmonics, marks } = draw(song(voice([DIAMOND, q('A5', { articulation: ['accent', 'tenuto'] }), q('B4'), q('B4'), q('B4')])));
    const tenuto = marks.find((m) => /^tenuto/.test(m.name));
    const accent = marks.find((m) => /^accent/.test(m.name));
    expect(harmonics[0].y1).toBeLessThan(tenuto.y0);
    expect(accent.y1).toBeLessThan(harmonics[0].y0);
    expect(harmonics[0].y0 - accent.y1).toBeLessThan(12);
  });

  test.each(WIDTHS)('is not touched by ties and slurs at %i px', (width) => {
    const tied = { tie: 'start' };
    for (const pitch of ['F5', 'A5', 'D6']) {
      const { harmonics, heads, arcs } = draw(song(voice([
        DIAMOND, q(pitch, tied), DIAMOND, q(pitch, { tie: 'end' }), DIAMOND, q(pitch, slur('start')), DIAMOND, q('G5', slur('stop')),
      ])), width);
      expect(harmonics).toHaveLength(4);
      expect(arcs.length).toBeGreaterThanOrEqual(2);
      harmonics.forEach((d, i) => sitsOn(d, heads[i]));
      for (const a of arcs) for (const d of harmonics) expect(meets(a, d)).toBe(false);
    }
  });

  test('is not crossed by a slur that ends at a stem reaching up to it', () => {
    const high = { id: 'a', staff: 's', ...voice([DIAMOND, q('F5', slur('start')), DIAMOND, q('D5', slur('stop')), q('D5'), q('D5')]) };
    const low = { id: 'b', staff: 's', ...voice([q('G3'), q('G3'), q('G3'), q('G3')]) };
    const { harmonics, arcs } = draw(song(high, low));
    expect(arcs).toHaveLength(1);
    expect(arcs[0].points[0].y).toBeLessThan(0);
    for (const d of harmonics) expect(meets(arcs[0], d)).toBe(false);
  });

  test('belongs to the upper of two voices, in whichever order the voices come', () => {
    const low = voice([q('G3'), q('G3'), q('G3'), q('G3')]);
    const high = voice([DIAMOND, q('A5'), DIAMOND, q('A5'), q('A5'), q('A5')]);
    for (const voices of [[high, low], [low, high]]) {
      const { harmonics, heads } = draw({ timeSignature: [4, 4], voices: voices.map((v, i) => ({ ...v, id: `v${i}`, staff: 's' })) });
      expect(harmonics).toHaveLength(2);
      const top = Math.min(...heads.map((h) => h.y0));
      harmonics.forEach((d) => expect(d.y1).toBeLessThan(top));
    }
  });

  test('is still printed where no note starts', () => {
    const { diamonds, harmonics } = draw(song(voice([DIAMOND, { rest: true, length: '1/2' }, q('B4'), q('B4')])));
    expect(harmonics).toHaveLength(0);
    expect(diamonds).toBe(1);
  });
});

describe('string letters', () => {
  const line = (dynamics = true) => song(voice([
    ...(dynamics ? [{ dynamic: 'mf' }] : []), letter('D'), chord(['A4', 'A5']),
    letter('A'), chord(['E5', 'E6']), letter('G'), chord(['F4', 'F6']), ...(dynamics ? [{ dynamic: 'f' }] : []), letter('E'), chord(['D5', 'A6']),
  ]));

  test.each(WIDTHS)('stand in one row under the notes, inside the dynamics, at %i px', (width) => {
    const { text, dynamics } = draw(line(), width);
    const row = ['D', 'A', 'G', 'E'].map((n) => text(n)[0]);
    expect(new Set(row.map((t) => t.y1)).size).toBe(1);
    expect(row[0].y0).toBeGreaterThan(80);
    expect(row[0].y1).toBeLessThan(80 + 100);
    dynamics.forEach((d) => expect(d.y0).toBeGreaterThan(row[0].y1));
  });

  test('are centred on their notes', () => {
    const { text, heads } = draw(line(false));
    for (const n of ['D', 'A', 'G', 'E']) expect(heads.some((h) => Math.abs(text(n)[0].x + 12.6 - middle(h)) < 3)).toBe(true);
  });

  test('one far below the others leaves their row alone', () => {
    const { text } = draw(song(voice([letter('D'), q('D5'), letter('A'), q('E5'), letter('E'), q('D5'), letter('G'), q('D3')])));
    expect(text('D')[0].y1).toBe(text('A')[0].y1);
    expect(text('E')[0].y1).toBe(text('A')[0].y1);
    expect(text('G')[0].y1).toBeGreaterThan(text('A')[0].y1);
  });

  test('above the staff stand close to each note, two of one note in a column', () => {
    const { text, heads } = draw(song(voice([letter('A', 'above'), letter('D', 'above'), q('E6'), letter('G', 'above'), q('G5'), q('B4'), q('B4')])));
    const [a, d, g] = ['A', 'D', 'G'].map((n) => text(n)[0]);
    expect(heads[0].y0 - a.y1).toBeCloseTo(12, 0);
    expect(d.y1).toBeLessThan(a.y0);
    expect(heads[1].y0 - g.y1).toBeCloseTo(12, 0);
  });

  test('other words keep their place outside the dynamics', () => {
    const { text, dynamics } = draw(song(voice([{ dynamic: 'p' }, { text: 'sempre', placement: 'below' }, q('B4'), q('B4'), q('B4'), q('B4')])));
    expect(text('sempre')[0].y0).toBeGreaterThan(dynamics[0].y1);
  });
});

test('both come out of a MusicXML file', () => {
  const direction = (content, attrs = '') => `<direction${attrs}><direction-type>${content}</direction-type></direction>`;
  const { song: music } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>V</part-name></score-part></part-list><part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    ${direction('<symbol font-size="17.425">noteheadDiamondHalfWide</symbol>')}${direction('<dynamics><mf/></dynamics>', ' placement="below"')}${direction('<words font-size="8.7">D</words>', ' placement="below"')}
    <note><pitch><step>A</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><notations><fermata/></notations></note>
  </measure></part></score-partwise>`);
  const { harmonics, heads, ornaments, text, dynamics } = draw(music);
  sitsOn(harmonics[0], heads[0]);
  expect(ornaments[0].y1).toBeLessThan(harmonics[0].y0);
  expect(text('D')[0].y1).toBeLessThan(dynamics[0].y0);
});

test('a harmonic circle named as another technical mark comes out of a MusicXML file', () => {
  const { song: music, report } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>V</part-name></score-part></part-list><part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><notations><technical><other-technical smufl="stringsHarmonic"/></technical></notations></note>
  </measure></part></score-partwise>`);
  expect(music.voices[0].notes[0].articulation).toBe('harmonic');
  expect(report.gaps).toHaveLength(0);
});
