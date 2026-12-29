/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box, textWidth } from '../metrics.js';

const SP = 20;
const WIDTHS = [320, 375, 1000];
const num = (el, a) => Number(el.getAttribute(a));
const q = (pitch, extra) => ({ pitch, length: '1/4', ...extra });
const plain = [1, 2, 3, 4].map(() => q('B4'));

/** Two staves, one voice each, over a few equal bars. */
const pair = (upper, lower, { names = [], ...extra } = {}) => ({
  timeSignature: [4, 4],
  voices: [upper, lower].map((notes, i) => ({ id: `v${i}`, name: names[i], clef: 'treble', keySignature: 'C', notes: [...notes, ...notes, ...notes] })),
  ...extra,
});
const brace = { staffGroups: [{ type: 'brace', voiceIds: ['v0', 'v1'] }] };

/** Per system: the white between the two staves, and the ink of heads, dynamics and texts in the system's coordinates. */
const draw = (music, width = 1000, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(music, width);
  return [...div.querySelectorAll('.system')].map((sys) => {
    const staves = [...sys.querySelectorAll('.staff')].map((el) => ({ el, y: Number(el.getAttribute('transform').match(/translate\(0 (-?[\d.]+)/)[1]) }));
    const inks = staves.map(({ el, y }) => [
      ...[...el.querySelectorAll('use.note-head, .dynamic use')].map((u) => { const b = box(u.getAttribute('href').slice(4)); const [x, top] = [num(u, 'x'), y + num(u, 'y')]; return { x0: x + b.x0, x1: x + b.x1, y0: top + b.y0, y1: top + b.y1 }; }),
      ...[...el.querySelectorAll('g.text')].map((g) => { const [x, base] = g.getAttribute('transform').match(/-?[\d.]+/g).map(Number); const size = num(g.querySelector('text'), 'font-size'); return { x0: x, x1: x + textWidth(g.textContent, size), y0: y + base - size * 0.66, y1: y + base, text: true }; }), // as high as the dot of an i
    ]);
    return { gap: staves[1].y - staves[0].y - 80, inks };
  });
};
/** The least height between ink of the upper and the lower staff less than `side` apart sideways. */
const clear = ({ inks: [up, low] }, side = 0) => Math.min(...up.flatMap((a) => low.filter((b) => a.x0 - b.x1 < side && b.x0 - a.x1 < side).map((b) => b.y0 - a.y1)));

const note = (step, octave, staff) => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><voice>${staff}</voice><type>whole</type><staff>${staff}</staff></note>`;
const attributes = (staves) => `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${staves > 1 ? '<staves>2</staves>' : ''}</attributes>`;
const xml = (list, parts) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list>${list}</part-list>${parts}</score-partwise>`).song;
const duo = xml(
  '<part-group type="start" number="1"><group-symbol>brace</group-symbol></part-group><score-part id="P1"><part-name>Clarinet</part-name></score-part><score-part id="P2"><part-name>Violin</part-name></score-part><part-group type="stop" number="1"/>',
  ['P1', 'P2'].map((id) => `<part id="${id}"><measure number="1">${attributes(1)}${note('B', 4, 1)}</measure></part>`).join(''),
);
const piano = xml(
  '<score-part id="P1"><part-name>Piano</part-name></score-part>',
  `<part id="P1"><measure number="1">${attributes(2)}${note('B', 4, 1)}<backup><duration>4</duration></backup>${note('B', 4, 2)}</measure></part>`,
);

describe('the space between two staves', () => {
  test.each(WIDTHS)('a dynamic keeps one space from the text of the staff below at %i px', (width) => {
    const upper = [q('G3', { dynamic: 'p' }), q('G3'), q('G3'), q('G3')];
    const lower = [{ text: 'pizz.' }, q('E6'), q('E6'), q('E6'), q('E6')];
    for (const s of draw(pair(upper, lower), width)) expect(clear(s)).toBeGreaterThanOrEqual(SP - 0.5);
  });

  test.each(WIDTHS)('so do low notes from the high notes of the staff below at %i px', (width) => {
    const upper = [1, 2, 3, 4].map(() => q('E3'));
    const lower = [1, 2, 3, 4].map(() => q('E6'));
    for (const s of draw(pair(upper, lower), width)) expect(clear(s)).toBeGreaterThanOrEqual(SP - 0.5);
  });

  test('marks that stand just beside each other keep it too', () => {
    let near = 0;
    for (let n = 5; n < 45; n += 1) {
      const upper = [q('G3'), q('G3'), q('G3', { dynamic: 'f' }), q('G3')];
      const lower = [{ text: 'i'.repeat(n) }, q('B4'), q('B4'), q('B4'), q('B4')];
      for (const s of draw(pair(upper, lower), 375)) {
        const [f, text] = [s.inks[0].filter((a) => a.y1 - a.y0 > 25), s.inks[1].filter((b) => b.text)];
        const beside = f.flatMap((a) => text.filter((b) => a.x0 > b.x1 && a.x0 - b.x1 < SP / 2).map((b) => b.y0 - a.y1));
        near += beside.length;
        beside.forEach((d) => expect(d).toBeGreaterThanOrEqual(SP - 0.5));
      }
    }
    expect(near).toBeGreaterThan(0);
  });

  test('two players stand farther apart than the two hands of a pianist', () => {
    const [players, hands] = [draw(pair(plain, plain))[0].gap, draw(pair(plain, plain, brace))[0].gap];
    expect(hands).toBeLessThan(5 * SP);
    expect(players).toBeGreaterThanOrEqual(6 * SP);
  });

  test('a brace that joins two players does not make them one instrument', () => {
    expect(draw(duo)[0].gap).toBeGreaterThanOrEqual(6 * SP);
    expect(draw(piano)[0].gap).toBeLessThan(5 * SP);
    expect(draw(pair(plain, plain, { ...brace, names: ['Clarinet', 'Violin'] }))[0].gap).toBeGreaterThanOrEqual(6 * SP);
  });

  test('a dynamic between two players is nearer to its own staff', () => {
    const { gap, inks } = draw(pair([q('A4', { dynamic: 'p' }), q('A4'), q('A4'), q('A4')], plain))[0];
    const p = inks[0].find((a) => a.y0 > 80);
    expect(p.y0 - 80).toBeLessThan(80 + gap - p.y1);
  });

  test('staffGap and braceGap can still be set', () => {
    expect(draw(pair(plain, plain), 1000, { staffGap: 100 })[0].gap).toBe(100);
    expect(draw(pair(plain, plain, brace), 1000, { braceGap: 140 })[0].gap).toBe(140);
  });
});

test.each(WIDTHS)('two systems stand farther apart than any two staves inside them (%i px)', (width) => {
  const low = [1, 2, 3, 4].map(() => q('E3'));
  const high = [1, 2, 3, 4].map(() => q('E6'));
  const bars = { ...pair(plain, plain) };
  bars.voices = [plain, low, high, plain].map((notes, i) => ({ id: `v${i}`, clef: 'treble', keySignature: 'C', notes: [1, 2, 3, 4, 5, 6].flatMap(() => notes) }));
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0, 2, 4] }).toSvg(bars, width);
  const offset = (el) => Number(el.getAttribute('transform').match(/translate\([^ ,]+[ ,]+(-?[\d.]+)/)[1]);
  const systems = [...div.querySelectorAll('.system')].map((sys) => {
    const scale = Number((/scale\(([\d.]+)/.exec(sys.getAttribute('transform')) || [0, 1])[1]);
    return [...sys.querySelectorAll('.staff')].map((s) => offset(sys) + scale * offset(s));
  });
  const foot = (y) => y + 80;
  const inside = Math.max(...systems.flatMap((ys) => ys.slice(1).map((y, i) => y - foot(ys[i]))));
  expect(systems).toHaveLength(3);
  expect(inside).toBeGreaterThan(8 * SP);
  systems.slice(1).forEach((ys, i) => expect(ys[0] - foot(systems[i][3])).toBeGreaterThan(1.05 * inside));
});
