/** Weights of staff lines, stems, barlines, ledger lines and hairpins, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { SP } from '../metrics.js';

const FINE = { staff: 0.077, stem: 0.077, barline: 0.077, ledger: 0.077, wedge: 0.077, heavyBarline: 0.5 };
const n = (pitch, length = '1/4', extra = {}) => ({ pitch, length, ...extra });
const song = (extra = {}, voice = {}) => ({
  timeSignature: [4, 4],
  voices: [{
    clef: 'treble', keySignature: 'C', notes: [{ hairpin: 'crescendo', start: true, id: 1 }, n('A3'), n('C5', '1/8'), n('D5', '1/8'), { hairpin: 'crescendo', stop: true, id: 1 }, n('E5', '1/2', { grace: [{ pitch: 'A5', length: '1/8' }] }), n('F5', '1/1')], ...voice,
  }],
  ...extra,
});
const PRINT = { pixelRatio: 8 };

const layout = (source, { width = 900, ...options } = {}) => {
  const l = new ScoreRenderer(options).setSong(source).layout(width);
  const all = (svg, pattern) => [...svg.matchAll(pattern)].map((m) => Number(m[1]) / SP);
  const [staff, barlines] = l.body.split('<g class="barlines">');
  const weights = {
    staff: all(staff, /class="staff-lines"[^>]*stroke-width="([\d.]+)"/g),
    stem: all(staff, /<line [^>]*stroke-width="([\d.]+)" class="note-stem"/g),
    wedge: all(staff, /class="hairpin"[^>]*stroke-width="([\d.]+)"/g),
    // Two ledger lines and the stem of the grace note carry no class.
    plain: all(staff, /<line [^>]*stroke-width="([\d.]+)"\/>/g),
    barline: all(barlines, /<line [^>]*stroke-width="([\d.]+)"/g),
  };
  return { ...l, weights };
};
const each = (list, value) => {
  expect(list.length).toBeGreaterThan(0);
  for (const w of list) expect(w).toBeCloseTo(value, 2);
};

describe('line weights', () => {
  test('without any in the song: 0.146 spaces, the heavy barline 0.5', () => {
    const { weights } = layout(song(), PRINT);
    each([...weights.staff, ...weights.stem, ...weights.wedge], 0.146);
    each(weights.plain.filter((w) => w > 0.1), 0.146);
    expect(weights.barline.map((w) => w.toFixed(3))).toEqual(['0.146', '0.146', '0.500']);
  });

  test('the song sets each kind of line', () => {
    const { weights } = layout(song({ lineWidths: { staff: 0.1, stem: 0.12, barline: 0.16, ledger: 0.18, wedge: 0.2, heavyBarline: 0.6 } }), PRINT);
    each(weights.staff, 0.1);
    each(weights.stem, 0.12);
    each(weights.wedge, 0.2);
    each(weights.plain.filter((w) => w > 0.12), 0.18);
    expect(weights.barline.map((w) => w.toFixed(2))).toEqual(['0.16', '0.16', '0.60']);
  });

  test('the stem of a grace note is finer than any other', () => {
    for (const lineWidths of [undefined, FINE]) {
      const { weights } = layout(song({ lineWidths }), PRINT);
      expect(Math.min(...weights.plain)).toBeLessThan(0.8 * weights.stem[0]);
    }
  });

  test('a beam ends flush with its outer stems, whatever their weight', () => {
    for (const stem of [0.077, 0.146, 0.2]) {
      const { body } = layout(song({ lineWidths: { stem } }), PRINT);
      const [, x0, x1] = body.match(/class="beam" d="M([\d.]+) [\d.-]+L([\d.]+)/).map(Number);
      const stems = [...body.matchAll(/<line x1="([\d.]+)"[^>]*class="note-stem"/g)].map((m) => Number(m[1]));
      expect(Math.min(...stems.map((x) => Math.abs(x - (stem * SP) / 2 - x0)))).toBeLessThan(0.02);
      expect(Math.min(...stems.map((x) => Math.abs(x + (stem * SP) / 2 - x1)))).toBeLessThan(0.02);
    }
  });

  test.each([1, 0.7])('tuplet brackets, straight glissandi, endings, boxes and dashed slurs are as fine as the staff lines (staff size %d)', (size) => {
    const notes = [
      { tuplet: [3, 2], length: '1/2', notes: ['C5', 'D5', 'E5'].map((p) => n(p)) }, n('F5', '1/4', { gliss: { id: 1, type: 'start', line: 'straight' } }), n('A4', '1/4', { gliss: { id: 1, type: 'stop' } }),
      n('C5', '1/2', { slurs: { id: 1, type: 'start', dashed: true } }), n('D5', '1/2', { slurs: { id: 1, type: 'stop' } }),
    ];
    for (const staff of [0.1, 0.146]) {
      const { body, weights } = layout(song({ lineWidths: { staff }, measures: [{ beats: 4, endings: [{ type: 'start', number: '1' }] }, { beats: 4, endings: [{ type: 'stop' }] }] }, { size, notes: [{ rehearsal: 'A' }, ...notes] }), PRINT);
      const of = (pattern) => { const [part] = body.match(pattern); return Number(part.match(/stroke-width="([\d.]+)"/)[1]) / SP; };
      each(weights.staff, staff);
      each([/class="tuplet">.*?<path d="[^>]*>/, /<line [^>]*class="glissando"/, /<path class="ending"[^>]*>/, /<rect [^>]*stroke[^>]*>/, /<path class="slur"[^>]*stroke-dasharray/].map(of), staff);
    }
  });
});

describe('on screen', () => {
  const thin = ({ weights }) => [...weights.staff, ...weights.stem, ...weights.wedge, ...weights.plain, ...weights.barline.slice(0, -1)];

  test.each([[375, 1], [375, 2], [1000, 1]])('no line is under 0.6 device pixels: %i px at %i pixels to one', (width, pixelRatio) => {
    const l = layout(song({ lineWidths: FINE }), { width, pixelRatio, scale: 0.8 });
    for (const w of thin(l)) expect(w * SP * l.k * pixelRatio).toBeGreaterThan(0.59);
  });

  test('all thin lines are raised by one factor, and only where they need it', () => {
    const lineWidths = { ...FINE, staff: 0.06, barline: 0.09 };
    const { weights } = layout(song({ lineWidths }), { scale: 0.6 });
    expect(weights.staff[0]).toBeGreaterThan(0.1);
    expect(weights.barline[0] / weights.staff[0]).toBeCloseTo(1.5, 1);
    expect(weights.barline[weights.barline.length - 1]).toBeCloseTo(0.5, 5);
    each(layout(song({ lineWidths }), { scale: 0.6, pixelRatio: 3 }).weights.staff, 0.06);
  });

  test('a line shrunk to the window and a small staff count at the size they are drawn', () => {
    const wide = song({ lineWidths: FINE }, { size: 0.7, notes: Array.from({ length: 64 }, () => n('C5', '1/16')) });
    const l = layout(wide, { width: 300, lineBreaks: [0] });
    const [{ scale }] = l.systems;
    expect(scale).toBeLessThan(0.9);
    for (const w of l.weights.staff) expect(w * SP * l.k * scale * 0.7).toBeGreaterThan(0.59);
  });

  test('however small the score, a staff does not turn black', () => {
    for (const w of layout(song(), { scale: 0.05 }).weights.staff) expect(w).toBeLessThanOrEqual(0.25);
  });
});

describe('a dashed barline', () => {
  const dashed = (staves) => {
    const voices = Array.from({ length: staves }, (_, i) => ({ id: `v${i}`, staff: i, clef: 'treble', keySignature: 'C', notes: [n('C5', '1/1'), n('C5', '1/1')] }));
    const { body } = layout({
      measures: [{ beats: 4, time: [4, 4], barline: 'dashed' }, { beats: 4 }], voices, staffGroups: [{ type: 'brace', voiceIds: voices.map((v) => v.id) }],
    }, PRINT);
    const [, y0, y1, w, dash] = body.match(/<line x1="[\d.]+" y1="([\d.-]+)" x2="[\d.]+" y2="([\d.-]+)"[^>]*stroke-width="([\d.]+)" stroke-dasharray="([\d. ]+)"/);
    const [on, off = on] = dash.split(' ').map(Number);
    return { length: y1 - y0, w: w / SP, on, off };
  };

  test.each([1, 2])('has the light weight and open dashes, and begins and ends with a whole one: %i staves', (staves) => {
    const { length, w, on, off } = dashed(staves);
    expect(w).toBeCloseTo(0.146, 3);
    for (const part of [on, off]) { expect(part / SP).toBeGreaterThan(0.65); expect(part / SP).toBeLessThan(0.95); }
    const periods = (length + off) / (on + off);
    expect(periods).toBeCloseTo(Math.round(periods), 1);
  });
});

test('a MusicXML file sets the weights of its score', () => {
  const file = (defaults) => `<score-partwise>${defaults}<part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>`;
  const width = (type, tenths) => `<line-width type="${type}">${tenths}</line-width>`;
  const { song: read } = importMusicXml(file(`<defaults><appearance>${width('stem', 0.8)}${width('beam', 5)}${width('staff', 0.76822917)}${width('light barline', 0.9)}${width('heavy barline', 6)}${width('leger', 1.2)}${width('wedge', 1.1)}</appearance></defaults>`));
  expect(read.lineWidths).toEqual({ stem: 0.08, staff: 0.077, barline: 0.09, heavyBarline: 0.6, ledger: 0.12, wedge: 0.11 });
  each(layout(read, PRINT).weights.staff, 0.077);
  expect(importMusicXml(file('')).song.lineWidths).toBeUndefined();
});
