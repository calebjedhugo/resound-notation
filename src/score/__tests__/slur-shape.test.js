/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const start = (side) => ({ slurs: { id: 1, type: 'start', side } });
const stop = { slurs: { id: 1, type: 'stop' } };
const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const one = (notes, extra = {}) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes, ...extra }] });

/** Slurs, noteheads and stems of a one-staff song, left to right. */
const draw = (song, width = 700) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const num = (el, a) => Number(el.getAttribute(a));
  const byX = (a, b) => a.x - b.x;
  return {
    heads: [...div.querySelectorAll('.note-head')].map((h) => ({ x: num(h, 'x') + 12, y: num(h, 'y') })).sort(byX),
    graces: [...div.querySelectorAll('.note-head[transform]')].map((h) => h.getAttribute('transform').match(/-?[\d.]+/g).map(Number)).map(([x, y, scale]) => ({ x: x + 12 * scale, y })).sort(byX),
    signs: [...div.querySelectorAll('.accidental')].map((h) => ({ x: num(h, 'x'), y: num(h, 'y') })).sort(byX),
    stems: [...div.querySelectorAll('.note-stem')].map((l) => ({ x: num(l, 'x1'), y0: Math.min(num(l, 'y1'), num(l, 'y2')), y1: Math.max(num(l, 'y1'), num(l, 'y2')) })).sort(byX),
    beams: [...div.querySelectorAll('.beam')].map((p) => p.getAttribute('d').match(/-?[\d.]+/g).map(Number)).map((v) => ({ x: v[0], x1: v[2], yAt: (x) => v[1] + ((v[3] - v[1]) * (x - v[0])) / (v[2] - v[0]) })).sort(byX),
    slurs: [...div.querySelectorAll('.slur')].map((p) => {
      const v = p.getAttribute('d').match(/-?[\d.]+/g).map(Number);
      const at = (o, t) => [0, 1].map((k) => (1 - t) ** 3 * v[o + k] + 3 * (1 - t) ** 2 * t * v[o + 2 + k] + 3 * (1 - t) * t * t * v[o + 4 + k] + t ** 3 * v[o + 6 + k]);
      const points = [0, 6].flatMap((o) => Array.from({ length: 101 }, (_, i) => at(o, i / 100)));
      const [xa, ya, x1, y1, x2, y2, xz, yz] = v;
      // How far the middle stands off the line between the ends.
      const bow = Math.abs(at(0, 0.5)[1] - (ya + yz) / 2);
      return { xa, ya, x1, y1, x2, y2, xz, yz, points, bow };
    }).sort((a, b) => a.xa - b.xa),
  };
};
const meets = (slur, heads) => slur.points.some(([x, y]) => heads.some((h) => ((x - h.x) / 12) ** 2 + ((y - h.y) / 9) ** 2 < 1));
const crosses = (slur, stems) => stems.some((s) => slur.points.some(([x, y], i) => i && (slur.points[i - 1][0] - s.x) * (x - s.x) <= 0 && Math.abs(x - s.x) < 20 && y > s.y0 && y < s.y1));

describe('slur shape', () => {
  test.each([['below', ['D4', 'A4']], ['below', ['A4', 'E4']], ['above', ['G5', 'C5']], ['above', ['C5', 'F5']]])('the staff lines do not push a slur %s %p off its notes', (side, [from, to]) => {
    const { heads, slurs: [slur] } = draw(one([q(from, start(side)), q(to, stop), q('B4'), q('B4')]));
    expect(Math.abs(slur.ya - heads[0].y)).toBeLessThan(24);
    expect(Math.abs(slur.yz - heads[1].y)).toBeLessThan(24);
    expect(slur.bow).toBeLessThan(26);
  });

  test.each([375, 700, 1000])('it clears a note inside the staff by its middle, not by its ends (%i px)', (width) => {
    const { heads, slurs: [slur] } = draw(one([q('B4', start('above')), q('F5'), q('E5'), q('B4', stop)]), width);
    expect(meets(slur, heads)).toBe(false);
    expect(Math.abs(slur.ya - heads[0].y)).toBeLessThan(24);
    expect(Math.abs(slur.yz - heads[3].y)).toBeLessThan(24);
  });

  test('a short slur is shallow and a long one higher, but not in proportion', () => {
    const bow = (n) => { const notes = Array.from({ length: 8 }, () => q('C5')); Object.assign(notes[0], start('above')); Object.assign(notes[n], stop); return draw(one(notes), 1400).slurs[0]; };
    const [short, long] = [bow(1), bow(7)];
    expect(short.bow).toBeLessThan(20);
    expect(long.bow).toBeGreaterThan(short.bow * 1.5);
    expect(long.bow / (long.xz - long.xa)).toBeLessThan(short.bow / (short.xz - short.xa));
  });

  test('its bow leans with the interval', () => {
    const { slurs: [slur] } = draw(one([q('D4', start('below')), q('D5', stop), q('B4'), q('B4')]));
    // Flat at the low note, steep at the high one.
    expect((slur.y1 - slur.ya) / (slur.x1 - slur.xa)).toBeLessThan(0.6);
    expect((slur.y2 - slur.yz) / (slur.xz - slur.x2)).toBeGreaterThan(1.5);
    expect(slur.x1).toBeLessThanOrEqual(slur.xz);
  });

  describe('between two notes far apart it is no hook', () => {
    const run = (pitches, side) => draw(one(pitches.map((pitch, i) => ({ pitch, length: '1/8', ...(i === 0 ? start(side) : i === 1 ? stop : {}) }))), 600).slurs[0];

    test.each([['below', 'C5', 'C4'], ['above', 'A5', 'A4']])('%s its extra bow stands upright and does not push the curve along (%s, %s)', (side, first, last) => {
      const slur = run([first, last, first, last, first, last, first, last], side);
      const width = slur.xz - slur.xa;
      expect(Math.abs(slur.yz - slur.ya)).toBeGreaterThan(0.95 * width);
      // The arm at the note nearer the staff, and at the other one.
      const [near, far] = side === 'below' ? [slur.x1 - slur.xa, slur.xz - slur.x2] : [slur.xz - slur.x2, slur.x1 - slur.xa];
      expect(near).toBeGreaterThan(0.03 * width);
      expect(far).toBeLessThan(0.57 * width);
    });

    test.each([
      ['up from a low note', ['C4', 'C5', 'C4', 'C5', 'C4', 'C5', 'C4', 'C5'], 'below', false],
      ['down to a low note', ['C5', 'C4', 'C5', 'C4', 'C5', 'C4', 'C5', 'C4'], 'below', true],
      ['down from a high note', ['A5', 'A4', 'A5', 'A4', 'A5', 'A4', 'A5', 'A4'], 'above', false],
    ])('%s it leaves the outer one at a clear angle', (_, pitches, side, late) => {
      const slur = run(pitches, side);
      const d = side === 'above' ? -1 : 1;
      const [x, y] = late ? [slur.xz - slur.x2, slur.y2 - slur.yz] : [slur.x1 - slur.xa, slur.y1 - slur.ya];
      expect((d * y) / x).toBeGreaterThan(0.4);
      // And stays shallow at the other.
      const rise = Math.abs(slur.yz - slur.ya);
      const far = late ? slur.y1 - slur.ya : slur.y2 - slur.yz;
      expect(d * far).toBeLessThan(rise * 0.75);
    });

    test('but from the end of a stem down to a head it is even', () => {
      const { slurs: [slur] } = draw(one([q('A4', start('above')), q('E4', { ...stop, stem: 'down' }), q('B4'), q('B4')]), 500);
      expect(slur.yz - slur.ya).toBeGreaterThan(50);
      const over = ([x, y]) => (y - slur.ya) - ((slur.yz - slur.ya) * (x - slur.xa)) / (slur.xz - slur.xa);
      expect(Math.abs(over([slur.x1, slur.y1]) - over([slur.x2, slur.y2]))).toBeLessThan(1);
    });
  });

  test('on the stem side an end stands beside the stem, short of its tip', () => {
    const { stems, slurs: [slur] } = draw(one([q('G4', start('above')), q('G4', stop), q('G4'), q('G4')]));
    expect(slur.xa).toBeGreaterThan(stems[0].x);
    expect(slur.xz).toBeLessThan(stems[1].x);
    expect(slur.ya).toBeGreaterThan(stems[0].y0 + 10);
    expect(slur.ya).toBeLessThan(stems[0].y1 - 20);
  });

  describe('from a note with a flag on its side', () => {
    const e8 = (pitch, extra = {}) => ({ pitch, length: '1/8', ...extra });
    const tail = [q('B4'), q('B4'), q('B4')];

    test.each([['up', 'above', 'A4', 'B4'], ['down', 'below', 'C5', 'B4']])('stem %s: it starts right of the flag, short of the tip, and is a small arc', (stem, side, from, to) => {
      const { heads, stems, slurs: [slur] } = draw(one([e8(from, { stem, ...start(side) }), { ...q(to, stop), stem: stem === 'up' ? 'down' : 'up' }, { length: '1/8' }, q('B4'), q('B4')]));
      const tip = side === 'above' ? slur.ya - stems[0].y0 : stems[0].y1 - slur.ya;
      expect(slur.xa).toBeGreaterThan(stems[0].x + 20);
      expect(slur.xa).toBeLessThan(stems[0].x + 28);
      expect(tip).toBeGreaterThan(10);
      expect(Math.abs(slur.xz - heads[1].x)).toBeLessThan(6);
      expect(Math.abs(slur.y1 - slur.ya)).toBeLessThan(26);
      expect(Math.abs(slur.y2 - slur.yz)).toBeLessThan(26);
    });

    test('it starts over the stem where a note close by and far beyond asks it to begin higher than the tip', () => {
      const { stems, slurs: [slur] } = draw(one([e8('A4', { stem: 'up', ...start('above') }), e8('E6', { stem: 'down', ...stop }), ...tail]), 300);
      expect(slur.ya).toBeLessThan(stems[0].y0);
      expect(slur.xa).toBeLessThan(stems[0].x + 6);
    });

    const tight = Array.from({ length: 10 }, () => ({ pitch: 'B4', length: '1/16' }));

    test('it starts over the stem where the next head leaves no room beside the flag', () => {
      const pair = [e8('A4', { stem: 'up', ...start('above') }), { ...q('B4', stop), stem: 'down' }, ...tight];
      const { stems: [stem], slurs: [slur] } = draw(one(pair), 200);
      expect(slur.xa).toBeLessThan(stem.x + 6);
      expect(slur.ya).toBeLessThan(stem.y0);
      expect(slur.xz - slur.xa).toBeGreaterThan(36);
      // With a little more room it stands beside it again.
      expect(draw(one(pair), 300).slurs[0].xa).toBeGreaterThan(stem.x + 20);
    });

    test.each([240, 260, 280, 320])('up to a note with a tenuto and an accent it ends inside these, from over the stem if need be (%i px)', (width) => {
      const { heads, stems, slurs: [slur] } = draw(one([e8('A4', { stem: 'up', ...start('above') }), { ...q('G5', stop), stem: 'down', articulation: ['accent', 'tenuto'] }, ...tight]), width);
      expect(heads[1].y - slur.yz).toBeLessThan(28);
      expect(slur.xz).toBeLessThan(heads[1].x);
      expect(slur.xz - slur.xa).toBeGreaterThan(24);
      if (slur.xa < stems[0].x + 6) expect(slur.ya).toBeLessThan(stems[0].y0);
    });
  });

  test('it passes over the beam of grace notes it starts from', () => {
    const grace = (pitch) => ({ pitch, length: '1/16' });
    const { beams: [beam], slurs: [slur] } = draw(one([q('G4', { grace: [{ ...grace('B4'), ...start('above') }, grace('C5')] }), q('D5', stop), q('B4'), q('B4')]));
    expect(slur.xa).toBeLessThan(beam.x1);
    expect(slur.points.filter(([x, y]) => x < beam.x1 && y > beam.yAt(x))).toEqual([]);
  });

  test('it clears an accidental before its last note', () => {
    const { signs, slurs: [slur] } = draw(one([q('B4', start('above')), q('Eb5', stop), q('B4'), q('B4')]));
    const stem = { x0: signs[0].x, x1: signs[0].x + 3, y0: signs[0].y - 35, y1: signs[0].y };
    expect(slur.points.some(([x, y]) => x > stem.x0 && x < stem.x1 && y > stem.y0 && y < stem.y1)).toBe(false);
  });

  test.each([236, 240, 248, 260])('under a triplet with a sharp in the middle it is no deeper than the sharp asks (%i px)', (width) => {
    const e8 = (pitch, extra = {}) => ({ pitch, length: '1/8', ...extra });
    const { signs, slurs: [slur] } = draw(one([{ pitch: 'B4', length: '1/2' }, q('B4'), { tuplet: [3, 2], length: '1/4', notes: [e8('C5', start('below')), e8('F#4'), e8('A4', stop)] }]), width);
    const [{ x, y }] = signs;
    // Clear of the sharp's two uprights, whose feet are the lowest ink, but close under them.
    const low = slur.points.filter((p) => p[0] > x + 4 && p[0] < x + 16).map((p) => p[1]);
    expect(Math.min(...low)).toBeGreaterThan(y + 25);
    expect(Math.max(...slur.points.map((p) => p[1]))).toBeLessThan(y + 27.8 + 1.4 * 20);
  });

  test('a slur toward the other voice stays by its own notes', () => {
    const song = one([q('G5'), q('G5'), q('G5'), q('G5')], { id: 'a', staff: 's' });
    song.voices.push({ id: 'b', staff: 's', clef: 'treble', keySignature: 'C', notes: [q('D4', start('above')), q('E4', stop), q('D4'), q('D4')] });
    const { heads, slurs: [slur] } = draw(song);
    const own = heads.filter((h) => h.y > 60);
    expect(Math.abs(slur.ya - own[0].y)).toBeLessThan(24);
    expect(slur.bow).toBeLessThan(20);
  });

  test.each([375, 1000])('it flattens under a note of the other voice that hangs low over it (%i px)', (width) => {
    const song = one([{ length: '1/4', hidden: true }, q('A5', { stem: 'up' }), { length: '1/2', hidden: true }], { id: 'a', staff: 's' });
    const down = (pitch, extra) => q(pitch, { stem: 'down', ...extra });
    song.voices.push({ id: 'b', staff: 's', clef: 'treble', keySignature: 'C', notes: [down('A4', start('above')), down('D4'), down('B4'), down('D5', stop)] });
    const { heads, slurs: [slur] } = draw(song, width);
    const own = heads.filter((h) => h.y > 0);
    expect(meets(slur, heads)).toBe(false);
    expect(Math.abs(slur.ya - own[0].y)).toBeLessThan(24);
    expect(Math.abs(slur.yz - own[3].y)).toBeLessThan(24);
  });

  test.each([190, 200, 215])('on a crowded line it rises to its last note before it meets the chord of the other voice (%i px)', (width) => {
    const nine = { tuplet: [9, 8], length: '1/1', notes: ['C6', 'F5', 'A5', 'B5', 'E6', 'D6', 'C6', 'F5', 'A5'].map((pitch, i) => ({ pitch, length: '1/8', stem: 'up', ...(i === 0 ? start('below') : i === 5 ? stop : {}) })) };
    const song = one([nine], { id: 'a', staff: 's' });
    song.voices.push({ id: 'b', staff: 's', clef: 'treble', keySignature: 'C', notes: [{ length: '1/2', hidden: true }, { ...q('D5', { stem: 'down' }), chord: ['B4'] }, { ...q('D5', { stem: 'down' }), chord: ['B4'] }] });
    const { heads, slurs: [slur] } = draw(song, width);
    expect(meets(slur, heads)).toBe(false);
  });

  test.each([375, 1000])('no slur meets a head or a stem between its ends (%i px)', (width) => {
    const tunes = [['C4', 'C6', 'D4', 'C4'], ['A5', 'C4', 'G5', 'A5'], ['E4', 'E4', 'G5', 'E4'], ['F5', 'E5', 'D4', 'F5']];
    for (const side of ['above', 'below']) {
      for (const [a, b, c, d] of tunes) {
        const { heads, stems, slurs: [slur] } = draw(one([q(a, start(side)), q(b), q(c), q(d, stop)]), width);
        expect(meets(slur, heads)).toBe(false);
        expect(crosses(slur, stems.slice(1, 3))).toBe(false);
      }
    }
  });

  test.each([
    ['above', ['C5', 'F#5', 'E5', 'A5', 'D6', 'E6'], -25],
    ['below', ['A4', 'E#4', 'F4', 'B3', 'G3', 'F3'], 25],
  ])('%s a run with an accidental close to its start it passes near that, and does not bow deeply for it', (side, pitches, tip) => {
    const run = pitches.map((pitch, i) => ({ pitch, length: '1/32', ...(i ? {} : start(side)), ...(i === pitches.length - 1 ? stop : {}) }));
    const d = side === 'above' ? -1 : 1;
    for (const width of [375, 430, 520]) {
      const { signs: [sign], slurs: [slur] } = draw(one([...run, { length: '1/16' }, q('B4'), q('B4'), q('B4')]), width);
      const by = slur.points.filter(([x]) => x > sign.x + 4 && x < sign.x + 13); // under or over an upright of the sharp
      expect(by.length).toBeGreaterThan(0);
      expect(Math.min(...by.map(([, y]) => d * (y - sign.y - tip)))).toBeGreaterThan(1);
      expect(slur.bow).toBeLessThan(0.26 * (slur.xz - slur.xa));
    }
  });

  describe('between notes far apart', () => {
    const slope = (slur) => Math.abs(slur.yz - slur.ya) / (slur.xz - slur.xa);
    const eighths = (...pitches) => pitches.map((pitch) => ({ pitch, length: '1/8', beam: 'none' }));
    const bar = (side, pitches) => {
      const notes = eighths(...pitches);
      Object.assign(notes[0], start(side));
      Object.assign(notes[pitches.length - 1], stop);
      return one([...notes, ...Array.from({ length: 8 - pitches.length }, () => eighths('B4')[0])]);
    };

    test.each([
      ['above', ['C4', 'C6'], 1], ['above', ['C6', 'C4'], 0], ['below', ['A5', 'A3'], 1], ['below', ['A3', 'A5'], 0],
    ])('a slur %s %p is no steeper than 45 degrees and stays by its outer note', (side, pitches, outer) => {
      for (const width of [300, 375, 700]) {
        const { heads, slurs: [slur] } = draw(bar(side, pitches), width);
        expect(slope(slur)).toBeLessThan(1.02);
        expect(Math.abs([slur.ya, slur.yz][outer] - heads[outer].y)).toBeLessThan(26);
      }
    });

    test('beside a long stem it ends just short of the tip', () => {
      const { stems, slurs: [slur] } = draw(one([q('F3', start('above')), q('D4', stop), q('B4'), q('B4')]));
      expect(stems[0].y1 - stems[0].y0).toBeGreaterThan(90);
      expect(slur.ya - stems[0].y0).toBeGreaterThan(8);
      expect(slur.ya - stems[0].y0).toBeLessThan(22);
    });

    test.each([300, 375])('over a high note between two low ones it lies level and shallow (%i px)', (width) => {
      const { heads, slurs: [slur] } = draw(bar('above', ['E4', 'D6', 'E4']), width);
      expect(meets(slur, heads)).toBe(false);
      expect(Math.abs(slur.yz - slur.ya)).toBeLessThan(6);
      expect(slur.bow).toBeLessThan(0.45 * (slur.xz - slur.xa));
    });

    test('over a run of grace notes its inner edge too keeps off the heads', () => {
      const grace = (pitch, extra = {}) => ({ pitch, length: '1/16', ...extra });
      const run = [grace('C5', start('below')), grace('G4'), grace('E4'), grace('G4'), grace('C5', stop)];
      const { graces, slurs: [slur] } = draw(one([q('B4', { grace: run }), q('B4'), q('B4'), q('B4')]));
      expect(graces).toHaveLength(5);
      for (const { x, y } of graces.slice(1, 4)) {
        expect(Math.min(...slur.points.filter((p) => Math.abs(p[0] - x) < 6).map((p) => p[1]))).toBeGreaterThan(y + 9.5);
      }
    });

    test.each([['F4', 'G3', 'F4'], ['D4', 'D3', 'D4'], ['A4', 'B3', 'A4']])('under a low note in the middle there is white between it and the slur (%s %s %s)', (...pitches) => {
      for (const width of [300, 375, 500, 700]) {
        const { heads, slurs: [slur] } = draw(bar('below', pitches), width);
        const { x, y } = heads[1];
        expect(Math.min(...slur.points.filter((p) => Math.abs(p[0] - x) < 6).map((p) => p[1]))).toBeGreaterThan(y + 9 + 6.5);
      }
    });

    test('two slurs that end on one note meet there, so the outer one stays shallow', () => {
      const both = { slurs: [{ id: 1, type: 'stop' }, { id: 2, type: 'stop' }] };
      const inner = { slurs: { id: 2, type: 'start', side: 'below' } };
      const { slurs: [outer] } = draw(one([q('A4', start('below')), q('A4'), q('A4', inner), q('G4', both)]), 375);
      const { slurs: [alone] } = draw(one([q('A4', start('below')), q('A4'), q('A4'), q('G4', stop)]), 375);
      expect(outer.bow).toBeLessThan(alone.bow + 12);
    });
  });
});
