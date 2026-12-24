/** @jest-environment jsdom */
import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const DIVISIONS = 1024;
const note = (duration, type = 'quarter', extra = '') => `<note><pitch><step>C</step><octave>5</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type>${extra}</note>`;
const rest = (duration, type = '') => `<note><rest/><duration>${duration}</duration><voice>1</voice>${type && `<type>${type}</type>`}</note>`;
const quarters = note(1024).repeat(4);
const key = (fifths) => `<attributes><key><fifths>${fifths}</fifths></key></attributes>`;
const part = (id, bars) => `<part id="${id}">${bars.map((bar, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>${DIVISIONS}</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`}${bar}</measure>`).join('')}</part>`;
const songOf = (...parts) => importMusicXml(`<score-partwise><part-list>${parts.map((_, i) => `<score-part id="P${i + 1}"><part-name/></score-part>`).join('')}</part-list>${parts.map((bars, i) => part(`P${i + 1}`, bars)).join('')}</score-partwise>`).song;
const many = (count, bar) => Array(count).fill(bar);

const RATIO = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
/**
 * Three triplets of eighths and a quarter. The eighths are a whole number of
 * divisions, a little too short (341) or too long (342); the quarter makes up
 * for it, so that the bar is full.
 */
const rounded = (eighth) => note(eighth, 'eighth', RATIO).repeat(9) + note(4096 - 9 * eighth);
/** A bar in free time: no length of the song format fits it exactly. */
const free = rest(8957);

/** Noteheads between each two barlines, bars without any left out: one list per staff. */
function headsPerBar(song, width) {
  const root = document.createElement('div');
  root.innerHTML = new ScoreRenderer().toSvg(song, width);
  const x = (attribute) => (el) => Number(el.getAttribute(attribute));
  const staves = [];
  for (const system of root.querySelectorAll('.system')) {
    const barlines = [0, ...[...system.querySelectorAll('.barlines line')].map(x('x1')).sort((a, b) => a - b)];
    system.querySelectorAll('.staff').forEach((staff, i) => {
      const heads = [...staff.querySelectorAll('.note-head')].map(x('x'));
      const counts = barlines.map((from, k) => heads.filter((h) => h > from && !(h > barlines[k + 1])).length);
      staves[i] = [...(staves[i] || []), ...counts.filter(Boolean)];
    });
  }
  return staves;
}

describe.each([375, 1000])('at %i px every bar keeps its own notes', (width) => {
  test('after many bars in free time', () => {
    expect(headsPerBar(songOf([quarters, ...many(8, free), ...many(6, quarters)]), width)).toEqual([many(7, 4)]);
  });

  test.each([341, 342])('beside a staff with triplets of %i divisions', (eighth) => {
    const song = songOf([...many(12, rounded(eighth)), ...many(4, quarters)], many(16, quarters));
    expect(headsPerBar(song, width)).toEqual([[...many(12, 10), ...many(4, 4)], many(16, 4)]);
  });
});

test('a key change after rounded tuplets takes effect in its own bar', () => {
  const { model } = new ScoreRenderer().setSong(songOf([...many(12, rounded(341)), key(2) + quarters, quarters]));
  expect(model.staves[0].bars.findIndex((b) => b.key === 'D')).toBe(12);
});

test('two notes of one voice that overlap push nothing over the barline', () => {
  const overlap = `${note(4096, 'whole')}<backup><duration>2048</duration></backup>${note(2048, 'half')}`;
  const { model } = new ScoreRenderer().setSong(songOf([overlap, quarters]));
  expect(model.voices[0].events.map((e) => e.entry.bar)).toEqual([0, 0, 1, 1, 1, 1]);
});

test('written lengths that fill the bar stay as they are', () => {
  const triplet = [341, 341, 342].map((d) => note(d, 'eighth', RATIO)).join('');
  const { notes } = songOf([triplet.repeat(4), quarters]).voices[0];
  expect(notes.flatMap((n) => n.notes || n).filter((n) => n.beats !== undefined)).toEqual([]);
});
