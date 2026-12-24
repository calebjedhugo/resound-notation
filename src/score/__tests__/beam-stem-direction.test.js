/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

/** The stem directions on each staff, left to right: an up-stem stands right of its head. */
const stems = (song, width = 700) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const num = (el, a) => Number(el.getAttribute(a));
  const HEAD = 24;
  return [...div.querySelectorAll('.staff')].map((staff) => {
    const heads = [...staff.querySelectorAll('.note-head')].map((h) => num(h, 'x') + HEAD / 2);
    return [...staff.querySelectorAll('.note-stem')].map((l) => num(l, 'x1')).sort((a, b) => a - b)
      .map((x) => (heads.some((h) => x > h && x < h + HEAD / 2) ? 'up' : 'down'));
  });
};

const rest = (length) => ({ length, hidden: true });
const low = { staffShift: 1 };
const high = { staffShift: -1 };
/** Eighths under one beam; a string of pitches is a chord. */
const beamed = (pitches, extra = {}) => pitches.map((p, i) => {
  const beam = i === 0 ? 'start' : i === pitches.length - 1 ? 'end' : 'continue';
  return p.split(' ').map((pitch) => ({ pitch, length: '1/8', beam, ...extra }));
});
const treble = (notes, more = []) => ({ timeSignature: [4, 4], voices: [{ id: 'a', staff: 's', clef: 'treble', keySignature: 'C', notes }, ...more] });
const piano = (right, left) => ({
  timeSignature: [4, 4],
  staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
  voices: [
    { id: 'r', staff: 'r', part: 'P1', clef: 'treble', keySignature: 'C', notes: right },
    { id: 'l', staff: 'l', part: 'P1', clef: 'bass', keySignature: 'C', notes: left },
  ],
});
const all = (n, side) => Array(n).fill(side);

describe('stem direction of a beam whose outermost notes balance (middle line B4)', () => {
  test.each([
    ['most notes low', ['C5', 'A4', 'A4', 'B4'], 'up'],
    ['most notes high', ['A4', 'C5', 'C5', 'B4'], 'down'],
    ['all balanced', ['C5', 'B4', 'A4'], 'down'],
    ['as many low as high, though the low ones lie farther off', ['G4', 'G4', 'C5', 'D5'], 'down'],
    ['more low than high, though their distances add up to nothing', ['A4', 'D5', 'A4', 'D5', 'G4'], 'up'],
    ['the inner heads of a chord count', ['B4', 'G4 A4 D5'], 'up'],
    ['the farthest note still decides when they do not balance', ['E5', 'A4', 'A4', 'G4', 'A4', 'A4'], 'down'],
  ])('%s', (_, pitches, side) => {
    expect(stems(treble([...beamed(pitches), rest('1/4')]))).toEqual([all(pitches.length, side)]);
  });

  test('a stated stem and a voice role still win', () => {
    const [[first], ...others] = beamed(['C5', 'A4', 'A4', 'B4']);
    expect(stems(treble([{ ...first, stem: 'down' }, ...others, rest('1/2')]))).toEqual([all(4, 'down')]);
    const upper = { id: 'u', staff: 's', clef: 'treble', keySignature: 'C', notes: [{ pitch: 'G5', length: '1/1' }] };
    const two = treble([...beamed(['C5', 'A4', 'A4', 'B4']), rest('1/2')]);
    two.voices.unshift(upper);
    expect(stems(two)).toEqual([all(4, 'down')]);
  });

  test('a single chord that balances keeps its stem down', () => {
    expect(stems(treble([['F4', 'A4', 'E5'].map((pitch) => ({ pitch, length: '1/4' })), rest('1/2')]))).toEqual([['down']]);
  });
});

describe('stem direction of a voice printed wholly on the other staff', () => {
  test('from the staff above up, from the one below down, against the pitch', () => {
    const fromAbove = [...beamed(['F3', 'A3'], low), { pitch: 'A3', length: '1/4', ...low }, rest('1/2')];
    expect(stems(piano(fromAbove, [rest('1/1')]))).toEqual([[], all(3, 'up')]);
    const fromBelow = [...beamed(['E4', 'G4'], high), { pitch: 'G4', length: '1/4', ...high }, rest('1/2')];
    expect(stems(piano([rest('1/1')], fromBelow))).toEqual([all(3, 'down'), []]);
  });

  test('a stated stem wins', () => {
    const [[first], second] = beamed(['F3', 'A3'], low);
    expect(stems(piano([{ ...first, stem: 'down' }, second, rest('1/2')], [rest('1/1')]))).toEqual([[], all(2, 'down')]);
  });

  test('the staff\'s own notes under it take the other side, before and after it their pitch decides', () => {
    const left = [{ pitch: 'G2', length: '1/4' }, { pitch: 'B2', length: '1/4' }, { pitch: 'G2', length: '1/2' }];
    const right = [rest('1/4'), ...beamed(['A3', 'C4'], low), rest('1/2')];
    for (const width of [300, 1000]) expect(stems(piano(right, left), width)).toEqual([[], ['up', 'down', 'up', 'up', 'up']]);
  });

  test('a beam of the staff that is only partly under the visitor turns as one', () => {
    const left = [...beamed(['G2', 'A2', 'G2', 'A2']), rest('1/2')];
    const right = [rest('1/4'), ...beamed(['A3', 'C4'], low), rest('1/2')];
    expect(stems(piano(right, left))[1].filter((side) => side === 'down')).toHaveLength(4);
  });
});
