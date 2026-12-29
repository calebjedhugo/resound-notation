import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { ScoreRenderer } from '../ScoreRenderer.js';
import { box } from '../metrics.js';

const rests = (n) => Array.from({ length: n }, () => ({ length: '1/1', fullMeasure: true }));
const quarters = (pitch, n) => Array.from({ length: n * 4 }, () => ({ pitch, length: '1/4' }));
const voice = (id, notes, extra = {}) => ({ id, staff: id, clef: 'treble', keySignature: 'C', notes, ...extra });
const family = (...voiceIds) => ({ type: 'bracket', barlines: true, voiceIds });
const score = (voices, extra = {}) => ({ timeSignature: [4, 4], timeDisplay: 'large', voices, ...extra });

/** Every staff of every system: where it is and the large signatures it holds. */
function staves(svg) {
  return svg.split('<g class="system"').slice(1).flatMap((system, line) => system.split('<g class="staff" ').slice(1).map((s) => {
    const [, id, y, k] = s.match(/^data-staff-id="([^"]*)" transform="translate\(0 ([\d.-]+)\)(?: scale\(([\d.]+)\))?"/);
    const own = s.split('<g class="barlines">')[0];
    const times = [...own.matchAll(/<g class="time-large" transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)">/g)]
      .map((m) => ({ x: Number(m[1]), top: Number(m[2]), scale: Number(m[3]), middle: Number(m[2]) + 40 * Number(m[3]) }));
    return { line, id, y: Number(y), k: Number(k || 1), times, own };
  }));
}
const holders = (svg, line = 0) => staves(svg).filter((s) => s.line === line && s.times.length).map((s) => s.id);
const draw = (song, width = 900, options = {}) => new ScoreRenderer(options).toSvg(song, width);

describe('large time signatures', () => {
  test('a spacer staff gives its signature to the next printed staff', () => {
    const attributes = (time, more = '') => `<attributes><divisions>4</divisions><time${time}><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef>${more}</attributes>`;
    const part = (id, attrs, body) => `<part id="${id}"><measure number="1">${attrs}${body}</measure></part>`;
    const note = '<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>';
    const rest = '<note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>';
    const spacer = '<staff-details><staff-lines>0</staff-lines><staff-size scaling="200">200</staff-size></staff-details>';
    const ids = ['P1', 'P2', 'P3', 'P4'];
    const { song } = importMusicXml(`<score-partwise version="4.0"><part-list>${ids.map((id) => `<score-part id="${id}"><part-name>${id}</part-name></score-part>`).join('')}</part-list>${
      part('P1', attributes(' print-object="no"'), note)}${part('P2', attributes('', spacer), rest)}${part('P3', attributes(' print-object="no"'), note)}${part('P4', attributes(' print-object="no"'), note)}</score-partwise>`);
    expect(song.voices.map((v) => Boolean(v.largeTime))).toEqual([false, true, false]);
    expect(holders(draw(song))).toEqual([song.voices[1].id]);
  });

  test.each([375, 1000])('is centred on the middle line of its staff at %i px', (width) => {
    const song = score(['a', 'b', 'c'].map((id) => voice(id, quarters('B4', 6), id === 'b' ? { largeTime: true } : {})), { staffGroups: [family('a', 'b', 'c')] });
    const held = staves(draw(song, width)).filter((s) => s.times.length);
    expect(held.map((s) => s.id)).toEqual(['b']);
    expect(held[0].times).toEqual([expect.objectContaining({ middle: 40, scale: 2 })]);
  });

  test.each([2, 3])('is %i times the normal size if the file enlarges its spacer so much', (size) => {
    const attributes = (time, more = '') => `<attributes><divisions>4</divisions><time${time}><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef>${more}</attributes>`;
    const part = (id, attrs) => `<part id="${id}"><measure number="1">${attrs}<note><rest measure="yes"/><duration>16</duration><voice>1</voice></note></measure></part>`;
    const spacer = `<staff-details><staff-lines>0</staff-lines><staff-size scaling="${size}00">${size}00</staff-size></staff-details>`;
    const { song } = importMusicXml(`<score-partwise version="4.0"><part-list>${['P1', 'P2'].map((id) => `<score-part id="${id}"><part-name>${id}</part-name></score-part>`).join('')}</part-list>${part('P1', attributes('', spacer))}${part('P2', attributes(' print-object="no"'))}</score-partwise>`);
    const [{ times }] = staves(draw(song));
    expect(times).toEqual([expect.objectContaining({ middle: 40, scale: size })]);
  });

  test('a song that names no staff gets one on the first staff of each family', () => {
    const song = score(['a', 'b', 'c', 'd'].map((id) => voice(id, rests(2))), { staffGroups: [family('a', 'b'), family('c', 'd')] });
    expect(holders(draw(song))).toEqual(['a', 'c']);
  });

  test('a staff that is left out hands its signature on within the family', () => {
    const change = { timeSignature: [3, 4] };
    const song = score([
      voice('a', [...quarters('B4', 1), change, ...quarters('B4', 1).slice(1)]),
      voice('b', [...quarters('B4', 1), change, { length: '3/4', fullMeasure: true }], { largeTime: true }),
      voice('c', [...quarters('B4', 1), change, ...quarters('B4', 1).slice(1)]),
      voice('d', [...quarters('B4', 1), change, ...quarters('B4', 1).slice(1)], { largeTime: true }),
    ], { staffGroups: [family('a', 'b', 'c'), family('d')], measures: [{ beats: 4, time: [4, 4] }, { beats: 3, time: [3, 4] }] });
    const svg = draw(song, 900, { hideEmptyStaves: true, lineBreaks: [1] });
    expect(holders(svg, 0)).toEqual(['b', 'd']);
    expect(holders(svg, 1)).toEqual(['c', 'd']);
  });

  test('a small staff carries it at the same printed size, still centred', () => {
    const song = score([voice('a', rests(1), { size: 0.75, largeTime: true }), voice('b', rests(1))], { staffGroups: [family('a', 'b')] });
    const [{ k, times }] = staves(draw(song)).filter((s) => s.times.length);
    expect(times[0].scale * k).toBeCloseTo(2, 1);
    expect(times[0].middle).toBeCloseTo(40, 0);
  });

  test.each([375, 1000])('the staff above keeps clear of it at %i px', (width) => {
    // Low notes above every bar, and a change of meter in every bar.
    const notes = (pitch) => [...quarters(pitch, 1), { timeSignature: [3, 4] }, ...quarters(pitch, 1).slice(1), { timeSignature: [4, 4] }, ...quarters(pitch, 1)];
    const song = score([voice('a', notes('C3')), voice('b', notes('B4'), { largeTime: true })], {
      staffGroups: [family('a', 'b')], measures: [{ beats: 4, time: [4, 4] }, { beats: 3, time: [3, 4] }, { beats: 4, time: [4, 4] }],
    });
    // With the usual distance squeezed out, only the ink keeps the staves apart.
    const all = staves(draw(song, width, { staffGap: 0 }));
    for (const s of all.filter((q) => q.times.length)) {
      const above = all.find((q) => q.line === s.line && q.id === 'a');
      expect(s.y + Math.min(...s.times.map((t) => t.top)) - (above.y + 80)).toBeGreaterThanOrEqual(10);
    }
    expect(all.flatMap((s) => s.times).length).toBeGreaterThanOrEqual(3);
  });

  test.each([375, 1000])('a hairpin held across the change of meter passes under it at %i px', (width) => {
    const song = score([voice('a', [
      { hairpin: 'crescendo', start: true }, ...quarters('B4', 1), { timeSignature: [3, 4] }, ...quarters('B4', 1).slice(1), { hairpin: 'crescendo', stop: true },
    ], { largeTime: true })], { measures: [{ beats: 4, time: [4, 4] }, { beats: 3, time: [3, 4] }] });
    const [staff] = staves(draw(song, width, { lineBreaks: [0] }));
    expect(staff.times).toHaveLength(2);
    const d = staff.own.match(/class="hairpin" d="([^"]*)"/)[1];
    const ys = [...d.matchAll(/[ML ]?([\d.-]+)[ ,]([\d.-]+)/g)].map((m) => Number(m[2]));
    expect(Math.min(...ys)).toBeGreaterThan(120);
  });

  test.each([2, 3])('a slur over one of %i times the size keeps its ends at its notes', (timeSize) => {
    const notes = quarters('B4', 1);
    notes[2].slurs = { id: 1, type: 'start', side: 'above' };
    const after = quarters('B4', 1).slice(1);
    after[0].slurs = { id: 1, type: 'stop' };
    const line = (id, extra) => voice(id, [...notes, { timeSignature: [3, 4] }, ...after], extra);
    const song = score([line('a'), line('b', { largeTime: true })], { timeSize, staffGroups: [family('a', 'b')], measures: [{ beats: 4, time: [4, 4] }, { beats: 3, time: [3, 4] }] });
    const [plain, over] = staves(draw(song, 700)).map(({ own }) => own.match(/class="slur" d="([^"]*)"/)[1].match(/-?[\d.]+/g).slice(0, 8).map(Number));
    expect(over[1]).toBeCloseTo(plain[1], 0);
    expect(over[7]).toBeCloseTo(plain[7], 0);
    expect(Math.min(over[3], over[5])).toBeGreaterThan(-90);
  });

  test.each([[2, [4, 4]], [3, [4, 4]], [3, [3, 4]], [3, [12, 8]]])('at %i times the normal size the figures of %j leave a hairline between them', (timeSize, timeSignature) => {
    const { own } = staves(draw({ ...score([voice('a', rests(1), { largeTime: true })], { timeSize }), timeSignature })).find((s) => s.times.length);
    const digits = [...own.split('<g class="time-large"')[1].matchAll(/<use href="#rs-(time-\d)"[^>]*?transform="translate\(([\d.-]+) ([\d.-]+)\)|<use href="#rs-(time-\d)" x="([\d.-]+)" y="([\d.-]+)"/g)]
      .map((m) => ({ name: m[1] || m[4], y: Number(m[3] || m[6]) }));
    const upper = digits.filter((d) => d.y < 40);
    const lower = digits.filter((d) => d.y > 40);
    expect([upper.length, lower.length]).toEqual(timeSignature.map((n) => String(n).length));
    const white = (Math.min(...lower.map((d) => d.y + box(d.name).y0)) - Math.max(...upper.map((d) => d.y + box(d.name).y1))) * timeSize;
    expect(white).toBeGreaterThan(2);
    expect(white).toBeLessThan(5);
    for (const d of digits) expect(Math.abs(Math.abs(d.y - 40) - 20) * timeSize).toBeLessThan(4); // still 2.0 or 3.0 from the middle line
  });
});
