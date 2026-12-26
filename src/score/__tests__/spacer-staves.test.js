import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { ScoreRenderer } from '../ScoreRenderer.js';

// ---- a small file ---------------------------------------------------------

const LINES_OFF = [1, 2, 3, 4, 5].map((n) => `<line-detail line="${n}" print-object="no"/>`).join('');
const NO_LINES = '<staff-lines>0</staff-lines>';
const HIDDEN_LINES = `<staff-lines>5</staff-lines>${LINES_OFF}`;
const DOUBLE = '<staff-size scaling="200">200</staff-size>';
const wholeNote = '<note><pitch><step>B</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>';
const barRest = '<note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>';
const part = ({
  details = '', time = 'no', body = wholeNote, name = '',
} = {}) => ({
  name,
  xml: `<measure number="1"><attributes><divisions>4</divisions><time print-object="${time}"><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef>${details && `<staff-details>${details}</staff-details>`}</attributes>${body}</measure>`,
});
const spacer = (extra = {}) => part({ details: HIDDEN_LINES + DOUBLE, time: 'yes', body: '', ...extra });
const read = (...parts) => importMusicXml(`<score-partwise version="4.0"><part-list>${
  parts.map((p, i) => `<score-part id="P${i + 1}"><part-name>${p.name}</part-name></score-part>`).join('')}</part-list>${
  parts.map((p, i) => `<part id="P${i + 1}">${p.xml}</part>`).join('')}</score-partwise>`).song;

// ---- what is drawn --------------------------------------------------------

const xOf = (tag) => { const m = tag && tag.match(/ x="([\d.-]+)"|translate\(([\d.-]+)/); return m ? Number(m[1] || m[2]) : undefined; };
/** Every staff of every line: its size, its signatures and where its prelude stands, in px of the score. */
function staves(song, width = 900, options = {}) {
  return new ScoreRenderer(options).toSvg(song, width).split('<g class="system"').slice(1).flatMap((system, line) => system.split('<g class="barlines">')[0].split('<g class="staff" ').slice(1).map((s) => {
    const [, id, k] = s.match(/^data-staff-id="([^"]*)" transform="translate\(0 [\d.-]+\)(?: scale\(([\d.]+)\))?"/);
    const size = Number(k || 1);
    const at = (kind) => { const x = xOf((s.match(new RegExp(`<use [^>]*class="${kind}"[^>]*>`)) || [])[0]); return x === undefined ? x : x * size; };
    const head = xOf((s.match(/<use [^>]*href="#rs-notehead[^>]*>/) || [])[0]);
    return {
      line, id, size, large: (s.match(/class="time-large"/g) || []).length, small: (s.replace(/<g class="time-large".*?<\/g>/g, '').match(/class="time-digit"/g) || []).length, clef: at('clef'), key: at('key-accidental'), head: head * size,
    };
  }));
}
const carriers = (list, line = 0) => list.filter((s) => s.line === line && s.large).map((s) => s.id);

const quarters = (pitch, n = 1) => Array.from({ length: n * 4 }, () => ({ pitch, length: '1/4' }));
const rest = { length: '1/1', fullMeasure: true };
const voice = (id, notes, extra = {}) => ({ id, staff: id, clef: 'treble', keySignature: 'C', notes, ...extra });
const family = (...voiceIds) => ({ type: 'bracket', barlines: true, voiceIds });

describe('a spacer staff in the file', () => {
  test.each([['no lines', NO_LINES], ['every line hidden', HIDDEN_LINES], ['every line hidden, their number not said', LINES_OFF]])('with %s is not drawn and hands its large signature on', (_, lines) => {
    const song = read(part(), spacer({ details: lines + DOUBLE }), part(), part());
    const all = staves(song);
    expect(all.map((s) => s.id)).toEqual(['P1-1', 'P3-1', 'P4-1']);
    expect(carriers(all)).toEqual(['P3-1']);
    expect(all.map((s) => s.small)).toEqual([0, 0, 0]);
  });

  test('takes no width: the other staves stand as without it', () => {
    const [plain] = staves(read(part({ time: 'yes' })));
    const small = staves(read(part({ time: 'yes' }), spacer({ time: 'no' })));
    expect(small).toEqual([plain]);
  });

  test('may hold invisible notes, for playback', () => {
    const song = read(part(), spacer({ body: wholeNote.replace('<note>', '<note print-object="no">') }), part());
    expect(carriers(staves(song))).toEqual(['P3-1']);
  });

  test('whose signature is hidden makes none of them large', () => {
    const all = staves(read(part({ time: 'yes' }), spacer({ time: 'no' }), part({ time: 'yes' })));
    expect(all.map((s) => [s.large, s.small])).toEqual([[0, 2], [0, 2]]);
  });

  test.each([
    ['a visible note', { body: wholeNote }],
    ['one line left', { details: `<staff-lines>5</staff-lines>${LINES_OFF.replace('line="3" print-object="no"', 'line="3" print-object="yes"')}`, body: barRest }],
  ])('is no spacer with %s', (_, extra) => {
    expect(staves(read(part(), spacer(extra))).map((s) => s.id)).toEqual(['P1-1', 'P2-1']);
  });
});

describe('the clef and key columns', () => {
  const hiding = { hideEmptyStaves: true, lineBreaks: [1] };
  const plays = (id, extra) => voice(id, quarters('B4', 2), extra);
  const silent = (id, extra) => voice(id, [rest, rest], extra);
  const second = (song, width) => staves(song, width, hiding).filter((s) => s.line === 1);

  test.each([375, 1000])('do not count the clef and key of a staff left out of the line, at %i px', (width) => {
    const alone = second({ timeSignature: [4, 4], voices: [plays('a', { keySignature: 'G' }), silent('b')] }, width);
    const beside = second({ timeSignature: [4, 4], voices: [plays('a', { keySignature: 'G' }), silent('b', { size: 2, keySignature: 'C#' })] }, width);
    expect(beside.map((s) => s.id)).toEqual(['a']);
    expect(beside[0].key - beside[0].clef).toBeCloseTo(alone[0].key - alone[0].clef, 1);
    expect(beside[0].head - beside[0].key).toBeCloseTo(alone[0].head - alone[0].key, 1);
  });

  test('a key takes the room of its printed size', () => {
    const gap = (size) => { const [s] = staves({ timeSignature: [4, 4], measures: [{ beats: 4, time: [4, 4], timeHidden: true }], voices: [voice('a', quarters('B4'), { keySignature: 'E', size })] }); return s.head - s.key; };
    // Four sharps: three steps and the last sign; what stands around them does not shrink.
    expect(gap(1) - gap(0.75)).toBeCloseTo((3 * 22.5 + 20) * 0.25, 0);
  });
});

describe('large signatures of neighbours', () => {
  const change = { timeSignature: [3, 4] };
  const measures = [{ beats: 4, time: [4, 4] }, { beats: 3, time: [3, 4] }];
  const plays = (id, extra) => voice(id, [...quarters('B4'), change, ...quarters('B4').slice(1)], extra);
  const silent = (id, extra) => voice(id, [...quarters('B4'), change, { length: '3/4', fullMeasure: true }], extra);
  const draw = (voices, staffGroups, width = 900) => staves({
    timeSignature: [4, 4], timeDisplay: 'large', measures, voices, staffGroups,
  }, width, { hideEmptyStaves: true, lineBreaks: [1] });
  const large = { largeTime: true };

  test.each([375, 1000])('two that meet because the staves between them are hidden: the upper one stays, at %i px', (width) => {
    const all = draw([plays('a', large), silent('b'), plays('c', large), plays('d')], [family('a', 'b', 'c', 'd')], width);
    expect(carriers(all, 0)).toEqual(['a', 'c']);
    expect(carriers(all, 1)).toEqual(['a']);
  });

  test('also when a hidden one hands its signature to the staff before the other', () => {
    const all = draw([silent('a', large), silent('b'), plays('c'), plays('d', large), plays('e')], [family('a', 'b', 'c', 'd', 'e')]);
    expect(carriers(all, 1)).toEqual(['c']);
  });

  test('those of two families both stay, and so do two the file puts side by side', () => {
    expect(carriers(draw([plays('a', large), silent('b'), plays('c', large)], [family('a', 'b'), family('c')]), 1)).toEqual(['a', 'c']);
    expect(carriers(draw([plays('a', large), plays('b', large), silent('c')], [family('a', 'b', 'c')]), 1)).toEqual(['a', 'b']);
  });
});
