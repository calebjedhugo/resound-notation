/** @jest-environment jsdom */
import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const DIVISIONS = 840;
const printed = (actual, normal) => `<tuplet-actual><tuplet-number>${actual}</tuplet-number></tuplet-actual>${normal ? `<tuplet-normal><tuplet-number>${normal}</tuplet-number></tuplet-normal>` : ''}`;
const start = (inner = '', attrs = '') => `<tuplet type="start" number="1" ${attrs}>${inner}</tuplet>`;
const stop = '<tuplet type="stop" number="1"/>';
/** `count` equal notes filling `beats`, timed by `ratio`; `open` and `close` go on the first and last. */
const group = (count, beats, type, ratio, open = start(), close = stop) => Array.from({ length: count }, (_, i) => {
  const tags = (i ? '' : open) + (i === count - 1 ? close : '');
  return `<note><pitch><step>B</step><octave>4</octave></pitch><duration>${(beats * DIVISIONS) / count}</duration><voice>1</voice><type>${type}</type><time-modification><actual-notes>${ratio[0]}</actual-notes><normal-notes>${ratio[1]}</normal-notes></time-modification>${tags && `<notations>${tags}</notations>`}</note>`;
}).join('');
const last = `<note><pitch><step>C</step><octave>5</octave></pitch><duration>${DIVISIONS}</duration><voice>1</voice><type>quarter</type></note>`;
const score = (bar, beats) => `<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>${DIVISIONS}</divisions><time><beats>${beats}</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${bar}</measure></part></score-partwise>`;
const songOf = (bar, beats = 2) => importMusicXml(score(bar, beats)).song;
const ratios = (bar) => songOf(bar).voices[0].notes.filter((n) => n.tuplet).map((n) => n.tuplet);

/** The number drawn at each tuplet, read from its glyphs. */
const drawn = (song, width) => {
  const box = document.createElement('div');
  box.innerHTML = new ScoreRenderer().toSvg(song, width);
  return [...box.querySelectorAll('.tuplet')].map((g) => [...g.querySelectorAll('use')].map((u) => u.getAttribute('href').replace('#rs-tuplet-', '')).join(''));
};

describe('the number over a tuplet', () => {
  test.each([
    ['a sextuplet reads 6, not 3', 6, 4, [3, 2], '16th'],
    ['two digits: 10, not 5', 10, 8, [5, 4], '32nd'],
  ])('%s', (_, count, normal, ratio, type) => {
    const song = songOf(group(count, 1, type, ratio, start(printed(count, normal), 'bracket="no"')) + last);
    [375, 1000].forEach((width) => expect(drawn(song, width)).toEqual([String(count)]));
  });

  test('without a number of its own, a tuplet shows its ratio', () => {
    expect(ratios(group(3, 1, 'eighth', [3, 2]) + last)).toEqual([[3, 2]]);
  });

  test('the time still comes from the note ratio, whatever the tag counts in', () => {
    // 10 thirty-seconds in the time of 7 sixteenths (= 14 thirty-seconds).
    const [ratio] = ratios(group(10, 1.75, '32nd', [5, 7], start(printed(10, 7))));
    expect(ratio).toEqual([10, 14]);
    // The normal number may be missing.
    expect(ratios(group(8, 1.5, '16th', [4, 3], start(printed(8))))).toEqual([[8, 6]]);
  });

  test('an inner sextuplet keeps its number and only its own share of the ratio', () => {
    const inner = '<tuplet type="start" number="2">'.concat(printed(6, 4), '</tuplet>');
    const outer = start(printed(3, 2));
    const bar = group(6, 2 / 3, '16th', [9, 4], outer + inner, '<tuplet type="stop" number="2"/>')
      + group(2, 4 / 3, 'quarter', [3, 2], '', stop);
    const [top] = songOf(bar).voices[0].notes;
    expect(top.tuplet).toEqual([3, 2]);
    expect(top.notes[0].tuplet).toEqual([6, 4]);
    expect(top.notes[0].notes).toHaveLength(6);
  });
});
