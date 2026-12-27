/** @jest-environment jsdom */
import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const DIVISIONS = 53760; // as in Finale's own files
const SP = 20;
const RATIO = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
const event = (inner, duration, type, extra = '') => `<note>${inner}<duration>${duration}</duration><voice>1</voice>${type && `<type>${type}</type>`}${extra}</note>`;
const note = (step, duration, type = 'quarter', extra = '') => event(`<pitch><step>${step}</step><octave>4</octave></pitch>`, duration, type, extra);
const rest = (duration, type = '', extra = '') => event('<rest/>', duration, type, extra);
const tuplet = (type) => `<notations><tuplet type="${type}" number="1" bracket="yes"/></notations>`;
const draw = (bar, width = 1000) => {
  const root = document.createElement('div');
  root.innerHTML = new ScoreRenderer().toSvg(importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>${DIVISIONS}</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${bar}</measure></part></score-partwise>`).song, width);
  const list = (q, a) => [...root.querySelectorAll(q)].map((el) => Number(el.getAttribute(a)));
  return { rests: [...root.querySelectorAll('.rest')].map((el) => el.getAttribute('href')), beats: list('.rest', 'data-beat'), heads: list('.note-head', 'x') };
};

const half = rest(2 * DIVISIONS, 'half');
const third = (2 * DIVISIONS) / 3;
const triplet = (leftovers = '', used = 0) => half + note('F', third, 'quarter', RATIO + tuplet('start')) + leftovers + note('B', third, 'quarter', RATIO) + note('D', third - used, 'quarter', RATIO + tuplet('stop'));
const crumbs = rest(280, '512th', RATIO) + rest(70, '', RATIO) + rest(35, '', RATIO);

describe('rests too short to be written by anyone', () => {
  test.each([375, 1000])('are not printed and leave a triplet even at %i px', (width) => {
    const { rests, heads } = draw(triplet(crumbs, 385), width);
    expect(rests).toHaveLength(1);
    draw(triplet(), width).heads.forEach((x, i) => expect(Math.abs(heads[i] - x)).toBeLessThan(SP / 4));
  });

  test('a 64th rest is', () => {
    const long = note('F', DIVISIONS * 3, 'half', '<dot/>');
    expect(draw(long + rest(DIVISIONS / 16, '64th') + note('G', (DIVISIONS * 15) / 16)).rests).toHaveLength(1);
  });
});

test('only at the start of the bar a rest without a value is one of the whole bar', () => {
  const later = draw(note('F', DIVISIONS) + rest(DIVISIONS) + note('G', 2 * DIVISIONS, 'half'));
  expect(later.beats).toEqual([1]);
  expect(later.rests).toEqual(draw(note('F', DIVISIONS) + rest(DIVISIONS, 'quarter') + note('G', 2 * DIVISIONS, 'half')).rests);
  expect(draw(rest(4 * DIVISIONS)).rests).toEqual(['#rs-rest-whole']);
});
