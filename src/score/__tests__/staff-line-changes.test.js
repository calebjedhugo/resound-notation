/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';

const SP = 20;
const quarters = (pitch = 'C5') => Array.from({ length: 4 }, () => ({ pitch, length: '1/4' }));
const empty = { length: '1/1', hidden: true };
const lines = (staffLines) => ({ staffLines });
const clef = (name) => ({ clef: name });
const half = { length: '1/2', hidden: true };

const voice = (id, notes, extra = {}) => ({ id, clef: 'treble', keySignature: 'D', timeSignature: [4, 4], notes: notes.flat(), ...extra });
/** `barlines` maps the index of a bar to the look of its barline, in every staff or `{ staff: look }`. */
const songOf = (voices, { barlines = {}, ...extra } = {}) => {
  const count = Math.max(...voices.map((v) => v.notes.reduce((n, x) => n + (x.length ? Number(x.length[0]) / Number(x.length.slice(2)) : 0), 0)));
  return {
    keySignature: 'D', timeSignature: [4, 4], voices, ...extra,
    measures: Array.from({ length: count }, (_, i) => ({ beats: 4, ...(i ? {} : { time: [4, 4] }), ...(typeof barlines[i] === 'object' ? { staffBarlines: barlines[i] } : barlines[i] && { barline: barlines[i] }) })),
  };
};
const draw = (song, lineBreaks = [0], width = 1000) => {
  const box = document.createElement('div');
  box.innerHTML = new ScoreRenderer({ lineBreaks }).toSvg(song, width);
  return [...box.querySelectorAll('g.system')];
};
const num = (el, name) => Number(el.getAttribute(name));
const staffOf = (system, id) => system.querySelector(`g.staff[data-staff-id="${id}"]`);
const clefs = (staff) => [...staff.querySelectorAll('.clef')].map((u) => {
  const transform = u.getAttribute('transform') || '';
  return { name: u.getAttribute('href').replace('#rs-', ''), x: num(u, 'x') || Number((/translate\(([-\d.]+)/.exec(transform) || [])[1]), full: !/scale\(0?\.7/.test(transform) };
});
const heads = (el) => [...el.querySelectorAll('.note-head')].map((h) => num(h, 'x'));
const keyX = (staff) => Math.min(...[...staff.querySelectorAll('.key-accidental')].map((u) => num(u, 'x')));
/** The runs of one line of the staff, `y` spaces below the top one. */
const runs = (staff, y) => [...((staff.querySelector('.staff-lines') || { getAttribute: () => '' }).getAttribute('d')).matchAll(/M([-\d.]+) ([\d.]+)H([-\d.]+)/g)]
  .map((m) => m.slice(1).map(Number)).filter((m) => m[1] === y * SP && m[2] > m[0]).map((m) => [m[0], m[2]])
  .reduce((all, [a, b]) => { const last = all[all.length - 1]; if (last && Math.abs(last[1] - a) < 0.2) last[1] = b; else all.push([a, b]); return all; }, []);
const bars = (system) => [...system.querySelectorAll('.barlines line:not(.system-barline)')].map((l) => ({ x: num(l, 'x1'), h: num(l, 'y2') - num(l, 'y1') })).sort((a, b) => a.x - b.x);

describe('the clef where a line starts on a staff without its five lines', () => {
  const missing = (n, extra) => [voice('a', [quarters(), lines(n), empty, empty], extra), voice('b', [quarters(), quarters(), quarters()])];

  test.each([0, 1])('is left out on %i lines; the key keeps its place', (n) => {
    const system = draw(songOf(missing(n)), [0, 1])[1];
    expect(clefs(staffOf(system, 'a'))).toEqual([]);
    expect(clefs(staffOf(system, 'b'))).toHaveLength(1);
    expect(keyX(staffOf(system, 'a'))).toBeCloseTo(keyX(staffOf(system, 'b')), 1);
  });

  test('takes no room if no staff prints one', () => {
    const second = (n) => staffOf(draw(songOf([voice('a', [quarters(), lines(n), empty, empty])]), [0, 1])[1], 'a');
    expect(keyX(second(5)) - keyX(second(0))).toBeGreaterThan(2 * SP);
    expect(keyX(second(0))).toBeCloseTo(SP, 0);
  });

  test('is printed on one line for percussion', () => {
    const system = draw(songOf([voice('a', [quarters('E4'), quarters('E4')], { clef: 'percussion', lines: 1 })]), [0, 1])[1];
    expect(clefs(staffOf(system, 'a'))).toHaveLength(1);
  });

  test('is printed on one line in an instrument of two staves, not without lines', () => {
    const second = (n) => draw(songOf(missing(n), { staffGroups: [{ type: 'brace', voiceIds: ['a', 'b'] }] }), [0, 1])[1];
    expect(clefs(staffOf(second(1), 'a'))).toHaveLength(1);
    expect(clefs(staffOf(second(0), 'a'))).toHaveLength(0);
  });
});

describe('the clef where the five lines come back', () => {
  const back = (...before) => songOf([voice('a', [quarters(), lines(0), ...before, lines(5), quarters('C4')])]);

  test('is not repeated if it is still the last one shown', () => {
    expect(clefs(draw(back(empty))[0])).toHaveLength(1);
    expect(clefs(draw(back(empty), [0, 1])[1])).toHaveLength(0);
  });

  test.each([375, 1000])('is printed full size after the barline if it changed meanwhile, at %i px', (width) => {
    const [system] = draw(back(clef('bass'), empty), [0], width);
    const all = clefs(system);
    expect(all.map((c) => c.name)).toEqual(['gClef', 'fClef']);
    expect(all[1].full).toBe(true);
    expect(all[1].x).toBeGreaterThan(bars(system)[1].x);
    expect(heads(system)[4] - all[1].x).toBeGreaterThan(3 * SP);
  });

  test('also when both change at once, and when no clef was shown before', () => {
    const [system] = draw(back(empty, clef('bass')));
    expect(clefs(system).map((c) => [c.name, c.full])).toEqual([['gClef', true], ['fClef', true]]);
    expect(clefs(draw(songOf([voice('a', [empty, lines(5), quarters()], { lines: 0 })]))[0])).toHaveLength(1);
  });

  test('inside a bar the lines begin before it', () => {
    const [system] = draw(songOf([voice('a', [quarters(), lines(0), clef('bass'), half, lines(5), { pitch: 'C4', length: '1/2' }])]));
    const back = clefs(system)[1];
    expect([back.name, back.full]).toEqual(['fClef', true]);
    expect(back.x).toBeGreaterThan(runs(staffOf(system, 'a'), 0)[1][0]);
    expect(back.x).toBeLessThan(heads(system)[4] - SP);
  });

  test('at the start of a line it is the clef of that line', () => {
    expect(clefs(draw(back(clef('bass'), empty), [0, 2])[1]).map((c) => c.name)).toEqual(['fClef']);
  });
});

describe('lines broken by the renderer', () => {
  /** Free reflow in a narrow window: every line with its bars and what its staff shows. */
  const reflow = (song, width = 375) => {
    const box = document.createElement('div');
    box.innerHTML = new ScoreRenderer().toSvg(song, width);
    return [...box.querySelectorAll('g.system')].map((el) => ({ el, first: num(el, 'data-start-measure'), last: num(el, 'data-end-measure') }));
  };
  const sixteenths = (pitch) => Array.from({ length: 16 }, () => ({ pitch, length: '1/16' }));
  // Bar 1 is full, so a line starts at bar 2, where the staff has `n` lines; the five come back in bar 3.
  const song = (n, { change = [], late = quarters('C4'), extra = {}, others = [] } = {}) => songOf([voice('a', [sixteenths('C5'), sixteenths('C5'), lines(n), empty, ...change, lines(5), late], extra), ...others]);
  const second = (...args) => {
    const line = reflow(song(...args)).find((s) => s.first === 2);
    expect(line.last).toBe(3);
    return line.el;
  };

  test.each([0, 1])('a clef stands at the start if the five lines come back for notes, after %i lines', (n) => {
    const el = second(n);
    const [only, ...more] = clefs(staffOf(el, 'a'));
    expect(more).toEqual([]);
    expect([only.name, only.full]).toEqual(['gClef', true]);
    expect(keyX(staffOf(el, 'a')) - only.x).toBeGreaterThan(2 * SP);
    expect(only.x).toBeLessThan(heads(el)[0]);
  });

  test('not if only rests follow, nor if a clef comes with the lines', () => {
    expect(clefs(second(0, { late: Array.from({ length: 4 }, () => ({ length: '1/4' })) }))).toEqual([]);
    const all = clefs(second(0, { change: [clef('bass')] }));
    expect(all.map((c) => c.name)).toEqual(['fClef']);
    expect(all[0].x).toBeGreaterThan(3 * SP);
  });

  test('so it does for notes the file leaves without lines', () => {
    const el = second(0, { change: [{ pitch: 'C4', length: '1/4' }, { length: '1/4', hidden: true }], late: [{ length: '1/2' }] });
    expect(clefs(staffOf(el, 'a')).map((c) => c.name)).toEqual(['gClef']);
  });

  test('it is the clef the notes are read in', () => {
    const notes = [sixteenths('C5'), sixteenths('C5'), lines(0), clef('bass'), empty, clef('treble'), lines(5), quarters('C4')];
    const line = reflow(songOf([voice('a', notes)])).find((s) => s.first === 2);
    expect(line.last).toBe(3);
    expect(clefs(line.el).map((c) => c.name)).toEqual(['gClef']);
  });

  test('a line that ends before the notes has none, and given line breaks keep the look of the original', () => {
    const plain = songOf([voice('a', [quarters(), lines(0), empty, lines(5), quarters('C4')])]);
    expect(clefs(draw(plain, [0, 1, 2])[1])).toEqual([]);
    expect(clefs(draw(plain, [0, 1])[1])).toEqual([]);
    const long = songOf([voice('a', [sixteenths('C5'), sixteenths('C5'), lines(0), ...Array.from({ length: 14 }, () => sixteenths('C5').map((s) => ({ ...s, hidden: true }))), lines(5), quarters('C4')])]);
    const bare = reflow(long).filter((s) => s.first >= 2 && s.last < 16);
    expect(bare.length).toBeGreaterThan(0);
    for (const s of bare) expect(clefs(s.el)).toEqual([]);
  });

  test.each([320, 375, 500, 700, 1000])('every note on five lines has a clef before it on its line, at %i px', (width) => {
    const notes = [quarters(), lines(0), empty, empty, lines(5), quarters('C4'), lines(1), empty, clef('bass'), empty, lines(5), quarters('C3'), lines(0), empty, lines(5), quarters('C3')];
    for (const { el } of reflow(songOf([voice('a', notes)]), width)) {
      const first = Math.min(...heads(el));
      if (first < Infinity) expect(Math.min(...clefs(el).map((c) => c.x))).toBeLessThan(first);
    }
  });
});

describe('five lines before a short barline', () => {
  const notes = (n = 4) => [...quarters().slice(0, n), ...Array.from({ length: 4 - n }, () => ({ length: '1/4', hidden: true }))];

  test.each([375, 1000])('stop after the last note, and the middle line runs on, at %i px', (width) => {
    const [system] = draw(songOf([voice('a', [notes(), lines(1), empty])], { barlines: { 0: 'short' } }), [0], width);
    const [stop] = runs(staffOf(system, 'a'), 0);
    const [first] = bars(system);
    const last = heads(system)[3] + 23.6;
    expect((stop[1] - last) / SP).toBeCloseTo(1.3, 0);
    expect(first.x - stop[1]).toBeGreaterThan(2 * SP);
    expect(first.h).toBeCloseTo(2 * SP, 0);
    expect(runs(staffOf(system, 'a'), 2)).toHaveLength(1);
  });

  test.each([375, 1000])('time that the bar leaves open after them takes room, though the song does not state it, at %i px', (width) => {
    const eighths = Array.from({ length: 4 }, () => ({ pitch: 'C5', length: '1/8' }));
    const song = { keySignature: 'D', timeSignature: [4, 4], voices: [voice('a', [eighths, lines(1), empty, empty])], measures: [{ beats: 2, time: [4, 4], barline: 'short' }, { beats: 4 }, { beats: 4 }] };
    const [system] = draw(song, [0], width);
    const [stop] = runs(staffOf(system, 'a'), 0);
    const xs = heads(system);
    expect(bars(system)[0].x - stop[1]).toBeGreaterThan(2 * (xs[1] - xs[0]));
  });

  test('stop in the same way where no barline is drawn before a bar on one line', () => {
    const [system] = draw(songOf([voice('a', [notes(2), lines(1), empty])], { barlines: { 0: 'none' } }));
    const last = heads(system)[1] + 23.6;
    expect((runs(staffOf(system, 'a'), 0)[0][1] - last) / SP).toBeCloseTo(1.3, 0);
  });

  test('any other barline is where they change', () => {
    const [system] = draw(songOf([voice('a', [notes(), lines(1), empty])]));
    expect(Math.abs(runs(staffOf(system, 'a'), 0)[0][1] - bars(system)[0].x)).toBeLessThan(2);
  });

  test('hidden rests do not count as the end of the music', () => {
    const [system] = draw(songOf([voice('a', [notes(2), lines(1), empty])], { barlines: { 0: 'short' } }));
    expect((runs(staffOf(system, 'a'), 0)[0][1] - heads(system)[1] - 23.6) / SP).toBeCloseTo(1.3, 0);
  });

  test('start again at the barline where the next bar has five lines too', () => {
    const [system] = draw(songOf([voice('a', [notes(), quarters()])], { barlines: { 0: 'short' } }));
    const top = runs(staffOf(system, 'a'), 0);
    expect(top).toHaveLength(2);
    expect(Math.abs(top[1][0] - bars(system)[0].x)).toBeLessThan(2);
    // The barline spans them, though the file calls it short.
    expect(bars(system)[0].h).toBeCloseTo(4 * SP, 0);
  });

  test('do not start again at the end of a line, unless a new key follows', () => {
    const at = (...change) => draw(songOf([voice('a', [notes(), ...change, quarters()])], { barlines: { 0: 'short' } }), [0, 1])[0];
    expect(runs(staffOf(at(), 'a'), 0)).toHaveLength(1);
    expect(bars(at())[0].h).toBeCloseTo(2 * SP, 0);
    expect(runs(staffOf(at({ keySignature: 'A' }), 'a'), 0)).toHaveLength(2);
    expect(bars(at({ keySignature: 'A' }))[0].h).toBeCloseTo(4 * SP, 0);
  });

  test('stop only on the staff that asks for it, and not in a bar of rest', () => {
    const [system] = draw(songOf([voice('a', [notes(), quarters()]), voice('b', [quarters(), quarters()])], { barlines: { 0: { a: 'short' } } }));
    expect(runs(staffOf(system, 'a'), 0)).toHaveLength(2);
    expect(runs(staffOf(system, 'b'), 0)).toHaveLength(1);
    const [rest] = draw(songOf([voice('a', [{ length: '1/1', fullMeasure: true }, quarters()])], { barlines: { 0: 'short' } }));
    expect(runs(staffOf(rest, 'a'), 0)).toHaveLength(1);
  });

  test('one line runs across the barline to the next notes, though nothing else fills the time', () => {
    const later = [half, { pitch: 'C5', length: '1/2' }];
    const [system] = draw(songOf([voice('a', [notes(), lines(1), later])], { barlines: { 0: 'short' } }));
    const top = runs(staffOf(system, 'a'), 0);
    const [first] = bars(system);
    expect(first.h).toBeCloseTo(2 * SP, 0);
    expect(top[1][0] - first.x).toBeGreaterThan(2 * SP);
    expect(top[1][0]).toBeLessThan(heads(system)[4]);
  });
});

describe('the end of a line before a bar in which the staff has no lines', () => {
  const change = (key) => {
    const song = songOf([voice('a', [quarters(), ...(key ? [{ keySignature: key }] : []), lines(0), empty]), voice('b', [quarters(), quarters()])]);
    song.measures[1].time = [3, 4];
    const [system] = draw(song, [0, 1]);
    return ['a', 'b'].map((id) => runs(staffOf(system, id), 0).pop()[1] - bars(system)[0].x);
  };

  test('the lines stop at the barline, though another staff goes on to its new time', () => {
    const [without, other] = change();
    expect(without).toBeLessThan(0.2 * SP);
    expect(other).toBeGreaterThan(SP);
  });

  test('a new key keeps its lines', () => expect(change('A')[0]).toBeGreaterThan(SP));
});
