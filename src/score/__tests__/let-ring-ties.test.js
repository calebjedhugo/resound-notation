/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const WIDTHS = [375, 700, 1200];
const ring = { letRing: true };
const note = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const rest = (length, extra = {}) => ({ rest: true, length, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })) });
const chord = (pitches, length, extra) => pitches.map((pitch) => note(pitch, length, extra));

const draw = (score, width = 700, lineBreaks = [0]) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks }).toSvg(score, width);
  const at = (css) => [...div.querySelectorAll(css)].map((el) => ({ x: Number(el.getAttribute('x')), y: Number(el.getAttribute('y')) })).sort((a, b) => a.x - b.x);
  const ties = [...div.querySelectorAll('.tie')].map((el) => {
    const d = el.getAttribute('d');
    const parts = d.split('M').slice(1).map((p) => p.match(/-?[\d.]+/g).map(Number)).map((v) => ({ x0: v[0], x1: v[6], up: v[3] < v[1] }));
    return { d, parts, x0: parts[0].x0, x1: parts[parts.length - 1].x1, up: parts[0].up };
  });
  const barlines = [...div.querySelectorAll('.barlines line')].map((el) => Number(el.getAttribute('x1'))).sort((a, b) => a - b);
  return { ties, barlines, heads: at('.note-head'), rests: at('.rest'), digits: at('.time-digit') };
};

describe('a let-ring tie into the same note', () => {
  const both = (make) => [make({ letRing: true }, {}), make({ tie: 'start' }, { tie: 'stop' })];

  test.each([
    ['in its bar', (a, z) => song([note('A4', '1/2', a), note('A4', '1/2', z)])],
    ['over the barline', (a, z) => song([note('D5', '1/1', a), note('D5', '1/2', z), rest('1/2')])],
    ['over a new meter', (a, z) => song([note('B4', '1/1', a), { timeSignature: [3, 2] }, note('B4', '3/2', z)])],
    ['for a whole chord', (a, z) => song([chord(['F4', 'A4', 'E5'], '1/1', a), chord(['F4', 'A4', 'E5'], '1/1', z)])],
  ])('is drawn as a whole tie: %s', (_, make) => {
    for (const width of WIDTHS) {
      const [rung, tied] = both(make).map((s) => draw(s, width).ties.map((t) => t.d));
      expect(rung.length).toBeGreaterThan(0);
      expect(rung).toEqual(tied);
    }
  });

  test('over a line break it has two halves', () => {
    expect(draw(song([note('A4', '1/1', ring), note('A4', '1/1')]), 700, [0, 1]).ties).toHaveLength(2);
  });

  test('the same line of the staff is enough, unless a sign tells the notes apart', () => {
    // The barline has cancelled the sharp: nothing is printed at the second note.
    const { ties: [plain], heads } = draw(song([note('C#5', '1/1', ring), note('C5', '1/1')]));
    expect(plain.x1).toBeGreaterThan(heads[1].x);
    const signed = draw(song([note('C#5', '1/2', ring), note('C5', '1/2')]));
    expect(signed.ties[0].x1).toBeLessThan(signed.heads[1].x - 20);
  });

  test('of two voices each keeps to its own notes', () => {
    const { ties: [tie], heads } = draw(song(
      [note('A4', '1/1', { stem: 'up', ...ring }), note('B4', '1/2', { stem: 'up' }), note('B4', '1/2', { stem: 'up' })],
      [note('C4', '1/1', { stem: 'down' }), note('A4', '1/2', { stem: 'down' }), note('A4', '1/2', { stem: 'down' })],
    ));
    expect(tie.x1).toBeLessThan(Math.min(...heads.filter((h) => h.x > tie.x0 + 20).map((h) => h.x)));
  });
});

describe('a let-ring tie at the end of a bar', () => {
  test.each([
    ['another note', [note('E5', '1/1')]],
    ['a rest', [rest('1/4'), note('A4', '1/4'), note('A4', '1/2')]],
    ['a whole bar of rest', [rest('1/1')]],
  ])('goes over the barline, and ends before %s', (_, next) => {
    for (const width of WIDTHS) {
      const { ties: [tie], barlines, heads, rests } = draw(song([rest('1/2'), note('A4', '1/2', ring), ...next]), width);
      expect(tie.x1).toBeGreaterThan(barlines[0] + 6);
      expect(tie.x1).toBeLessThan(barlines[0] + 60);
      expect(tie.x1).toBeLessThan(Math.min(...[...heads, ...rests].map((h) => h.x).filter((x) => x > barlines[0])) - 4);
    }
  });

  test('stops at the barline where the line ends', () => {
    const { ties, barlines } = draw(song([note('A4', '1/1', ring), note('E5', '1/1')]), 700, [0, 1]);
    expect(ties).toHaveLength(1);
    expect(ties[0].x1).toBeLessThan(Math.max(...barlines));
  });

  test('goes past a new meter only if enough of it shows there', () => {
    for (const next of [rest('3/2'), note('E5', '3/2')]) {
      const { ties: [tie], barlines } = draw(song([note('B4', '1/1', ring), { timeSignature: [3, 2] }, next]));
      if (tie.parts.length > 1) expect(tie.parts[1].x1 - tie.parts[1].x0).toBeGreaterThan(15);
      else expect(tie.x1).toBeLessThan(barlines[0] + 1);
    }
  });

  test.each([['a rest', rest('3/2')], ['another note', note('E5', '3/2')]])('goes on behind a large meter to %s', (_, next) => {
    const large = { ...song([note('B4', '1/1', ring), { timeSignature: [3, 2] }, next]), timeDisplay: 'large' };
    for (const width of WIDTHS) {
      const { ties: [tie], barlines, heads, rests } = draw(large, width);
      expect(tie.parts).toHaveLength(1);
      expect(tie.x1).toBeGreaterThan(barlines[0] + 80);
      expect(tie.x1).toBeLessThan((heads[1] || rests[0]).x - 4);
    }
  });

  test('the rests and later notes of the other voice do not stop it', () => {
    const { ties: [tie], barlines } = draw(song(
      [note('E5', '1/4', { stem: 'up' }), note('E5', '1/4', { stem: 'up' }), rest('1/4'), note('E5', '1/4', { stem: 'up' }), rest('1/1')],
      [note('E4', '1/2', { stem: 'down', ...ring }), rest('1/2', { hidden: true }), rest('1/1', { hidden: true })],
    ));
    expect(tie.up).toBe(false);
    expect(tie.x1).toBeGreaterThan(barlines[0]);
  });
});

test('ties that ring on from one chord end together', () => {
  // The sign of the next note stands in the way of the middle one only.
  for (const width of WIDTHS) {
    const { ties } = draw(song([[note('B3', '1/2', ring), note('G4', '1/2', ring), note('F5', '1/2', ring)], note('G#4', '1/2')]), width);
    expect(ties).toHaveLength(3);
    ties.forEach((t) => expect(t.x1).toBeCloseTo(ties[0].x1, 1));
  }
});

describe('ties that ring on in both hands of a keyboard', () => {
  const hands = (right, left) => ({
    timeSignature: [4, 4],
    voices: [['r', 'treble', right], ['l', 'bass', left]].map(([id, clef, notes]) => ({ id, staff: id, clef, keySignature: 'C', notes })),
    staffGroups: [{ voiceIds: ['r', 'l'], type: 'brace' }],
  });

  test.each([
    ['a sign after the barline', [note('F#3', '1/1')]],
    ['a clef before it', [{ clef: 'treble' }, note('G4', '1/1')]],
  ])('end together, though %s stops those of one hand', (_, next) => {
    for (const width of WIDTHS) {
      const { ties } = draw(hands([note('C4', '1/1', ring), rest('1/1')], [chord(['F2', 'C3'], '1/1', ring), ...next]), width);
      expect(ties).toHaveLength(3);
      ties.forEach((t) => expect(t.x1).toBeCloseTo(ties[0].x1, 1));
    }
  });

  test('keep their own ends if they do not strike together', () => {
    const { ties, barlines } = draw(hands([note('C4', '1/1', ring), rest('1/1')], [note('C3', '1/2', ring), rest('1/2'), note('F3', '1/1')]));
    const [short, long] = ties.map((t) => t.x1).sort((a, b) => a - b);
    const bar = barlines.find((x) => x > 100);
    expect(short).toBeLessThan(bar - 40);
    expect(long).toBeGreaterThan(bar);
  });
});
