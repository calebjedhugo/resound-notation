/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box, width as widthOf } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const SP = 20;
const below = { placement: 'below' };
const ped = { pedal: 'start', ...below };
const up = { pedal: 'stop', ...below };
const p = { dynamic: 'p', ...below };
const word = (text) => ({ text: [{ text, italic: true }], ...below });
const dashes = (start) => ({ line: start ? 'start' : 'stop', id: 'd', dash: 'dashed', ...below });
const n = (length = '1/4', pitch = 'C3') => ({ pitch, length });
const four = () => [n(), n(), n(), n()];
const rest = [{ length: '1/1', pitch: 'C5' }];

const piano = (left, right = rest, group = { type: 'brace' }) => ({
  timeSignature: [4, 4],
  staffGroups: [{ ...group, voiceIds: ['r', 'l'] }],
  voices: [{ id: 'r', staff: 'r', clef: 'treble', keySignature: 'C', notes: right }, { id: 'l', staff: 'l', clef: 'bass', keySignature: 'C', notes: left }],
});

/** The pedal signs, texts, dashes and dynamics of the first system. */
const draw = (song, width = 900) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ measureNumbers: false }).toSvg(song, width);
  const system = div.querySelector('.system');
  const staves = [...system.querySelectorAll('.staff')];
  const all = (q) => [...system.querySelectorAll(q)];
  const at = (el) => el.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
  const place = (el) => { const [x, y] = at(el); return { x, y, staff: staves.indexOf(el.closest('.staff')) }; };
  return {
    signs: all('.pedal').map((el) => { const name = el.getAttribute('href').slice(4); return { ...place(el), name, x1: at(el)[0] + widthOf(name) * at(el)[2] }; }).sort((a, b) => a.x - b.x),
    texts: all('.text').map((el) => ({ ...place(el), text: el.textContent })),
    dashes: all('.staff > line[stroke-dasharray]').map((el) => ({ x: Number(el.getAttribute('x1')), y: Number(el.getAttribute('y1')) })),
    dynamics: all('.dynamic use').map((el) => Number(el.getAttribute('y')) + box(el.getAttribute('href').slice(4)).y1),
  };
};
const goWith = (text, sign) => {
  expect(text.staff).toBe(sign.staff);
  expect(text.y).toBeCloseTo(sign.y, 1);
  expect(text.x - sign.x1).toBeCloseTo(SP / 2, 0);
};

describe('a word that goes on with a pedal sign', () => {
  test.each(WIDTHS)('stands right after it, on its baseline, at %i px', (width) => {
    for (const text of ['sempre', 'simile', 'sim.', 'ad lib.']) {
      for (const left of [[ped, word(text), ...four()], [p, ped, n(), word(text), n(), n(), n()], [ped, n('1/2'), n(), word(text), n()], [up, word(text), ...four()]]) {
        const { signs: [sign], texts: [mark] } = draw(piano(left), width);
        goWith(mark, sign);
        expect(sign.staff).toBe(1);
      }
    }
  });

  test.each(WIDTHS)('so do words that say to sustain, a little after the sign or beside a dynamic, at %i px', (width) => {
    for (const text of ['Leave sustained', 'sustain ad lib.', 'let sustain']) {
      for (const left of [[ped, n('1/2'), word(text), n('1/2')], [p, ped, n('1/8'), word(text), n('1/8'), n(), n('1/2')]]) {
        const { signs: [sign], texts: [mark] } = draw(piano(left), width);
        goWith(mark, sign);
      }
    }
  });

  test('stands under the lower staff with it, whichever staff they are written for', () => {
    for (const song of [piano([ped, ...four()], [word('sempre'), ...rest]), piano([word('sempre'), ...four()], [ped, ...rest])]) {
      const { signs: [sign], texts: [mark] } = draw(song);
      expect(sign.staff).toBe(1);
      goWith(mark, sign);
    }
  });

  test.each(WIDTHS)('stays there when the next sign is near: that gives way, or the bar gets wider, at %i px', (width) => {
    const { signs: [sign, star, again], texts: [mark] } = draw(piano([n(), ped, word('sempre'), n('1/8'), up, ped, n('1/8'), n(), n()]), width);
    goWith(mark, sign);
    expect(star.x).toBeGreaterThan(mark.x + 2.5 * SP);
    expect(again.x).toBeGreaterThan(star.x1);
    expect(again.y).toBeCloseTo(sign.y, 1);
  });

  test('is an ordinary text after a nearer dynamic', () => {
    const { signs: [sign], texts: [mark] } = draw(piano([ped, n(), n(), p, word('sempre'), n(), n()]));
    expect(mark.x - sign.x1).toBeGreaterThan(3 * SP);
  });
});

test.each(WIDTHS)('"for ..." after the sign says what the pedal is for, at %i px', (width) => {
  const { signs: [sign], texts: [mark] } = draw(piano([ped, word('for sympathetic resonance'), ...four()]), width);
  goWith(mark, sign);
});

test.each(WIDTHS)('a word belongs to a sign in the bar before, but to none with a whole bar between, at %i px', (width) => {
  const bars = (left) => ({ ...piano(left, left.filter((e) => e.length).map(({ length }) => n(length, 'C5'))), timeSignature: [1, 4] });
  const near = draw(bars([n('1/8'), ped, n('1/8'), word('Leave sustained'), n()]), width);
  goWith(near.texts[0], near.signs[0]);
  const far = draw(bars([n('1/8'), ped, n('1/8'), n(), word('Leave sustained'), n()]), width);
  expect(far.texts[0].x - far.signs[0].x1).toBeGreaterThan(3 * SP);
});

test('dashes after a release lie on its row', () => {
  const { signs: [star], dashes: [line] } = draw(piano([n(), n(), up, n('1/8'), dashes(true), n('1/8'), n(), dashes(false), ...four()]));
  expect(star.y - line.y).toBeCloseTo(0.45 * SP, 0);
  expect(line.x - star.x1).toBeCloseTo(SP / 2, 0);
});

test('a sign that both staves have at one beat is printed once', () => {
  const { signs } = draw(piano([ped, n(), n(), up, n(), n()], [n('1/2', 'C5'), up, n('1/2', 'C5')]));
  expect(signs.map((s) => s.name)).toEqual(['keyboardPedalPed', 'keyboardPedalUp']);
});

test('unnamed staves under one name share the row, as under a brace; players do not', () => {
  const upper = [ped, word('sempre'), ...rest];
  const { signs: [sign], texts: [mark] } = draw(piano(four(), upper, { type: 'bracket', name: 'Piano' }));
  expect(sign.staff).toBe(1);
  goWith(mark, sign);
  expect(draw(piano(four(), upper, { type: 'bracket' })).signs[0].staff).toBe(0);
});
