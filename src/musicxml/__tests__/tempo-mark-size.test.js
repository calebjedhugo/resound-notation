/** Sizes and weights of metronome marks and rehearsal letters, as the file has them. */
import { importMusicXml } from '../importMusicXml.js';

// At this scaling 10 points are one staff space.
const mark = (inner) => importMusicXml(`<score-partwise><defaults><scaling><millimeters>14.1111</millimeters><tenths>40</tenths></scaling></defaults><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction placement="above"><direction-type>${inner}</direction-type></direction><note><rest/><duration>4</duration><voice>1</voice></note></measure></part></score-partwise>`)
  .song.voices[0].notes[0];
const metronome = (font) => mark(`<metronome ${font}><beat-unit>quarter</beat-unit><per-minute>54</per-minute></metronome>`).tempo;

test('a metronome mark in a text font has one size', () => {
  expect(metronome('font-family="EngraverTextT, text" font-size="40"')).toEqual({ beat: '1/4', bpm: '54', size: 4 });
});

test.each([[60, 3, 6], [40, 2, 4], [30, 2, 3]])('in the music font at %s points the number has %s and the note %s', (points, size, noteSize) => {
  expect(metronome(`font-family="Maestro, music" font-size="${points}"`)).toEqual({ beat: '1/4', bpm: '54', size, noteSize });
});

test('without a size in the file it has none', () => {
  expect(metronome('')).toEqual({ beat: '1/4', bpm: '54' });
});

test('an equation of two notes keeps its size too', () => {
  expect(mark('<metronome font-family="EngraverTextT" font-size="30"><beat-unit>quarter</beat-unit><beat-unit>eighth</beat-unit></metronome>').tempo).toEqual({ beat: '1/4', equals: '1/8', size: 3 });
});

test('rehearsal letters keep size, weight and box', () => {
  expect(mark('<rehearsal font-size="60" font-weight="normal" enclosure="rectangle">A</rehearsal>')).toMatchObject({ rehearsal: 'A', size: 6, bold: false, enclosure: 'rectangle' });
  expect(mark('<rehearsal font-weight="bold">A</rehearsal>')).toMatchObject({ rehearsal: 'A', bold: true });
  expect(mark('<words font-size="20" enclosure="square">A</words>')).toMatchObject({ rehearsal: 'A', size: 2, bold: false });
});

test('letters of the music font that are notes keep the size of the type', () => {
  expect(mark('<words font-family="Maestro" font-size="40">q</words>').text).toEqual([{ glyph: 'noteQuarterUp', size: 4 }]);
});

test('a note without a size beside words in MaestroTimes gets that of this font', () => {
  const [note, words] = mark('<symbol>metNoteQuarterUp</symbol><words font-family="MaestroTimes, text" font-size="60"> = </words>').text;
  expect(note).toEqual({ glyph: 'noteQuarterUp', size: 4.68 });
  expect(words.size).toBe(6);
  expect(mark('<symbol>metNoteQuarterUp</symbol><words font-family="Times" font-size="60"> = </words>').text[0]).toEqual({ glyph: 'metNoteQuarterUp' });
});

test('parentheses of the music font are as small as they look in it', () => {
  expect(mark('<words font-family="Maestro" font-size="60">(</words>').text).toEqual([{ text: '(', size: 3.3 }]);
});
