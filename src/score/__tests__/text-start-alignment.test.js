/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const SP = 20;
const WIDTHS = [375, 1000];
const note = (step, extra = '') => `<note>${extra}<pitch><step>${step}</step><octave>4</octave></pitch><duration>64</duration><voice>1</voice><type>quarter</type></note>`;
const four = ['A', 'B', 'G', 'A'].map((step) => note(step));
const rest = ['<note><rest measure="yes"/><duration>256</duration><voice>1</voice></note>'];
const graces = ['G', 'F'].map((step) => `<note><grace/><pitch><step>${step}</step><octave>4</octave></pitch><voice>1</voice><type>16th</type></note>`).join('');
const sharp = '<note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>64</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental></note>';
const direction = (inner, { offset = 0, directive = false } = {}) => `<direction placement="above"${directive ? ' directive="yes"' : ''}><direction-type>${inner}</direction-type>${offset ? `<offset>${Math.round(offset * 64)}</offset>` : ''}</direction>`;
const words = (text, options) => direction(`<words>${text}</words>`, options);
const heading = (text, options) => direction(`<words font-style="italic">${text}</words>`, { directive: true, ...options });
const title = (text, options) => direction(`<words font-weight="bold">${text}</words>`, { directive: true, ...options });
const letter = (text) => direction(`<rehearsal enclosure="square">${text}</rehearsal>`);
const mark = direction('<metronome><beat-unit>quarter</beat-unit><per-minute>100</per-minute></metronome>', { directive: true });
const sharps = '<key><fifths>4</fifths></key>';
const meter = '<time><beats>2</beats><beat-type>2</beat-type></time>';
/** One part for every list of bars; a bar is a list of what stands in it. */
const song = (...parts) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list>${parts.map((_, p) => `<score-part id="P${p}"><part-name></part-name></score-part>`).join('')}</part-list>${parts.map((bars, p) => `<part id="P${p}">${bars.map((bar, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>64</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${bar.join('')}</measure>`).join('')}</part>`).join('')}</score-partwise>`).song;
const signs = (...all) => `<attributes>${all.join('')}</attributes>`;

const X = (el) => Number(el.getAttribute('transform').match(/-?[\d.]+/)[0]);
const draw = (music, width, options) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0], ...options }).toSvg(music, width);
  const texts = [...div.querySelectorAll('.text, .system-text')].map((el) => ({ text: el.textContent, x: X(el), y: Number(el.getAttribute('transform').match(/-?[\d.]+/g)[1]) }));
  return {
    starts: (part) => texts.filter((t) => t.text.includes(part)).map((t) => t.x),
    y: (part) => texts.find((t) => t.text.includes(part)).y,
    heads: [...new Set([...div.querySelector('.staff').querySelectorAll('use[href="#rs-noteheadBlack"]')].map((u) => Number(u.getAttribute('x'))))].sort((a, b) => a - b),
    digits: [...new Set([...div.querySelectorAll('.time-digit')].map((u) => Number(u.getAttribute('x'))))].sort((a, b) => a - b),
  };
};

describe.each(WIDTHS)('where a text at the start of a bar begins, %i px wide', (width) => {
  test('a word of tempo stands at the first note, not at the barline', () => {
    const { starts, heads } = draw(song([four, [heading('a tempo'), ...four], four]), width);
    expect(starts('a tempo')[0]).toBeCloseTo(heads[4], 0);
  });

  test('also over a new key and time signature', () => {
    const { starts, heads } = draw(song([four, [signs(sharps, meter), heading('rit.'), ...four], four]), width);
    expect(starts('rit.')[0]).toBeCloseTo(heads[4], 0);
  });

  test('a metronome mark stands over the time signature', () => {
    const { starts, digits } = draw(song([four, [signs(sharps, meter), mark, ...four], four]), width);
    expect(Math.abs(starts('100')[0] - digits[digits.length - 1])).toBeLessThan(0.4 * SP);
  });

  test('without a new time signature it stands at the first note', () => {
    const { starts, heads } = draw(song([four, [signs(sharps), mark, ...four], four]), width);
    expect(starts('100')[0]).toBeCloseTo(heads[4], 0);
  });

  test('so it does in the first bar of the piece', () => {
    const { starts, digits, heads } = draw(song([[mark, ...four], four]), width);
    expect(Math.abs(starts('100')[0] - digits[0])).toBeLessThan(0.4 * SP);
    expect(starts('100')[0]).toBeLessThan(heads[0] - SP);
  });

  test('a rehearsal letter and a heading stand flush with the metronome mark', () => {
    const { starts } = draw(song([four, [signs(meter), letter('B'), title('Finale'), mark, ...four], four]), width);
    expect(starts('Finale')[0]).toBeCloseTo(starts('100')[0], 1);
    expect(starts('B')[0]).toBeCloseTo(starts('100')[0], 1);
  });

  test('words on how to play stay at their note', () => {
    const { starts, heads } = draw(song([four, [signs(meter), mark, words('with vib.'), ...four], four]), width);
    expect(starts('with vib.')[0]).toBeCloseTo(heads[4], 0);
  });

  test('in a bar of rest a text stands where the first note would', () => {
    const { starts } = draw(song(...[rest, four].map((bar) => [four, [heading('a tempo'), ...bar], four])), width);
    expect(starts('a tempo')[0]).toBeCloseTo(starts('a tempo')[1], 1);
  });
});

describe.each(WIDTHS)('one start on every staff, %i px wide', (width) => {
  test('whatever stands beside the first note of a staff', () => {
    const { starts, heads } = draw(song(...[four[0], graces + sharp].map((first) => [four, [heading('accel.'), first, ...four.slice(1)], four])), width);
    expect(starts('accel.')).toHaveLength(2);
    expect(starts('accel.')[0]).toBeCloseTo(starts('accel.')[1], 1);
    expect(starts('accel.')[0]).toBeCloseTo(heads[4], 0);
  });

  test('also if the file has the copies a little apart', () => {
    const { starts, heads } = draw(song(...[0.08, 0.3].map((offset) => [four, [heading('accel.', { offset }), ...four], four])), width);
    expect(starts('accel.')).toHaveLength(2);
    starts('accel.').forEach((x) => expect(x).toBeCloseTo(heads[4], 0));
  });

  test('also if the file calls only one of them a heading', () => {
    const plain = (offset) => direction('<words>Forcefully</words>', { offset });
    const { starts, digits } = draw(song(
      [four, [signs(meter), letter('M'), heading('Forcefully', { offset: 0.04 }), ...four], four],
      [four, [plain(0), ...four], four],
      [four, [plain(0.5), ...four], four],
    ), width);
    expect(starts('Forcefully')).toHaveLength(3);
    starts('Forcefully').forEach((x) => expect(Math.abs(x - digits[digits.length - 1])).toBeLessThan(0.4 * SP));
  });
});

describe.each(WIDTHS)('texts a little beside a note, %i px wide', (width) => {
  test('begin at it, in one line with other texts there', () => {
    const { starts, heads } = draw(song([[four[0], words('in time'), heading('rit.', { offset: 0.2 }), ...four.slice(1)], four]), width);
    expect(starts('rit.')[0]).toBeCloseTo(heads[1], 0);
    expect(starts('in time')[0]).toBeCloseTo(heads[1], 0);
  });

  test('a little before a note they belong to it as well', () => {
    const { starts, heads } = draw(song([[four[0], heading('rit.', { offset: 0.9 }), ...four.slice(1)], four]), width);
    expect(starts('rit.')[0]).toBeCloseTo(heads[2], 0);
  });

  test('half way between two notes they stay there', () => {
    const { starts, heads } = draw(song([[words('sul G', { offset: 0.5 }), ...four], four]), width);
    expect(starts('sul G')[0]).toBeGreaterThan(heads[0] + 5);
    expect(starts('sul G')[0]).toBeLessThan(heads[1] - 5);
  });
});

test('a heading written behind a metronome mark in the same bar stays behind it', () => {
  const { y, starts } = draw(song([[mark, title('Boldly', { offset: 0.33 }), ...four]]), 1000);
  expect(y('Boldly')).toBeCloseTo(y('100'), 0);
  expect(starts('Boldly')[0]).toBeGreaterThan(starts('100')[0]);
});
