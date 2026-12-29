/** The title block comes from the first page of a file and fits every width; a movement begins a line, under its title. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { SP, textWidth } from '../metrics.js';

const WIDTHS = [320, 375, 700, 1000, 1600];

// ---- the title block of a file ---------------------------------------------------

/** A page 1400 wide and 1800 high; its first staff begins at 1500, that of page 2 at 1665. */
const credit = (x, y, text, { page = 1, align = 'center', size = 10, weight = 'normal', type } = {}) => `<credit page="${page}">${type ? `<credit-type>${type}</credit-type>` : ''}<credit-words default-x="${x}" default-y="${y}" font-size="${size}" font-weight="${weight}" halign="${align}">${text}</credit-words></credit>`;
const BARS = 16;
const file = (credits, about = '', { layout = true } = {}) => {
  const bar = (i) => `<measure number="${i + 1}">${i && i % 4 === 0 ? `<print new-${i === 8 ? 'page' : 'system'}="yes"/>` : ''}${i ? '' : '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'}<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note></measure>`;
  const page = layout ? '<page-layout><page-height>1800</page-height><page-width>1400</page-width><page-margins><left-margin>80</left-margin><right-margin>80</right-margin><top-margin>100</top-margin><bottom-margin>100</bottom-margin></page-margins></page-layout><system-layout><top-system-distance>200</top-system-distance></system-layout>' : '';
  return `<score-partwise>${about}<defaults><scaling><millimeters>7</millimeters><tenths>40</tenths></scaling>${page}</defaults>${credits.join('')}<part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${Array.from({ length: BARS }, (_, i) => bar(i)).join('')}</part></score-partwise>`;
};
const FIELDS = ['title', 'titleBold', 'subtitle', 'subtitleSize', 'composer', 'arranger', 'lyricist'];
const read = (...args) => {
  const { song } = importMusicXml(file(...args));
  return { song, block: Object.fromEntries(FIELDS.filter((f) => song[f] !== undefined).map((f) => [f, song[f]])) };
};
const textsOf = (song) => song.voices.flatMap((v) => v.notes).filter((n) => n.text);

const TITLE = credit(705, 1740, 'Morning Song', { size: 23.3, weight: 'bold' });
const COMPOSER = credit(1320, 1640, 'A. Composer', { align: 'right' });
const about = '<work><work-title>Sketch 3</work-title></work><identification><creator type="composer">A. Compsoer</creator><creator type="arranger">B. Arranger</creator><miscellaneous><miscellaneous-field name="subtitle">Not printed</miscellaneous-field></miscellaneous></identification>';

describe('the title block of a file', () => {
  it('is what the first page prints, not what the file says about itself', () => {
    expect(read([TITLE, COMPOSER], about).block).toEqual({ title: 'Morning Song', composer: 'A. Composer' });
  });

  it('is what the file says about itself where the page prints no title, and its names where the page prints none', () => {
    const named = { composer: 'A. Compsoer', arranger: 'B. Arranger' };
    expect(read([], about).block).toEqual({ title: 'Sketch 3', subtitle: 'Not printed', ...named });
    expect(read([TITLE], about).block).toEqual({ title: 'Morning Song', ...named });
  });

  it('has the lines in the middle under the title as the subtitle, as large beside the title as on the page', () => {
    expect(read([credit(700, 1690, 'for the Morning Players', { size: 11.65 }), TITLE, credit(702, 1660, 'in one movement', { size: 11.65 })]).block)
      .toEqual({ title: 'Morning Song', subtitle: 'for the Morning Players\nin one movement', subtitleSize: 2.4 });
    expect(read([TITLE, credit(700, 1690, 'I. Dawn', { size: 17.4, type: 'subtitle' })]).block).toEqual({ title: 'Morning Song', subtitle: 'I. Dawn' });
  });

  it('has the names at the right, one line each, and the poet opposite them', () => {
    const { song, block } = read([TITLE, credit(1320, 1700, 'A. Composer\nC. Composer', { align: 'right' }), credit(1320, 1640, 'arr. B. Arranger', { align: 'right' }), credit(90, 1640, 'D. Poet', { align: 'left' })]);
    expect(block).toEqual({ title: 'Morning Song', composer: 'A. Composer\nC. Composer', arranger: 'arr. B. Arranger', lyricist: 'D. Poet' });
    expect(textsOf(song)).toEqual([]);
  });

  it('leaves out names of parts, notices, page numbers, web addresses and headings of later pages', () => {
    const { song, block } = read([
      TITLE, COMPOSER, credit(60, 1760, 'Clarinet', { align: 'left' }), credit(700, 60, '© 2010 A. Composer'), credit(700, 80, 'example.com'),
      credit(700, 1780, 'Morning Song', { page: 2 }), credit(700, 1760, 'Morning Song - Clarinet\nA. Composer', { page: 2, type: 'title' }), credit(1320, 1760, '2', { page: 2, align: 'right', type: 'page number' }),
    ]);
    expect(block).toEqual({ title: 'Morning Song', composer: 'A. Composer' });
    expect(song.measures.some((m) => m.title)).toBe(false);
    expect(textsOf(song)).toEqual([]);
  });

  it('leaves a word at a note to the music, also one near the middle of the page', () => {
    const { song, block } = read([TITLE, credit(660, 1540, 'freely', { align: 'left' })]);
    expect(block).toEqual({ title: 'Morning Song' });
    expect(textsOf(song)).toHaveLength(1);
  });

  it('needs no layout where the file says what a credit is', () => {
    const typed = (type) => credit(0, 0, type, { type });
    expect(read(['title', 'subtitle', 'composer', 'lyricist'].map(typed), '', { layout: false }).block).toMatchObject({ title: 'title', subtitle: 'subtitle', composer: 'composer', lyricist: 'lyricist' });
  });

  it('says where title and names are not bold', () => {
    expect(read([credit(705, 1740, 'Morning Song', { size: 23.3 })]).block).toEqual({ title: 'Morning Song', titleBold: false });
  });
});

describe('the title of a later movement', () => {
  it.each([['center', 690], ['left', 640]])('is a line of large type in the middle of the page (%s)', (align, x) => {
    const { song } = read([TITLE, credit(x, 1700, 'II. Noon', { page: 2, size: 17.4, align })]);
    expect(song.measures.map((m) => m.title).flatMap((t, i) => (t ? [[i, t]] : []))).toEqual([[8, 'II. Noon']]);
  });
});

// ---- the drawing -----------------------------------------------------------------

const quarter = { pitch: 'B4', length: '1/4' };
const tune = (more = {}, bars = 12, titles = {}) => ({
  measures: Array.from({ length: bars }, (_, i) => ({ beats: 4, ...(titles[i] ? { title: titles[i] } : {}) })),
  voices: [{ id: 'a', clef: 'treble', notes: Array.from({ length: 4 * bars }, () => quarter) }],
  ...more,
});
/** The texts of the title block, as boxes, and the layout. */
function draw(song, width, options) {
  const l = new ScoreRenderer(options).setSong(song).layout(width);
  expect(l.body).not.toMatch(/NaN|undefined/);
  const attribute = (tag, name) => (new RegExp(` ${name}="([^"]*)"`).exec(tag) || [])[1];
  const boxes = [...l.body.split('<g class="system"')[0].matchAll(/(<text [^>]*>)([^<]*)/g)].map(([, tag, words]) => {
    const [x, y, size] = ['x', 'y', 'font-size'].map((n) => Number(attribute(tag, n)));
    const bold = attribute(tag, 'font-weight') === 'bold';
    const w = textWidth(words, size, { bold });
    const x0 = x - { start: 0, middle: w / 2, end: w }[attribute(tag, 'text-anchor')];
    return { words, size, bold, base: y, x0, x1: x0 + w, y0: y - 0.68 * size, y1: y + 0.22 * size };
  });
  return { l, boxes, units: l.width / l.k, of: (words) => boxes.find((b) => b.words === words) };
}

describe('the title block in the drawing', () => {
  const full = {
    title: 'Morning Song', subtitle: 'for the Morning Players', composer: 'A. Composer\nC. Composer', arranger: 'B. Arranger', lyricist: 'D. Poet',
  };

  it.each(WIDTHS)('keeps its texts apart, inside the page and over the music at %i px', (width) => {
    for (const more of [{}, { lyricist: 'The Collected Poems of an Unknown Hand', composer: 'Melody of the Fifteenth Century' }, { title: 'A Very Long Title for a Song about the Morning' }, { subtitle: undefined }]) {
      const { l, boxes, units } = draw(tune({ ...full, ...more }), width);
      boxes.forEach((a, i) => {
        expect(a.x0).toBeGreaterThanOrEqual(0);
        expect(a.x1).toBeLessThanOrEqual(units);
        expect(a.y0).toBeGreaterThan(0);
        expect(a.y1).toBeLessThan(l.systems[0].y + l.systems[0].top);
        for (const b of boxes.slice(i + 1)) expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true);
      });
    }
  });

  it('sets the names beside the subtitle where there is room, else below it', () => {
    const wide = draw(tune(full), 1000);
    expect(wide.of('A. Composer').base).toBe(wide.of('for the Morning Players').base);
    expect(wide.of('D. Poet').base).toBe(wide.of('A. Composer').base);
    const narrow = draw(tune(full), 320);
    expect(narrow.of('A. Composer').y0).toBeGreaterThan(narrow.of('for the Morning Players').base);
  });

  it('has a bold title and names, or none that is bold, and a light subtitle of its own size', () => {
    const { of } = draw(tune(full), 1000);
    expect([of('Morning Song').bold, of('A. Composer').bold, of('for the Morning Players').bold]).toEqual([true, true, false]);
    const light = draw(tune({ ...full, titleBold: false, subtitleSize: 2.4 }), 1000);
    expect(light.boxes.some((b) => b.bold)).toBe(false);
    expect(light.of('for the Morning Players').size).toBe(2.4 * SP);
  });

  it('is printed also where a song has names and no title', () => {
    expect(draw(tune({ arranger: 'B. Arranger' }), 700).boxes.map((b) => b.words)).toEqual(['arr. B. Arranger']);
    expect(draw(tune(full), 700, { title: false }).boxes).toEqual([]);
  });
});

describe('a movement', () => {
  const song = tune({}, 12, { 5: 'II. Noon & Night' });
  const titles = (l) => l.body.split('<g class="system"').slice(1).map((s) => (/class="subtitle"[^>]*>([^<]*)/.exec(s) || [])[1]);

  it.each(WIDTHS)('begins a line, with its title over it, at %i px', (width) => {
    for (const options of [{}, { lineBreaks: [0, 4, 8] }]) {
      const { l } = draw(song, width, options);
      const i = l.systems.findIndex((s) => s.firstBar === 5);
      expect(i).toBeGreaterThan(0);
      expect(titles(l).map((t, k) => (t ? k : -1)).filter((k) => k >= 0)).toEqual([i]);
      expect(titles(l)[i]).toBe('II. Noon &amp; Night');
      expect(l.systems[i].y + l.systems[i].top).toBeGreaterThan(l.systems[i - 1].y + l.systems[i - 1].bottom);
      // The line is higher by its title.
      expect(l.systems[i].top).toBeLessThan(l.systems[i - 1].top - 3.5 * SP);
    }
  });

  it('is not hidden in a rest of several bars', () => {
    const rests = tune({ voices: [{ id: 'a', clef: 'treble', notes: Array.from({ length: 12 }, () => ({ length: '1/1', fullMeasure: true })) }] }, 12, { 5: 'II. Noon' });
    expect(draw(rests, 700, { multiMeasureRests: true }).l.systems.map((s) => s.firstBar)).toEqual([0, 5]);
  });

  it('prints no title without the titles of the song', () => {
    expect(titles(draw(song, 700, { title: false }).l).filter(Boolean)).toEqual([]);
  });
});
