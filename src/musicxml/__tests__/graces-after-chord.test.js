/** The note that imported grace notes hang on, and where they are drawn. */
import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const pitch = (name) => `<pitch><step>${name[0]}</step><octave>${name[1]}</octave></pitch>`;
const slur = (type) => `<notations><slur type="${type}" number="1"/></notations>`;
const note = (name, voice, staff, duration, type, extra = '') => `<note>${pitch(name)}<duration>${duration}</duration><voice>${voice}</voice><type>${type}</type><staff>${staff}</staff>${extra}</note>`;
const grace = (name, voice, staff, { beam, chord, extra = '' } = {}) => `<note><grace/>${chord ? '<chord/>' : ''}${pitch(name)}<voice>${voice}</voice><type>16th</type><staff>${staff}</staff>${beam ? `<beam number="1">${beam}</beam>` : ''}${extra}</note>`;
const back = '<backup><duration>4</duration></backup>';
const run = grace('E5', 1, 1, { beam: 'begin' }) + grace('F5', 1, 1, { beam: 'continue' }) + grace('G5', 1, 1, { beam: 'end', extra: slur('stop') });
const bass = note('C3', 9, 2, 4, 'whole', slur('start'));

const imported = (bar) => importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>${bar}</measure></part></score-partwise>`);
/** Each voice's entries: its pitch (null for a rest) with the graces before and after it. */
const names = (list = []) => list.map((g) => [g, ...(g.chord || [])].map((n) => n.pitch).join('+'));
const read = (bar) => imported(bar).song.voices.map((v) => v.notes.map((n) => [names(n.grace), n.pitch || null, names(n.graceAfter)]));

test('graces that end a voice follow its last note, not the next voice', () => {
  expect(read(note('C5', 1, 1, 4, 'whole') + run + back + bass)).toEqual([
    [[[], 'C5', ['E5', 'F5', 'G5']]],
    [[[], 'C3', []]],
  ]);
});

test('graces wait for the next note of their own voice', () => {
  const [upper, lower] = read(grace('B4', 1, 1) + note('C5', 9, 2, 2, 'half') + note('D5', 1, 1, 2, 'half'));
  expect(upper.find(([, p]) => p === 'D5')[0]).toEqual(['B4']);
  expect(lower[0]).toEqual([[], 'C5', []]);
});

test('graces before a note stay before it, also on another staff', () => {
  const [upper, lower] = read(note('C5', 1, 1, 2, 'half') + run + note('D5', 1, 1, 2, 'half') + back + grace('A4', 9, 1) + bass);
  expect(upper).toEqual([[[], 'C5', []], [['E5', 'F5', 'G5'], 'D5', []]]);
  expect(lower).toEqual([[['A4'], 'C3', []]]);
});

test('grace chords tagged as one chord are told apart by their beams', () => {
  const chords = grace('E5', 1, 1, { beam: 'begin' }) + grace('G5', 1, 1, { chord: true })
    + grace('F5', 1, 1, { chord: true, beam: 'end' }) + grace('A5', 1, 1, { chord: true });
  expect(read(note('C5', 1, 1, 4, 'whole') + chords)[0]).toEqual([[[], 'C5', ['E5+G5', 'F5+A5']]]);
});

test('graces in a bar without a note are reported', () => {
  expect(imported(run).report.gaps).toContainEqual(expect.objectContaining({ feature: 'grace notes in a bar with no notes', count: 1 }));
});

test.each([375, 1000])('at %i px they stand between their chord and the barline, with the slur from the bass', (width) => {
  const r = new ScoreRenderer().setSong(imported(note('C5', 1, 1, 4, 'whole') + run + back + bass).song);
  const { body } = r.layout(width);
  const heads = [...body.matchAll(/<use href="#rs-notehead\w+" ([^>]*)/g)].map(([, a]) => ({ grace: / grace"/.test(a), x: Number((a.match(/ x="([\d.-]+)"/) || a.match(/^x="([\d.-]+)"/) || a.match(/translate\(([\d.-]+)/))[1]) }));
  const main = heads.filter((h) => !h.grace).map((h) => h.x);
  const graces = heads.filter((h) => h.grace).map((h) => h.x);
  const end = Math.max(...[...body.split('<g class="barlines">')[1].split('</g>')[0].matchAll(/x1="([\d.-]+)"/g)].map((m) => Number(m[1])));
  expect(main).toHaveLength(2);
  expect(graces).toHaveLength(3);
  expect(Math.min(...graces)).toBeGreaterThan(Math.max(...main));
  expect(Math.max(...graces)).toBeLessThan(end);
  expect(r.slurs).toHaveLength(1);
  expect(r.slurs[0].from.e.notes[0].pitch).toBe('C3');
  expect(r.slurs[0].to.g.src.pitch).toBe('G5');
});
