/** A staff may change its size within a piece, but never on one line of music. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const quarters = Array.from({ length: 4 }, () => ({ pitch: 'B4', length: '1/4' }));
/** Eight bars for a small staff over a normal one; the small one changes its size at bar 4. */
const song = (from, to) => ({
  measures: Array.from({ length: 8 }, () => ({ beats: 4 })),
  voices: [
    { id: 'solo', clef: 'treble', size: from, notes: Array.from({ length: 8 }, (_, i) => [...(i === 4 ? [{ staffSize: to }] : []), ...quarters]).flat() },
    { id: 'piano', clef: 'treble', notes: Array.from({ length: 8 }, () => quarters).flat() },
  ],
});
/** The scale of the first staff on every line of music. */
const sizes = (music, { width = 900, ...options } = {}) => {
  const l = new ScoreRenderer(options).setSong(music).layout(width);
  expect(l.body).not.toMatch(/NaN|undefined/);
  return l.systems.map(({ svg, firstBar, lastBar }, i) => {
    const part = svg || l.body.split('<g class="system"')[i + 1];
    const [, scale] = /class="staff"[^>]*?scale\(([\d.]+)\)/.exec(part) || [null, 1];
    return { firstBar, lastBar, size: Number(scale) };
  });
};

describe('a staff that changes its size', () => {
  it.each([[0.75, 1], [1.1, 1], [1, 0.75]])('from %f to %f has the new one from the line of that bar on', (from, to) => {
    expect(sizes(song(from, to), { lineBreaks: [0, 2, 4, 6] }).map((s) => s.size)).toEqual([from, from, to, to]);
  });

  it.each([[0.75, 1], [1, 0.75]])('from %f to %f is the smaller one all along a line with both', (from, to) => {
    expect(sizes(song(from, to), { lineBreaks: [0, 3, 6] }).map((s) => s.size)).toEqual([from, 0.75, to]);
  });

  it.each([260, 375, 700, 1000])('has one size on every line in a window of %i px', (width) => {
    for (const { firstBar, lastBar, size } of sizes(song(0.75, 1), { width })) expect([size, lastBar]).toEqual([firstBar < 4 ? 0.75 : 1, expect.any(Number)]);
  });

  it('is read from the file, back to the normal size too', () => {
    const size = (n) => `<attributes><staff-details><staff-size>${n}</staff-size></staff-details></attributes>`;
    const bar = (i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${{ 0: size(75), 2: size(100) }[i] || ''}${'<note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>'.repeat(4)}</measure>`;
    const { song: read } = importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${[0, 1, 2, 3].map(bar).join('')}</part></score-partwise>`);
    expect(read.voices[0].size).toBe(0.75);
    expect(sizes(read, { lineBreaks: [0, 2] }).map((s) => s.size)).toEqual([0.75, 1]);
  });
});
