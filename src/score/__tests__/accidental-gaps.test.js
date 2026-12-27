/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box, SP } from '../metrics.js';

const n = (pitch, length = '1/4', more = {}) => ({ pitch, length, ...more });
const song = (...voices) => ({
  timeSignature: [4, 4],
  voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })),
});
/** Ink of all drawn glyphs whose name matches, left to right, in px at 20 px to a space. */
const draw = (source, width = 700) => {
  const el = document.createElement('div');
  el.innerHTML = new ScoreRenderer().toSvg(source, width);
  const ink = [...el.querySelectorAll('use')].map((use) => {
    const name = use.getAttribute('href').replace('#rs-', '');
    const at = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/.exec(use.getAttribute('transform'));
    const [x, y, k] = at ? at.slice(1).map(Number) : [Number(use.getAttribute('x')), Number(use.getAttribute('y')), 1];
    const b = box(name);
    return {
      name, y, x0: x + b.x0 * k, x1: x + b.x1 * k, y0: y + b.y0 * k, y1: y + b.y1 * k,
    };
  }).sort((a, b) => a.x0 - b.x0);
  return (re) => ink.filter((i) => re.test(i.name));
};
const SIGN = /^(sharp|flat|natural)$/;
const PAREN = /^accidentalParens/;
const HEAD = /^notehead(Black|Half|Whole)$/;
const touching = (list) => list.flatMap((a, i) => list.slice(i + 1).filter((b) => a.x1 > b.x0 + 0.5 && b.x1 > a.x0 + 0.5 && a.y1 > b.y0 + 1.5 && b.y1 > a.y0 + 1.5));

describe('a bracketed accidental', () => {
  test('has parentheses 1.7 spaces tall and 0.35 wide, close to the sign and clear of the head', () => {
    const pick = draw(song([n('B4', '1/2'), n('F#4', '1/2', { accidental: 'parenthesized' })]));
    const [sign] = pick(SIGN);
    const [left, right] = pick(PAREN);
    const head = pick(HEAD)[1];
    for (const p of [left, right]) {
      expect((p.y1 - p.y0) / SP).toBeCloseTo(1.7, 1);
      expect((p.x1 - p.x0) / SP).toBeCloseTo(0.35, 1);
    }
    expect((right.x1 - left.x0) / SP).toBeCloseTo(1.9, 1);
    expect((sign.x0 - left.x1) / SP).toBeCloseTo(0.1, 1);
    expect((right.x0 - sign.x1) / SP).toBeCloseTo(0.1, 1);
    expect((head.x0 - right.x1) / SP).toBeCloseTo(0.3, 1);
  });

  test('comes from the file, and touches nothing at any width', () => {
    const note = (step, octave) => `<note><pitch><step>${step}</step><alter>1</alter><octave>${octave}</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><accidental parentheses="yes">sharp</accidental></note>`;
    const { song: read } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${Array.from({ length: 16 }, (_, i) => note(i % 2 ? 'A' : 'F', 4)).join('')}</measure></part></score-partwise>`);
    for (const width of [200, 375, 1000]) {
      const pick = draw(read, width);
      expect(pick(PAREN)).toHaveLength(32);
      expect(touching([...pick(PAREN), ...pick(SIGN), ...pick(HEAD)])).toEqual([]);
    }
  });
});

describe('where an accidental stands', () => {
  test('beside its own chord, though another voice has a head further left at another height', () => {
    const pick = draw(song([n('A#5', '1/1', { stem: 'up' })], [[n('A3', '1/1'), n('B3', '1/1'), n('C4', '1/1')]]));
    const [sharp] = pick(SIGN);
    const own = pick(HEAD).find((h) => h.y === sharp.y);
    expect(pick(HEAD)[0].x0).toBeLessThan(own.x0 - SP);
    expect((own.x0 - sharp.x1) / SP).toBeCloseTo(0.3, 1);
  });

  test('left of another voice\'s head that is in its way', () => {
    const lower = [n('C4', '1/2', { stem: 'down' }), n('D4', '1/2', { stem: 'down' })];
    for (const width of [200, 1000]) {
      const pick = draw(song([n('F#4', '1/2', { stem: 'up' }), n('B4', '1/2')], [lower, n('B3', '1/2')]), width);
      const [sharp] = pick(SIGN);
      const [first] = pick(HEAD);
      expect(first.y).toBeGreaterThan(sharp.y);
      expect((first.x0 - sharp.x1) / SP).toBeCloseTo(0.3, 1);
    }
  });

  test('left of all heads of its own chord, as Finale sets it', () => {
    const pick = draw(song([[n('F4', '1/1'), n('G4', '1/1'), n('F#5', '1/1')]]));
    const [sharp] = pick(SIGN);
    expect((pick(HEAD)[0].x0 - sharp.x1) / SP).toBeCloseTo(0.3, 1);
  });

  test('left of the beat, when its own voice has stepped right', () => {
    const chord = [n('A#3', '1/2', { stem: 'down' }), n('F4', '1/2', { stem: 'down' })];
    const pick = draw(song([n('G4', '1/2', { stem: 'up' }), n('B4', '1/2')], [chord, n('B3', '1/2')]));
    const [sharp] = pick(SIGN);
    expect(pick(HEAD)[0].x0 - sharp.x1).toBeGreaterThan(0.25 * SP);
  });
});

test('a double flat is two whole flats side by side, 0.3 off its head', () => {
  const music = song([n('Bbb4', '1/2'), n('Ab4', '1/2')]);
  const svg = new ScoreRenderer().toSvg(music, 700);
  const curves = (name) => new RegExp(`id="rs-${name}"[^>]* d="([^"]*)"`).exec(svg)[1].split('C').length - 1;
  expect(curves('doubleFlat')).toBe(2 * curves('flat'));
  const pick = draw(music);
  const [[double], [flat], [head]] = [/^doubleFlat$/, /^flat$/, HEAD].map(pick);
  expect((double.x1 - double.x0) / (flat.x1 - flat.x0)).toBeCloseTo(2, 1);
  expect((head.x0 - double.x1) / SP).toBeCloseTo(0.3, 1);
});
