/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { textWidth } from '../metrics.js';

const HEAD = 23.6; // width of a black notehead
const WAVE = { x0: -2.64, x1: 23.36 }; // ink of one wiggle
const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const rest = (length = '1/4') => ({ length });
const start = (line = 'straight', id = 'g1') => ({ gliss: { id, type: 'start', line } });
const stop = (line = 'straight', id = 'g1') => ({ gliss: { id, type: 'stop', line } });

const draw = (song, width = 900) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  return div;
};
const num = (el, name) => Number(el.getAttribute(name));
const shift = (el) => (/translate\((-?[\d.]+)[ ,]+(-?[\d.]+)\)/.exec(el.getAttribute('transform') || '') || [0, 0, 0]).slice(1).map(Number);
/** Every notehead and accidental with its place in the system. */
const ink = (div, cls) => [...div.querySelectorAll(`.${cls}`)].map((el) => {
  const dy = shift(el.closest('.staff'))[1];
  const [tx, ty] = el.hasAttribute('x') ? [num(el, 'x'), num(el, 'y')] : shift(el);
  return { x: tx, y: ty + dy };
}).sort((a, b) => a.x - b.x);
/** Rolled chords: a wave is drawn along x and turned upright. */
const waves = (div) => [...div.querySelectorAll('.arpeggio')].map((el) => {
  const [x, y] = shift(el);
  const runs = [...el.querySelectorAll('use')].map((u) => num(u, 'x'));
  const dy = el.closest('.staff') ? shift(el.closest('.staff'))[1] : 0;
  return { x, bottom: y + dy - Math.min(...runs), top: y + dy - Math.max(...runs) - 20.4 };
});
const lines = (div) => [...div.querySelectorAll('line.glissando')].map((el) => ({ x0: num(el, 'x1'), y0: num(el, 'y1'), x1: num(el, 'x2'), y1: num(el, 'y2') }));

const oneStaff = (...voices) => ({
  timeSignature: [4, 4],
  voices: voices.map((notes, i) => ({ id: `v${i}`, staff: 's', part: 'P1', clef: 'treble', keySignature: 'C', notes })),
});
const piano = (right, left) => ({
  timeSignature: [4, 4],
  staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
  voices: [
    { id: 'r', staff: 'r', part: 'P1', clef: 'treble', keySignature: 'C', notes: right },
    { id: 'l', staff: 'l', part: 'P1', clef: 'bass', keySignature: 'C', notes: left },
  ],
});

describe('rolled chords written as a wavy glissando', () => {
  const xmlNote = (step, octave, mark = '', chord = '') => `<note>${chord}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>${mark && `<notations><glissando type="${mark}" number="1" line-type="wavy"/></notations>`}</note>`;

  test('both ends on one chord: an upright wave beside it, no glissando', () => {
    const { song } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1"><measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      ${xmlNote('G', 4)}${xmlNote('E', 4, 'stop')}${xmlNote('B', 4, '', '<chord/>')}${xmlNote('E', 5, 'start', '<chord/>')}${xmlNote('G', 4)}${xmlNote('G', 4)}</measure></part></score-partwise>`);
    const div = draw(song);
    expect(div.querySelectorAll('.glissando')).toHaveLength(0);
    const [wave, ...more] = waves(div);
    expect(more).toHaveLength(0);
    const heads = ink(div, 'note-head');
    const chord = heads.filter((h) => Math.abs(h.x - heads[1].x) < 1);
    expect(chord).toHaveLength(3);
    // Between the note before and the chord, touching neither.
    expect(wave.x - 5).toBeGreaterThan(heads[0].x + HEAD);
    expect(wave.x + 5).toBeLessThan(chord[0].x - 5);
    expect(wave.top).toBeLessThan(Math.min(...chord.map((h) => h.y)));
    expect(wave.bottom).toBeGreaterThan(Math.max(...chord.map((h) => h.y)));
  });

  test.each([320, 1000])('over two staves: one wave through both, clear of every accidental and dynamic (%i px)', (width) => {
    const chord = (extra) => [{ ...q('F#5', { length: '1/2' }), ...extra }, q('C5', { length: '1/2' })];
    const song = piano(
      [q('C5', { length: '1/2' }), [{ ...chord(start('wavy'))[0], dynamics: 'mp' }, chord({})[1]]],
      [q('C3', { length: '1/2' }), [{ ...q('Eb3', { length: '1/2' }), ...stop('wavy') }, q('Bb3', { length: '1/2' })]],
    );
    const div = draw(song, width);
    const all = waves(div);
    expect(all).toHaveLength(1);
    const signs = ink(div, 'accidental');
    expect(signs.length).toBeGreaterThan(1);
    expect(all[0].x + 5).toBeLessThan(signs[0].x);
    const ys = ink(div, 'note-head').filter((h) => h.x > all[0].x).map((h) => h.y);
    expect(all[0].top).toBeLessThan(Math.min(...ys));
    expect(all[0].bottom).toBeGreaterThan(Math.max(...ys));
    expect(num(div.querySelector('.dynamic use'), 'x')).toBeGreaterThan(all[0].x + 5);
  });

  test.each([['E4', 'G4', 0, 1], ['E4', 'B4', 0, 3], ['F4', 'A4', 1, 2]])('the wave passes the outer heads of the whole chord, marked %s to %s', (low, high, a, b) => {
    const chord = ['E4', 'F4', 'A4', 'B4'].map((p) => q(p));
    if (high === 'G4') chord.splice(1, 3, q('G4'));
    Object.assign(chord[a], stop('wavy'));
    Object.assign(chord[b], start('wavy'));
    const div = draw(oneStaff([q('G4'), chord, rest('1/2')]));
    const all = [...div.querySelectorAll('.arpeggio')];
    expect(all).toHaveLength(1);
    const runs = [...all[0].querySelectorAll('use')].map((u) => num(u, 'x'));
    const foot = shift(all[0])[1] + shift(all[0].closest('.staff'))[1];
    const ys = ink(div, 'note-head').slice(1).map((h) => h.y);
    const past = [foot - Math.min(...runs) - WAVE.x0 - (Math.max(...ys) + 10), Math.min(...ys) - 10 - (foot - Math.max(...runs) - WAVE.x1)];
    past.forEach((d) => { expect(d).toBeGreaterThanOrEqual(5.9); expect(d).toBeLessThan(18); });
    expect(past[0]).toBeCloseTo(past[1], 0);
  });

  test('the wave keeps clear of ledger lines, which reach past the heads', () => {
    const gap = (low) => {
      const div = draw(oneStaff([[q(low, start('wavy')), q('G4'), q('C5', stop('wavy'))], rest(), rest('1/2')]));
      return ink(div, 'note-head')[0].x - waves(div)[0].x;
    };
    expect(gap('C4') - gap('E4')).toBeCloseTo(3, 0);
  });

  test('several starts and stops in one chord give one wave', () => {
    const both = (id1, id2) => ({ gliss: [{ ...start('wavy', id1).gliss }, { ...stop('wavy', id2).gliss }] });
    const div = draw(oneStaff([[q('C4', both('g1', 'g2')), q('E4'), q('G4', both('g2', 'g1'))], rest('1/2'), rest()]));
    expect(waves(div)).toHaveLength(1);
    expect(div.querySelectorAll('.glissando')).toHaveLength(0);
  });

  test('both ends on one note of a chord roll the whole chord; on a single note they make a fall', () => {
    const both = { gliss: [start('wavy').gliss, stop('wavy').gliss] };
    const div = draw(oneStaff([[q('G4', both), q('B4'), q('Eb5')], rest('3/4')]));
    expect(div.querySelectorAll('.glissando')).toHaveLength(0);
    const [wave, ...more] = waves(div);
    expect(more).toHaveLength(0);
    const heads = ink(div, 'note-head').map((h) => h.y);
    expect(wave.top).toBeLessThan(Math.min(...heads) - 10);
    expect(wave.bottom).toBeGreaterThan(Math.max(...heads) + 10);
    expect(wave.x + 10).toBeLessThan(ink(div, 'accidental')[0].x);

    const single = draw(oneStaff([q('G4', both), rest('3/4')]));
    expect(waves(single)).toHaveLength(0);
    expect(single.querySelectorAll('.glissando')).toHaveLength(1);
  });

  test('two hands rolled one after the other, start and stop swapped, stay two waves', () => {
    const div = draw(piano(
      [[{ ...q('C5'), ...start('wavy') }, q('E5')], rest(), [{ ...q('C5'), ...stop('wavy') }, q('E5')], rest()],
      [[{ ...q('C3'), ...stop('wavy') }, q('E3')], rest(), [{ ...q('C3'), ...start('wavy') }, q('E3')], rest()],
    ));
    expect(waves(div)).toHaveLength(2);
    expect(div.querySelectorAll('.glissando')).toHaveLength(0);
  });
});

describe('glissandi', () => {
  test('ends on a grace note', () => {
    const div = draw(oneStaff([q('G4', start()), q('B4', { grace: { pitch: 'E4', length: '1/8', type: 'acciaccatura', ...stop() } }), rest('1/2')]));
    const [g, ...more] = lines(div);
    expect(more).toHaveLength(0);
    const grace = shift(div.querySelector('.note-head.grace'));
    expect(g.x1).toBeLessThan(grace[0]);
    expect(g.x1).toBeGreaterThan(grace[0] - 15);
    expect(g.y1).toBeCloseTo(grace[1], 0);
  });

  test('ends on a grace note that closes the bar after its own note', () => {
    const div = draw(oneStaff([q('B4', { length: '1/1', ...start(), graceAfter: { pitch: 'A4', length: '1/8', ...stop() } })]));
    const [g] = lines(div);
    expect(g.x1 - g.x0).toBeGreaterThanOrEqual(29);
    expect(g.x1).toBeLessThan(shift(div.querySelector('.note-head.grace'))[0]);
  });

  test('ends in another voice, not at a later stop in its own', () => {
    const div = draw(oneStaff(
      [q('D4', start()), q('G3'), q('G3'), q('G3', stop())],
      [rest(), q('A5', stop()), q('A5'), q('A5')],
    ));
    const all = lines(div);
    expect(all).toHaveLength(1);
    const high = ink(div, 'note-head').filter((h) => h.x > all[0].x0).sort((a, b) => a.y - b.y || a.x - b.x)[0];
    expect(all[0].x1).toBeLessThan(high.x);
    expect(all[0].x1).toBeGreaterThan(high.x - 15);
    expect(all[0].y1).toBeLessThan(all[0].y0 - 60);
  });

  test('passes over the written notes between its start and its stop', () => {
    const div = draw(oneStaff([q('A5', start()), q('G5'), q('F5'), q('E5', stop()), q('D5'), q('C5'), rest('1/2')]));
    const [g, ...more] = lines(div);
    expect(more).toHaveLength(0);
    const heads = ink(div, 'note-head');
    expect(g.x0 - (heads[0].x + HEAD)).toBeCloseTo(7, 0);
    expect(heads[3].x - g.x1).toBeCloseTo(7, 0);
    expect([g.y0, g.y1]).toEqual([heads[0].y, heads[3].y]);
  });

  test('a start whose stop is missing draws nothing: the next start of its number takes the stop', () => {
    const div = draw(oneStaff([q('C5', start()), q('D5'), q('E5', start()), q('F5'), q('G5', stop()), q('F5'), q('E5', stop()), q('D5')]));
    const all = lines(div);
    expect(all).toHaveLength(1);
    const heads = ink(div, 'note-head');
    expect(all[0].x0).toBeGreaterThan(heads[2].x);
    expect(all[0].x1).toBeLessThan(heads[4].x);
  });

  test('a wavy one reaches from head to head, however long it is', () => {
    const div = draw(oneStaff([q('C5', start('wavy')), q('D5', stop('wavy')), { ...q('A4', start('wavy')), length: '1/2' }, { ...q('G4', stop('wavy')), length: '1/1' }]));
    const heads = ink(div, 'note-head');
    const all = [...div.querySelectorAll('.glissando')];
    expect(all).toHaveLength(2);
    all.forEach((el, i) => {
      const angle = Number(/rotate\((-?[\d.]+)\)/.exec(el.getAttribute('transform'))[1]);
      const stretch = Number(/scale\(([\d.]+)/.exec(el.innerHTML)[1]);
      const runs = [...el.querySelectorAll('use')].map((u) => num(u, 'x'));
      const at = (x) => shift(el)[0] + x * stretch * Math.cos((angle * Math.PI) / 180);
      expect(at(Math.min(...runs) + WAVE.x0) - (heads[2 * i].x + HEAD)).toBeCloseTo(7, 0);
      expect(heads[2 * i + 1].x - at(Math.max(...runs) + WAVE.x1)).toBeCloseTo(7, 0);
    });
  });

  describe('its text', () => {
    const run = (text, length) => oneStaff(['A5', 'G5', 'F5', 'E5', 'D5', 'C5', 'B4', 'A4']
      .map((p, i) => ({ ...q(p), length, ...(i === 0 ? { gliss: { ...start().gliss, text } } : i === 5 ? stop() : {}) })));

    test('runs along the line, above it and clear of the notes between', () => {
      const div = draw(run('black key gliss.', '1/8'));
      const [g] = lines(div);
      const [text, ...more] = [...div.querySelectorAll('.glissando-text')];
      expect(more).toHaveLength(0);
      expect(text.textContent).toBe('black key gliss.');
      const [x, y] = shift(text);
      expect([x, y]).toEqual([g.x0, g.y0]);
      const angle = (Number(/rotate\((-?[\d.]+)\)/.exec(text.getAttribute('transform'))[1]) * Math.PI) / 180;
      expect(Math.tan(angle)).toBeCloseTo((g.y1 - g.y0) / (g.x1 - g.x0), 2);
      expect(num(text, 'x')).toBeCloseTo(Math.hypot(g.x1 - g.x0, g.y1 - g.y0) / 2, 0);
      // How far each head between reaches above the line, against the baseline of the words.
      const above = ink(div, 'note-head').slice(1, 5).map((h) => (h.x + HEAD / 2 - x) * Math.sin(angle) - (h.y - 10 - y) * Math.cos(angle));
      expect(-num(text, 'y')).toBeGreaterThan(Math.max(8, ...above) + 5);
    });

    const falling = (text, extra = {}) => oneStaff([q('A5', { ...extra, gliss: { ...start().gliss, text } }), q('A4', stop()), q('A4'), q('A4')]);

    test('is left out if it only says "glissando" and is longer than the line, or could not stand near it', () => {
      const crowded = oneStaff([q('A4', { length: '1/2', articulation: 'fermata', gliss: { ...start().gliss, text: 'Glissando' } }), q('F5', { articulation: 'fermata', ...stop() }), q('A4')]);
      for (const song of [falling('Glissando', { length: '1/16' }), crowded]) {
        const div = draw(song, 420);
        expect(lines(div)).toHaveLength(1);
        expect(div.querySelectorAll('.glissando-text')).toHaveLength(0);
      }
    });

    test.each([300, 375, 1000])('that says more is always printed, and has the length of the line, at %i px', (width) => {
      const div = draw(falling('black key gliss.'), width);
      const [text] = div.querySelectorAll('.glissando-text');
      const [g] = lines(div);
      expect(textWidth(text.textContent, num(text, 'font-size'))).toBeLessThanOrEqual(Math.hypot(g.x1 - g.x0, g.y1 - g.y0) + 1);
    });
  });

  test('start and stop on one note: a short fall after it', () => {
    const div = draw(oneStaff([q('G5', { gliss: [start().gliss, stop().gliss] }), q('F#5', { length: '1/4' }), rest('1/2')]));
    const [g, ...more] = lines(div);
    expect(more).toHaveLength(0);
    const heads = ink(div, 'note-head');
    expect(g.x0).toBeGreaterThan(heads[0].x + HEAD);
    expect(g.y1).toBeGreaterThan(g.y0);
    expect(g.x1).toBeLessThan(ink(div, 'accidental')[0].x);
  });

  test('goes on at a readable length after a line break, before an accidental too', () => {
    const div = document.createElement('div');
    const song = oneStaff([q('C5'), q('C5'), q('C5'), q('E5', start()), q('Ab5', stop()), q('C5'), q('C5'), q('C5')]);
    div.innerHTML = new ScoreRenderer({ lineBreaks: [1] }).toSvg(song, 600);
    const [, second] = lines(div);
    expect(second.x1 - second.x0).toBeGreaterThanOrEqual(36);
  });

  test.each([200, 375, 1000])('keeps room for its line at any width (%i px)', (width) => {
    const run = (a, b) => [a, b, a, b].flatMap((p) => [{ pitch: p, length: '1/16', ...start() }, { pitch: p === a ? b : a, length: '1/16', ...stop() }]);
    const div = draw(oneStaff([...run('C5', 'F#5'), ...run('G4', 'C5')]), width);
    const all = lines(div);
    expect(all).toHaveLength(8);
    all.forEach((g) => expect(g.x1 - g.x0).toBeGreaterThanOrEqual(29));
  });
});

test.each([250, 1000])('a glissando past a tied note shows on both sides of it (%i px)', (width) => {
  const div = draw(oneStaff([{ pitch: 'E4', length: '1/16', tie: 'start', ...start() }, { pitch: 'E4', length: '1/16', tie: 'stop' }, q('D4', stop()), rest('1/2')]), width);
  const [g] = lines(div);
  const [, tied, last] = ink(div, 'note-head');
  expect(tied.x - g.x0).toBeGreaterThan(29);
  expect(last.x - tied.x - HEAD).toBeGreaterThan(29);
});

test.each([375, 1000])('one that leads into the next bar passes over the notes of another staff, which stay even (%i px)', (width) => {
  const sixteenths = ['C4', 'E4', 'D4', 'F4', 'C4', 'E4', 'D4', 'F4'].map((pitch) => ({ pitch, length: '1/16' }));
  const div = draw({
    timeSignature: [2, 4],
    voices: [[q('G4', { length: '1/2', ...start() }), q('C5', { length: '1/2', ...stop() })], [...sixteenths, ...sixteenths]]
      .map((notes, i) => ({ id: `v${i}`, staff: `s${i}`, part: `P${i}`, clef: 'treble', keySignature: 'C', notes })),
  }, width);
  const heads = ink(div, 'note-head').filter(({ y }) => y > 120).slice(0, 8);
  const gaps = heads.slice(1).map(({ x }, i) => x - heads[i].x);
  expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.05);
  expect(lines(div)[0].x1 - lines(div)[0].x0).toBeGreaterThan(30);
});

test('the notes of a written-out glissando keep their even spacing', () => {
  const run = (first, last) => oneStaff([{ pitch: 'E5', length: '1/16', ...first }, ...['D5', 'C5'].map((pitch) => ({ pitch, length: '1/16' })), { pitch: 'B4', length: '1/16', ...last }, rest('3/4')]);
  const places = (music) => ink(draw(music, 250), 'note-head').map((h) => h.x);
  expect(places(run(start(), stop()))).toEqual(places(run({}, {})));
});

describe('a plain solid line from one note to the next', () => {
  const WIDTHS = [320, 1000];
  const bend = (type, offset = 0) => ({ line: type, id: 'b', dash: 'solid', placement: 'above', ...(offset ? { offset } : {}) });
  const half = (pitch, extra = {}) => ({ pitch, length: '1/2', ...extra });
  const yOfHead = (div, i) => ink(div, 'note-head')[i].y;

  test.each(WIDTHS)('is a glissando from head to head, at %i px', (width) => {
    const div = draw(oneStaff([half('G5'), bend('start', 0.2), half('C5'), bend('stop', 0.1), half('E4'), half('C5')]), width);
    const [g, ...more] = lines(div);
    expect(more).toHaveLength(0);
    const heads = ink(div, 'note-head');
    expect(g.x0).toBeGreaterThan(heads[1].x + HEAD);
    expect(g.x1).toBeLessThan(heads[2].x);
    expect([g.y0, g.y1]).toEqual([yOfHead(div, 1), yOfHead(div, 2)]);
  });

  test.each([['falls', 'G4', 'G5'], ['rises', 'G5', 'G4']])('in a chord it %s from the note that is not tied on, away from the tie', (_, stays, moves) => {
    const div = draw(oneStaff([[half(stays, { tie: 'start' }), half(moves)], bend('stop', 0.1), half(stays, { tie: 'stop' })].flatMap((x, i) => (i ? [x] : [bend('start', 0.1), x]))));
    const [g] = lines(div);
    const heads = ink(div, 'note-head');
    const y = (pitch) => ({ G4: Math.max, G5: Math.min }[pitch])(heads[0].y, heads[1].y);
    expect([g.y0, g.y1]).toEqual([y(moves), y(stays)]);
    const tie = div.querySelector('.tie').getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const [level, bow] = [tie[1], tie[3]];
    expect(Math.sign(bow - level)).toBe(stays === 'G4' ? 1 : -1);
  });

  test('falls as long as it lasts, if a rest follows', () => {
    const div = draw(oneStaff([bend('start', 0.1), half('A5'), bend('stop', -0.1), rest('1/2')]));
    const [g] = lines(div);
    expect(g.y1 - g.y0).toBeCloseTo(40, 0);
    expect(g.x1 - g.x0).toBeGreaterThan(100);
  });

  test('stops for a new time signature that it would touch', () => {
    const div = draw(oneStaff([half('C5'), bend('start', 0.1), half('E4'), { timeSignature: [3, 4] }, bend('stop', 0.1), half('E5'), q('C5')]));
    const [one, two, ...more] = lines(div);
    expect(more).toHaveLength(0);
    expect(two.x0 - one.x1).toBeGreaterThan(30);
    expect((two.y1 - two.y0) / (two.x1 - two.x0)).toBeCloseTo((one.y1 - one.y0) / (one.x1 - one.x0), 1);
  });

  test('stands above the staff as before if it passes over written notes', () => {
    const div = draw(oneStaff([bend('start', 0.1), q('C5'), q('E5'), q('C5'), q('E5'), bend('stop')]));
    expect(lines(div)).toHaveLength(0);
  });
});
