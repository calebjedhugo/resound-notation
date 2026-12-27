/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const WIDTHS = [375, 1000];
const LINE = 40; // the one line of a staff, from its top; notes on it reach half a space (10) up and down
const HEAD = 10;

const marksOf = (names) => (names.length ? `<notations><articulations>${names.map((n) => `<${n}/>`).join('')}</articulations></notations>` : '');
const hit = (names = [], { at = 'E4', type = 'quarter', duration = 1, stem, voice = 1 } = {}) => `<note><unpitched><display-step>${at[0]}</display-step><display-octave>${at[1]}</display-octave></unpitched><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>${stem ? `<stem>${stem}</stem>` : ''}${marksOf(names)}</note>`;
const lines = (n) => `<staff-details><staff-lines>${n}</staff-lines></staff-details>`;
const open = `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef>${lines(1)}</attributes>`;
const songOf = (...bars) => importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join('')}</part></score-partwise>`).song;

const num = (el, key) => Number(el.getAttribute(key));
/** The marks from left to right, with the top and bottom of their ink. */
function marksIn(song, width = 1000) {
  const { body } = new ScoreRenderer().setSong(song).layout(width);
  const box = document.createElement('div');
  box.innerHTML = `<svg>${body}</svg>`;
  const tall = { accent: 24, tenuto: 2.8, staccato: 8.4, marcato: 20.3 };
  const marks = [...box.querySelectorAll('.articulation')].map((u) => {
    const [, name, side] = /^#rs-(\w+)(Above|Below)$/.exec(u.getAttribute('href'));
    const y = num(u, 'y');
    return { name, side, x: num(u, 'x'), y0: side === 'Above' ? y - tall[name] : y, y1: side === 'Above' ? y : y + tall[name] };
  });
  return marks.sort((a, b) => a.x - b.x);
}

describe('on a staff of one line', () => {
  test.each(WIDTHS)('an accent stands 0.4 sp off its notehead, at %i px', (width) => {
    const marks = marksIn(songOf(open + hit(['accent']).repeat(4)), width);
    expect(marks).toHaveLength(4);
    marks.forEach((m) => {
      expect(m.side).toBe('Above');
      expect(LINE - HEAD - m.y1).toBeCloseTo(8, 0);
    });
  });

  test('so does one under a note with its stem up, and a marcato', () => {
    const [accent, marcato] = marksIn(songOf(open + hit(['accent'], { stem: 'up' }) + hit(['strong-accent'], { stem: 'down' }) + hit().repeat(2)));
    expect(accent.side).toBe('Below');
    expect(accent.y0 - LINE - HEAD).toBeCloseTo(8, 0);
    expect(LINE - HEAD - marcato.y1).toBeCloseTo(8, 0);
  });

  test('with a tenuto the whole stack stands there', () => {
    const marks = marksIn(songOf(open + hit(['accent', 'tenuto']) + hit().repeat(3))).sort((a, b) => b.y1 - a.y1);
    expect(marks.map((m) => m.name)).toEqual(['tenuto', 'accent']);
    expect(LINE - HEAD - marks[0].y1).toBeCloseTo(8, 0);
    expect(marks[0].y0 - marks[1].y1).toBeCloseTo(3, 0);
  });

  test('a lone dot or tenuto has the gap of a mark outside a staff', () => {
    const [dot, tenuto] = marksIn(songOf(open + hit(['staccato']) + hit(['tenuto']) + hit().repeat(2)));
    expect(LINE - HEAD - dot.y1).toBeCloseTo(12, 0);
    expect(LINE - HEAD - tenuto.y1).toBeCloseTo(9, 0);
  });

  test('so it does under a voice with its stems up, while the other one holds its note', () => {
    const upper = hit([], { stem: 'up' }) + hit(['accent'], { stem: 'up' }) + hit([], { stem: 'up' }).repeat(2);
    const [accent] = marksIn(songOf(`${open}${upper}<backup><duration>4</duration></backup>${hit([], { at: 'F3', type: 'whole', duration: 4, voice: 2 })}`));
    expect(accent.side).toBe('Below');
    expect(accent.y0 - LINE - HEAD).toBeCloseTo(8, 0);
  });
});

describe('where the number of lines changes', () => {
  test.each(WIDTHS)('the lines at that note count, at %i px', (width) => {
    const five = `<attributes>${lines(5)}</attributes>`;
    const marks = marksIn(songOf(open + hit(['accent']).repeat(4), five + hit(['accent'], { at: 'B4' }).repeat(4)), width);
    expect(marks).toHaveLength(8);
    const [near, outside] = [marks.filter((m) => m.y1 > 0), marks.filter((m) => m.y1 < 0)];
    expect(near).toHaveLength(4);
    expect(outside).toHaveLength(4);
    outside.forEach((m) => expect(-m.y1).toBeCloseTo(8, 0));
  });
});
