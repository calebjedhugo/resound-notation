/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const n16 = (pitch, extra = {}) => ({ pitch, length: '1/16', ...extra });
const r16 = (extra = {}) => ({ length: '1/16', ...extra });
const q = (pitch) => ({ pitch, length: '1/4' });
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });

const draw = (song, width = 900) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const num = (el, a) => Number(el.getAttribute(a));
  const beams = [...div.querySelectorAll('.beam')].map((el) => {
    const [x0, y0, x1, y1, h] = el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const at = (x, dy) => y0 + dy + ((y1 - y0) * (x - x0)) / (x1 - x0);
    return { x0, x1, length: x1 - x0, top: (x) => at(x, Math.min(0, h)), bottom: (x) => at(x, Math.max(0, h)) };
  });
  const rests = [...div.querySelectorAll('.rest')].map((el) => {
    const b = box(el.getAttribute('href').replace('#rs-', ''));
    return { x: num(el, 'x'), y: num(el, 'y'), x0: num(el, 'x'), x1: num(el, 'x') + b.x1, top: num(el, 'y') + b.y0, bottom: num(el, 'y') + b.y1 };
  }).sort((a, b) => a.x - b.x);
  const heads = [...div.querySelectorAll('.note-head')].map((el) => ({ x: num(el, 'x'), y: num(el, 'y') }));
  const stems = [...div.querySelectorAll('.note-stem')].map((el) => ({ x: num(el, 'x1'), top: Math.min(num(el, 'y1'), num(el, 'y2')), bottom: Math.max(num(el, 'y1'), num(el, 'y2')) }));
  return { beams, rests, heads, stems };
};
/** Space between a rest and the nearest beam ink in its column. */
const gapToBeams = (rest, beams) => Math.min(...beams.filter((b) => b.x0 < rest.x1 && b.x1 > rest.x0).map((b) => {
  const xs = [Math.max(b.x0, rest.x0), Math.min(b.x1, rest.x1)];
  return Math.max(rest.top - Math.max(...xs.map(b.bottom)), Math.min(...xs.map(b.top)) - rest.bottom);
}));
const beamed = (a, b, mid = r16({ beam: 'continue' })) => ({
  timeSignature: [4, 4], voices: [voice([n16(a, { beam: 'start' }), mid, n16(b, { beam: 'end' }), r16(), q('B4'), q('B4'), q('B4')])],
});

describe('a rest inside a beam', () => {
  test('breaks the second beam into a forward and a backward hook', () => {
    const { beams, rests } = draw(beamed('E4', 'E4'));
    expect(beams).toHaveLength(3);
    const [main, left, right] = [...beams].sort((a, b) => b.length - a.length || a.x0 - b.x0);
    expect(left.x0).toBeCloseTo(main.x0, 1);
    expect(right.x1).toBeCloseTo(main.x1, 1);
    expect(left.x1).toBeLessThan(rests[0].x0);
    expect(right.x0).toBeGreaterThan(rests[0].x1);
  });

  test('keeps the second beam between the notes on one side of it', () => {
    const notes = [n16('E4', { beam: 'start' }), n16('E4', { beam: 'continue' }), r16({ beam: 'continue' }), n16('E4', { beam: 'end' })];
    const { beams, rests } = draw({ timeSignature: [4, 4], voices: [voice([...notes, q('B4'), q('B4'), q('B4')])] });
    expect(beams).toHaveLength(3);
    const [, pair, hook] = [...beams].sort((a, b) => b.length - a.length);
    expect(pair.x1).toBeLessThan(rests[0].x0);
    expect(hook.x0).toBeGreaterThan(rests[0].x1);
  });

  test('a middle note after the rest hooks back into its own beat', () => {
    const notes = [n16('E4', { beam: 'start' }), r16({ beam: 'continue' }), r16({ beam: 'continue' }), n16('E4', { beam: 'continue' }), { pitch: 'E4', length: '1/8', beam: 'end' }];
    const { beams, stems } = draw({ timeSignature: [4, 4], voices: [voice([...notes, { length: '1/8' }, q('B4'), q('B4')])] });
    const middle = [...new Set(stems.map((s) => s.x))].sort((a, b) => a - b)[1];
    const hook = beams.filter((b) => b.length < 30).find((b) => Math.abs(b.x1 - middle) < 2);
    expect(hook).toBeDefined();
  });

  test.each(WIDTHS)('stands clear of the beam and its hooks at %i px', (width) => {
    for (const [a, b] of [['E4', 'E4'], ['C4', 'C4'], ['D5', 'D5'], ['C6', 'C6'], ['A5', 'G5'], ['F4', 'D4']]) {
      const { beams, rests } = draw(beamed(a, b), width);
      expect(gapToBeams(rests[0], beams)).toBeGreaterThanOrEqual(7.9);
      expect((rests[0].y - 40) % 20).toBeCloseTo(0, 5); // whole spaces only
    }
  });

  test('stays in the middle of the staff when the beam is far enough away', () => {
    const { rests } = draw(beamed('B4', 'B4'));
    expect(rests[0].y).toBe(40);
  });

  test.each(WIDTHS)('with a second voice below, the beam clears the rest instead at %i px', (width) => {
    const song = beamed('E4', 'E4');
    song.voices.push(voice([{ pitch: 'C4', length: '1/1' }], { staff: 0 }));
    song.voices[0].staff = 0;
    const { beams, rests, heads } = draw(song, width);
    expect(gapToBeams(rests[0], beams)).toBeGreaterThanOrEqual(7.9);
    expect(rests[0].bottom).toBeLessThan(Math.max(...heads.map((h) => h.y)) - 10);
  });
});

describe('a rest with a given position', () => {
  const measure = (first, second) => `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    ${first}<backup><duration>4</duration></backup>${second}</measure></part></score-partwise>`;
  const rest = (at) => `<note><rest><display-step>${at[0]}</display-step><display-octave>${at[1]}</display-octave></rest><duration>1</duration><voice>1</voice><type>quarter</type></note>`;
  const note = (at, dur, type, v, stem = '') => `<note><pitch><step>${at[0]}</step><octave>${at[1]}</octave></pitch><duration>${dur}</duration><voice>${v}</voice><type>${type}</type>${stem && `<stem>${stem}</stem>`}</note>`;
  const quarters = ['G5', 'G5', 'G5'].map((p) => note(p, 1, 'quarter', 1, 'up')).join('');
  const render = (first, second, width) => draw(importMusicXml(measure(first, second)).song, width);

  test.each(WIDTHS)('moves off the other voice\'s note at %i px', (width) => {
    for (const at of ['C5', 'B4', 'E5']) {
      const { rests, heads } = render(rest(at) + quarters, note('B4', 4, 'whole', 2), width);
      const whole = heads.find((h) => h.y === 40);
      expect(whole.y - 10 - rests[0].bottom).toBeGreaterThanOrEqual(2);
    }
  });

  test('stays put when nothing is in its way', () => {
    const { rests } = render(rest('A5') + quarters, note('C4', 4, 'whole', 2), 900);
    expect(rests[0].y).toBe(-20);
  });

  test('beside a stem alone it moves right and keeps its height', () => {
    const high = ['A3', 'A3', 'A3'].map((p) => note(p, 1, 'quarter', 1, 'up')).join('');
    const { rests, stems } = render(rest('A3') + high, note('A4', 2, 'half', 2, 'down') + note('A4', 2, 'half', 2, 'down'), 900);
    const down = stems.reduce((a, b) => (b.x < a.x ? b : a));
    expect(down.bottom).toBeGreaterThan(rests[0].top);
    expect(rests[0].x0).toBeGreaterThan(down.x + 3);
  });

  test('the layout is the same when it is made again', () => {
    const r = new ScoreRenderer().setSong(importMusicXml(measure(rest('C5') + quarters, note('B4', 4, 'whole', 2))).song);
    const first = r.layout(900).body;
    r.layout(375);
    expect(r.layout(900).body).toBe(first);
  });
});
