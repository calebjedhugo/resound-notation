/** Parentheses that a file gives as two marks stand round what they enclose. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box, SP } from '../metrics.js';

const symbol = (side) => `<direction><direction-type><symbol>noteheadParenthesis${side}</symbol></direction-type><voice>1</voice></direction>`;
const [OPEN, CLOSE] = [symbol('Left'), symbol('Right')];
const pitch = (name) => `<pitch><step>${name[0]}</step>${name.includes('#') ? '<alter>1</alter>' : ''}<octave>${name.slice(-1)}</octave></pitch>`;
const quarter = (name, { chord = '', more = '' } = {}) => `<note>${chord}${pitch(name)}<duration>2</duration><voice>1</voice><type>quarter</type>${more}</note>`;
const eighth = (name) => `<note>${pitch(name)}<duration>1</duration><voice>1</voice><type>eighth</type></note>`;
const grace = (name) => `<note><grace/>${pitch(name)}<voice>1</voice><type>eighth</type></note>`;
const rest = '<note><rest/><duration>2</duration><voice>1</voice><type>quarter</type></note>';
const breath = '<notations><articulations><breath-mark/></articulations></notations>';
const mf = '<direction placement="below"><direction-type><dynamics><mf/></dynamics></direction-type></direction>';
const file = (...bars) => `<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${bars.map((bar, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${bar}</measure>`).join('')}</part></score-partwise>`;
const plain = quarter('B4').repeat(4);

/** The glyphs of the first line, from left to right, with their ink. */
function ink(xml, width = 1000) {
  const { body } = new ScoreRenderer().setSong(importMusicXml(xml).song).layout(width);
  expect(body).not.toMatch(/NaN|undefined/);
  return body.split('<g class="system"').slice(1).flatMap((svg, line) => [...svg.matchAll(/<use href="#rs-([\w-]+)" (?:x="([\d.-]+)" y="([\d.-]+)"|transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)")/g)]
    .map(([, name, x, y, tx, ty, k = 1]) => {
      const [ox, oy, b] = [Number(x ?? tx), Number(y ?? ty), box(name)];
      return {
        line, name, x0: ox + b.x0 * k, x1: ox + b.x1 * k, y0: oy + b.y0 * k, y1: oy + b.y1 * k,
      };
    }).sort((a, b) => a.x0 - b.x0));
}
const named = (list, re) => list.filter((g) => re.test(g.name));
const middle = ({ y0, y1 }) => (y0 + y1) / 2;
const parens = (list) => named(list, /^noteheadParens/);
/** What stands between the only two parentheses, at their height. The curve of the right one leaves room for the head of an f. */
function enclosed(list) {
  const both = parens(list);
  expect(both.map((p) => p.name)).toEqual(['noteheadParensLeft', 'noteheadParensRight']);
  expect(middle(both[0])).toBeCloseTo(middle(both[1]), 1);
  const [left, right] = both;
  const inside = list.filter((g) => g.line === left.line && g.x0 >= left.x1 - 1 && g.x1 <= right.x0 + 5 && middle(g) > left.y0 && middle(g) < left.y1);
  return { left, right, inside };
}
const crossed = (list) => parens(list).flatMap((p) => list.filter((g) => g !== p && g.line === p.line && g.x0 < p.x1 && g.x1 > p.x0 && g.y0 < p.y1 && g.y1 > p.y0));

describe.each([375, 1000])('two parentheses on one beat, at %i px', (width) => {
  const around = (note, before = OPEN + CLOSE) => ink(file(quarter('A4') + before + note + quarter('B4') + quarter('C5'), plain, plain), width);

  test('enclose the breath mark there', () => {
    const list = around(quarter('G5', { more: breath }));
    const { left, right, inside } = enclosed(list);
    expect(inside.map((g) => g.name)).toEqual(['breathMarkComma']);
    const [comma] = inside;
    expect(middle(comma)).toBeCloseTo(middle(left), 0);
    for (const gap of [comma.x0 - left.x1, right.x0 - comma.x1]) expect(gap / SP).toBeCloseTo(0.3, 1);
    expect((left.y1 - left.y0) / SP).toBeCloseTo(1.7, 1);
    expect(crossed(list)).toEqual([]);
  });

  test('stay before the barline with the breath mark', () => {
    const { right } = enclosed(ink(file(quarter('A4').repeat(3) + OPEN + CLOSE + quarter('A4', { more: breath }), plain, plain), width));
    const after = named(ink(file(quarter('A4').repeat(4), plain, plain), width), /^noteheadBlack/)[4];
    expect(right.x1).toBeLessThan(after.x0 + 3 * SP);
  });

  test('enclose the dynamic there, on its baseline', () => {
    const list = around(mf + quarter('A4'));
    const { left, inside } = enclosed(list);
    expect(inside.map((g) => g.name)).toEqual(['dyn-m', 'dyn-f']);
    expect(middle(left)).toBeCloseTo(middle(inside[1]), 0);
    expect(crossed(list)).toEqual([]);
  });

  test('enclose a dynamic written between them, not the breath of its note', () => {
    const words = (c) => `<words>${c}</words>`;
    const type = (t) => `<direction-type>${t}</direction-type>`;
    const mark = `<direction placement="below">${type(words('('))}${type('<dynamics><mf/></dynamics>')}${type(words(' '))}${type(words(')'))}</direction>`;
    expect(enclosed(around(quarter('A4', { more: breath }), mark)).inside.map((g) => g.name)).toEqual(['dyn-m', 'dyn-f']);
  });

  test('enclose the note with its accidental and dot', () => {
    const list = around(`<note>${pitch('F#5')}<duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>${eighth('A4')}`);
    const { left, inside } = enclosed(list);
    expect(inside.map((g) => g.name)).toEqual(['sharp', 'noteheadBlack', 'dot']);
    expect(middle(left)).toBeCloseTo(middle(inside[1]), 0);
    expect(crossed(list)).toEqual([]);
  });

  test('stand on one line where there is nothing to enclose', () => {
    const { song } = importMusicXml(file(OPEN + CLOSE + rest + quarter('A4').repeat(3)));
    const texts = song.voices[0].notes.filter((n) => n.text);
    expect(texts).toHaveLength(1);
    const { left, right } = enclosed(ink(file(OPEN + CLOSE + rest + quarter('A4').repeat(3)), width));
    expect(right.x0).toBeGreaterThan(left.x1);
  });
});

describe.each([375, 1000])('two parentheses on different beats, at %i px', (width) => {
  const passage = ink(file(rest + OPEN + grace('A4') + quarter('C5') + quarter('B4').repeat(2), quarter('A4') + CLOSE + quarter('F4') + quarter('D5', { chord: '' }) + rest, plain, plain), width);
  const [left, right] = parens(passage);

  test('stand before the first note, its grace note included, and after the last', () => {
    expect([left.name, right.name]).toEqual(['noteheadParensLeft', 'noteheadParensRight']);
    const heads = named(passage, /^noteheadBlack/);
    const [first] = heads;
    const last = heads[5];
    expect(first.x0 - left.x1).toBeGreaterThan(0);
    expect(first.x0 - left.x1).toBeLessThan(0.5 * SP);
    expect(right.x0 - last.x1).toBeGreaterThan(0);
    expect(right.x0 - last.x1).toBeLessThan(0.5 * SP);
    expect(middle(left)).toBeCloseTo(middle(first), 0);
    expect(middle(right)).toBeCloseTo(middle(last), 0);
    expect(crossed(passage)).toEqual([]);
  });
});

test('one parenthesis alone stays a text', () => {
  const { song } = importMusicXml(file(OPEN + quarter('A4').repeat(4)));
  expect(song.voices[0].notes[0].text).toEqual([{ glyph: 'noteheadParenthesisLeft' }]);
});
