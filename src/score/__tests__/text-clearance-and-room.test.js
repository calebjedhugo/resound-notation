/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { textWidth } from '../metrics.js';

const SP = 20;
const TYPE = 1.75 * SP;
const WIDTHS = [375, 1000];
const DESCENT = 7;
const HALF_HEAD = 10;

const note = (p, { extra = '', type = 'quarter' } = {}) => `<note><pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch><duration>${{ quarter: 64, whole: 256 }[type]}</duration><voice>1</voice><type>${type}</type>${extra}</note>`;
const four = (p) => note(p).repeat(4);
const rest = '<note><rest measure="yes"/><duration>256</duration><voice>1</voice></note>';
const words = (text, place = 'above') => `<direction placement="${place}"><direction-type><words>${text}</words></direction-type></direction>`;
const attributes = '<attributes><divisions>64</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
const part = (bars, id) => `<part id="P${id}">${bars.map((bar, i) => `<measure number="${i + 1}">${i ? '' : attributes}${bar}</measure>`).join('')}</part>`;
/** One staff for every list of bars, all in one bracket whose barlines run through. */
const song = (...staves) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><part-group number="1" type="start"><group-symbol>bracket</group-symbol><group-barline>yes</group-barline></part-group>${staves.map((_, i) => `<score-part id="P${i}"><part-name></part-name></score-part>`).join('')}<part-group number="1" type="stop"/></part-list>${staves.map(part).join('')}</score-partwise>`).song;

const numbers = (el, name) => el.getAttribute(name).match(/-?[\d.]+/g).map(Number);
const draw = (music, width) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(music, width);
  const texts = [...div.querySelectorAll('.text, .system-text')].map((el) => {
    const [x, y] = numbers(el, 'transform');
    return { text: el.textContent, x, y, x1: x + textWidth(el.textContent, TYPE) };
  });
  const barlines = [...new Set([...div.querySelectorAll('.barlines line:not(.system-barline)')].map((l) => Number(l.getAttribute('x1'))))].sort((a, b) => a - b);
  const heads = [...div.querySelectorAll('.staff')].map((s) => [...s.querySelectorAll('.note-head')].map((h) => ({ x: Number(h.getAttribute('x')), y: Number(h.getAttribute('y')) })));
  return { text: (part) => texts.find((t) => t.text.includes(part)), texts, barlines, heads };
};

describe.each(WIDTHS)('from words to the staff and the notes, %i px wide', (width) => {
  test('the baseline is 1.5 over the staff', () => {
    const { text } = draw(song([words('dolce') + four('C5'), four('C5')]), width);
    expect(text('dolce').y).toBeCloseTo(-1.5 * SP, 1);
  });

  test('letters below it are 1.0 from the staff', () => {
    const { text } = draw(song([words('dolce', 'below') + four('C5'), four('C5')]), width);
    expect(text('dolce').y - 0.72 * TYPE).toBeGreaterThanOrEqual(80 + SP - 0.1);
  });

  test('high notes are 0.8 from the descenders', () => {
    const { text, heads } = draw(song([words('dolce') + four('D6'), four('A4')]), width);
    const top = heads[0][0].y - HALF_HEAD;
    expect(top - (text('dolce').y + DESCENT)).toBeGreaterThanOrEqual(0.8 * SP - 0.1);
    expect(top - (text('dolce').y + DESCENT)).toBeLessThan(1.5 * SP);
  });

  test('so are low notes from letters below', () => {
    const { text, heads } = draw(song([words('dolce', 'below') + four('A3'), four('A4')]), width);
    expect(text('dolce').y - 0.72 * TYPE - (heads[0][0].y + HALF_HEAD)).toBeGreaterThanOrEqual(0.8 * SP - 0.1);
  });

  test('a mark on the note is as far from them as the note', () => {
    const mark = { extra: '<notations><articulations><tenuto placement="above"/></articulations></notations>' };
    const [plain, marked] = [{}, mark].map((o) => draw(song([words('dolce') + note('G5', o) + four('A4').slice(0, note('A4').length * 3), four('A4')]), width).text('dolce').y);
    expect(marked).toBeLessThan(plain - 4);
  });

  test('a note of the next bar under a long text counts', () => {
    const long = 'ad lib. with as much noise as you like, and slower than before';
    const { text, heads, barlines } = draw(song([words(long) + note('A4', { type: 'whole' }), four('F6'), four('A4')]), width);
    expect(text('ad lib.').x1).toBeGreaterThan(barlines[0] + SP);
    expect(heads[0][1].y - HALF_HEAD - (text('ad lib.').y + DESCENT)).toBeGreaterThanOrEqual(0.8 * SP - 0.1);
  });

  test('two rows of text stand as near each other as before', () => {
    const { text } = draw(song([words('soft mallets') + words('(muffled)') + four('A4'), four('A4')]), width);
    expect(Math.abs(text('soft').y - text('muffled').y)).toBeLessThan(2.2 * SP);
  });
});

describe.each(WIDTHS)('room for words, %i px wide', (width) => {
  test('they end 0.5 before the last barline', () => {
    const { text, barlines } = draw(song([four('A4'), four('A4').slice(0, note('A4').length * 3) + words('molto legato') + note('A4')]), width);
    expect(text('molto').x1).toBeLessThanOrEqual(barlines[barlines.length - 1] - 0.5 * SP);
  });

  test('a bar of rest is wide enough for its text between two staves', () => {
    const { text, barlines } = draw(song([four('A4'), rest, four('A4'), four('A4')], [four('A4'), words('hard mallets') + rest, four('A4'), four('A4')]), width);
    const t = text('hard mallets');
    expect(t.x).toBeGreaterThan(barlines[0]);
    expect(t.x1).toBeLessThan(barlines[1]);
  });

  test('a bar of notes opens evenly for it', () => {
    const { text, barlines, heads } = draw(song([four('A4'), four('A4'), four('A4')], [four('A4'), note('A4') + words('ricochet, very light') + four('A4').slice(note('A4').length), four('A4')]), width);
    expect(text('ricochet').x1).toBeLessThan(barlines[1]);
    const xs = heads[0].slice(4, 8).map((h) => h.x);
    expect(xs[1] - xs[0]).toBeCloseTo(xs[3] - xs[2], 0);
  });

  test('but no bar gets more than half as wide again', () => {
    const bars = (text) => [four('A4'), text + four('A4'), four('A4'), four('A4')];
    const long = 'as fast as possible, not together, until the conductor gives a sign';
    const [plain, wide] = ['', words(long)].map((text) => {
      const { barlines } = draw(song([four('A4'), four('A4'), four('A4'), four('A4')], bars(text)), width);
      return (barlines[1] - barlines[0]) / (barlines[2] - barlines[1]);
    });
    expect(wide).toBeGreaterThan(plain * 1.2);
    expect(wide).toBeLessThanOrEqual(plain * 1.51);
  });

  test('nor any wider where no barline is in the way', () => {
    const xs = (text) => draw(song([four('A4'), four('A4').slice(0, note('A4').length * 3) + text + note('A4'), four('A4')]), width).heads[0].map((h) => h.x);
    expect(xs(words('sul ponticello'))).toEqual(xs(''));
  });
});

describe.each(WIDTHS)('the last bar of a line, %i px wide', (width) => {
  const heading = (text) => words(text).replace('<direction ', '<direction directive="yes" ');
  const bars = (n, at, text) => Array.from({ length: n }, (_, i) => (i === at ? heading(text) : '') + four('A4'));

  test('is wide enough for a mark of the tempo', () => {
    const last = width === 375 ? 3 : 9;
    const { text, barlines } = draw(song(bars(last + 1, last, 'With growing unrest')), width);
    expect(text('With').x).toBeGreaterThan(barlines[last - 1]);
  });

  const full = width === 375 ? 2 : 8;
  /** Words over a note of the bar after `full` others: how far right of its first note they begin. */
  const past = (at, place) => {
    const music = [...Array(full).fill(four('A4')), note('A4').repeat(at) + words('let all of it ring on and on', place) + note('A4').repeat(4 - at)];
    const { text, heads: [xs] } = draw(song(music), width);
    return text('let').x - xs[4 * full].x;
  };

  test.each(['above', 'below'])('and for words on how to play, %s the staff', (place) => {
    expect(past(0, place)).toBeGreaterThanOrEqual(-HALF_HEAD - 1);
  });

  test('words over a later note without the room to begin there begin in their bar', () => {
    expect(past(2, 'above')).toBeGreaterThanOrEqual(-HALF_HEAD - 1);
  });

  test('on a loose line words over a later note have what the line gives too', () => {
    const late = width === 375 ? 'a tempo' : 'without vib.';
    const music = [...Array(full / 2).fill(four('A4')), note('A4').repeat(3) + words(late) + note('A4')];
    const { text, heads: [xs] } = draw(song(music), width);
    expect(text(late).x).toBeCloseTo(xs[xs.length - 1].x, 0);
  });

  test('where the lines break freely, none ends so soon after words that they begin at the note before', () => {
    const music = (at) => song(Array.from({ length: 24 }, (_, i) => note('A4').repeat(3) + (i === at ? words('Majestically') : '') + note('A4')));
    const renderer = new ScoreRenderer();
    const last = renderer.setSong(music()).layout(width).systems[0].lastBar;
    const div = document.createElement('div');
    div.innerHTML = renderer.setSong(music(last)).toSvg(null, width);
    const { systems: [{ firstBar, lastBar }] } = renderer.layout(width);
    expect([firstBar, lastBar]).not.toEqual([0, last]);
    const line = [...div.querySelectorAll('.system')].find((q) => q.textContent.includes('Majestically'));
    const from = lastBar < last ? lastBar + 1 : 0;
    const own = line.querySelectorAll('.note-head')[4 * (last - from) + 3];
    expect(numbers([...line.querySelectorAll('.text, .system-text')].find((q) => q.textContent === 'Majestically'), 'transform')[0]).toBeCloseTo(Number(own.getAttribute('x')), 0);
  });

  test('but gets no more than half as much again', () => {
    const last = width === 375 ? 3 : 9;
    const [plain, wide] = ['Slow', 'With growing unrest, but never faster than before'].map((text) => {
      const { heads: [xs] } = draw(song(bars(last + 1, last, text)), width);
      return (xs[4 * last + 1].x - xs[4 * last].x) / (xs[1].x - xs[0].x);
    });
    expect(wide).toBeGreaterThan(plain * 1.2);
    expect(wide).toBeLessThanOrEqual(plain * 1.51);
  });

  test.each([5, 6, 7, 8, 9, 10, 11, 12])('is not the one before a long mark has room: a mark over bar %i begins in its bar', (at) => {
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer({}).toSvg(song(bars(24, at, 'With growing unrest, but never faster than before')), width);
    const system = div.querySelector('.system-text').closest('.system');
    const before = [...div.querySelectorAll('.system')].filter((s) => s.compareDocumentPosition(system) & Node.DOCUMENT_POSITION_FOLLOWING);
    const own = 4 * at - before.reduce((n, s) => n + s.querySelectorAll('.note-head').length, 0);
    const heads = [...system.querySelectorAll('.note-head')].map((h) => Number(h.getAttribute('x')));
    const [x] = numbers(system.querySelector('.system-text'), 'transform');
    if (own) expect(x).toBeGreaterThan((heads[own - 1] + heads[own]) / 2);
  });
});

test('words below keep off the dot of a low note', () => {
  const dotted = '<note><pitch><step>G</step><octave>3</octave></pitch><duration>192</duration><voice>1</voice><type>half</type><dot/></note>';
  const late = '<direction placement="below"><direction-type><words>sempre</words></direction-type><offset sound="yes">26</offset></direction>';
  const music = song([late + dotted + note('C5'), four('C5')]);
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(music, 375);
  const [dot] = [...div.querySelectorAll('.augmentation-dot')].map((el) => ({ x: Number(el.getAttribute('x')), y: Number(el.getAttribute('y')) }));
  const [x, y] = numbers(div.querySelector('.text'), 'transform');
  expect(dot.y).toBeGreaterThan(80);
  expect(x).toBeLessThan(dot.x + 8);
  expect(y - 0.72 * TYPE - (dot.y + 4)).toBeGreaterThanOrEqual(0.8 * SP - 0.1);
});

test('words that begin right behind the dot of a low note stand under it', () => {
  const dotted = '<note><pitch><step>G</step><octave>3</octave></pitch><duration>192</duration><voice>1</voice><type>half</type><dot/></note>';
  const music = song([words('sempre', 'below').replace('</direction>', '<offset>23</offset></direction>') + dotted + note('C5'), four('C5')]);
  const places = Array.from({ length: 60 }, (_, i) => {
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(music, 340 + 4 * i);
    const [x, y] = numbers(div.querySelector('.text'), 'transform');
    const [dotX, dotY] = ['x', 'y'].map((name) => Number(div.querySelector('.augmentation-dot').getAttribute(name)));
    return { past: x - dotX, under: y - 0.72 * TYPE - dotY };
  });
  const beside = places.filter(({ past }) => past > 9 && past < 14);
  expect(beside.length).toBeGreaterThan(0);
  for (const { under } of beside) expect(under).toBeGreaterThanOrEqual(0.8 * SP);
});
