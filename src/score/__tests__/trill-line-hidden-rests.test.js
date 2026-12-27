/** Trill lines whose ends stand on rests, often hidden ones that only hold a place. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const rest = (length, extra = {}) => ({ rest: true, length, ...extra });
const hidden = (length, extra = {}) => ({ length, hidden: true, ...extra });
const voice = (...notes) => ({ clef: 'treble', keySignature: 'C', staff: 'a', notes });
const song = (...voices) => ({ timeSignature: [4, 4], voices });
const START = { ornament: 'trill', trillLine: 'start' };
const STOP = { trillLine: 'stop' };
const filler = (bars) => Array.from({ length: bars }, () => n('B4', '1/1'));

/** Trill signs, waves and heads from left to right; every bar is on one line. */
function read(source, width = 1600) {
  const renderer = new ScoreRenderer({ lineBreaks: [0] }).setSong(source);
  const { body } = renderer.layout(width);
  expect(body).not.toMatch(/NaN|undefined/);
  const ink = [...body.matchAll(/<use href="#rs-([\w-]+)" (?:x="([\d.-]+)"|transform="translate\(([\d.-]+) [\d.-]+\) scale\(([\d.]+)\)")/g)]
    .map(([, name, x, tx, k = 1]) => ({ name, x0: Number(x ?? tx) + box(name).x0 * k, x1: Number(x ?? tx) + box(name).x1 * k }));
  const pick = (re) => ink.filter((i) => re.test(i.name)).sort((a, b) => a.x0 - b.x0);
  const waves = pick(/^wiggleTrill$/);
  return {
    signs: pick(/^ornamentTrill$/), heads: pick(/^notehead/), waves, rests: pick(/^rest/), end: Math.max(...waves.map((w) => w.x1)),
  };
}

const centre = (o) => (o.x0 + o.x1) / 2;

describe('the stop of a trill line', () => {
  test('on a hidden rest ends the line at its note, and the next trill has its own line', () => {
    const { signs, waves, heads } = read(song(
      voice(n('A4', '1/2'), n('A4', '1/2', START), ...filler(3), n('C5', '1/2', START), n('D5', '1/2', STOP)),
      voice(hidden('1/2'), hidden('1/4'), hidden('1/8'), hidden('1/8', STOP)),
    ));
    expect(signs).toHaveLength(2);
    const lines = signs.map((s, i) => waves.filter((w) => w.x0 > s.x0 && !(signs[i + 1] && w.x0 > signs[i + 1].x0)));
    expect(lines[0].length).toBeGreaterThan(0);
    expect(Math.max(...lines[0].map((w) => w.x1))).toBeLessThan(heads[2].x0);
    expect(lines[1].length).toBeGreaterThan(0);
    expect(Math.max(...lines[1].map((w) => w.x1))).toBeLessThan(heads[heads.length - 1].x0);
  });

  test('on a hidden rest after the note takes the line on', () => {
    const lineEnd = (at) => read(song(
      voice(n('A4', '1/2'), n('A4', '1/4', START), hidden('1/4'), n('C5', '1/1')),
      voice(...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => hidden('1/8', i === at ? STOP : {}))),
      { clef: 'treble', keySignature: 'C', notes: [...Array.from({ length: 8 }, () => n('B4', '1/8')), n('B4', '1/1')] },
    )).end;
    expect(lineEnd(7)).toBeGreaterThan(lineEnd(5) + 10);
  });

  test('left out: only ties carry the line on', () => {
    const { end, heads } = read(song(voice(
      n('A4', '1/2', { ...START, tie: 'start' }), n('A4', '1/2', { tie: 'stop' }), ...filler(2),
    )));
    expect(end).toBeGreaterThan(heads[1].x1);
    expect(end).toBeLessThan(heads[2].x0);
  });

  test('on a note of the same pitch that the one before rings into: the line and the tie go on over it', () => {
    const held = (next) => {
      const music = song(voice(n('A4', '1/1', { ...START, letRing: true }), n(next, '1/1', STOP), n('C5', '1/1')));
      const [, tie] = new ScoreRenderer({ lineBreaks: [0] }).setSong(music).layout(1600).body.match(/<path class="tie" d="([^"]*)"/) || [];
      const xs = tie.match(/-?[\d.]+/g).map(Number).filter((_, i) => i % 2 === 0);
      return { ...read(music), tie: Math.max(...xs) };
    };
    const same = held('A4');
    expect(same.end).toBeGreaterThan(same.heads[1].x1 + 40);
    expect(same.heads[1].x0 - same.tie).toBeLessThan(10);
    const other = held('B4');
    expect(other.end).toBeLessThan(other.heads[1].x0);
    expect(other.heads[1].x0 - other.tie).toBeGreaterThan(10);
  });

  test('that is far off does not take the line past a rest', () => {
    const { end, rests } = read(song(voice(n('A4', '1/2', START), rest('1/2'), ...filler(2), n('A4', '1/1', STOP))));
    expect(end).toBeLessThan(rests[0].x0);
  });
});

describe('the start of a trill line', () => {
  test('on a hidden rest before the note belongs to that note', () => {
    const { signs, heads, waves, end } = read(song(
      voice(rest('1/2'), n('E5', '1/2', { tie: 'start' }), n('E5', '1/1', { tie: 'stop', ...STOP })),
      voice(hidden('1/4'), hidden('1/8'), hidden('1/8', { trillLine: 'start' })),
    ));
    expect(signs).toHaveLength(1);
    expect(centre(signs[0])).toBeCloseTo(centre(heads[0]), 0);
    expect(waves[0].x0).toBeGreaterThan(heads[0].x0);
    expect(end).toBeGreaterThan(heads[1].x1);
  });

  test('on a visible rest belongs to the note of the other voice there, not to earlier bars', () => {
    const { signs, heads, waves } = read(song(
      voice(...Array.from({ length: 2 }, () => ({ length: '1/1', fullMeasure: true, rest: true })), rest('1/1', START)),
      voice(...filler(2), n('F4', '1/2', { tie: 'start' }), n('F4', '1/2', { tie: 'stop', ...STOP })),
    ));
    expect(signs).toHaveLength(1);
    expect(centre(signs[0])).toBeCloseTo(centre(heads[2]), 0);
    expect(waves[0].x0).toBeGreaterThan(heads[2].x0);
  });

  test('with no note within a beat draws nothing', () => {
    const { signs, waves } = read(song(voice(rest('1/4', { trillLine: 'start' }), rest('3/4'), ...filler(1)), voice(hidden('1/1'))));
    expect(signs).toHaveLength(0);
    expect(waves).toHaveLength(0);
  });
});

test.each([375, 700, 1000])('a line without a sign gets one, with room for both, at %i px', (width) => {
  const bar = [n('B4', '1/2'), n('B4', '1/4'), n('B4', '1/8', { dotted: true }), n('B4', '1/16', { trillLine: ['start', 'stop'] })];
  const { signs, waves } = read(song(voice(...bar)), width);
  expect(signs).toHaveLength(1);
  expect(waves.length).toBeGreaterThan(0);
  expect(waves[0].x0).toBeGreaterThan(signs[0].x0);
});

test('a MusicXML file with both ends on hidden rests of a helper voice', () => {
  const note = (body, duration, v, type, marks = '', attrs = '') => `<note${attrs}>${body}<duration>${duration}</duration><voice>${v}</voice><type>${type}</type>${marks}</note>`;
  const line = (type) => `<notations><ornaments><wavy-line type="${type}" number="1"/></ornaments></notations>`;
  const pitch = '<pitch><step>E</step><octave>5</octave></pitch>';
  const { song: imported } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>Oboe</part-name></score-part></part-list><part id="P1">
    <measure number="1"><attributes><divisions>8</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      ${note('<rest/>', 16, 1, 'half')}${note(pitch, 16, 1, 'half')}<backup><duration>19</duration></backup>
      ${note('<rest/>', 8, 1001, 'quarter', line('start'), ' print-object="no"')}<forward><duration>8</duration></forward>
      ${note('<rest/>', 2, 1001, '16th', line('stop'), ' print-object="no"')}</measure>
    <measure number="2">${note(pitch, 32, 1, 'whole')}</measure></part></score-partwise>`);
  const { signs, heads, waves, end } = read(imported);
  expect(signs).toHaveLength(1);
  expect(centre(signs[0])).toBeCloseTo(centre(heads[0]), 0);
  expect(waves.length).toBeGreaterThan(0);
  expect(end).toBeLessThan(heads[1].x0);
});

describe('the other note of a trill, a grace in parentheses', () => {
  const other = (more, at = 'grace') => ({ [at]: [{ pitch: 'B4', length: '1/8', headParens: true, ...more }] });
  const beats = { clef: 'treble', keySignature: 'C', notes: Array.from({ length: 8 }, () => n('B4', '1/8')) };
  const grace = (heads) => heads.find((h) => h.name === 'noteheadBlack' && h.x1 - h.x0 < 20);
  const main = (heads) => heads.find((h) => /Whole|Half/.test(h.name));
  test.each([
    ['after the note', [n('A4', '1/1', { ...START, ...other({}, 'graceAfter') })]],
    ['before a later note tied on', [n('A4', '1/2', { ...START, tie: 'start' }), n('A4', '1/2', { ...STOP, tie: 'stop', ...other() })]],
  ])('%s: stands beside the trilled note, under the whole line', (_, notes) => {
    const { heads, end } = read(song(voice(...notes), beats));
    const [small, first] = [grace(heads), main(heads)];
    expect(small.x0 - first.x1).toBeGreaterThan(8);
    expect(small.x0 - first.x1).toBeLessThan(50);
    expect(end).toBeGreaterThan(small.x1 + 100);
  });

  test('without a trill it still closes the note', () => {
    const { heads } = read(song(voice(n('A4', '1/1', other({}, 'graceAfter'))), beats));
    expect(grace(heads).x0 - main(heads).x1).toBeGreaterThan(100);
  });
});
