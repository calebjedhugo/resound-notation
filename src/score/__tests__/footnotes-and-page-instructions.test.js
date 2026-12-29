/** Footnotes stand below the line of music that has their asterisk; page texts of a file go to their staff and beat. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { SP } from '../metrics.js';

const NOTE = '*Pause for at least six seconds,\n  then go on.';
const bars = 12;
const song = ({ marks = { 1: '*' }, footnotes = [{ text: NOTE }] } = {}) => ({
  measures: Array.from({ length: bars }, () => ({ beats: 4 })),
  voices: [{
    id: 'a', clef: 'treble', notes: Array.from({ length: bars }, (_, i) => [...(marks[i] ? [{ text: marks[i] }] : []), ...Array.from({ length: 4 }, () => ({ pitch: 'B4', length: '1/4' }))]).flat(),
  }],
  footnotes,
});

/** The footnotes of a layout: their words by line, their top and the line of music over them. */
function feet(s, width = 700) {
  const l = new ScoreRenderer({ title: false }).setSong(s).layout(width);
  expect(l.body).not.toMatch(/NaN|undefined/);
  const units = l.width / l.k;
  return {
    l,
    units,
    notes: l.body.split('<g class="footnote" ').slice(1).map((part) => {
      const [svg] = part.split('<g class="system"');
      const [, x, y] = /translate\((-?\d+) (-?\d+)\)/.exec(svg).map(Number);
      const rows = [...svg.matchAll(/<g transform="translate\(0 (\d+)\)">(.*?)<\/g><\/g>/g)].map(([, dy, row]) => ({ y: y + Number(dy), words: [...row.matchAll(/>([^<]+)<\/text>/g)].map((m) => m[1]).join(' ').replace(/\s+/g, ' ').trim() }));
      const over = l.systems.filter((q) => q.y + q.top < y).pop();
      return { x, y, rows, over };
    }),
  };
}
const staffFoot = (sys) => sys.y + 80;

describe('footnotes', () => {
  it('stand below the last line that has their asterisk, clear of it and of the next one', () => {
    const { l, notes: [note] } = feet(song({ marks: { 0: '*', 1: '*' } }));
    expect(l.systems.length).toBeGreaterThan(1);
    expect(note.over).toBe(l.systems[0]);
    expect(note.y).toBeGreaterThanOrEqual(staffFoot(note.over) + 2 * SP);
    expect(note.rows.map((r) => r.words)).toEqual(['* Pause for at least six seconds,', 'then go on.']);
    const [, next] = l.systems;
    expect(next.y + next.top).toBeGreaterThan(note.rows[1].y + 2 * SP);
    expect(note.over.y + note.over.bottom).toBeGreaterThanOrEqual(note.rows[1].y);
  });

  it('at the end add to the height of the score', () => {
    const [with_, without] = [song({ marks: { 11: '*' } }), song({ marks: { 11: '*' }, footnotes: [] })].map((s) => feet(s));
    const [note] = with_.notes;
    expect(note.over).toBe(with_.l.systems[with_.l.systems.length - 1]);
    const height = Number(with_.l.viewBox.split(' ')[3]);
    expect(height).toBeGreaterThan(note.rows[1].y);
    expect(height).toBeGreaterThan(Number(without.l.viewBox.split(' ')[3]) + 4 * SP);
  });

  it('go with their own mark, and with the bars of their page', () => {
    const { l, notes } = feet(song({
      marks: { 1: '*', 4: '**', 8: '*', 9: '*' }, footnotes: [{ text: '*One', from: 0, to: 5 }, { text: '**Two' }, { text: '*Three', from: 6, to: 11 }],
    }));
    const lineOf = (bar) => l.systems.find((s) => s.lastBar >= bar);
    const found = Object.fromEntries(notes.map((n) => [n.rows[0].words, n.over]));
    expect(found).toEqual({ '* One': lineOf(1), '** Two': lineOf(4), '* Three': lineOf(9) });
  });

  it('without an asterisk in the music stand below the last bar they are for', () => {
    const { l, notes: [note] } = feet(song({ marks: {}, footnotes: [{ text: NOTE, from: 0, to: 0 }] }));
    expect(note.over).toBe(l.systems[0]);
  });

  it('of one line stand under each other', () => {
    const { notes } = feet(song({ marks: { 0: '*', 1: '**' }, footnotes: [{ text: '*One' }, { text: '**Two' }] }));
    expect(notes[1].y).toBeGreaterThan(notes[0].rows[0].y);
    expect(notes[1].y).toBeLessThan(notes[0].rows[0].y + 2 * SP);
    expect(notes[1].x).toBe(notes[0].x);
  });

  it.each([180, 240, 300])('are broken to fit a window of %i px', (width) => {
    const long = '*Treat all tremolos as a free and sporadic flutter that fades\n quickly, and repeat the notes in the order they have here.';
    const { units, notes: [note] } = feet(song({ footnotes: [{ text: long }] }), width);
    expect(note.rows.map((r) => r.words).join(' ')).toBe('* Treat all tremolos as a free and sporadic flutter that fades quickly, and repeat the notes in the order they have here.');
    expect(note.rows.length).toBeGreaterThan(2);
    // Times is less than half as wide as it is high.
    for (const r of note.rows) expect(r.words.length * 2 * SP * 0.36).toBeLessThan(units);
  });
});

const credit = (page, x, y, text, more = '') => `<credit page="${page}"><credit-words default-x="${x}" default-y="${y}" font-size="10" font-family="Times" ${more}>${text}</credit-words></credit>`;
const quarters = '<note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>'.repeat(4);
/** Two pages of two staves: three systems of four bars, then two. Page 1 begins at 1500, page 2 at 1665; the last system stands at 320 and 185. */
const file = (credits, { breaks = true, opening = '', height = 1800, bare = [] } = {}) => {
  const notes = (id, i) => (id === 'P2' && bare.includes(i) ? quarters.replaceAll('<note>', '<note print-object="no">') : quarters);
  const part = (id) => `<part id="${id}">${Array.from({ length: 20 }, (_, i) => `<measure number="${i + 1}">${breaks && i && i % 4 === 0 ? `<print new-${i === 12 ? 'page' : 'system'}="yes"/>` : ''}${i ? '' : `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${id === 'P1' ? opening : ''}`}${notes(id, i)}</measure>`).join('')}</part>`;
  return `<score-partwise><defaults><scaling><millimeters>7</millimeters><tenths>40</tenths></scaling><page-layout><page-height>${height}</page-height><page-width>1400</page-width><page-margins><left-margin>80</left-margin><right-margin>80</right-margin><top-margin>100</top-margin><bottom-margin>100</bottom-margin></page-margins></page-layout><system-layout><top-system-distance>200</top-system-distance></system-layout></defaults>${credits}<part-list><score-part id="P1"><part-name/></score-part><score-part id="P2"><part-name/></score-part></part-list>${part('P1')}${part('P2')}</score-partwise>`;
};
const read = (credits, options) => importMusicXml(file(credits, options));
/** Every text of the song: its voice, bar, beat and side. */
const textsOf = ({ voices }) => voices.flatMap((v) => {
  let beat = 0;
  const found = [];
  for (const n of v.notes) {
    if (n.text) found.push({ voice: v.id, bar: Math.floor(beat / 4), beat: beat % 4, side: n.placement, words: n.text.map((r) => r.text ?? r.glyph).join('') });
    else if (n.length) beat += 1;
  }
  return found;
});

describe('texts that a file puts on the page', () => {
  it('are footnotes if they begin with an asterisk, for the bars of their page', () => {
    const { song: s } = read(credit(2, 60, 80, '*Flutter tongue') + credit(1, 60, 80, '**Slowly', 'font-style="italic"'));
    expect(s.footnotes).toEqual([
      expect.objectContaining({ mark: '*', from: 12, to: 19 }),
      expect.objectContaining({ mark: '**', from: 0, to: 11 }),
    ]);
    expect(s.footnotes[1].text).toEqual([expect.objectContaining({ text: '**Slowly', italic: true })]);
    expect(textsOf(s)).toEqual([]);
  });

  it('are texts of the nearest staff and beat inside the music', () => {
    const { song: s } = read(credit(1, 160, 1550, 'freely') + credit(1, 1000, 330, 'more') + credit(2, 160, 130, 'fading'));
    const [first, last, second] = ['freely', 'more', 'fading'].map((w) => textsOf(s).find((t) => t.words === w));
    expect(first).toMatchObject({ voice: s.voices[0].id, bar: 0, beat: 0, side: 'above' });
    expect(last).toMatchObject({ voice: s.voices[0].id, side: 'above', bar: 10 });
    expect(second).toMatchObject({ voice: s.voices[1].id, bar: 16, beat: 0, side: 'below' });
  });

  it('are left out if they are titles, notices, or come back on other pages', () => {
    const furniture = credit(1, 700, 1530, 'A Title') + credit(1, 300, 1530, 'Large', 'font-size="40"').replace('font-size="10" ', '')
      + credit(1, 300, 80, '© 2009 Somebody') + credit(1, 300, 1530, 'My Piece') + credit(2, 300, 1690, 'My Piece') + credit(1, 90, 1750, 'Far from the music');
    const { song: s } = read(furniture);
    expect(textsOf(s)).toEqual([]);
    expect(s.footnotes).toBeUndefined();
  });

  it('keep an asterisk on several pages, and put it behind the octave sign it stands beside', () => {
    const octave = '<direction placement="above"><direction-type><symbol>ottavaAlta</symbol></direction-type><voice>1</voice></direction>';
    const { song: s } = read(credit(1, 240, 1530, '*') + credit(2, 160, 1690, '*'), { opening: octave });
    expect(textsOf(s).map(({ bar, words }) => [bar, words])).toEqual([[0, 'ottavaAlta *'], [12, '*']]);
  });

  it('are reported and left out if the file says nothing of its page', () => {
    const { song: s, report } = importMusicXml(file(credit(1, 160, 1550, 'freely')).replace(/<page-layout>.*<\/page-layout>/, ''));
    expect(textsOf(s)).toEqual([]);
    expect(report.gaps).toContainEqual(expect.objectContaining({ feature: 'text of the page left out' }));
  });
});

// One page of 20 equal bars with room for six and a half on the first line and seven on the others: 0-5, 6-12, 13-19.
describe('texts of a page whose file does not state its lines', () => {
  const place = (credits, options) => textsOf(read(credits, { breaks: false, ...options }).song);
  const [upper, lower] = ['P1-1', 'P2-1'];

  it('stand at the note that the page has them at, every line being full', () => {
    const found = place(credit(1, 160, 1550, 'one') + credit(1, 160, 960, 'two') + credit(1, 1000, 960, 'three') + credit(1, 160, 370, 'four'));
    expect(found).toEqual([
      { voice: upper, bar: 0, beat: 0, side: 'above', words: 'one' },
      { voice: upper, bar: 6, beat: 0, side: 'above', words: 'two' },
      expect.objectContaining({ bar: 11, words: 'three' }),
      { voice: upper, bar: 13, beat: 0, side: 'above', words: 'four' },
    ]);
    expect(read(credit(1, 160, 960, 'two'), { breaks: false }).report.gaps).toEqual([]);
  });

  it('are over the lower one of two systems, if not much nearer to the upper one', () => {
    // The staves around the text have their middle lines at 845 and 640.
    expect(place(credit(1, 160, 760, 'over'), { height: 1300 })).toEqual([expect.objectContaining({ voice: upper, bar: 6, side: 'above' })]);
    expect(place(credit(1, 160, 820, 'under'), { height: 1300 })).toEqual([expect.objectContaining({ voice: lower, bar: 0, side: 'below' })]);
  });

  it('do not count a staff that prints nothing in a system', () => {
    // Without the lower staff the second system stands lower, and nothing is where that staff would be.
    const [text] = place(credit(1, 160, 780, 'here'), { bare: [6, 7, 8, 9, 10, 11, 12] });
    expect(text).toMatchObject({ voice: upper, bar: 6, side: 'below' });
  });

  it('at the height of a staff are where that staff prints nothing', () => {
    const at = credit(1, 640, 1356, 'goes on');
    expect(place(at)).toEqual([expect.objectContaining({ voice: lower, bar: 2 })]);
    expect(place(at, { bare: [3, 4, 5] })).toEqual([{ voice: lower, bar: 3, beat: 0, side: 'above', words: 'goes on' }]);
  });

  it('beside a rest are at the note after it', () => {
    const rests = (xml) => xml.replaceAll(/<note><pitch>.*?<\/pitch>/g, (note, at, all) => (all.slice(0, at).split('<note').length % 2 ? '<note><rest/>' : note));
    const at = credit(1, 265, 1550, 'sing');
    expect(place(at)).toEqual([expect.objectContaining({ bar: 0, beat: 0 })]);
    expect(textsOf(importMusicXml(rests(file(at, { breaks: false }))).song)).toEqual([expect.objectContaining({ bar: 0, beat: 1 })]);
  });
});

describe('lengths of time over a heavy line', () => {
  const free = (texts) => ({
    measures: [{ beats: 4 }, { beats: 4 }],
    voices: [{
      id: 'a',
      clef: 'treble',
      notes: [
        { line: 'start', id: 1, dash: 'solid', placement: 'above' }, { line: 'start', id: 2, dash: 'solid', placement: 'below' },
        ...texts,
        { pitch: 'B4', length: '1/4' }, { pitch: 'A4', length: '1/4' },
        { line: 'stop', id: 1 }, { line: 'stop', id: 2 }, { line: 'start', id: 3, dash: 'solid', placement: 'above' },
        { length: '1/2', hidden: true }, { length: '1/2', hidden: true },
        { line: 'stop', id: 3 }, { pitch: 'B4', length: '1/2' },
      ],
    }],
  });
  const drawn = (texts) => {
    const { body } = new ScoreRenderer({ title: false }).setSong(free(texts)).layout(700);
    const [, x0, x1] = /class="duration-line" d="M([\d.]+) .*?H([\d.]+)"/.exec(body).map(Number);
    return { x0, x1, xs: [...body.matchAll(/translate\(([\d.]+) [\d.-]+\)[^>]*>\s*<text[^>]*>\d/g)].map((m) => Number(m[1])) };
  };
  const seconds = { text: [{ text: '1" - 2"' }], placement: 'above' };

  it('stand in its middle, not over the box before it', () => {
    const { x0, x1, xs: [x] } = drawn([seconds]);
    expect(x).toBeGreaterThan(x0);
    expect(x).toBeLessThan((x0 + x1) / 2);
    expect((x0 + x1) / 2 - x).toBeLessThan(3 * SP);
  });

  it('share it evenly', () => {
    const { x0, x1, xs } = drawn([seconds, { ...seconds }]);
    expect(xs).toHaveLength(2);
    expect(xs[1] - xs[0]).toBeCloseTo((x1 - x0) / 2, 0);
  });
});

/** The asterisk belongs to its note: at the nearest free place over it or right beside it. */
describe.each([375, 1000])('the asterisk of a footnote, at %i px', (width) => {
  const place = (note, { more = [], before = {} } = {}) => {
    const q = (extra) => ({ pitch: 'A5', length: '1/4', ...extra });
    const l = new ScoreRenderer({ title: false }).setSong({ measures: [{ beats: 4 }], voices: [{ id: 'a', clef: 'treble', notes: [q(before), { text: '*', placement: 'above', size: 2 }, ...more, q(note), q(), q()] }] }).layout(width);
    const [, x, y] = /<g class="text" transform="translate\(([\d.-]+) ([\d.-]+)\)"><text[^>]*>\*</.exec(l.body);
    const [, headX, headY] = [...l.body.matchAll(/<\w+[^>]*class="note-head"[^>]*>/g)].map(([tag]) => [tag, ...['x', 'y'].map((name) => Number(new RegExp(` ${name}="([\\d.-]+)"`).exec(tag)[1]))])[1];
    return { x: Number(x), y: Number(y), headX, headY, body: l.body };
  };
  const inkBottom = (y) => y - 0.26 * 2 * SP;

  test('stands close over the head', () => {
    const { x, y, headX, headY } = place({});
    const gap = headY - 0.5 * SP - inkBottom(y);
    expect(gap).toBeGreaterThanOrEqual(0.2 * SP);
    expect(gap).toBeLessThan(0.6 * SP);
    expect(Math.abs(x + 0.5 * SP - (headX + 0.59 * SP))).toBeLessThan(0.4 * SP);
  });

  test('never comes into the staff', () => {
    expect(inkBottom(place({ pitch: 'E4' }).y)).toBeLessThanOrEqual(-0.2 * SP);
  });

  test('stands beside the head under the slur that ends there', () => {
    const { x, y, headX, headY, body } = place({ slurs: { id: 1, type: 'stop' } }, { before: { slurs: { id: 1, type: 'start' } } });
    expect(body).toContain('class="slur"');
    expect(x).toBeGreaterThan(headX + 1.1 * SP);
    expect(headY - inkBottom(y)).toBeLessThan(SP);
  });

  test('behind an octave sign it keeps the place of that sign, clear of the head', () => {
    const top = (text) => {
      const l = new ScoreRenderer({ title: false }).setSong({ measures: [{ beats: 4 }], voices: [{ id: 'a', clef: 'treble', notes: [{ text, placement: 'above' }, { pitch: 'D6', length: '1/1' }] }] }).layout(width);
      return /<g class="text" transform="translate\([\d.-]+ ([\d.-]+)\)">/.exec(l.body)[1];
    };
    expect(top([{ glyph: 'ottavaAlta', size: 2 }, { text: ' *', size: 2 }])).toBe(top([{ glyph: 'ottavaAlta', size: 2 }]));
  });

  test('leaves the other texts of the beat over it', () => {
    const { y, body } = place({}, { more: [{ text: 'loco', placement: 'above' }] });
    const [, loco] = /translate\([\d.-]+ ([\d.-]+)\)"><text[^>]*>loco/.exec(body);
    expect(Number(loco)).toBeLessThan(y - SP);
  });
});
