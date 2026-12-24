/** Equal notes in one run stand at equal distances, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';

const run = (count, length, extra = {}) => Array.from({ length: count }, () => ({ pitch: 'C5', length, ...extra }));
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices });
const swap = (notes, i, note) => notes.map((n, k) => (k === i ? { ...n, ...note } : n));
const ratio = (list) => Math.max(...list) / Math.min(...list);

/** All bars on one line of this width: the drawing, its scale, and the gaps between the noteheads of a staff. */
function draw(source, width) {
  const { body } = new ScoreRenderer({ lineBreaks: [0] }).setSong(source).layout(width);
  const xs = [...new Set([...body.matchAll(/<use href="#rs-notehead\w+" x="([\d.-]+)"/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  return { body, xs, gaps: xs.slice(1).map((x, i) => x - xs[i]) };
}

test.each([300, 340, 1000])('an accidental opens the whole run at %i px, not one gap', (width) => {
  const notes = [...run(1, '1/2'), ...swap(run(4, '1/16'), 2, { pitch: 'C#5' }), ...run(1, '1/4')];
  const { gaps } = draw(song(voice([...notes, ...run(4, '1/4')])), width);
  expect(ratio(gaps.slice(1, 4))).toBeLessThan(1.05);
});

const grace = { grace: [{ pitch: 'D#5', length: '1/8' }] };

test('a grace note in a short beam opens all of it', () => {
  const bars = (extra) => draw(song(voice([{ tuplet: [5, 4], notes: swap(run(5, '1/16'), 4, extra) }, ...run(3, '1/4'), ...run(4, '1/4')])), 900).gaps;
  const [plain, crowded] = [bars({}), bars(grace)];
  for (const i of [0, 1, 2, 4]) expect(crowded[i] / plain[i]).toBeGreaterThan(1.3);
});

test('a tie from a long note finds its room over the notes that move under it', () => {
  const long = (extra) => voice([...run(1, '1/2', { pitch: 'E5', stem: 'up', ...extra }), ...run(1, '1/2', { pitch: 'E5', stem: 'up' })], { staff: 's' });
  const moving = voice(run(16, '1/16', { pitch: 'E4', stem: 'down' }), { staff: 's' });
  const free = draw(song(long({}), moving), 520);
  const tied = draw(song(long({ tie: 'start' }), moving), 520);
  expect(tied.xs).toEqual(free.xs);
});

test('ledger lines of neighbouring notes keep a quarter space between them', () => {
  const notes = [...run(8, '1/32', { pitch: 'C6' }), ...run(3, '1/4')];
  const { gaps } = draw(song(voice([...notes, ...notes])), 520);
  const head = 23.6; // a black notehead; each ledger line reaches 7 past it on both sides
  for (const gap of gaps.slice(0, 7)) expect(gap - head - 14).toBeGreaterThan(4.5);
});

test('a long run opens a little for one crowded grace note, and does not swell', () => {
  const bars = (extra) => draw(song(voice([...swap(run(16, '1/16'), 9, extra), ...run(4, '1/4')])), 900).gaps;
  const [plain, crowded] = [bars({}), bars(grace)];
  expect(crowded[2] / plain[2]).toBeLessThan(1.3);
  expect(crowded[8] / crowded[2]).toBeLessThan(1.8);
});
