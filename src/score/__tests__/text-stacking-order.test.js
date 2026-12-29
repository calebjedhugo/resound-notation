/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { textWidth } from '../metrics.js';

const WIDTHS = [375, 1000];

const note = (p) => `<note><pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch><duration>64</duration><voice>1</voice><type>quarter</type></note>`;
const four = (p) => note(p).repeat(4);
const direction = (inner, { place = 'above', attrs = '', late = 0 } = {}) => `<direction placement="${place}"${attrs}><direction-type>${inner}</direction-type>${late ? `<offset sound="yes">${late * 64}</offset>` : ''}</direction>`;
const words = (text, options) => direction(`<words>${text}</words>`, options);
const boxed = (text) => direction(`<words enclosure="rectangle">${text}</words>`);
const letter = (text) => direction(`<rehearsal enclosure="square">${text}</rehearsal>`, { attrs: ' system="only-top"' });
const title = (text, late) => direction(`<words font-weight="bold">${text}</words>`, { attrs: ' directive="yes"', late });
const tempo = (text, late) => direction(`<words font-style="italic">${text}</words>`, { attrs: ' directive="yes"', late });
const dashes = (type) => direction(`<dashes type="${type}" number="1"/>`, { attrs: ' directive="yes"' });
const metronome = (bpm) => direction(`<metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome>`, { attrs: ' directive="yes"' });
const song = (bars) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>64</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${b}</measure>`).join('')}</part></score-partwise>`).song;

/** Finds the text that holds some words, with its place. */
const places = (music, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(music, width);
  const all = [...div.querySelectorAll('.text, .system-text')].map((el) => { const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number); return { text: el.textContent, x, y }; });
  return (part) => {
    const found = all.filter((t) => t.text.includes(part));
    if (found.length !== 1) throw new Error(`${found.length} texts with "${part}" among ${all.map((t) => t.text).join(' / ')}`);
    return found[0];
  };
};
const baselines = (music, width) => { const at = places(music, width); return (part) => at(part).y; };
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

  test('a quotation stands over the tempo and how to play, and leaves the tempo on its line', () => {
    const y = baselines(song([`${tempo('a tempo')}${four('A4')}`, `${words('&quot;Create in me a pure heart&quot;')}${words('slowly')}${tempo('molto accel.')}${four('A4')}`]), width);
    expectStack(y, ['Create', 'molto', 'slowly']);
    expect(y('a tempo')).toBeGreaterThan(y('Create') + 10);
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

  test('stand 1.5 spaces apart where the later one can give way so far', () => {
    const at = places(song([`${metronome(98)}${note('A4')}${tempo('rit.')}${note('A4').repeat(3)}`]), 375);
    const alone = places(song([`${note('A4')}${tempo('rit.')}${note('A4').repeat(3)}`]), 375);
    expect(at('rit.').y).toBeCloseTo(at('98').y, 1);
    expect(at('rit.').x - at('98').x).toBeGreaterThanOrEqual(textWidth('= 98', 40) + 30);
    expect(at('rit.').x - alone('rit.').x).toBeLessThanOrEqual(40.1);
  });

  test.each([375, 1000])('a line of dashes and the mark on the beat where it ends are level, however wide the signatures between them, at %i px', (width) => {
    const key = '<attributes><key><fifths>6</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    const y = baselines(song([`${tempo('accel.')}${dashes('start')}${four('A4')}${dashes('stop')}`, `${key}${metronome(98)}${note('E6').repeat(3)}`]), width);
    expect(y('accel.')).toBeCloseTo(y('98'), 1);
  });

  test('"rit." stands over the "a tempo" that it would run into', () => {
    const short = note('A4').replace('>64<', '>16<').replace('quarter', '16th');
    const y = baselines(song([`${tempo('a tempo')}${short}${tempo('rit.')}${short.repeat(15)}`, four('A4')]), 375);
    expectStack(y, ['rit.', 'a tempo']);
  });
});

describe.each(WIDTHS)('words at the metronome mark over the first note, %i px wide', (width) => {
  const bar = (...marks) => [marks.join('') + four('A4'), four('A4')];

  test('written a little after it they stand beside it, however wide it is', () => {
    const at = places(song(bar(metronome(56), title('With feeling', 0.1))), width);
    expect(at('feeling').y).toBeCloseTo(at('56').y, 1);
    expect(at('feeling').x - at('56').x).toBeGreaterThan(textWidth('= 56', 40) + 30);
  });

  test('so do words after those', () => {
    const at = places(song(bar(metronome(80), title('Freely', 0.4), title('In two', 1.2))), width);
    expect(at('Freely').y).toBeCloseTo(at('80').y, 1);
    expect(at('In two').y).toBeCloseTo(at('80').y, 1);
    expect(at('In two').x - at('Freely').x).toBeGreaterThan(textWidth('Freely', 35, { bold: true }) + 11);
  });

  test('written at the same place they stand over it', () => {
    expectStack(baselines(song(bar(metronome(56), title('With feeling'))), width), ['feeling', '56']);
  });

  test('the name of a movement always does', () => {
    expectStack(baselines(song(bar(metronome(56), title('Movement III', 0.3), title('In two', 0.8))), width), ['Movement', 'In two']);
  });

  test.each(['a tempo', 'in time'])('"%s" is part of the mark, before or after it in the file', (back) => {
    for (const marks of [[metronome(52), words(back)], [words(back), metronome(52)]]) {
      const at = places(song(bar(...marks)), width);
      expect(at(back).y).toBeCloseTo(at('52').y, 1);
      expect(at(back).x).toBeGreaterThan(at('52').x);
    }
  });
});

test('a tempo word over a later note is not lifted by a wide stack before it', () => {
  const end = `${note('A4')}${note('A4')}${words('a tempo')}${note('A4')}${note('A4')}`;
  const y = baselines(song([`${words('with a very long and winding tone, always singing')}${words('without any vibrato at all from here to the end')}${end}`]), 375);
  expect(y('a tempo')).toBeCloseTo(baselines(song([end]), 375)('a tempo'), 1);
  expectStack(y, ['long', 'vibrato', 'a tempo']);
});

describe('the words of a heading beside their metronome mark', () => {
  const NOTES = ['C5', 'D5', 'E5', 'F5'].map((pitch) => ({ pitch, length: '1/4' }));
  const heading = (text) => ({ text: [{ text, bold: true }], directive: true, placement: 'above' });
  const mark = { tempo: { beat: '1/4', bpm: 60 } };
  const part = (...notes) => ({ timeSignature: [4, 4], voices: [{ id: 'a', clef: 'treble', notes }] });
  const end = ({ text, x }) => x + textWidth(text, 35, { bold: true });
  const [first, ...others] = NOTES;

  test.each([375, 700, 1400])('follow it closely, wherever in the bar the song has them, at %i px', (width) => {
    const at = places(part(mark, first, others[0], heading('Aggressively'), others[1], heading('with anxiety'), others[2], ...NOTES), width);
    expect(at('Aggressively').y).toBeCloseTo(at('60').y, 1);
    expect(at('anxiety').y).toBeCloseTo(at('60').y, 1);
    expect(at('Aggressively').x - at('60').x).toBeLessThan(180);
    expect(at('anxiety').x - at('Aggressively').x).toBeLessThan(230);
  });

  test('but not those of the next bar', () => {
    const short = NOTES.slice(0, 2);
    const at = places({ timeSignature: [2, 4], voices: [{ id: 'a', clef: 'treble', notes: [mark, ...short, heading('Aggressively'), ...short] }] }, 1400);
    expect(at('Aggressively').x - at('60').x).toBeGreaterThan(300);
  });

  test('but a change of tempo keeps its beat', () => {
    const music = part(mark, first, others[0], others[1], { ...heading('rit.'), text: [{ text: 'rit.' }] }, others[2]);
    const at = places(music, 1400);
    expect(at('rit.').x - at('60').x).toBeGreaterThan(300);
  });

  test('both move left where the line of music ends', () => {
    const music = part(...NOTES, ...NOTES, ...NOTES, mark, first, heading('Without hesitation'), ...others);
    const at = places(music, 500);
    expect(at('hesitation').y).toBeCloseTo(at('60').y, 1);
    expect(at('hesitation').x).toBeGreaterThan(at('60').x + 100);
    const { body, viewBox } = new ScoreRenderer({ lineBreaks: [0] }).setSong(music).layout(500);
    expect(body).toContain('hesitation');
    expect(end(at('hesitation'))).toBeLessThan(Number(viewBox.split(' ')[2]));
  });

  test.each([420, 500, 700])('also words over a later beat, which only the end of the line pushes into the mark, at %i px', (width) => {
    const music = part(...NOTES, ...NOTES, ...NOTES, mark, first, others[0], heading('With determination'), others[1], others[2]);
    const at = places(music, width);
    expect(at('determination').y).toBeCloseTo(at('60').y, 1);
    expect(at('determination').x).toBeGreaterThan(at('60').x + 100);
  });
});

describe('a metronome mark on the beat of a metric modulation', () => {
  const mark = { tempo: { beat: '1/4', bpm: 60 } };
  const modulation = { tempo: { beat: '1/4', equals: '1/2' } };
  const notes = ['A4', 'A4', 'A4', 'A4'].map((pitch) => ({ pitch, length: '1/4' }));

  test.each([[375, [modulation, mark]], [375, [mark, modulation]], [1000, [modulation, mark]], [1000, [mark, modulation]]])('stands behind it, 2.5 spaces apart, at %i px (%#)', (width, marks) => {
    const music = (list) => ({ timeSignature: [4, 4], voices: [{ id: 'a', clef: 'treble', notes: [...list, ...notes] }] });
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(music(marks), width);
    const other = [...div.querySelectorAll('.system-text')].find((el) => !el.textContent.includes('60')).getAttribute('transform').match(/-?[\d.]+/g).map(Number);
    const at = places(music(marks), width)('60');
    expect(at.y).toBeCloseTo(other[1], 1);
    // As far as a word of the tempo that the song has right after the modulation, and one space more.
    const word = places(music([modulation, { text: [{ text: 'in time' }], directive: true, placement: 'above' }]), width)('in time');
    expect(at.x - word.x).toBeCloseTo(20, 0);
  });
});

describe.each(WIDTHS)('the rows of texts, %i px wide', (width) => {
  const drawn = (music) => {
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(music, width);
    return (part) => {
      const el = [...div.querySelectorAll('.text, .system-text')].find((t) => t.textContent.includes(part));
      const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
      const frame = el.querySelector('rect');
      return { x, y, foot: frame && y + Number(frame.getAttribute('y')) + Number(frame.getAttribute('height')) };
    };
  };

  test('the box of a rehearsal letter stands 1.5 over the staff and 0.8 over a metronome mark', () => {
    const { foot } = drawn(song([four('A4'), letter('B') + four('C5')]))('B');
    expect(foot).toBeLessThanOrEqual(-30);
    expect(foot).toBeGreaterThan(-32);
    const at = drawn(song([letter('B') + metronome(60) + four('A4')]));
    expect(at('60').y - 1.3 * 40 - at('B').foot).toBeGreaterThanOrEqual(15.5);
  });

  test('a heading that ends beside the stem of the metronome mark comes as near as over words alone', () => {
    const mark = (words) => ({ tempo: { text: words, beat: '1/4', bpm: 152 } });
    const head = (text) => ({ text: [{ text, bold: true, size: 2 }], directive: true, placement: 'above' });
    const gap = (over, under) => {
      const at = drawn({ timeSignature: [4, 4], voices: [{ id: 'a', clef: 'treble', notes: [mark(under), head(over), { pitch: 'A4', length: '1/1' }] }] });
      return at('152').y - at(over).y;
    };
    expect(gap('Joyful', 'Allegro')).toBeLessThan(46);
    expect(gap('Joyfully and freely', 'Allegro')).toBeGreaterThan(60);
  });

  test('two texts of different rows that would run on into each other stand one over the other', () => {
    const at = drawn(song([title('In time') + note('A4') + words('slowly, key by key') + note('C6').repeat(3), four('C6')]));
    const [head, word] = [at('In time'), at('slowly')];
    const runsOn = word.x - head.x - textWidth('In time', 35, { bold: true }) < 12;
    expect(runsOn && Math.abs(word.y - head.y) < 25).toBe(false);
  });
});

describe('texts that would stand nearly level do so', () => {
  test('marks of the tempo in two bars that follow each other, up to 2 spaces', () => {
    const y = baselines(song([`${metronome(60)}${note('C6')}${note('C6')}${note('A4')}${note('A4')}`, `${note('A4')}${tempo('accel.')}${note('A4')}${note('A4')}${note('A4')}`]), 1400);
    expect(y('60')).toBeLessThan(-40);
    expect(y('accel.')).toBeCloseTo(y('60'), 1);
  });

  test('two texts of a bar below the staff', () => {
    const below = { place: 'below' };
    const y = baselines(song([`${words('one way', below)}${note('C4')}${note('C4')}${words('other way', below)}${note('D4')}${note('D4')}`]), 1400);
    expect(y('one')).toBeGreaterThan(100);
    expect(y('other')).toBeCloseTo(y('one'), 1);
  });
});
