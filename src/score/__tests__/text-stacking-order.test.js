/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const WIDTHS = [375, 1000];

const note = (p) => `<note><pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch><duration>64</duration><voice>1</voice><type>quarter</type></note>`;
const four = (p) => note(p).repeat(4);
const direction = (inner, { place = 'above', attrs = '' } = {}) => `<direction placement="${place}"${attrs}><direction-type>${inner}</direction-type></direction>`;
const words = (text, options) => direction(`<words>${text}</words>`, options);
const boxed = (text) => direction(`<words enclosure="rectangle">${text}</words>`);
const letter = (text) => direction(`<rehearsal enclosure="square">${text}</rehearsal>`, { attrs: ' system="only-top"' });
const title = (text) => direction(`<words font-weight="bold">${text}</words>`, { attrs: ' directive="yes"' });
const tempo = (text) => direction(`<words font-style="italic">${text}</words>`, { attrs: ' directive="yes"' });
const metronome = (bpm) => direction(`<metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome>`, { attrs: ' directive="yes"' });
const song = (bars) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>64</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${b}</measure>`).join('')}</part></score-partwise>`).song;

/** The baseline of the text that holds some words. */
const baselines = (music, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(music, width);
  const all = [...div.querySelectorAll('.text, .system-text')].map((el) => ({ text: el.textContent, y: Number(el.getAttribute('transform').match(/-?[\d.]+/g)[1]) }));
  return (part) => {
    const found = all.filter((t) => t.text.includes(part));
    if (found.length !== 1) throw new Error(`${found.length} texts with "${part}" among ${all.map((t) => t.text).join(' / ')}`);
    return found[0].y;
  };
};
/** Expects texts to stand one over the other, the first on top. */
const expectStack = (y, parts) => {
  const ys = parts.map(y);
  ys.slice(1).forEach((low, i) => expect(low - ys[i]).toBeGreaterThan(10));
};

describe.each(WIDTHS)('texts over one note, %i px wide', (width) => {
  test('stand by kind, whatever their order in the file', () => {
    const marks = [words('*'), words('normal bow'), words('(chantlike)'), tempo('poco rit.'), title('Second Movement'), letter('B')];
    const order = ['B', 'Second', 'poco', 'chantlike', 'normal', '*'];
    expectStack(baselines(song([marks.join('') + four('A4')]), width), order);
    expectStack(baselines(song([[...marks].reverse().join('') + four('A4')]), width), order);
  });

  test('a heading stands over the metronome mark, and that over how to play', () => {
    const y = baselines(song([`${words('ad lib.')}${metronome(60)}${title('With a long breath')}${four('A4')}`]), width);
    expectStack(y, ['With', '60', 'ad lib.']);
  });

  test('a boxed instrument stands over its sticks', () => {
    expectStack(baselines(song([`${words('soft mallets')}${boxed('sus. cym.')}${four('A4')}`]), width), ['sus.', 'mallets']);
  });

  test('two of a kind read from the top down as in the file', () => {
    expectStack(baselines(song([`${words('first words')}${words('second words')}${four('A4')}`]), width), ['first', 'second']);
  });

  test('below the staff they read from the top down in the same order', () => {
    const below = { place: 'below' };
    expectStack(baselines(song([`${words('soft mallets', below)}${words('(muffled)', below)}${four('A4')}`]), width), ['muffled', 'mallets']);
  });
});

describe('tempo marks of one bar', () => {
  test('share a baseline over notes of different height', () => {
    const y = baselines(song([`${metronome(60)}${note('A4')}${note('A4')}${tempo('rit.')}${note('E6')}${note('E6')}`]), 1000);
    expect(y('rit.')).toBeCloseTo(y('60'), 1);
  });

  test('stay level over other texts of the bar', () => {
    const y = baselines(song([`${tempo('accel.')}${words('pizz.')}${note('A4')}${note('A4')}${tempo('rit.')}${note('A4')}${note('A4')}`]), 1000);
    expect(y('rit.')).toBeCloseTo(y('accel.'), 1);
    expectStack(y, ['accel.', 'pizz.']);
  });
});

test('a tempo word over a later note is not lifted by a wide stack before it', () => {
  const end = `${note('A4')}${note('A4')}${words('a tempo')}${note('A4')}${note('A4')}`;
  const y = baselines(song([`${words('with a very long and winding tone, always singing')}${words('without any vibrato at all from here to the end')}${end}`]), 375);
  expect(y('a tempo')).toBeCloseTo(baselines(song([end]), 375)('a tempo'), 1);
  expectStack(y, ['long', 'vibrato', 'a tempo']);
});
