/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const small = (pitch, extra = {}) => ({ pitch, type: 'acciaccatura', length: '1/8', ...extra });
const start = { tie: 'start' };
const stop = { tie: 'stop' };
const rest = { length: '1/4' };
const one = (notes) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }] });
/** A chord with its graces, then rests. */
const graced = (grace, pitches, extra = stop) => one([pitches.map((p, i) => q(p, { ...(i ? {} : { grace }), ...extra })), rest, rest, rest]);

const draw = (song, width = 700) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  // Small glyphs stand by their transform, the others by x and y.
  const at = (el) => {
    const [x, y] = (el.getAttribute('transform') || `${el.getAttribute('x')} ${el.getAttribute('y')}`).match(/-?[\d.]+/g).map(Number);
    return { x, y };
  };
  const byX = (a, b) => a.x - b.x || a.y - b.y;
  return {
    waves: (div.innerHTML.match(/wiggleTrill/g) || []).length,
    right: Math.max(...div.querySelector('.staff-lines').getAttribute('d').match(/-?[\d.]+/g).map(Number)),
    graces: [...div.querySelectorAll('.note-head.grace')].map(at).sort(byX),
    heads: [...div.querySelectorAll('.note-head:not(.grace)')].map(at).sort(byX),
    ties: [...div.querySelectorAll('.tie')].map((p) => {
      const v = p.getAttribute('d').match(/-?[\d.]+/g).map(Number);
      return { x: v[0], y: v[1], x1: v[6], up: v[3] < v[1], top: v[1] + 0.75 * (v[3] - v[1]) };
    }).sort(byX),
  };
};
const WIDTHS = [375, 700, 1000];

describe('ties of grace notes', () => {
  test.each(WIDTHS)('from under the grace to under the same note of the chord (%i px)', (width) => {
    const { graces: [g], heads, ties } = draw(graced([small('C5', start)], ['C5', 'E5']), width);
    expect(ties).toHaveLength(1);
    const [tie] = ties;
    expect(tie.up).toBe(false);
    expect(tie.y).toBeGreaterThan(g.y + 14);
    expect(tie.y).toBeLessThan(g.y + 18);
    expect(tie.x).toBeGreaterThan(g.x);
    expect(tie.x1).toBeGreaterThan(heads[0].x - 12);
    expect(tie.x1).toBeLessThan(heads[0].x + 15);
    expect(tie.x1 - tie.x).toBeGreaterThan(15);
  });

  test('each grace of a run reaches its own note, the upper one through the gap of the chord', () => {
    const run = [small('A4', { ...start, beam: 'start' }), small('E5', { ...start, beam: 'end' })];
    const { graces, ties } = draw(graced(run, ['A4', 'E5']));
    expect(ties.map((t) => t.up)).toEqual([false, false]);
    ties.forEach((t, i) => expect(Math.abs(t.y - graces[i].y)).toBeLessThan(18));
    expect(ties[1].top).toBeLessThan(graces[0].y - 10);
  });

  test.each([
    ['a head close below', [small('E5', start)], ['C5', 'E5']],
    ['a tenuto under the grace', [small('D4', { ...start, articulation: 'tenuto' })], ['D4', 'E5']],
  ])('goes above, clear of the stem, over %s', (_, grace, pitches) => {
    for (const width of WIDTHS) {
      const { graces: [g], ties: [tie] } = draw(graced(grace, pitches), width);
      expect(tie.up).toBe(true);
      expect(tie.x).toBeGreaterThan(g.x + 17);
      expect(tie.x1 - tie.x).toBeGreaterThan(20);
    }
  });

  test('every note of a grace chord is tied, and each tie can be seen', () => {
    const lead = { ...small('A4', start), chord: [{ pitch: 'C5', ...start }, { pitch: 'E5', ...start }] };
    for (const width of WIDTHS) {
      const { ties } = draw(graced([lead], ['A4', 'C5', 'E5']), width);
      expect(ties).toHaveLength(3);
      expect(new Set(ties.map((t) => t.y)).size).toBe(3);
      for (const t of ties) expect(t.x1 - t.x).toBeGreaterThan(15);
    }
  });

  test('a grace left to ring reaches the same note, or stops before another one', () => {
    const same = draw(graced([small('A4', { letRing: true })], ['A4', 'E5'], {}));
    expect(same.ties).toHaveLength(1);
    expect(same.ties[0].x1).toBeGreaterThan(same.heads[0].x - 12);
    const other = draw(graced([small('C5', { letRing: true })], ['B4'], {}));
    expect(other.ties).toHaveLength(1);
    expect(other.ties[0].x1).toBeLessThan(other.heads[0].x);
    expect(other.ties[0].x1 - other.ties[0].x).toBeGreaterThan(15);
  });

  test('from a closing grace it stops before the final barline, or goes on to the next bar', () => {
    const last = (extra) => q('B4', { length: '1/1', graceAfter: [small('C5', extra)] });
    const ring = draw(one([last({ letRing: true })]));
    expect(ring.ties).toHaveLength(1);
    expect(ring.ties[0].x1).toBeLessThanOrEqual(ring.right - 18);
    const { heads, ties } = draw(one([last(start), q('C5', { length: '1/1', ...stop })]));
    expect(ties).toHaveLength(1);
    expect(ties[0].x1).toBeGreaterThan(heads[1].x - 12);
  });

  test('it does not carry a trill on to the note after it', () => {
    const waves = (grace) => draw(one([q('C5', { ornament: 'trill', trillLine: 'start' }), q('D5', { trillLine: 'stop', grace: [grace], ...stop }), rest, rest])).waves;
    expect(waves(small('D5', start))).toBe(waves(small('D5')));
  });
});

describe('ties where an 8va starts or ends', () => {
  const notes = (first, second, shift) => {
    const pitch = (p) => `<pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch>`;
    const line = (type) => `<direction><direction-type><octave-shift type="${type}" size="8"/></direction-type></direction>`;
    const note = (p, tie) => `<note>${pitch(p)}<duration>2</duration><tie type="${tie}"/><voice>1</voice><type>half</type></note>`;
    return `<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      ${shift ? line('down') : ''}${note(first, 'start')}${shift ? line('stop') : ''}${note(second, 'stop')}</measure></part></score-partwise>`;
  };
  const read = (...args) => draw(importMusicXml(notes(...args)).song);

  test('notes on the same line, an octave apart in the file, are tied', () => {
    const { heads: [a, b], ties } = read('G6', 'G5', true);
    expect(a.y).toBe(b.y);
    expect(ties).toHaveLength(1);
    expect(ties[0].x1).toBeGreaterThan(b.x - 5);
  });

  test('without the 8va they are not', () => {
    expect(read('G6', 'G5', false).ties).toHaveLength(0);
  });
});
