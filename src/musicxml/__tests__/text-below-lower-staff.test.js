/** Texts written for the upper staff of a part but placed below the lower one. */
import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const note = (step, staff) => `<note><pitch><step>${step}</step><octave>${staff === 1 ? 5 : 3}</octave></pitch><duration>4</duration><voice>${staff}</voice><type>whole</type><staff>${staff}</staff></note>`;
const back = '<backup><duration>4</duration></backup>';
const layout = (distance, staff = 2) => `<staff-layout number="${staff}"><staff-distance>${distance}</staff-distance></staff-layout>`;
const text = (y, { placement = 'below', staff = 1 } = {}) => `<direction${placement ? ` placement="${placement}"` : ''}><direction-type><words${y === null ? '' : ` default-y="${y}"`}>release pedal</words></direction-type><staff>${staff}</staff></direction>`;
const bar = (inner, staves = 2) => inner + Array.from({ length: staves }, (_, i) => note('C', i + 1)).join(back);

const imported = (bars, { defaults = '', staves = 2 } = {}) => importMusicXml(`<score-partwise><defaults>${defaults}</defaults><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>${staves}</staves></attributes>`}${b}</measure>`).join('')}</part></score-partwise>`).song;
/** The staff (1 is the top one) each text goes to, and its side. */
const homes = (song) => song.voices.flatMap((v, i) => v.notes.filter((n) => n.text).map((n) => [i + 1, n.placement]));

test('a text placed under the lower staff belongs to it', () => {
  expect(homes(imported([bar(text(-199))]))).toEqual([[2, 'below']]);
  expect(homes(imported([bar(text(-199, { placement: null }))]))).toEqual([[2, 'below']]);
});

test.each([[null], [-60], [-110], [-155]])('a height of %s, down to the last line of the lower staff, changes nothing', (y) => {
  expect(homes(imported([bar(text(y))]))).toEqual([[1, 'below']]);
});

test('a text above its staff stays there, and the lowest staff keeps its own', () => {
  expect(homes(imported([bar(text(-199, { placement: 'above' }))]))).toEqual([[1, 'above']]);
  expect(homes(imported([bar(text(-199, { staff: 2 }))]))).toEqual([[2, 'below']]);
  expect(homes(imported([bar(text(-199), 1)], { staves: 1 }))).toEqual([[1, 'below']]);
});

test('the distance of the staves comes from the file', () => {
  expect(homes(imported([bar(text(-199))], { defaults: layout(130) }))).toEqual([[1, 'below']]);
  expect(homes(imported([bar(text(-150))], { defaults: layout(60) }))).toEqual([[2, 'below']]);
});

test('a distance given for one system ends with it', () => {
  const song = imported([
    `<print>${layout(130)}</print>${bar(text(-199))}`,
    bar(text(-199)),
    `<print new-system="yes"/>${bar(text(-199))}`,
  ]);
  expect(homes(song)).toEqual([[1, 'below'], [1, 'below'], [2, 'below']]);
});

test('with three staves it goes as far down as it was placed', () => {
  expect(homes(imported([bar(text(-199), 3)], { staves: 3 }))).toEqual([[2, 'below']]);
  expect(homes(imported([bar(text(-300), 3)], { staves: 3 }))).toEqual([[3, 'below']]);
});

test.each([375, 1000])('at %i px it is drawn under the notes of the lower staff', (width) => {
  const { body } = new ScoreRenderer().setSong(imported([bar(text(-199))])).layout(width);
  const [, upper, lower] = body.split('<g class="staff"');
  expect(upper).not.toContain('release pedal');
  const y = Number(lower.match(/<g class="text" transform="translate\([\d.-]+ ([\d.-]+)\)"><text[^>]*>release pedal/)[1]);
  expect(y).toBeGreaterThan(80 + 20);
});
