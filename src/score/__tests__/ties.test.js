/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { SystemDrawer } from '../drawSystem.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const start = { tie: 'start' };
const stop = { tie: 'stop' };
const one = (notes, extra = {}) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes, ...extra }] });
const chord = (pitches, extra = {}) => pitches.map((pitch) => q(pitch, extra));

const read = (html) => {
  const div = document.createElement('div');
  div.innerHTML = html;
  const num = (el, a) => Number(el.getAttribute(a));
  const byX = (a, b) => a.x - b.x || a.y - b.y;
  return {
    heads: [...div.querySelectorAll('.note-head')].map((h) => ({ x: num(h, 'x'), y: num(h, 'y') })).sort(byX),
    stems: [...div.querySelectorAll('.note-stem')].map((l) => ({ x: num(l, 'x1') })).sort(byX),
    marks: [...div.querySelectorAll('.articulation')].map((l) => ({ x: num(l, 'x'), y: num(l, 'y') })).sort(byX),
    rests: [...div.querySelectorAll('.rest')].map((l) => ({ x: num(l, 'x'), y: num(l, 'y') })).sort(byX),
    ties: [...div.querySelectorAll('.tie')].map((p) => {
      const v = p.getAttribute('d').match(/-?[\d.]+/g).map(Number);
      const up = v[3] < v[1];
      return { x: v[0], y: v[1], x1: v[6], y1: v[7], up, top: v[1] + 0.75 * (v[3] - v[1]), under: v[1] + 0.75 * (v[9] - v[1]) };
    }).sort(byX),
  };
};
const draw = (song, width = 700) => read(new ScoreRenderer().toSvg(song, width));

describe('ties', () => {
  test.each([['stem up', 'A4', false], ['stem down', 'C5', true]])('a tie leaves one head and reaches the next, clear of both (%s)', (_, pitch, up) => {
    const { heads: [a, b], ties: [tie] } = draw(one([q(pitch, start), q(pitch, stop), q('B4'), q('B4')]));
    expect(tie.up).toBe(up);
    // Right of the first head's middle, left of the second's, and off their ink.
    expect(tie.x).toBeGreaterThan(a.x + 14);
    expect(tie.x1).toBeLessThan(b.x + 9);
    expect(Math.abs(tie.y - a.y)).toBeGreaterThan(14);
    expect(Math.abs(tie.y - a.y)).toBeLessThan(18);
  });

  test.each(['E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F5'])('the top of its arc stands between the staff lines (%s)', (pitch) => {
    for (const width of [375, 700, 1400]) {
      const { ties } = draw(one([q(pitch, { length: '1/2', ...start }), q(pitch, { length: '1/2', ...stop })]), width);
      for (const { top, under } of ties) {
        for (const line of [0, 20, 40, 60, 80]) {
          const clear = Math.min(top, under) > line + 3 || Math.max(top, under) < line - 3;
          expect(clear).toBe(true);
        }
      }
    }
  });

  // Asked of the function itself: such a tie depends on a hair's breadth of its length.
  test.each([[1.65, false], [2.4, true]])('a top %f units over a staff line: does it pass the line? %s', (over, passes) => {
    const height = (level) => SystemDrawer.prototype.tieHeight.call({ pen: { staff: 2 } }, { lines: 5 }, level, -1, 5);
    const level = 20 - over + 0.75 * height(-100); // far from the staff it has its plain height
    const top = level - 0.75 * height(level);
    expect(top < 20).toBe(passes);
    expect(Math.abs(top - 20)).toBeGreaterThan(3);
  });

  test('a long tie is deeper than a short one', () => {
    const song = one([q('A5', { length: '1/8', ...start }), q('A5', { length: '1/8', ...stop }), q('A5', { length: '1/2', ...start }), q('A5', stop)]);
    song.voices.push({ clef: 'treble', keySignature: 'C', notes: Array.from({ length: 16 }, () => q('B4', { length: '1/16' })) });
    const [short, long] = draw(song, 1000).ties.map((t) => Math.abs(t.top - t.y));
    expect(long).toBeGreaterThan(short * 1.4);
  });

  test('in a chord the outer ties go outward and no two share a gap', () => {
    const { ties } = draw(one([chord(['F4', 'A4', 'C5', 'E5'], start), chord(['F4', 'A4', 'C5', 'E5'], stop), q('B4'), q('B4')]));
    expect([...ties].sort((a, b) => a.y - b.y).map((t) => t.up)).toEqual([true, true, false, false]);
    const wide = draw(one([chord(['A4', 'B4', 'E5'], start), chord(['A4', 'B4', 'E5'], stop), q('B4'), q('B4')])).ties;
    expect([...wide].sort((a, b) => a.y - b.y).map((t) => t.up)).toEqual([true, true, false]);
  });

  test('a tie on the stem side stands clear of the stem', () => {
    const voice = (id, pitch) => ({ id, staff: 's', clef: 'treble', keySignature: 'C', notes: [q(pitch, start), q(pitch, stop), q(pitch), q(pitch)] });
    const { ties, stems, heads } = draw({ timeSignature: [4, 4], voices: [voice('a', 'E5'), voice('b', 'F4')] });
    const upper = ties.find((t) => t.up);
    const lower = ties.find((t) => !t.up);
    const [s1, s2] = [stems.filter((s) => s.x > heads[0].x + 12), stems.filter((s) => s.x <= heads[0].x + 12 || s.x > heads[2].x - 6)];
    expect(upper.x).toBeGreaterThan(s1[0].x + 8);
    expect(lower.x1).toBeLessThan(s2.find((s) => s.x > heads[1].x + 30).x - 8);
  });

  test('it starts beside a tenuto in a space of the staff, and passes under one above the staff', () => {
    const mark = (pitch) => draw(one([q(pitch, { ...start, articulation: 'tenuto' }), q(pitch, stop), q('B4'), q('B4')]));
    const inside = mark('C5');
    expect(inside.ties[0].x).toBeGreaterThan(inside.marks[0].x + 27);
    const above = mark('A5');
    expect(above.marks[0].y).toBeLessThan(above.ties[0].y - 3);
  });

  test.each([['C4', 'D4'], ['D4', 'E4'], ['B4', 'C5'], ['C5', 'D5']])('from the left head of a whole-note second it starts beside that head, clear of the accent (%s-%s)', (low, high) => {
    const whole = (extra) => ({ timeSignature: [4, 4], voices: [
      { id: 'a', staff: 's', clef: 'treble', keySignature: 'C', notes: [q('A5'), q('A5'), q('A5'), q('A5')] },
      { id: 'b', staff: 's', clef: 'treble', keySignature: 'C', notes: [[{ pitch: low, length: '1/1', letRing: true, ...extra }, { pitch: high, length: '1/1', letRing: true }]] },
    ] });
    for (const width of [375, 700]) {
      const { heads: [left], marks: [accent], ties } = draw(whole({ articulation: 'accent' }), width);
      const under = ties.reduce((m, t) => (t.y > m.y ? t : m));
      expect(ties).toHaveLength(2);
      expect(under.up).toBe(false);
      expect(under.x).toBeGreaterThan(left.x + 34); // right of the whole note's ink
      expect(under.y - left.y).toBeLessThan(8);
      expect(accent.y - under.y).toBeGreaterThan(5);
      // Without a mark it leaves from under the head, like any outer tie.
      const plain = draw(whole({}), width).ties.reduce((m, t) => (t.y > m.y ? t : m));
      expect(plain.x).toBeLessThan(left.x + 34);
      expect(plain.y - left.y).toBeGreaterThan(14);
    }
  });

  test.each([300, 375, 700])('ties between close chords stay long enough to see (%i px)', (width) => {
    const notes = Array.from({ length: 16 }, (_, i) => chord(['G4', 'B4', 'D5'], { ...(i % 2 ? stop : start), length: '1/16' }));
    const { ties } = draw(one(notes), width);
    expect(ties).toHaveLength(24);
    ties.forEach((t) => expect(t.x1 - t.x).toBeGreaterThan(16));
  });

  test('a let-ring tie reaches toward what comes next, or the barline', () => {
    const song = one([q('C5', { letRing: true, length: '1/2' }), { rest: true, length: '1/2' }, { pitch: 'C5', length: '1/1', letRing: true }, { pitch: 'E5', length: '1/1' }]);
    const { ties: [a, b], rests: [rest], heads } = draw(song, 1400);
    expect(a.x1).toBeLessThan(rest.x - 4);
    expect(a.x1).toBeGreaterThan(rest.x - 24);
    expect(b.x1).toBeLessThan(heads[2].x);
    expect(b.x1).toBeGreaterThan(heads[2].x - 60);
  });

  test('a tie over a line break starts after the signatures and ends at the barline', () => {
    const r = new ScoreRenderer({ lineBreaks: [0, 1] }).setSong(one([{ pitch: 'C5', length: '1/1', ...start }, { pitch: 'C5', length: '1/1', ...stop }]));
    const { ties, heads } = read(r.toSvg(null, 700));
    expect(ties).toHaveLength(2);
    const [inn, out] = ties;
    expect(inn.x1).toBeGreaterThan(heads[0].x);
    expect(inn.x1 - inn.x).toBeGreaterThan(20);
    expect(out.x1).toBeGreaterThan(640);
  });

  test('half a tie at the start of a line does not touch the signature beside it', () => {
    // The digits, and the last flat, stand at the height of the ties inside the chord.
    for (const pitches of [['E4', 'F4', 'A4'], ['E4', 'G4', 'C5'], ['A3', 'E4', 'F5']]) for (const signature of [{ timeSignature: [5, 4] }, { keySignature: 'Db' }]) {
      const full = (extra) => pitches.map((pitch) => ({ pitch, length: '1/1', ...extra }));
      const div = document.createElement('div');
      div.innerHTML = new ScoreRenderer({ lineBreaks: [0, 1] }).toSvg(one([full(start), signature, full(stop), ...(signature.timeSignature ? [q('B4')] : [])]), 375);
      const line = div.querySelectorAll('.system')[1];
      const at = (el, a) => Number(el.getAttribute(a));
      const signs = [...line.querySelectorAll('.time-digit')].map((el) => ({ x1: at(el, 'x') + 25, y0: at(el, 'y') - 20, y1: at(el, 'y') + 20 }))
        .concat([...line.querySelectorAll('.key-accidental')].map((el) => ({ x1: at(el, 'x') + 18, y0: at(el, 'y') - 35, y1: at(el, 'y') + 14 })));
      const halves = [...line.querySelectorAll('.tie')].map((el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number));
      expect(halves).toHaveLength(3);
      for (const [x0, y0, , , , , x1] of halves) {
        expect(x1 - x0).toBeGreaterThan(16);
        for (const b of signs) if (y0 > b.y0 && y0 < b.y1) expect(x0 - b.x1).toBeGreaterThan(5);
      }
    }
  });

  test('a hidden rest between two tied notes does not lose the tie', () => {
    const { ties } = draw(one([q('C5', start), { rest: true, hidden: true, length: '1/4' }, q('C5', { ...stop, length: '1/2' })]));
    expect(ties).toHaveLength(1);
  });

  test.each([['up', 'A4'], ['down', 'C5']])('a let-ring tie leaves its head where any tie does (stem %s)', (stem, pitch) => {
    const from = (extra) => {
      const { heads: [head], ties: [tie] } = draw(one([q(pitch, { stem, ...extra }), q(pitch, { stem, ...(extra.tie ? stop : {}) }), q('B4'), q('B4')]));
      return { x: Math.round(tie.x - head.x), y: tie.y - head.y, up: tie.up };
    };
    expect(from({ letRing: true })).toEqual(from(start));
  });

  test('MusicXML: a note that ends a tie may ring on', () => {
    const note = (tied) => `<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><notations>${tied}</notations></note>`;
    const { song } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${note('<tied type="start"/>')}${note('<tied type="stop"/><tied type="let-ring"/>')}</measure></part></score-partwise>`);
    const { ties, heads } = draw(song);
    expect(ties).toHaveLength(2);
    expect(ties[1].x).toBeGreaterThan(heads[1].x);
  });
});

describe('the side of a tie', () => {
  const half = (pitch, extra) => q(pitch, { length: '1/2', ...extra });
  const halves = (pitches, extra) => pitches.map((pitch) => half(pitch, extra));
  const two = (...voices) => ({ timeSignature: [4, 4], voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', clef: 'treble', keySignature: 'C', notes })) });
  /** From the highest tie down. */
  const sides = (song, width) => [...draw(song, width).ties].sort((a, b) => a.y - b.y).map((t) => (t.up ? 'up' : 'down'));

  test.each([['up', 'down'], ['down', 'up']])('between opposite stems it lies above, from head to head (%s, %s)', (first, second) => {
    for (const width of [375, 700]) {
      const { ties: [tie], heads: [a, b] } = draw(one([half('B4', { stem: first, ...start }), half('B4', { stem: second, ...stop })]), width);
      expect(tie.up).toBe(true);
      expect(a.y - tie.y).toBeGreaterThan(14);
      // Only a stem that stands on its side moves an end.
      expect(tie.x - a.x).toBeLessThan(first === 'down' ? 24 : 42);
      expect(b.x - tie.x1).toBeLessThan(first === 'down' ? 16 : 2);
    }
  });

  test('only the tied notes of a chord share the sides out', () => {
    const lone = one([[half('C4'), half('E4'), half('A4', start)], half('A4', stop)]);
    expect(sides(lone)).toEqual(['down']);
    const pair = one([[half('C4'), half('G4', start), half('B4', start)], halves(['G4', 'B4'], stop)]);
    expect(sides(pair)).toEqual(['up', 'down']);
  });

  test('inside a chord the two ties of a second part, the others go away from the middle line', () => {
    const tied = (...pitches) => sides(one([halves(pitches, start), halves(pitches, stop)]));
    expect(tied('C4', 'F4', 'G4', 'D5')).toEqual(['up', 'up', 'down', 'down']);
    expect(tied('E4', 'B4', 'F5')).toEqual(['up', 'up', 'down']);
    expect(tied('C4', 'G4', 'E5')).toEqual(['up', 'down', 'down']);
  });

  test('two ties on one pitch part', () => {
    expect(sides(one([halves(['G4', 'G4'], start), halves(['G4', 'G4'], stop)]))).toEqual(['up', 'down']);
  });

  test('from a note alone it does not run into the chord it reaches', () => {
    const song = (rest) => one([half('F5', start), [half('F5', stop), ...rest.map((pitch) => half(pitch))]]);
    expect(sides(song(['A5', 'C6']))).toEqual(['down']);
    expect(sides(song(['D5', 'A5']))).toEqual(['up']);
  });

  test('it leads into a voice on the side of that voice', () => {
    const into = (stem, other) => two(
      [half('B4', { stem: 'down', ...start }), half('B4', { stem, ...stop })],
      [{ rest: true, hidden: true, length: '1/2' }, half(other, { stem: stem === 'up' ? 'down' : 'up' })],
    );
    expect(sides(into('up', 'E4'))).toEqual(['up']);
    expect(sides(into('down', 'F5'))).toEqual(['down']);
  });

  test('where the voices change places it goes round the head that is now beyond its note, if the other side has more room', () => {
    const song = (over, under) => two(
      [half('C5', { stem: 'up', ...start }), half('C5', { stem: 'down', ...stop })],
      [half(under, { stem: 'down' }), half(over, { stem: 'up' })],
    );
    expect(sides(song('F5', 'E4'))).toEqual(['down']);
    // Room for it under the higher head, or none on either side: it stays with the voice it leaves.
    expect(sides(song('B5', 'E4'))).toEqual(['up']);
    expect(sides(song('E5', 'A4'))).toEqual(['up']);
  });

  test.each([['final', 15], ['double', 8]])('at the end of a line half a tie or a slur ends at the first line of a %s barline', (barline, back) => {
    const song = one([{ pitch: 'E5', length: '1/1', slur: 'start', ...start }, { barline }, { pitch: 'E5', length: '1/1', slur: 'stop', ...stop }]);
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer({ lineBreaks: [0, 1] }).setSong(song).toSvg(null, 500);
    const first = div.querySelector('.system');
    const lines = [...first.querySelectorAll('.barlines line')].map((l) => Number(l.getAttribute('x1')));
    const end = (css) => Number(first.querySelector(css).getAttribute('d').match(/-?[\d.]+/g)[6]);
    for (const css of ['.tie', '.slur']) expect(Math.max(...lines) - end(css)).toBeGreaterThan(back);
  });

  // Between opposite stems a whole tie lies above; the half that ends a line knows only the stem it leaves.
  test.each([['up', 'up', [false, false]], ['down', 'down', [true, true]], ['down', 'up', [true, true]], ['up', 'down', [false, true]]])('a broken tie leaves its note away from the stem, and arrives as a whole one does (%s, %s)', (first, second, sidesUp) => {
    const song = one([half('D5'), half('B4', { stem: first, ...start }), half('B4', { stem: second, ...stop }), half('D5')]);
    for (const width of [375, 1000]) {
      const { ties } = read(new ScoreRenderer({ lineBreaks: [0, 1] }).setSong(song).toSvg(null, width));
      const [back, out] = ties; // the second half begins its line, further left
      expect([out.up, back.up]).toEqual(sidesUp);
    }
  });

  describe('half a tie leaves that side', () => {
    const w = (pitch, extra) => q(pitch, { length: '1/1', ...extra });
    /** The half that leaves its note, further right on its line, comes first. */
    const broken = (song) => read(new ScoreRenderer({ lineBreaks: [0, 1] }).setSong(song).toSvg(null, 700)).ties.reverse();

    test('at the start of a line, where its note is that of the lower voice in the new bar', () => {
      const [out, back] = broken(two([w('B4', { stem: 'up', ...start }), w('F5', { stem: 'up' })], [w('E4', { stem: 'down' }), w('B4', { stem: 'down', ...stop })]));
      expect([out.up, back.up]).toEqual([true, false]);
    });

    test.each([['G5', 'up'], ['A5', 'up'], ['D4', 'down'], ['C4', 'down']])('at the start of a line, where it would lie across the outer line of the staff (%s)', (pitch, stem) => {
      const [out, back] = broken(one([half('B4'), half(pitch, { stem, ...start }), half(pitch, { stem, ...stop }), half('B4')]));
      expect([out.up, back.up]).toEqual([stem === 'down', stem === 'up']);
    });

    test('but not into the gap to the next note of its chord', () => {
      const ties = broken(one([half('B4'), halves(['B3', 'D4'], { stem: 'up', ...start }), halves(['B3', 'D4'], { stem: 'up', ...stop }), half('B4')]));
      expect(ties.map((t) => t.up).sort()).toEqual([false, false, true, true]);
    });

    test('and it looks at the chord on its own line only', () => {
      const [out, back] = broken(one([half('B4'), [half('A3', { stem: 'up' }), half('B4', { stem: 'up', ...start })], half('B4', { stem: 'up', ...stop }), half('B4')]));
      expect(out.up).toBe(false);
      expect(out.y).toBeLessThan(48); // close under its note, a chord lies below
      expect(back.y).toBeGreaterThan(52); // a note alone: outside the head
    });
  });

  test('an accidental stops a tie only at its own height', () => {
    const { ties, heads } = draw(one([half('F4', { ...start }), [half('F4', stop), half('Bb4')]]), 500);
    expect(ties[0].up).toBe(false);
    expect(ties[0].x1 - Math.min(...heads.slice(1).map((h) => h.x))).toBeGreaterThan(0);
  });

  test('where voices cross it keeps clear of the other stem', () => {
    const { ties, stems } = draw(two([half('E4', { stem: 'up', ...start }), half('E4', { stem: 'up', ...stop })], [half('A4', { stem: 'down', ...start }), half('A4', { stem: 'down', ...stop })]));
    expect(ties).toHaveLength(2);
    for (const t of ties) for (const { x } of stems) expect(x < t.x - 8 || x > t.x1 + 8).toBe(true);
  });

  test('a let-ring tie does not seem to reach the next stroke on the same line', () => {
    const gap = (next) => {
      const { ties: [tie], heads } = draw(one([{ unpitched: 'C5', length: '1/2', letRing: true }, { unpitched: next, length: '1/2' }], { clef: 'percussion' }), 400);
      return heads[1].x - tie.x1;
    };
    expect(gap('C5')).toBeGreaterThan(28);
    expect(gap('E5')).toBeLessThan(20);
  });
});
