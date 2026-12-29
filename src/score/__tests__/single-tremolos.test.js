/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const SP = 20;
const AIR = 0.25;
const num = (el, a) => Number(el.getAttribute(a) || 0);
const rest = (length) => ({ length, hidden: true });
const note = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const roll = (pitch, length, extra = {}) => note(pitch, length, { tremolo: 3, ...extra });
const treble = (notes, voice = {}) => ({ timeSignature: [4, 4], voices: [{ id: 'v', staff: 's', clef: 'treble', keySignature: 'C', notes, ...voice }] });

/** Everything of one kind, left to right, in the coordinates it is drawn in. */
const draw = (song, width = 1000) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const ink = (cls) => [...div.querySelectorAll(`use.${cls}`)].map((el) => {
    const [x, y, k] = el.hasAttribute('transform') ? el.getAttribute('transform').match(/-?[\d.]+/g).map(Number) : [num(el, 'x'), num(el, 'y'), 1];
    const b = box(el.getAttribute('href').slice(4));
    return { x0: x + b.x0 * k, x1: x + b.x1 * k, y0: y + b.y0 * k, y1: y + b.y1 * k, staff: el.closest('.staff') };
  }).sort((a, b) => a.x0 - b.x0);
  /** The part of each beam that runs over (or under) x0..x1. */
  const beamsAt = ({ x0, x1 }) => [...div.querySelectorAll('.beam')].map((b) => {
    const [xa, ya, xb, yb, thick] = b.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const at = (x) => ya + ((yb - ya) * (Math.max(xa, Math.min(xb, x)) - xa)) / (xb - xa);
    const ys = [at(x0), at(x1), at(x0) + thick, at(x1) + thick];
    return xa < x1 && xb > x0 && { y0: Math.min(...ys), y1: Math.max(...ys) };
  }).filter(Boolean);
  const stems = [...div.querySelectorAll('.note-stem')].map((l) => ({ x: num(l, 'x1'), tip: num(l, 'y2') })).sort((a, b) => a.x - b.x);
  return { div, signs: ink('tremolo'), buzz: ink('buzz-roll'), heads: ink('note-head'), stems, beamsAt };
};
const middle = ({ y0, y1 }) => (y0 + y1) / 2;
const centre = ({ x0, x1 }) => (x0 + x1) / 2;
/** Air between two boxes one above the other, in staff spaces. */
const between = (a, b) => (Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1)) / SP;

describe('tremolo strokes', () => {
  test('are 1.1 spaces wide and rise 0.6', () => {
    const { div } = draw(treble([roll('A4', '1/2'), rest('1/2')]));
    const [, x0, y0, x1, y1] = div.querySelector('#rs-tremolo3').outerHTML.match(/d="M(\S+) (\S+)L(\S+) (\S+)v/).map(Number);
    expect((x1 - x0) / 250).toBeCloseTo(1.1, 1);
    expect((y1 - y0) / 250).toBeCloseTo(0.6, 1);
  });

  test.each([
    ['up', 'A4', '1/2'], ['down', 'C5', '1/2'], ['up, leaving the staff', 'C5', '1/4', { stem: 'up' }], ['down to the middle line', 'E6', '1/2'],
  ])('stand 1.5 before the tip of a plain stem %s, clear of the head', (_, pitch, length, extra = {}) => {
    const { signs: [s], heads: [h], stems: [stem] } = draw(treble([roll(pitch, length, extra), rest('1/4')]));
    expect(Math.abs(middle(s) - stem.tip) / SP).toBeCloseTo(1.5, 1);
    expect(centre(s)).toBeCloseTo(stem.x, 0);
    expect(between(s, h)).toBeGreaterThan(AIR - 0.02);
  });

  test('do not lengthen a stem of 3.5', () => {
    const tip = (n) => draw(treble([note('A4', '1/2', n && { tremolo: n }), rest('1/2')])).stems[0].tip;
    expect(tip(1)).toBe(tip(0));
    expect(tip(3)).toBeCloseTo(tip(0), 0);
    expect(tip(5)).toBeLessThan(tip(0));
  });

  test.each(['1/8', '1/16', '1/32'])('stand between the head and the flags of a %s', (length) => {
    for (const [pitch, up] of [['A4', true], ['C5', false]]) {
      const { signs: [s], heads: [h], stems: [stem] } = draw(treble([roll(pitch, length), rest('1/2')]));
      expect(between(s, h)).toBeGreaterThan(AIR - 0.02);
      const past = (up ? s.y0 - stem.tip : stem.tip - s.y1) / SP;
      expect(past).toBeGreaterThan(up ? 1.7 : 0.9);
    }
  });

  test.each([
    ['level', ['D5', 'D5'], '1/8'], ['slanted', ['F5', 'D5'], '1/8'], ['stems up', ['F4', 'A4'], '1/8'], ['two beams', ['C5', 'E5', 'C5'], '1/16'], ['three beams', ['G5', 'E5'], '1/32'],
  ])('stand between head and beam: %s', (_, pitches, length) => {
    const group = pitches.map((p, i) => roll(p, length, { beam: i === 0 ? 'start' : i === pitches.length - 1 ? 'end' : 'continue' }));
    const { signs, heads, beamsAt } = draw(treble([...group, rest('1/2')]));
    expect(signs).toHaveLength(pitches.length);
    signs.forEach((s, i) => {
      expect(between(s, heads[i])).toBeGreaterThan(AIR - 0.03);
      const beams = beamsAt(s);
      expect(beams.length).toBeGreaterThan(0);
      beams.forEach((b) => expect(between(s, b)).toBeGreaterThan(AIR - 0.15)); // less where a short beam falls toward the strokes
    });
  });

  test('a beam goes no farther than its tremolos need', () => {
    const edge = (extra) => draw(treble([note('D5', '1/8', { beam: 'start' }), note('D5', '1/8', { beam: 'end', ...extra }), rest('1/2')])).stems[1].tip / SP;
    expect(edge({ tremolo: 3 }) - edge({})).toBeCloseTo(0.5, 5);
    expect(edge({ tremolo: 1 })).toBe(edge({}));
  });

  test('count as ink: a dynamic keeps clear of them', () => {
    const y = (extra) => num(draw(treble([{ dynamic: 'f' }, note('C4', '1/1', { ...extra })], { clef: 'treble' })).div.querySelector('.dynamic use'), 'y');
    const under = (extra) => num(draw(treble([{ dynamic: 'f' }, note('B4', '1/8', { beam: 'start', ...extra }), note('B4', '1/8', { beam: 'end' }), rest('3/4')])).div.querySelector('.dynamic use'), 'y');
    expect(y({ tremolo: 3 })).toBe(y({}));
    expect(under({ tremolo: 5 })).toBeGreaterThan(under({}));
  });

  test('a slur beside their stem starts and ends clear of them', () => {
    const slur = (type) => ({ stem: 'up', slurs: [{ id: 's1', type, side: 'above' }] });
    const { div, signs } = draw(treble([roll('A4', '1/2', slur('start')), roll('A4', '1/2', slur('stop'))]));
    const [xa, , ...more] = div.querySelector('.slur').getAttribute('d').match(/-?[\d.]+/g).map(Number);
    expect(xa).toBeGreaterThan(signs[0].x1);
    expect(more[4]).toBeLessThan(signs[1].x0);
  });

  test.each([320, 375, 1000])('keep clear of the notes beside them at %i px', (width) => {
    const run = ['E5', 'C5', 'G4', 'C5', 'A4', 'E4', 'A4', 'G4'];
    const { signs, heads } = draw(treble([0, 1, 2, 3].flatMap(() => run.map((p, i) => roll(p, '1/8', { beam: i % 4 === 0 ? 'start' : i % 4 === 3 ? 'end' : 'continue' })))), width);
    expect(signs).toHaveLength(32);
    for (const s of signs) for (const h of heads.filter((o) => o.staff === s.staff)) expect(s.x0 > h.x1 || s.x1 < h.x0 || s.y0 > h.y1 || s.y1 < h.y0).toBe(true);
  });
});

describe('on a note without a stem', () => {
  test.each([['G4', -1], ['D5', 1]])('strokes of a whole %s stand on the stem side, centred on the head', (pitch, side) => {
    const { signs: [s], heads: [h] } = draw(treble([roll(pitch, '1/1')]));
    expect(centre(s)).toBeCloseTo(centre(h), 0);
    expect((middle(s) - middle(h)) / SP).toBeCloseTo(2 * side, 1);
  });

  test('beside a head far from the staff they stand past its ledger lines', () => {
    const [high, low] = ['G6', 'E3'].map((p) => draw(treble([roll(p, '1/1')])).signs[0]);
    expect(high.y0 / SP).toBeGreaterThan(-1 + AIR - 0.02);
    expect(low.y1 / SP).toBeLessThan(5 - AIR + 0.02);
  });

  test('they stand past the outermost head of a chord', () => {
    const { signs: [s], heads } = draw(treble([[roll('D5', '1/1'), note('G5', '1/1')]]));
    expect(Math.min(...heads.map((h) => between(s, h)))).toBeGreaterThan(AIR - 0.02);
  });

  test.each([[['D5', 'E5', 'A5'], 1], [['C4', 'F4', 'G4'], -1]])('in the chord %s with a second they stand on the column of the other heads', (pitches, side) => {
    const [first, ...others] = pitches;
    const { signs: [s], heads } = draw(treble([[roll(first, '1/1'), ...others.map((p) => note(p, '1/1'))]]));
    const outer = heads.reduce((a, h) => (side * (h.y0 - a.y0) > 0 ? h : a));
    const main = heads.filter((h) => h !== outer);
    expect(Math.abs(centre(outer) - centre(main[0]))).toBeGreaterThan(SP);
    main.forEach((h) => expect(centre(s)).toBeCloseTo(centre(h), 0));
  });

  test('a tie on their side starts and ends beside them', () => {
    const chord = (tie) => [roll('E4', '1/1', { tie }), note('A4', '1/1', { tie })];
    const { div, signs } = draw(treble([chord('start'), chord('stop')]));
    const ties = [...div.querySelectorAll('.tie')].map((el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number));
    const [top] = ties.sort((a, b) => a[1] - b[1]);
    expect(top[0]).toBeGreaterThan(signs[0].x1);
    expect(top[6]).toBeLessThan(signs[1].x0);
  });

  test('above on a staff of one line, with its tenuto below', () => {
    const { div, signs: [s], heads: [h] } = draw(treble([{ unpitched: 'B4', length: '1/1', tremolo: 3, articulation: 'tenuto' }], { clef: 'percussion', lines: 1 }));
    expect(s.y1).toBeLessThan(h.y0);
    expect(num(div.querySelector('.articulation'), 'y')).toBeGreaterThan(h.y1);
  });

  test('but below there on a held note, so that all its ties lie above', () => {
    const drum = (length, extra) => ({ unpitched: 'B4', length, ...extra });
    const { div, signs: [s], heads: [h] } = draw(treble([drum('1/1', { tremolo: 3, tie: 'start' }), drum('1/2', { tie: 'continue' }), drum('1/2', { tie: 'stop' })], { clef: 'percussion', lines: 1 }));
    expect(s.y0).toBeGreaterThan(h.y1);
    const ties = [...div.querySelectorAll('.tie')].map((el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number));
    expect(ties.map((v) => v[3] < v[1])).toEqual([true, true]);
  });

  test('a tremolo between two notes puts no strokes on either', () => {
    const { signs } = draw(treble([note('G4', '1/2', { tremolo: { strokes: 3, type: 'start' } }), note('B4', '1/2', { tremolo: { strokes: 3, type: 'stop' } })]));
    expect(signs).toHaveLength(0);
  });
});

test('strokes between a head and a beam between two staves', () => {
  const song = {
    timeSignature: [4, 4],
    staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
    voices: [
      { id: 'r', staff: 'r', clef: 'treble', keySignature: 'C', notes: [roll('E4', '1/16', { beam: 'start' }), roll('A3', '1/16', { beam: 'end', staffShift: 1 }), rest('7/8')] },
      { id: 'l', staff: 'l', clef: 'bass', keySignature: 'C', notes: [rest('1/1')] },
    ],
  };
  for (const width of [375, 1000]) {
    const { div, signs, beamsAt } = draw(song, width);
    expect(signs).toHaveLength(2);
    signs.forEach((s) => beamsAt(s).forEach((b) => expect(between(s, b)).toBeGreaterThan(AIR - 0.12)));
    const staves = [...div.querySelectorAll('.staff')].map((g) => Number(/translate\(\S+ (\S+?)\)/.exec(g.getAttribute('transform'))[1]));
    const heads = [...div.querySelectorAll('.note-head')].map((h) => num(h, 'y') + staves[[...div.querySelectorAll('.staff')].indexOf(h.closest('.staff'))]).sort((a, b) => a - b);
    expect((signs[0].y0 - heads[0]) / SP).toBeGreaterThan(0.5 + AIR - 0.02);
    expect((heads[1] - signs[1].y1) / SP).toBeGreaterThan(0.5 + AIR - 0.02);
  }
});
