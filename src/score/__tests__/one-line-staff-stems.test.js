/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const WIDTHS = [375, 1000];
const LINE = 40; // the one line of a staff, from its top
const hit = (length = '1/4', extra = {}) => ({ unpitched: 'E4', length, ...extra });
const rest = (length) => ({ length });
const part = (id, notes, extra = {}) => ({
  id, staff: id, clef: 'percussion', lines: 1, notes, ...extra,
});
const song = (...voices) => ({ timeSignature: [4, 4], voices });

/** The way of each stem on each staff, from left to right, and the drawing. */
function draw(music, width = 1000) {
  const el = document.createElement('div');
  el.innerHTML = `<svg>${new ScoreRenderer().setSong(music).layout(width).body}</svg>`;
  const num = (node, key) => Number(node.getAttribute(key));
  const ways = [...el.querySelectorAll('.staff')].map((staff) => [...staff.querySelectorAll('.note-stem')]
    .sort((a, b) => num(a, 'x1') - num(b, 'x1'))
    .map((s) => (num(s, 'y1') + num(s, 'y2') < 2 * LINE ? 'up' : 'down')));
  return { el, ways };
}
const allWays = (music, width) => draw(music, width).ways.flat();

describe('stems on staves of one line', () => {
  test.each(WIDTHS)('go the way the song states for others there, in every part, at %i px', (width) => {
    const music = song(
      part('drum', [hit('1/4', { stem: 'up' }), hit(), hit('1/2'), hit('1/8', { beam: 'start' }), hit('1/8', { beam: 'end' }), hit('1/2'), hit()]),
      part('cymbal', [hit('1/2'), hit('1/2'), hit('1/4'), rest('1/4'), hit('1/2')]),
    );
    const ways = allWays(music, width);
    expect(ways).toHaveLength(11);
    expect(new Set(ways)).toEqual(new Set(['up']));
  });

  test('take their marks, ties and grace slurs to the other side', () => {
    const { el } = draw(song(part('drum', [
      hit('1/4', { stem: 'up' }), hit('1/4', { articulation: 'accent' }), hit('1/2', { grace: { unpitched: 'E4', length: '1/8', slur: true } }),
      hit('1/1', { articulation: 'accent' }),
    ])));
    const marks = [...el.querySelectorAll('.articulation')];
    expect(marks).toHaveLength(2);
    marks.forEach((m) => expect(m.getAttribute('href')).toBe('#rs-accentBelow'));
  });

  test('go down without a word from the song, or where it states both ways', () => {
    expect(allWays(song(part('drum', [hit(), hit(), hit('1/2')])))).toEqual(['down', 'down', 'down']);
    expect(allWays(song(part('drum', [hit('1/4', { stem: 'up' }), hit('1/4', { stem: 'down' }), hit('1/2')])))).toEqual(['up', 'down', 'down']);
    expect(allWays(song(part('drum', [hit('1/4', { stem: 'up' }), hit('1/4'), hit('1/2')]), part('cymbal', [hit('1/2', { stem: 'down' }), hit('1/2')]))).filter((w) => w === 'up')).toHaveLength(1);
  });

  test('do not follow those of staves with five lines, nor of notes off the line', () => {
    const five = part('toms', [hit('1/2', { stem: 'up' }), hit('1/2', { stem: 'up' })], { lines: 5 });
    expect(allWays(song(part('drum', [hit('1/2'), hit('1/2')]), five)).slice(0, 2)).toEqual(['down', 'down']);
    expect(allWays(song(part('drum', [hit('1/2', { unpitched: 'C4', stem: 'up' }), hit('1/2')])))).toEqual(['up', 'down']);
  });

  test('leave two voices on one staff their sides', () => {
    const music = song(
      part('drum', [hit('1/2', { stem: 'up' }), hit('1/2')]),
      part('high', [hit('1/2', { unpitched: 'F4' }), hit('1/2', { unpitched: 'F4' })], { staff: 'pair' }),
      part('low', [hit('1/2'), hit('1/2')], { staff: 'pair' }),
    );
    expect(allWays(music).slice(2).filter((w) => w === 'down')).toHaveLength(2);
  });
});
