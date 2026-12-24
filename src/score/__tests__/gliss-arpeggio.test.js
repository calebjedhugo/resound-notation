/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const HEAD = 23.6; // width of a black notehead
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

  test('a start without a stop draws nothing, whatever comes later', () => {
    const div = draw(oneStaff([q('C5', start()), q('D5'), q('E5'), q('F5'), q('G5'), q('F5'), q('E5', stop()), q('D5')]));
    expect(div.querySelectorAll('.glissando')).toHaveLength(0);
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

  test.each([200, 375, 1000])('keeps room for its line at any width (%i px)', (width) => {
    const run = (a, b) => [a, b, a, b].flatMap((p) => [{ pitch: p, length: '1/16', ...start() }, { pitch: p === a ? b : a, length: '1/16', ...stop() }]);
    const div = draw(oneStaff([...run('C5', 'F#5'), ...run('G4', 'C5')]), width);
    const all = lines(div);
    expect(all).toHaveLength(8);
    all.forEach((g) => expect(g.x1 - g.x0).toBeGreaterThanOrEqual(29));
  });
});
