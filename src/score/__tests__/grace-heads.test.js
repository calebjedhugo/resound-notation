/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const graceHeads = (song) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, 700);
  return [...div.querySelectorAll('.note-head.grace')].map((u) => u.getAttribute('href').slice(4));
};
const song = (grace) => ({ timeSignature: [4, 4], voices: [{ clef: 'percussion', notes: [{ unpitched: 'G5', length: '1/1', notehead: 'x', grace }] }] });

test('a grace note has the head the song gives it', () => {
  const g = (notehead) => ({ unpitched: 'G5', length: '1/8', type: 'acciaccatura', ...(notehead && { notehead }) });
  expect(graceHeads(song([g('x')]))).toEqual(['noteheadX']);
  expect(graceHeads(song([g('x'), g(), g('diamond')]))).toEqual(['noteheadX', 'noteheadBlack', 'noteheadDiamondBlack']);
});

test('so has one from a file', () => {
  const note = (body, head) => `<note>${body}<unpitched><display-step>G</display-step><display-octave>5</display-octave></unpitched>${head}</note>`;
  const x = '<notehead>x</notehead>';
  const { song: read } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>Perc.</part-name></score-part></part-list><part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes>
    ${note('<grace slash="yes"/>', `<type>eighth</type><stem>up</stem>${x}`)}${note('', `<duration>4</duration><type>whole</type>${x}`)}</measure></part></score-partwise>`);
  expect(graceHeads(read)).toEqual(['noteheadX']);
});
