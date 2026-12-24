import { ScoreRenderer } from '../ScoreRenderer.js';

const SP = 20;
const num = (tag, name) => Number(new RegExp(` ${name}="([-\\d.]+)"`).exec(tag)[1]);

/** The one bar of a song whose first note has these graces, in staff coordinates. */
function draw(grace, main = { pitch: 'C5', length: '1/4' }, width = 700) {
  const song = {
    timeSignature: [4, 4],
    voices: [{ clef: 'treble', keySignature: 'C', notes: [{ ...main, grace }, { length: '1/4' }, { length: '1/2' }] }],
  };
  const { body } = new ScoreRenderer({ scale: 1 }).setSong(song).layout(width);
  const [note] = /<g class="note"[\s\S]*?<\/g>/.exec(body);
  const lines = [...note.matchAll(/<line [^>]*>/g)].map(([tag]) => ({
    x1: num(tag, 'x1'), y1: num(tag, 'y1'), x2: num(tag, 'x2'), y2: num(tag, 'y2'), slash: tag.includes('class="grace-slash"'), own: tag.includes('note-stem'),
  }));
  return {
    body,
    slashes: lines.filter((l) => l.slash),
    stems: lines.filter((l) => !l.slash && !l.own && l.x1 === l.x2),
  };
}
const slashed = (pitch, length, more) => ({ pitch, length, type: 'acciaccatura', ...more });
const at = (s, x) => s.y1 + ((s.y2 - s.y1) * (x - s.x1)) / (s.x2 - s.x1);

describe('the slash of a single grace note', () => {
  test.each([['up', 'E4', '1/8'], ['up', 'C5', '1/16'], ['down', 'F5', '1/8'], ['down', 'A5', '1/16']])('stem %s: away from the head as it goes right, through stem and flag (%s, %s)', (stem, pitch, length) => {
    const { slashes: [s, ...more], stems: [st] } = draw([slashed(pitch, length, { stem })]);
    expect(more).toHaveLength(0);
    const dir = stem === 'up' ? -1 : 1;
    expect(Math.sign(s.y2 - s.y1)).toBe(dir);
    expect((s.x2 - s.x1) / SP).toBeCloseTo(1.16, 2);
    expect(Math.abs(s.y2 - s.y1) / SP).toBeCloseTo(0.75, 2);
    expect((st.x1 - s.x1) / SP).toBeCloseTo(0.26, 2);
    // All of it lies on the half of the stem at its tip.
    const fromTip = [s.y1, s.y2].map((y) => (dir * (st.y2 - y)) / SP);
    expect(Math.min(...fromTip)).toBeCloseTo(0.45, 2);
    expect(Math.max(...fromTip)).toBeCloseTo(1.2, 2);
  });

  test('only a slashed grace has one', () => {
    expect(draw([{ pitch: 'E4', length: '1/8' }]).slashes).toHaveLength(0);
  });
});

describe('the slash of beamed grace notes', () => {
  test.each([
    ['level', ['C5', 'C5']], ['rising', ['C5', 'A5']], ['falling', ['A5', 'C5']],
  ])('crosses the first stem under a %s beam and comes out above it', (_, pitches) => {
    for (const length of ['1/8', '1/16']) {
      const { slashes: [s, ...more], stems: [first, last] } = draw(pitches.map((p) => slashed(p, length)));
      expect(more).toHaveLength(0);
      expect(s.y2).toBeLessThan(s.y1);
      const strokes = length === '1/8' ? 6 : 15;
      expect(at(s, first.x1)).toBeGreaterThan(first.y2 + (strokes === 6 ? 0 : 6));
      const beam = first.y2 + ((last.y2 - first.y2) * (s.x2 - first.x1)) / (last.x1 - first.x1);
      expect(s.y2).toBeLessThan(beam - 2);
      expect(s.y1).toBeGreaterThan(first.y2 + strokes);
    }
  });
});

test.each([375, 1000])('a mark over the next note keeps clear of it at %i px', (width) => {
  const { body, slashes: [s] } = draw([slashed('A5', '1/8')], { pitch: 'C5', length: '1/4', stem: 'down', articulation: 'accent' }, width);
  const accent = /<use href="#rs-accentAbove"[^>]*>/.exec(body)[0];
  const x = num(accent, 'x');
  expect(x > s.x2 || num(accent, 'y') < s.y2).toBe(true);
});
