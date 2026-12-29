/** The spaces between the staves of a system: wider beside a family, even inside it, marks nearer to their own staff. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { SP } from '../metrics.js';

const WIDTHS = [375, 1000];
const q = (pitch, extra) => ({ pitch, length: '1/4', ...extra });
const plain = [1, 2, 3, 4].map(() => q('B4'));
const low = (pitch) => [1, 2, 3, 4].map(() => q(pitch));
const marked = (pitch) => [q(pitch, { dynamic: 'f' }), ...low(pitch).slice(1)];

/** One staff for each list of notes; groups are [type, first staff, last staff]. */
const song = (parts, groups, named = true) => ({
  timeSignature: [4, 4],
  voices: parts.map((notes, i) => ({ id: `v${i}`, ...(named ? { name: `Player ${i}`, abbreviation: `P. ${i}` } : {}), clef: 'treble', keySignature: 'C', notes: [...notes, ...notes, ...notes] })),
  staffGroups: groups.map(([type, a, z]) => ({ type, voiceIds: Array.from({ length: z - a + 1 }, (_, i) => `v${a + i}`) })),
});

const systems = (music, width = 1000, options = {}) => new ScoreRenderer(options).setSong(music).layout(width).body.split('<g class="system"').slice(1)
  .map((svg) => svg.split('<g class="staff"').slice(1).map((staff) => ({ svg: staff, y: Number(/transform="translate\(0 (-?[\d.]+)\)/.exec(staff)[1]) })));
/** The white between neighbouring staves, in staff spaces, of every system. */
const gaps = (...args) => systems(...args).map((staves) => staves.slice(1).map((s, i) => (s.y - staves[i].y) / SP - 4));

describe('the space beside a family of players', () => {
  test.each(WIDTHS)('is three spaces more than inside, at %i px', (width) => {
    const music = song(Array(6).fill(plain), [['bracket', 0, 3], ['square', 0, 1], ['bracket', 4, 5]]);
    for (const [a, b, c, between, d] of gaps(music, width)) {
      expect([a, b, c, d]).toEqual([6, 6, 6, 6]); // a bracket inside another makes no family of its own
      expect(between).toBeCloseTo(9);
    }
  });

  test('also toward a soloist or a piano without a bracket', () => {
    const music = song(Array(5).fill(plain), [['bracket', 1, 2], ['brace', 3, 4]], false);
    expect(gaps(music)[0]).toEqual([9, 6, 9, 4.4].map((v) => expect.closeTo(v)));
  });

  test('a soloist and a piano alone are no families, bracketed or not', () => {
    for (const groups of [[['brace', 1, 2]], [['bracket', 0, 0], ['brace', 1, 2]]]) {
      const music = song([plain, plain, plain], groups, false);
      music.voices[0].part = 'solo';
      expect(gaps(music)[0]).toEqual([6, 4.4].map((v) => expect.closeTo(v)));
    }
  });

  test.each(WIDTHS)('a piano written as two unnamed parts under one name is no family either, at %i px', (width) => {
    const music = (staves, change = () => {}) => {
      const m = song(Array(staves).fill(plain), [['bracket', 0, 0], ['bracket', 1, staves - 1]], false);
      m.staffGroups[1].name = 'Piano';
      change(m);
      return m;
    };
    for (const line of gaps(music(3), width)) expect(line).toEqual([6, 4.4].map((v) => expect.closeTo(v)));
    // Players: without that name, with names of their own, or more than two.
    for (const players of [
      music(3, (m) => { delete m.staffGroups[1].name; }), music(3, (m) => { m.voices[2].name = 'Cello'; }), music(4),
    ]) for (const [beside, ...inside] of gaps(players, width)) { expect(beside).toBeCloseTo(9); inside.forEach((v) => expect(v).toBeCloseTo(6)); }
  });

  test('grows with the usual gap of the system', () => {
    const music = song([marked('G3'), marked('G3'), marked('G3'), plain, plain], [['bracket', 0, 2], ['bracket', 3, 4]]);
    for (const [a, b, between] of gaps(music)) {
      expect(a).toBeGreaterThan(6);
      expect(b).toBeCloseTo(a);
      expect(between).toBeCloseTo(a + 3);
    }
  });

  test('stays when the staves next to it are hidden', () => {
    const rest = [{ length: '1/1', fullMeasure: true }];
    const music = song([plain, plain, rest, rest, plain, plain], [['bracket', 0, 2], ['bracket', 3, 5]]);
    music.voices.forEach((v) => { v.notes = [...v.notes, ...v.notes, ...v.notes]; });
    const [first, ...later] = gaps(music, 1000, { hideEmptyStaves: true, lineBreaks: [0, 3, 6] });
    expect(first).toHaveLength(5);
    expect(later.length).toBeGreaterThan(0);
    for (const g of later) expect(g).toEqual([6, 9, 6].map((v) => expect.closeTo(v)));
  });
});

describe('the spaces inside a family', () => {
  // The dynamic under low notes opens the first gap a little, the third by far more.
  const opened = {
    'a little': [marked('D4'), plain, marked('C3'), plain],
    'by more than 1.5 spaces': [[q('C4', { dynamic: 'p' }), ...low('C4').slice(1)], low('B5'), marked('C3'), plain],
  };

  test.each(Object.keys(opened).flatMap((name) => WIDTHS.map((width) => [name, width])))('that are nearly equal become equal, one opened %s, at %i px', (name, width) => {
    const loose = gaps(song(opened[name], []), width);
    const even = gaps(song(opened[name], [['bracket', 0, 3]]), width);
    expect(even.length).toBe(loose.length);
    even.forEach(([a, b, c], i) => {
      const [wide, least, far] = loose[i];
      expect(least).toBeCloseTo(6);
      expect(wide - least).toBeGreaterThan(name === 'a little' ? 0.2 : 1.5);
      expect(wide - least).toBeLessThan(1.9);
      expect(far - wide).toBeGreaterThan(1.9);
      expect([a, b, c]).toEqual([wide, wide, far].map((v) => expect.closeTo(v)));
    });
  });

  // Low notes under a dynamic open each gap. The widest and the narrowest are too far apart to be equal, others lie between.
  const chains = [
    ['go with their neighbours, not with the widest', ['B3', 'C4', 'C4', 'A3'], ([a, , , z]) => [a, a, a, z]],
    ['do not make wide and narrow take turns', ['A3', 'F3', 'B3', 'C3'], ([a, b, , z]) => [b, b, a, z]],
  ];

  test.each(chains.flatMap(([name, ...chain]) => WIDTHS.map((width) => [name, width, ...chain])))('that lie between %s, at %i px', (_, width, notes, expected) => {
    const parts = [...notes.map(marked), plain];
    const loose = gaps(song(parts, []), width);
    gaps(song(parts, [['bracket', 0, 4]]), width).forEach((even, i) => {
      expect(Math.max(...loose[i]) - Math.min(...loose[i])).toBeGreaterThan(1.9);
      expect(even).toEqual(expected(loose[i]).map((v) => expect.closeTo(v)));
    });
  });
});

describe('marks of neighbouring staves', () => {
  const FONT = 0.66; // height of a capital, in em
  /** From the baseline of a p, which hangs more than 0.4 of a space under it, down to the top of the words. */
  const between = (music, width) => systems(music, width).map(([up, down]) => {
    const p = Number(/class="dynamic"[^>]*><use href="#rs-dyn-p"[^>]* y="(-?[\d.]+)"/.exec(up.svg)[1]);
    const [, base, size] = /class="text" transform="translate\(-?[\d.]+ (-?[\d.]+)\)".*?font-size="([\d.]+)"/.exec(down.svg).map(Number);
    return (down.y + base - size * FONT - up.y - p) / SP;
  });

  test.each(WIDTHS)('a dynamic is nearer to its own staff than to the words of the next, at %i px', (width) => {
    const music = song([[{ dynamic: 'p' }, q('G4'), ...plain.slice(1)], [{ text: 'slight accel.' }, ...low('C6')]], []);
    for (const white of between(music, width)) expect(white).toBeGreaterThanOrEqual(2.4);
  });

  /** The foot of the p under the first staff, and what lies next under it: the top line and the highest head of the second, all from the last line of the first. */
  const under = (music, width) => systems(music, width).map(([up, down]) => {
    const p = Number(/class="dynamic"[^>]*><use href="#rs-dyn-p"[^>]* y="(-?[\d.]+)"/.exec(up.svg)[1]);
    const head = Math.min(...[...down.svg.matchAll(/<use[^>]*class="note-head"[^>]*/g)].map((m) => Number(/ y="(-?[\d.]+)"/.exec(m[0])[1])));
    const top = down.y - up.y - 4 * SP;
    return { own: (p - 4 * SP) / SP - 1, foot: (p - 4 * SP) / SP + 0.45, lines: top / SP, head: (top + head) / SP - 0.5 };
  });
  const p = (pitch) => [q(pitch, { dynamic: 'p' }), ...low(pitch).slice(1)];

  test.each(WIDTHS)('a dynamic under low notes is no nearer to the lines of the next player than to its own, up to four spaces, at %i px', (width) => {
    for (const pitch of ['C4', 'A3', 'F3', 'D3', 'B2']) {
      for (const { own, foot, lines } of under(song([p(pitch), low('A4')], []), width)) {
        expect(lines - foot).toBeGreaterThan(Math.min(own, 4) - 0.2);
        expect(lines - foot).toBeLessThan(5);
      }
    }
  });

  test.each(WIDTHS)('and keeps one and a half to the notes there, at %i px', (width) => {
    for (const { foot, head } of under(song([p('E3'), low('E6')], []), width)) {
      expect(head - foot).toBeGreaterThan(1.4);
      expect(head - foot).toBeLessThan(2.3);
    }
  });

  test('but between two hands it takes no more than one, for it may be for both', () => {
    const hands = under(song([p('D3'), plain], [['brace', 0, 1]], false));
    for (const { foot, lines } of hands) expect(lines - foot).toBeLessThan(1.5);
  });

  /** The white around the dashes of an octave line, up to the first staff and down to the second. */
  const dashed = (music, width, i) => systems(music, width).flatMap((staves) => {
    const y = Number(/class="ottava".*?<path d="M-?[\d.]+ (-?[\d.]+)H/.exec(staves[i].svg)[1]) + staves[i].y;
    return [{ up: (y - staves[0].y) / SP - 4, down: (staves[1].y - y) / SP }];
  });
  const lined = (parts, i, type, groups = [], named = true) => {
    const music = song(parts, groups, named);
    music.voices[i].notes = [{ ottava: type }, ...music.voices[i].notes, { ottava: 'stop' }];
    return music;
  };

  test.each(WIDTHS)('an octave line keeps as far from the next player, below and above, at %i px', (width) => {
    for (const { up, down } of dashed(lined([low('F3'), plain], 0, '8vb'), width, 0)) expect(down).toBeGreaterThan(Math.min(up, 4) - 0.2);
    for (const { up, down } of dashed(lined([plain, low('D6')], 1, '8va'), width, 1)) expect(up).toBeGreaterThan(Math.min(down - 1, 4) - 0.2);
  });

  test.each(WIDTHS)('that of the lower hand is no nearer to the upper one, at %i px', (width) => {
    for (const [pitch, most] of [['D6', 5], ['D7', 5], ['B7', 4.5]]) {
      const music = lined([plain, low(pitch)], 1, '8va', [['brace', 0, 1]], false);
      for (const { up, down } of dashed(music, width, 1)) {
        expect(up).toBeGreaterThan(Math.min(down - 1, 4) - 0.2);
        expect(up).toBeLessThan(most);
      }
    }
  });

  test.each(WIDTHS)('the articulations of two hands stay two spaces apart, at %i px', (width) => {
    const held = (pitch, stem) => [1, 2, 3, 4].map(() => q(pitch, { stem, articulation: 'tenuto' }));
    const music = song([held('B3', 'up'), held('G5', 'down')], [['brace', 0, 1]], false);
    for (const [up, down] of systems(music, width)) {
      const ys = (svg) => [...svg.matchAll(/href="#rs-tenuto\w*"[^>]*? y="(-?[\d.]+)"/g)].map((m) => Number(m[1]));
      const white = (down.y + Math.min(...ys(down.svg)) - up.y - Math.max(...ys(up.svg))) / SP;
      expect(white).toBeGreaterThan(1.9);
      expect(white).toBeLessThan(2.6);
    }
  });

  test('notes still come within one space', () => {
    const [[up, down]] = systems(song([low('E3'), low('E6')], []));
    const heads = (svg) => [...svg.matchAll(/<use[^>]*class="note-head"[^>]*/g)].map((m) => Number(/ y="(-?[\d.]+)"/.exec(m[0])[1]));
    expect((down.y + Math.min(...heads(down.svg)) - up.y - Math.max(...heads(up.svg))) / SP - 1).toBeLessThan(1.4);
  });
});

describe.each(WIDTHS)('a mark of the tempo over a lower staff, at %i px', (width) => {
  const title = (text) => ({ text: [{ text, bold: true, size: 4 }], placement: 'above', directive: true });
  /** The white over the topmost words of the second staff: to the lines of the first, and to its ink `ink` spaces under them. */
  const over = (upper, ink = 0) => {
    const [[first, second]] = systems(song([upper, [title('In two'), title('With anxiety'), ...plain]], [['bracket', 0, 1]]), width);
    const [y] = [...second.svg.matchAll(/class="system-text" transform="translate\(\S+ (-?[\d.]+)\)/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
    return (second.y + y - 0.7 * 4 * SP - first.y) / SP - 4 - ink;
  };

  test('keeps four spaces to the staff above, so that it belongs to its own', () => {
    expect(over(plain)).toBeGreaterThan(3.9);
    expect(over(plain)).toBeLessThan(4.6);
  });

  test('but opens nothing between the two hands of one instrument', () => {
    const music = (notes) => song([plain, [title('In time'), ...notes]], [['brace', 0, 1]], false);
    for (const [gap] of gaps(music(plain), width)) expect(gap).toBeLessThan(7.5);
  });

  test('and two to the notes there', () => {
    const under = 4; // the foot of a low E
    expect(over(low('E3'), under)).toBeGreaterThan(1.9);
  });
});
