/** Letters of a symbol font stand for symbols: arrows, accidentals, notes, and the accidental of a trill. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box, SP } from '../metrics.js';

const words = (text, font, size = 12) => `<words font-family="${font}" font-size="${size}">${text}</words>`;
const direction = (inner, extra = '') => `<direction placement="above"><direction-type>${inner}</direction-type>${extra}</direction>`;
const note = (notations = '') => `<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><notations>${notations}</notations></note>`;
const TRILL = '<ornaments><trill-mark/><wavy-line type="start"/></ornaments>';
// At this scaling 10 points are one staff space.
const imported = (bar) => importMusicXml(`<score-partwise><defaults><scaling><millimeters>14.1111</millimeters><tenths>40</tenths></scaling></defaults><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${bar}</measure></part></score-partwise>`);
const texts = ({ song }) => song.voices[0].notes.filter((n) => n.text).map((n) => n.text.map((r) => r.glyph || r.text));
const draw = ({ song }, width = 1000) => new ScoreRenderer().setSong(song).layout(width).body;

/** Ink of the glyphs whose name matches, relative to the group they stand in. */
const ink = (body, re) => [...body.matchAll(/<use href="#rs-([\w-]+)" (?:x="([\d.-]+)" y="([\d.-]+)"|transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)")/g)]
  .filter(([, name]) => re.test(name))
  .map(([, name, x, y, tx, ty, k = 1]) => {
    const b = box(name);
    const [ox, oy] = [Number(x ?? tx), Number(y ?? ty)];
    return { name, x0: ox + b.x0 * k, x1: ox + b.x1 * k, y0: oy + b.y0 * k, y1: oy + b.y1 * k };
  });

describe('Webdings arrows', () => {
  const tuning = (arrow) => imported(direction(words('32" - E ', 'Times, text', 20) + words(arrow, 'Webdings, text', 20) + words(' F', 'Times, text', 20)) + note() + note());

  test('5 points up and 6 points down', () => {
    expect(texts(tuning('5'))).toEqual([['32" - E ', 'arrowheadBlackUp', ' F']]);
    expect(texts(tuning('6'))).toEqual([['32" - E ', 'arrowheadBlackDown', ' F']]);
  });

  test.each(['5', '6'])('%s is a triangle at half the height of the letters, clear on both sides', (arrow) => {
    const body = draw(tuning(arrow));
    const [t] = ink(body, /^arrowhead/);
    expect((t.x1 - t.x0) / SP).toBeCloseTo(1.25, 1);
    expect((t.y1 - t.y0) / SP).toBeCloseTo(0.62, 1);
    expect((t.y0 + t.y1) / 2 / SP).toBeCloseTo(-0.66, 1);
    const after = Number(body.match(/<text x="([\d.]+)"[^>]*> F<\/text>/)[1]);
    expect(after - t.x1).toBeGreaterThan(4); // and the space of the text comes on top
  });
});

describe('Maestro', () => {
  test('its letters become symbols, and spaces and parentheses stay', () => {
    expect(texts(imported(direction(words('(b n#)', 'Maestro, text')) + note() + note())))
      .toEqual([['(', 'accidentalFlat', ' ', 'accidentalNatural', 'accidentalSharp', ')']]);
  });

  test('the same letters in a text font stay letters', () => {
    expect(texts(imported(direction(words('I b 5', 'Times, text')) + note() + note()))).toEqual([['I b 5']]);
  });

  test('a letter of unknown meaning is reported, not printed', () => {
    const file = imported(direction(words('J', 'Maestro, music')) + note() + note());
    expect(texts(file)).toEqual([]);
    expect(file.report.gaps).toContainEqual(expect.objectContaining({ feature: 'character "J" in the font Maestro', count: 1 }));
  });

  test('its pedal signs are pedalling', () => {
    const { song } = imported(direction(words('*', 'Maestro, text')) + note() + note());
    expect(song.voices[0].notes[0]).toMatchObject({ pedal: 'stop' });
  });
});

describe('the accidental of a trill', () => {
  const trilled = (sign, extra) => imported(direction(sign, extra) + note(TRILL) + note());

  test.each([
    ['a small Maestro sharp', words('I', 'Maestro, music'), 'sharp'],
    ['a small Maestro flat', words('i', 'Maestro, music'), 'flat'],
    ['a symbol', '<symbol>accidentalFlat</symbol>', 'flat'],
  ])('%s written at a trill belongs to it', (_, sign, name) => {
    const file = trilled(sign);
    expect(texts(file)).toEqual([]);
    expect(file.song.voices[0].notes[0].ornamentAccidental).toBe(name);
  });

  test.each([375, 1000])('stands small before the sign, level with it, at %i px', (width) => {
    const body = draw(trilled(words('I', 'Maestro, music')), width);
    const [tr] = ink(body, /^ornamentTrill$/);
    const [sharp] = ink(body, /^sharp$/);
    expect(sharp.x1).toBeLessThan(tr.x0);
    expect(tr.x0 - sharp.x1).toBeLessThan(SP);
    expect((sharp.y0 + sharp.y1) / 2).toBeCloseTo((tr.y0 + tr.y1) / 2, 0);
    expect(sharp.y1).toBeLessThan(0);
    expect((sharp.y1 - sharp.y0) / (box('sharp').y1 - box('sharp').y0)).toBeCloseTo(0.65, 2);
  });

  test('also at a trill that the file gives only as a line, with its sign on a hidden note', () => {
    const line = '<ornaments><wavy-line type="start"/><wavy-line type="stop"/></ornaments>';
    const hidden = `<backup><duration>4</duration></backup>${note(TRILL).replace('<note>', '<note print-object="no">').replace('<voice>1', '<voice>2')}`;
    const body = draw(imported(direction('<symbol>accidentalFlat</symbol>') + note(line) + note() + hidden));
    const [tr] = ink(body, /^ornamentTrill$/);
    const [flat] = ink(body, /^flat$/);
    expect(flat.x1).toBeLessThan(tr.x0);
    expect(flat.y1).toBeGreaterThan(tr.y0);
  });

  test('the line of the trill before ends clear of it, and high notes before lift both', () => {
    const high = '<note><pitch><step>E</step><octave>6</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><stem>down</stem></note>';
    const signed = direction(words('I', 'Maestro, music'));
    const lines = draw(imported(note(TRILL) + signed + note(TRILL)));
    const [, second] = ink(lines, /^ornamentTrill$/);
    const [sharp] = ink(lines, /^sharp$/);
    const before = ink(lines, /^wiggleTrill$/).filter((w) => w.x0 < second.x0);
    expect(before.length).toBeGreaterThan(0);
    expect(Math.max(...before.map((w) => w.x1))).toBeLessThan(sharp.x0);
    const lifted = draw(imported(high + signed + note(TRILL)), 200);
    const [mark] = ink(lifted, /^sharp$/);
    const heads = ink(lifted, /^noteheadHalf$/);
    expect(heads.every((h) => h.x1 < mark.x0 || h.y0 > mark.y1)).toBe(true);
  });

  test('away from the trill, or without one, it stays a text', () => {
    expect(texts(trilled(words('I', 'Maestro, music'), '<offset>2</offset>'))).toEqual([['accidentalSharp']]);
    expect(texts(imported(direction(words('I', 'Maestro, music')) + note() + note()))).toEqual([['accidentalSharp']]);
  });
});
