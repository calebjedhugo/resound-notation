/** Articulations and bracketed accidentals of grace notes, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box, SP } from '../metrics.js';

const GRACE = 0.62;
const slur = (type) => ({ slurs: { type, id: '1' } });
const grace = (pitch, articulation, extra = {}) => ({
  pitch, length: '1/8', type: 'acciaccatura', articulation, ...extra,
});
const bar = (...notes) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }] });

/** Glyph ink in staff coordinates (top line y = 0), and the filled slur curves. */
function read(source, width = 1000) {
  const { body } = new ScoreRenderer().setSong(source).layout(width);
  expect(body).not.toMatch(/NaN|undefined/);
  const ink = [...body.matchAll(/<use href="#rs-([\w-]+)" (?:x="([\d.-]+)" y="([\d.-]+)"|transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)")/g)]
    .map(([, name, x, y, tx, ty, k = 1]) => {
      const [ox, oy, b] = [Number(x ?? tx), Number(y ?? ty), box(name)];
      return {
        name, k: Number(k), y: oy, x0: ox + b.x0 * k, x1: ox + b.x1 * k, y0: oy + b.y0 * k, y1: oy + b.y1 * k,
      };
    });
  const small = ink.filter((i) => i.k === GRACE);
  const pick = (re) => small.filter((i) => re.test(i.name));
  return {
    ink, pick, head: pick(/^notehead/)[0], flag: pick(/^flag/)[0], slurs: [...body.matchAll(/class="slur" d="M([\d.-]+) ([\d.-]+)C[\d.-]+ ([\d.-]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]), up: Number(m[3]) < Number(m[2]) })),
  };
}
const mid = (i) => (i.x0 + i.x1) / 2;

describe.each([375, 1000])('at %i px', (width) => {
  test('an accent stands outside the staff, over the stem, when the slur is below', () => {
    const r = read(bar({ pitch: 'B4', length: '1/1', grace: grace('D5', 'accent', slur('start')), ...slur('stop') }), width);
    const [accent] = r.pick(/^accent/);
    expect(accent.name).toBe('accentAbove');
    expect(accent.y1).toBeLessThan(Math.min(0, r.flag.y) - 0.3 * SP);
    expect(Math.abs(mid(accent) - mid(r.head))).toBeLessThan(1);
    expect(r.slurs[0].y).toBeGreaterThan(r.head.y1);
  });

  test('a low grace keeps its accent outside the staff too', () => {
    const r = read(bar({ pitch: 'E5', length: '1/1', grace: grace('F4', ['accent', 'tenuto'], slur('start')), ...slur('stop') }), width);
    const [accent] = r.pick(/^accent/);
    const [tenuto] = r.pick(/^tenuto/);
    expect(tenuto.y1).toBeLessThan(-0.3 * SP);
    expect(accent.y1).toBeLessThan(tenuto.y0);
    expect(tenuto.y0 - accent.y1).toBeLessThan(0.25 * SP);
  });

  test('an accent goes below the staff when the slur is above', () => {
    const r = read(bar({ pitch: 'E4', length: '1/2', grace: grace('A4', 'accent', slur('start')) }, { pitch: 'C6', length: '1/2', ...slur('stop') }), width);
    const [accent] = r.pick(/^accent/);
    expect(r.slurs[0].up).toBe(true);
    expect(accent.name).toBe('accentBelow');
    expect(accent.y0).toBeGreaterThan(80 + 0.3 * SP);
  });

  test('without a slur an accent goes to the notehead side', () => {
    const [accent] = read(bar({ pitch: 'B4', length: '1/1', grace: grace('D5', 'accent') }), width).pick(/^accent/);
    expect(accent.name).toBe('accentBelow');
    expect(accent.y0).toBeGreaterThan(80);
  });

  // In a space, on a line, on a ledger line, above one.
  test.each(['C5', 'B4', 'A5', 'B5'])('a tenuto on %s sits in a space under the head, and the slur starts under it', (pitch) => {
    const r = read(bar({ pitch: 'G4', length: '1/1', grace: grace(pitch, 'tenuto', slur('start')), ...slur('stop') }), width);
    const [tenuto] = r.pick(/^tenuto/);
    expect(tenuto.name).toBe('tenutoBelow');
    expect(tenuto.y0).toBeGreaterThan(r.head.y1);
    expect(tenuto.y0 - r.head.y1).toBeLessThan(SP);
    const space = ((tenuto.y0 + tenuto.y1) / 2 - 10) / SP;
    expect(space).toBeCloseTo(Math.round(space));
    expect(r.slurs[0].y).toBeGreaterThan(tenuto.y1 + 2);
  });

  test('a bracketed accidental has small parentheses, clear of its head and of the note before', () => {
    const r = read(bar({ pitch: 'B4', length: '1/2' }, { pitch: 'B4', length: '1/2', grace: grace('F#5', undefined, { accidental: 'parenthesized' }) }), width);
    const [left] = r.pick(/ParensLeft/);
    const [right] = r.pick(/ParensRight/);
    const [sharp] = r.pick(/^sharp/);
    expect(left.x1).toBeLessThanOrEqual(sharp.x0 + 0.1);
    expect(right.x0).toBeGreaterThanOrEqual(sharp.x1 - 0.1);
    expect(right.x1).toBeLessThan(r.head.x0 - 0.1 * SP);
    const before = r.ink.find((i) => /^notehead/.test(i.name) && i.k === 1);
    expect(left.x0).toBeGreaterThan(before.x1 + 0.5 * SP);
  });
});

test('in a bar with two voices marks stay on the side of their voice', () => {
  const v = (pitch, articulation) => ({ clef: 'treble', keySignature: 'C', staff: 1, notes: [{ pitch, length: '1/1', grace: grace(pitch, articulation) }] });
  const r = read({ timeSignature: [4, 4], voices: [v('D5', 'tenuto'), v('G4', 'accent')] });
  expect(r.pick(/^tenuto/).map((i) => i.name)).toEqual(['tenutoAbove']);
  expect(r.pick(/^accent/).map((i) => i.name)).toEqual(['accentBelow']);
  expect(r.pick(/^tenuto/)[0].y1).toBeLessThan(0);
});

test('marks of a grace note come through from MusicXML', () => {
  const xml = `<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><grace slash="yes"/><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><voice>1</voice><type>eighth</type><accidental parentheses="yes">sharp</accidental><notations><articulations><accent/><tenuto/></articulations></notations></note>
    <note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
  </measure></part></score-partwise>`;
  const r = read(importMusicXml(xml).song);
  expect(r.pick(/^(accent|tenuto|accidentalParens)/).map((i) => i.name).sort()).toEqual(['accentBelow', 'accidentalParensLeft', 'accidentalParensRight', 'tenutoBelow']);
});
