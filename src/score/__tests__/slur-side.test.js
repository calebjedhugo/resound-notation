/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const start = (side) => ({ slurs: { id: 1, type: 'start', ...(side ? { side } : {}) } });
const stop = { slurs: { id: 1, type: 'stop' } };
const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const s16 = (pitch, beam, extra = {}) => ({ pitch, length: '1/16', beam, ...extra });
const low = { staffShift: 1 };
const rest = (length = '1/2') => ({ length, hidden: true });

/** Slurs and noteheads in the system's own coordinates, left to right. */
const draw = (song, width = 700, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(song, width);
  const num = (el, a) => Number(el.getAttribute(a));
  const dy = (el) => { const m = /translate\([^ ,)]+[ ,]+([-\d.]+)\)/.exec(el.closest('.staff')?.getAttribute('transform') || ''); return m ? Number(m[1]) : 0; };
  return [...div.querySelectorAll('.system')].map((sys) => ({
    heads: [...sys.querySelectorAll('.note-head')].map((h) => ({ x: num(h, 'x') + 12, y: num(h, 'y') + dy(h) })).filter((h) => h.x > 12).sort((a, b) => a.x - b.x),
    stems: [...sys.querySelectorAll('.staff line')].filter((l) => num(l, 'x1') === num(l, 'x2')).map((l) => ({ x: num(l, 'x1'), y0: Math.min(num(l, 'y1'), num(l, 'y2')) + dy(l) })).sort((a, b) => a.x - b.x),
    crossStems: [...sys.querySelectorAll('line')].filter((l) => num(l, 'x1') === num(l, 'x2') && !l.closest('.staff')).map((l) => ({ x: num(l, 'x1'), y0: Math.min(num(l, 'y1'), num(l, 'y2')), y1: Math.max(num(l, 'y1'), num(l, 'y2')) })),
    hairpins: [...sys.querySelectorAll('.hairpin')].map((h) => Math.min(...h.getAttribute('d').match(/-?[\d.]+/g).map(Number).filter((_, i) => i % 2)) + dy(h)),
    slurs: [...sys.querySelectorAll('.slur')].map((p) => {
      const v = p.getAttribute('d').match(/-?[\d.]+/g).map(Number).map((n, i) => (i % 2 ? n + dy(p) : n));
      const at = (t) => [0, 1].map((k) => (1 - t) ** 3 * v[k] + 3 * (1 - t) ** 2 * t * v[2 + k] + 3 * (1 - t) * t * t * v[4 + k] + t ** 3 * v[6 + k]);
      return { up: v[3] + v[5] < v[1] + v[7], xa: v[0], ya: v[1], xz: v[6], yz: v[7], points: Array.from({ length: 41 }, (_, i) => at(i / 40)) };
    }).sort((a, b) => a.xa - b.xa),
  }));
};
const one = (notes, extra = {}) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes, ...extra }] });
const piano = (right, left = [rest('1/1')]) => ({
  timeSignature: [4, 4],
  staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
  voices: [
    { id: 'r', staff: 'r', part: 'P1', clef: 'treble', keySignature: 'C', notes: right },
    { id: 'l', staff: 'l', part: 'P1', clef: 'bass', keySignature: 'C', notes: left },
  ],
});
const meetsHead = (slur, heads) => slur.points.some(([x, y]) => heads.some((h) => ((x - h.x) / 12) ** 2 + ((y - h.y) / 9) ** 2 < 1));

describe('slur side', () => {
  test.each(['above', 'below'])('the side in the song wins over the stems (%s)', (side) => {
    const notes = (p) => [q(p, start(side)), q(p), q(p), q(p, stop)];
    for (const p of ['E4', 'E5']) expect(draw(one(notes(p)))[0].slurs.map((s) => s.up)).toEqual([side === 'above']);
  });

  test('it holds for both halves of a slur broken over two lines, and in a bar with two voices', () => {
    const line = [q('E5'), q('E5'), q('E5', start('below')), q('E5')];
    const next = [q('E5'), q('E5', stop), q('E5'), q('E5')];
    const lines = draw(one([...line, ...next]), 700, { lineBreaks: [0, 1] });
    expect(lines.map((l) => l.slurs.map((s) => s.up))).toEqual([[false], [false]]);
    const two = one([q('G5', start('below')), q('G5', stop), rest()], { id: 'a', staff: 's' });
    two.voices.push({ id: 'b', staff: 's', clef: 'treble', keySignature: 'C', notes: [q('E4'), q('E4'), q('E4'), q('E4')] });
    expect(draw(two)[0].slurs.map((s) => s.up)).toEqual([false]);
  });

  test.each([['over', true], ['under', false]])('MusicXML orientation "%s" reaches the page', (orientation, up) => {
    const note = (slur) => `<note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>${slur ? `<notations><slur number="1" ${slur}/></notations>` : ''}</note>`;
    const { song } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${note(`type="start" orientation="${orientation}"`)}${note()}${note()}${note('type="stop"')}</measure></part></score-partwise>`);
    expect(draw(song)[0].slurs.map((s) => s.up)).toEqual([up]);
  });
});

describe('slurs under a beam between two staves', () => {
  test('notes on one staff keep the slur at their heads, whatever side is stored', () => {
    const song = piano([
      s16('C5', 'start', start('below')), s16('D5', 'continue', stop), s16('C3', 'continue', { ...low, ...start('above') }), s16('D3', 'end', { ...low, ...stop }), rest('1/4'), rest(),
    ]);
    expect(draw(song)[0].slurs.map((s) => s.up)).toEqual([true, false]);
  });

  test('a second voice in the bar does not turn the slur', () => {
    const song = piano([s16('C5', 'start'), s16('C3', 'continue', { ...low, ...start('below') }), s16('E3', 'continue', low), s16('D3', 'end', { ...low, ...stop }), rest('1/4'), rest()]);
    song.voices.push({ id: 'r2', staff: 'r', part: 'P1', clef: 'treble', keySignature: 'C', notes: [q('E4'), q('E4'), q('E4'), q('E4')] });
    const [{ slurs, heads }] = draw(song);
    expect(slurs.map((s) => s.up)).toEqual([false]);
    expect(meetsHead(slurs[0], heads)).toBe(false);
  });

  const down = [s16('C5', 'start', start('below')), s16('A3', 'continue', low), s16('F3', 'continue', low), s16('G3', 'end', { ...low, ...stop })];
  const up = [s16('A3', 'start', { ...low, ...start('above') }), s16('E5', 'continue'), s16('D5', 'continue'), s16('C5', 'end', stop)];
  test.each([['down', down, false], ['up', up, true]])('from hand to hand (%s) it takes the stored side and clears the notes', (_, notes, above) => {
    for (const width of [320, 700, 1100]) {
      const [{ slurs: [s], heads }] = draw(piano([...notes, rest('1/4'), rest()]), width);
      expect(s.up).toBe(above);
      expect(meetsHead(s, heads)).toBe(false);
      for (const h of heads.slice(1, 3)) {
        const near = s.points.reduce((a, b) => (Math.abs(b[0] - h.x) < Math.abs(a[0] - h.x) ? b : a));
        expect(above ? h.y - near[1] : near[1] - h.y).toBeGreaterThan(9);
      }
    }
  });

  test.each([['up', ['A3', 'E5', 'D5', 'C5'], [0], 1], ['down', ['C5', 'F2', 'G2', 'A2'], [1, 2, 3], -1]])('its end at the tip of a stem goes farther than 3 spaces if it must, never past the other end (%s)', (_, pitches, lower, dir) => {
    const side = dir > 0 ? 'above' : 'below';
    const notes = pitches.map((p, i) => s16(p, i ? (i === 3 ? 'end' : 'continue') : 'start', { ...(lower.includes(i) ? low : {}), ...(i ? (i === 3 ? stop : {}) : start(side)) }));
    for (const width of [320, 700, 1100]) {
      const [{ slurs: [s], heads, crossStems }] = draw(piano([...notes, rest('1/4'), rest()]), width);
      const first = crossStems.reduce((a, b) => (Math.abs(b.x - s.xa) < Math.abs(a.x - s.xa) ? b : a));
      const tip = dir > 0 ? first.y0 : first.y1;
      expect(dir * (tip - s.ya)).toBeGreaterThan(60 + 7);
      expect(dir * (s.ya - s.yz)).toBeGreaterThanOrEqual(-0.1);
      expect(meetsHead(s, heads)).toBe(false);
    }
  });

  test.each([['A3', 'G4', 'E4'], ['G3', 'G4', 'E4']])('from %s under %s its start moves by 3 spaces at most, where that clears the notes', (bass, ...upper) => {
    for (const width of [400, 560, 700, 1100]) {
      const run = (...p) => p.map((x, i) => s16(x, i ? (i === p.length - 1 ? 'end' : 'continue') : 'start'));
      const group = [s16(bass, 'start', { ...low, ...start('above') }), ...upper.map((p) => s16(p, 'continue')), s16('C4', 'end', stop)];
      const song = piano([...group, ...run('F4', 'G4', 'A4', 'B4'), ...run('G4', 'F4', 'A4', 'B4', 'A4', 'B4')], [rest(), rest('1/4'), rest('1/8')]);
      // A full line: at their natural distances sixteenths stand too close for 3 spaces to be enough.
      const [{ slurs: [s], heads }] = draw({ ...song, timeSignature: [7, 8] }, width, { lineBreaks: [0] });
      const next = heads.filter((h) => h.x < s.xz + 12).slice(1);
      expect(s.up).toBe(true);
      expect(next).toHaveLength(3);
      expect(meetsHead(s, heads)).toBe(false);
      for (const h of next) {
        const near = s.points.reduce((a, b) => (Math.abs(b[0] - h.x) < Math.abs(a[0] - h.x) ? b : a));
        expect(h.y - near[1]).toBeGreaterThan(12);
      }
    }
  });

  test('a hairpin stays clear of a slur under notes that moved to the lower staff', () => {
    const song = piano([
      s16('C5', 'start'), s16('E2', 'continue', { ...low, ...start('below') }), s16('F2', 'continue', low), s16('E2', 'end', { ...low, ...stop }), rest('1/4'), rest(),
    ], [{ hairpin: 'crescendo', start: true, offset: 0 }, rest('1/2'), { hairpin: 'crescendo', stop: true }, rest('1/2')]);
    const [{ slurs: [s], hairpins }] = draw(song);
    expect(hairpins.length).toBeGreaterThan(0);
    expect(Math.min(...hairpins)).toBeGreaterThan(Math.max(...s.points.map((p) => p[1])));
  });

  test.each([375, 1000])('from a note of the upper voice to a note on the other staff it takes the side in the song, clear of the chord between (%i px)', (width) => {
    const chord = ['E4', 'F3', 'A3', 'C4'].map((pitch) => ({ pitch, length: '1/8', beam: 'start', stem: 'down' }));
    const song = piano([q('B4', { stem: 'up', ...start('above') }), rest('1/4'), rest()]);
    song.voices.splice(1, 0, { id: 'r2', staff: 'r', part: 'P1', clef: 'treble', keySignature: 'C', notes: [chord, { pitch: 'C3', length: '1/8', beam: 'end', ...low, ...stop }, rest('1/4'), rest()] });
    song.staffGroups[0].voiceIds = ['r', 'r2', 'l'];
    const [{ slurs: [s], heads }] = draw(song, width);
    const last = heads[heads.length - 1];
    expect(s.ya).toBeLessThan(heads[0].y);
    expect(s.yz).toBeLessThan(last.y - 40); // at the beam over its last note, not under the note
    expect(meetsHead(s, heads)).toBe(false);
  });
});

describe('grace notes', () => {
  test('a slur above starts at the stem tip and ends over the note', () => {
    const [{ slurs: [s], heads: [note] }] = draw(one([{ ...q('E5'), grace: { pitch: 'D5', length: '1/8', ...start('above') }, ...stop }, q('E5'), rest()]));
    expect(s.up).toBe(true);
    expect(s.ya).toBeLessThan(note.y - 20); // the grace's stem tip, well above its head
    expect(Math.abs(s.xz - note.x)).toBeLessThan(6);
    expect(note.y - s.yz).toBeGreaterThan(9);
  });

  test.each([375, 700, 1000])('it starts at the stem tip however far that is below the note, and clears the head, at %i px', (width) => {
    for (const [pitch, ...notes] of [['E5', 'D4', 'F4', 'A4'], ['A5', 'C4', 'G4', 'D5'], ['C6', 'B4', 'E5']]) {
      for (const low of notes) {
        const [{ slurs: [s], heads, stems }] = draw(one([{ ...q(pitch, { stem: 'down' }), grace: { pitch: low, length: '1/8', ...start('above') }, ...stop }, q('E5'), rest()]), width);
        const stem = stems[0]; // the grace's
        expect(s.up).toBe(true);
        expect(s.xa - stem.x).toBeGreaterThan(0);
        expect(s.xa - stem.x).toBeLessThan(12);
        expect(stem.y0 - s.ya).toBeGreaterThan(0);
        expect(stem.y0 - s.ya).toBeLessThan(20);
        expect(heads[0].y - s.yz).toBeGreaterThan(18); // as far off the head as other slurs
        expect(heads[0].y - s.yz).toBeLessThan(30);
        expect(meetsHead(s, heads)).toBe(false);
      }
    }
  });

  test('from far below its note a slur above still clears the head', () => {
    const [{ slurs: [s], heads }] = draw(one([{ ...q('E5'), grace: { pitch: 'D4', length: '1/8', ...start('above') }, ...stop }, q('E5'), rest()]));
    expect(s.up).toBe(true);
    expect(meetsHead(s, heads)).toBe(false);
  });

  test('from a closing grace note a slur below ends by the head, not at the end of the stem', () => {
    const [{ slurs: [s], heads }] = draw(one([{ ...q('C5'), graceAfter: [{ pitch: 'D5', length: '1/8', ...start('below') }] }, q('C5', stop), rest()]));
    expect(s.up).toBe(false);
    expect(s.yz - heads[1].y).toBeLessThan(35);
    expect(s.xz).toBeLessThan(heads[1].x);
  });
});
