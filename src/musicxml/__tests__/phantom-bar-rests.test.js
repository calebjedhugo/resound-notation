/** Which staves of an imported bar show a whole-bar rest, read back from the drawn SVG. */
import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const entry = (what, voice, staff, extra = '') => (duration, type) => `<note${extra}>${what}<duration>${duration}</duration><voice>${voice}</voice>${type ? `<type>${type}</type>` : ''}<staff>${staff}</staff></note>`;
const pitch = (step, octave) => `<pitch><step>${step}</step><octave>${octave}</octave></pitch>`;
const HIDDEN = ' print-object="no"';
const back = '<backup><duration>4</duration></backup>';
const upper = entry(pitch('C', 5), 1, 1)(4, 'whole');
const lower = entry(pitch('C', 3), 9, 2)(4, 'whole');
const playback = entry(pitch('C', 5), 1, 1, HIDDEN)(4, 'whole');
const barRest = (voice, staff, extra) => entry('<rest measure="yes"/>', voice, staff, extra)(4);

const song = (staves, bars) => importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${bars.map((bar, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>${staves}</staves></attributes>`}${bar}</measure>`).join('')}</part></score-partwise>`).song;

/** Whole rests per staff, top to bottom. */
const rests = (staves, bars, width = 1000) => new ScoreRenderer().setSong(song(staves, bars)).layout(width).body
  .split('<g class="staff"').slice(1).map((staff) => (staff.match(/#rs-rest-whole/g) || []).length);

describe.each([375, 1000])('at %i px', (width) => {
  test('a bar with nothing but hidden notes stays empty', () => {
    expect(rests(1, [upper, playback, upper], width)).toEqual([0]);
  });

  test('a hand that goes on in the other staff leaves no rest behind', () => {
    const across = entry(pitch('E', 4), 9, 1)(2, 'half') + entry(pitch('C', 3), 9, 2)(2, 'half');
    expect(rests(2, [upper + back + lower, playback + back + across, upper + back + lower], width)).toEqual([0, 0]);
  });

  test('a rest in the file is printed, a hidden one is not', () => {
    expect(rests(2, [upper + back + lower, barRest(1, 1) + back + lower, barRest(1, 1, HIDDEN) + back + lower], width)).toEqual([1, 0]);
  });

  test('a part without any content rests in every staff', () => {
    expect(rests(2, [upper + back + lower, ''], width)).toEqual([1, 1]);
  });

  test('a staff the file leaves out while the other one plays stays empty', () => {
    expect(rests(2, [upper + back + lower, `<forward><duration>4</duration></forward>${back}${lower}`], width)).toEqual([0, 0]);
  });
});
