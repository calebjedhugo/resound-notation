/** Heavy and thin brackets at the left of a system, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { SP } from '../metrics.js';

const WIDTHS = [375, 1000];
const NOTES = Array.from({ length: 40 }, () => ({ pitch: 'C5', length: '1/4' }));
const song = (count, staffGroups, extra = {}) => ({
  voices: Array.from({ length: count }, (_, i) => ({
    id: `v${i}`, clef: 'treble', keySignature: 'C', notes: NOTES, name: `Player ${i}`, abbreviation: `P. ${i}`, ...extra,
  })),
  timeSignature: [4, 4],
  staffGroups: staffGroups.map(([type, from, to]) => ({ type, voiceIds: Array.from({ length: to - from + 1 }, (_, i) => `v${from + i}`) })),
});

/** Every system: its staves, its brackets as boxes, and the texts left of or above it. */
const draw = (source, width, options = {}) => new ScoreRenderer(options).setSong(source).layout(width).body.split('<g class="system"').slice(1).map((svg) => {
  const staves = [...svg.matchAll(/data-staff-id="([^"]*)" transform="translate\(0 ([\d.-]+)\)/g)].map((m) => ({ id: m[1], y: Number(m[2]) }));
  const [, x0] = /class="staff-lines" d="M([\d.]+)/.exec(svg);
  const box = (d) => {
    // Thin brackets use H and V; heavy ones are points only.
    const points = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const xs = [...points.map((p) => p[0]), ...[...d.matchAll(/H(-?[\d.]+)/g)].map((m) => Number(m[1]))];
    const ys = [...points.map((p) => p[1]), ...[...d.matchAll(/V(-?[\d.]+)/g)].map((m) => Number(m[1]))];
    return { left: (Number(x0) - Math.min(...xs)) / SP, right: (Math.max(...xs) - Number(x0)) / SP, y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const heavy = [...svg.matchAll(/class="bracket" d="([^"]*)"/g)].flatMap((m) => m[1].split(/(?=M)/)).map(box);
  const thin = [...svg.matchAll(/class="thin-bracket" d="([^"]*)"/g)].map((m) => box(m[1]));
  const names = [...svg.matchAll(/class="instrument-name" x="([\d.-]+)"/g)].map((m) => (Number(x0) - Number(m[1])) / SP);
  const number = /class="measure-number" x="([\d.]+)" y="([\d.-]+)"/.exec(svg);
  return { svg, staves, heavy, thin, names, number: number && Number(number[2]) };
});

describe('brackets of groups', () => {
  test.each(WIDTHS)('heavy ones share a vertical, thin ones stand outside, over their staves only, at %i px', (width) => {
    // As in a band score: pairs of players and a nested heavy bracket.
    const systems = draw(song(6, [['bracket', 0, 3], ['square', 0, 1], ['bracket', 2, 3], ['bracket', 4, 5], ['square', 4, 5]]), width);
    expect(systems.length).toBeGreaterThan(1);
    for (const { heavy, thin, staves, names } of systems) {
      expect(heavy).toHaveLength(3);
      for (const h of heavy) expect(h.left).toBeCloseTo(0.625, 2);
      expect(heavy.map((h) => [h.y0, h.y1])).toEqual([[0, 3], [2, 3], [4, 5]].map(([a, z]) => [expect.closeTo(staves[a].y - SP, 0), expect.closeTo(staves[z].y + 5 * SP, 0)]));
      expect(thin).toHaveLength(2);
      for (const t of thin) expect(t.left).toBeCloseTo(1, 2);
      expect(thin.map((t) => [t.y0, t.y1])).toEqual([[0, 1], [4, 5]].map(([a, z]) => [expect.closeTo(staves[a].y, 0), expect.closeTo(staves[z].y + 4 * SP, 0)]));
      for (const n of names) expect(n).toBeGreaterThan(1.5);
    }
  });

  test('a brace stands outside a heavy bracket', () => {
    const [{ svg }] = draw(song(2, [['bracket', 0, 1], ['brace', 0, 1]]), 900);
    const [{ svg: alone }] = draw(song(2, [['brace', 0, 1]]), 900);
    const fromLine = (s) => Number(/class="staff-lines" d="M([\d.]+)/.exec(s)[1]) - Number(/#rs-brace" transform="translate\(([\d.]+)/.exec(s)[1]);
    expect(fromLine(svg) - fromLine(alone)).toBeCloseTo(0.625 * SP, 1);
  });

  test.each(WIDTHS)('the bar number is clear of the hook at %i px', (width) => {
    const systems = draw(song(2, [['bracket', 0, 1]]), width).slice(1);
    expect(systems.length).toBeGreaterThan(0);
    for (const { heavy: [hook], number } of systems) expect(number).toBeLessThan(hook.y0);
  });
});

const note = (staff, voice, look = '') => `<note${look}><pitch><step>C</step><octave>${staff === 1 ? 5 : 3}</octave></pitch><duration>4</duration><voice>${voice}</voice><type>whole</type><staff>${staff}</staff></note>`;
const PEDAL = '<direction placement="below"><direction-type><pedal type="start" line="no" sign="yes"/></direction-type><staff>2</staff></direction>';
/** `parts`: the contents of <part-symbol>, with its attributes, and for a second staff the bars that it plays in. */
const xml = (...parts) => `<score-partwise version="4.0"><part-list>${parts.map((_, i) => `<score-part id="P${i}"><part-name>Player ${i}</part-name></score-part>`).join('')}</part-list>${parts.map(({ symbol, low }, i) => `<part id="P${i}">${Array.from({ length: 6 }, (_, b) => `<measure number="${b + 1}">${b ? '' : `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>${low ? '<staves>2</staves>' : ''}${symbol}</attributes>`}${low ? PEDAL : ''}${note(1, 1)}${low ? `<backup><duration>4</duration></backup>${note(2, 2, low.includes(b) ? '' : ' print-object="no"')}` : ''}</measure>`).join('')}</part>`).join('')}</score-partwise>`;
const sign = (type, bottom = 1) => `<part-symbol top-staff="1" bottom-staff="${bottom}">${type}</part-symbol>`;
const read = (...parts) => importMusicXml(xml(...parts)).song;

describe('the sign of a single part', () => {
  test('a bracket on one staff is a small one, in every system, also in a solo', () => {
    for (const count of [1, 2]) {
      const systems = draw(read(...Array.from({ length: count }, () => ({ symbol: sign('bracket') }))), 900, { lineBreaks: [0, 3] });
      expect(systems).toHaveLength(2);
      for (const { heavy, staves } of systems) {
        expect(heavy).toHaveLength(count);
        heavy.forEach((h, i) => {
          expect(h.left).toBeCloseTo(0.625, 2);
          expect(h.right).toBeCloseTo(0.5, 2);
          expect([h.y0, h.y1]).toEqual([expect.closeTo(staves[i].y - SP / 2, 0), expect.closeTo(staves[i].y + 4.5 * SP, 0)]);
        });
      }
    }
  });

  test('beside a bracket over several staves it takes the shape of that one', () => {
    const [{ heavy }] = draw(song(3, [['bracket', 0, 0], ['bracket', 1, 2]]), 900);
    expect(heavy.map((h) => h.right)).toEqual([expect.closeTo(1.21, 2), expect.closeTo(1.21, 2)]);
  });

  test('"none", or no sign at all, draws nothing', () => {
    for (const symbol of [sign('none'), '']) {
      const [{ svg }] = draw(read({ symbol }), 900);
      expect(svg).not.toMatch(/bracket|rs-brace/);
    }
  });

  test('two staves have a brace unless the file asks for a bracket', () => {
    const all = [0, 1, 2, 3, 4, 5];
    for (const symbol of ['', sign('brace', 2)]) {
      const [{ svg }] = draw(read({ symbol, low: all }), 900);
      expect(svg).toMatch(/rs-brace/);
      expect(svg).not.toMatch(/class="bracket"/);
    }
    const [{ svg, heavy, staves }] = draw(read({ symbol: sign('bracket', 2), low: all }), 900);
    expect(svg).not.toMatch(/rs-brace/);
    expect(heavy).toHaveLength(1);
    expect(heavy[0].y1).toBeCloseTo(staves[1].y + 5 * SP, 0);
    expect(staves[1].y).toBeLessThan(9 * SP); // still one instrument: the narrow gap
  });

  test('a staff outside the range of the sign is printed only where it plays', () => {
    const source = read({ symbol: sign('bracket'), low: [3] });
    const systems = draw(source, 900, { lineBreaks: [0, 2, 4] });
    expect(systems.map((s) => s.staves.length)).toEqual([1, 2, 1]);
    for (const { heavy, staves, svg } of systems) {
      expect(heavy).toHaveLength(1);
      expect(heavy[0].y1).toBeCloseTo(staves[staves.length - 1].y + 5 * SP, 0);
      expect(svg.match(/class="pedal"/g)).toHaveLength(2); // the signs of the hidden staff are not lost
    }
    // The same piano with an ordinary sign keeps both staves everywhere.
    expect(draw(read({ symbol: sign('bracket', 2), low: [3] }), 900, { lineBreaks: [0, 2, 4] }).map((s) => s.staves.length)).toEqual([2, 2, 2]);
  });
});
