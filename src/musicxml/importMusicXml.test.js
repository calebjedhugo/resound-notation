/** @jest-environment jsdom */
import { importMusicXml } from './importMusicXml.js';
import { ScoreRenderer } from '../score/ScoreRenderer.js';

const note = (step, octave, duration, type, extra = '') => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type>${extra}</note>`;
const attributes = (extra = '') => `<attributes><divisions>4</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>${extra}</attributes>`;
const score = (parts, list) => `<?xml version="1.0"?><score-partwise version="4.0"><work><work-title>Test &amp; Trial</work-title></work><part-list>${list || parts.map((_, i) => `<score-part id="P${i + 1}"><part-name>Part ${i + 1}</part-name></score-part>`).join('')}</part-list>${parts.map((p, i) => `<part id="P${i + 1}">${p}</part>`).join('')}</score-partwise>`;
const clef = '<clef><sign>G</sign><line>2</line></clef>';
const grand = '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>';

describe('importMusicXml', () => {
  test('reads title, key, meter and notes', () => {
    const { song, report } = importMusicXml(score([`<measure number="1">${attributes(clef)}${note('G', 4, 8, 'half')}${note('A', 4, 8, 'half')}</measure>`]));
    expect(song.title).toBe('Test & Trial');
    expect(song.timeSignature).toEqual([4, 4]);
    expect(song.voices[0]).toMatchObject({ clef: 'treble', keySignature: 'G' });
    expect(song.voices[0].notes.map((n) => [n.pitch, n.length])).toEqual([['G4', '1/2'], ['A4', '1/2']]);
    expect(report.gaps).toEqual([]);
  });

  test('a chord written on the other staff moves whole', () => {
    const on2 = '<staff>2</staff>';
    const chord = note('G', 3, 4, 'quarter', on2).replace('<note>', '<note><chord/>');
    const { song } = importMusicXml(score([`<measure number="1">${attributes(grand)}${note('B', 4, 4, 'quarter', '<staff>1</staff>')}${note('C', 3, 4, 'quarter', on2)}${chord}${note('B', 4, 8, 'half', '<staff>1</staff>')}</measure>`]));
    const crossed = song.voices[0].notes[1];
    expect(crossed.map((n) => [n.pitch, n.staffShift])).toEqual([['C3', 1], ['G3', 1]]);
  });

  test('says what it could not represent', () => {
    const { report } = importMusicXml(score([`<measure number="7">${attributes(clef)}${note('G', 4, 16, 'whole', '<notations><technical><bend><bend-alter>1</bend-alter></bend></technical></notations>')}</measure>`]));
    expect(report.gaps).toEqual([expect.objectContaining({ count: 1, first: 'P1 m7' })]);
  });

  test('a silent staff without lines is left out; its large meter is kept', () => {
    const list = '<score-part id="P1"><part-name>Flute</part-name></score-part><score-part id="P2"><part-name>1</part-name></score-part>';
    const spacer = '<staff-details><staff-lines>0</staff-lines><staff-size scaling="200">200</staff-size></staff-details>';
    const { song } = importMusicXml(score([
      `<measure number="1">${attributes(clef).replace('<time>', '<time print-object="no">')}${note('G', 4, 16, 'whole')}</measure>`,
      `<measure number="1">${attributes(clef + spacer)}<note><rest measure="yes"/><duration>16</duration><voice>1</voice></note></measure>`,
    ], list));
    expect(song.voices).toHaveLength(1);
    expect(song.timeDisplay).toBe('large');
    expect(song.measures[0].timeHidden).toBeUndefined();
    expect(new ScoreRenderer().toSvg(song, 600)).toContain('time-large');
  });

  test('rejects anything but a partwise score', () => {
    expect(() => importMusicXml('<opus/>')).toThrow(/score-partwise/);
  });
});
