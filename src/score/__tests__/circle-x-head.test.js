import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const SP = 20;
const num = (tag, name) => Number(new RegExp(` ${name}="([-\\d.]+)"`).exec(tag)[1]);

function draw(note, width = 600) {
  const notes = [{ notehead: 'circle-x', ...note }, { length: '1/2' }];
  const song = { timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes: note.length === '1/1' ? notes.slice(0, 1) : notes }] };
  const { body } = new ScoreRenderer({ scale: 1 }).setSong(song).layout(width);
  const all = (re) => [...body.matchAll(re)].map((m) => m[0]);
  const [head] = all(/<use [^>]*class="note-head"[^>]*>/g);
  const name = /#rs-([^"]+)"/.exec(head)[1];
  const b = box(name);
  const [x, y] = [num(head, 'x'), num(head, 'y')];
  return {
    all, name, x0: x + b.x0, x1: x + b.x1, y, top: y + b.y0, bottom: y + b.y1,
  };
}

test.each(['1/8', '1/4', '1/2', '1/1'])('a circled x of %s is 1.5 spaces wide and high, centred on its line', (length) => {
  const h = draw({ pitch: 'B4', length });
  expect((h.x1 - h.x0) / SP).toBeCloseTo(1.5, 1);
  expect((h.bottom - h.top) / SP).toBeCloseTo(1.5, 1);
  expect((h.top + h.bottom) / 2).toBeCloseTo(40);
});

test('halves and wholes share one drawing', () => {
  expect(draw({ pitch: 'B4', length: '1/2' }).name).toBe(draw({ pitch: 'B4', length: '1/1' }).name);
});

test.each([['up', 'E4'], ['down', 'F5']])('the stem %s stands on the edge of the circle', (stem, pitch) => {
  const h = draw({ pitch, length: '1/2', stem });
  const x = num(h.all(/<line [^>]*class="note-stem"[^>]*>/g)[0], 'x1');
  expect(Math.abs(x - (stem === 'up' ? h.x1 : h.x0))).toBeLessThan(0.1 * SP);
});

test('marks are centred on the circle and stand clear of it', () => {
  for (const length of ['1/2', '1/1']) {
    const h = draw({ pitch: 'F5', length, articulation: 'accent' });
    const [accent] = h.all(/<use href="#rs-accentAbove"[^>]*>/g);
    const b = box('accentAbove');
    expect(num(accent, 'x') + (b.x0 + b.x1) / 2).toBeCloseTo((h.x0 + h.x1) / 2, 0);
    expect(num(accent, 'y') + b.y1).toBeLessThan(h.top);
  }
});

test('a dot stands right of the circle, and a tie outside it', () => {
  const h = draw({ pitch: 'E4', length: '1/2', dotted: true });
  const [dot] = h.all(/<use [^>]*augmentation-dot[^>]*>/g);
  expect(num(dot, 'x')).toBeGreaterThan(h.x1 + 3);
  const t = draw({ pitch: 'E4', length: '1/2', letRing: true });
  const [, y] = /class="tie" d="M[-\d.]+ ([-\d.]+)/.exec(t.all(/<path class="tie"[^>]*>/g)[0]);
  expect(Number(y)).toBeGreaterThan(t.bottom + 2);
});

test('a plain x is taller than wide, and ring and strokes are not thinner than those of a printed page', () => {
  const { x0, x1, top, bottom } = draw({ pitch: 'B4', length: '1/4', notehead: 'x' });
  expect((x1 - x0) / SP).toBeCloseTo(1.08, 1);
  expect((bottom - top) / SP).toBeCloseTo(1.24, 1);
  const outline = (notehead) => new RegExp(`id="rs-${draw({ pitch: 'B4', length: '1/4', notehead }).name}"[^>]* d="([^"]+)"`).exec(new ScoreRenderer().toSvg({ timeSignature: [1, 4], voices: [{ clef: 'treble', keySignature: 'C', notes: [{ pitch: 'B4', length: '1/4', notehead }] }] }, 400))[1];
  const [, outer, inner] = /A(\d+) .*?ZM\S+ \S+A(\d+) /.exec(outline('circle-x')).map(Number);
  expect((outer - inner) / 250).toBeCloseTo(0.12, 2);
  const [, from, to] = /^M0 -([\d.]+)V-([\d.]+)L/.exec(outline('x')).map(Number);
  expect((from - to) / Math.SQRT2 / 250).toBeCloseTo(0.146, 2); // a stroke at 45 degrees, cut upright
});

test('the strokes of a breve are two spaces tall, so that those of a fifth join, and marks stand clear of them', () => {
  const notes = [['G4', 'D5'].map((pitch) => ({ pitch, length: '2/1', articulation: 'accent' }))];
  const { body } = new ScoreRenderer().setSong({ timeSignature: [8, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }] }).layout(600);
  const ink = (cls) => [...body.matchAll(new RegExp(`<use [^>]*class="${cls}"[^>]*>`, 'g'))].map(([use]) => {
    const b = box(/#rs-([^"]+)"/.exec(use)[1]);
    return { y0: num(use, 'y') + b.y0, y1: num(use, 'y') + b.y1 };
  }).sort((a, b) => a.y0 - b.y0);
  const [upper, lower] = ink('note-head');
  expect((upper.y1 - upper.y0) / SP).toBeCloseTo(2, 1);
  expect(lower.y0 - upper.y1).toBeLessThan(1);
  const [accent] = ink('articulation');
  expect(accent.y1 < upper.y0 || accent.y0 > lower.y1).toBe(true);
});

test.each([375, 1000])('an accent and a tie stand beyond the strokes of a breve, not beside them, at %i px', (width) => {
  for (const pitch of ['C4', 'B3', 'G4']) {
    const song = (extra) => ({ timeSignature: [8, 4], voices: [{ clef: 'treble', keySignature: 'C', notes: [{ pitch, length: '2/1', stem: 'up', ...extra }, { pitch, length: '2/1' }] }] });
    const body = (extra) => new ScoreRenderer().setSong(song(extra)).layout(width).body;
    const ink = (svg, cls, edge) => { const [use] = new RegExp(`<use [^>]*class="${cls}"[^>]*>`).exec(svg); return num(use, 'y') + box(/#rs-([^"]+)"/.exec(use)[1])[edge]; };
    const accented = body({ articulation: 'accent' });
    const above = /accentAbove/.test(accented);
    const white = above ? ink(accented, 'note-head', 'y0') - ink(accented, 'articulation', 'y1') : ink(accented, 'articulation', 'y0') - ink(accented, 'note-head', 'y1');
    expect(white / SP).toBeGreaterThan(0.35);
    const tied = body({ tie: 'start' });
    const [, y0, y1] = /class="tie" d="M[-\d.]+ ([-\d.]+)C[-\d.]+ ([-\d.]+)/.exec(tied).map(Number);
    const [top, bottom] = [ink(tied, 'note-head', 'y0'), ink(tied, 'note-head', 'y1')];
    expect(y1 < y0 ? top - y0 : y0 - bottom).toBeGreaterThan(2);
  }
});
