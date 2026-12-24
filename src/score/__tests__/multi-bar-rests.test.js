/** Bars of rest that the file gathers (`<multiple-rest>`) print as one bar with their number. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const REST = '<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>';
const NOTES = '<note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>'.repeat(4);
const say = (type, offset = 0) => `<direction placement="above"><direction-type>${type}</direction-type><offset>${offset}</offset></direction>`;
const words = (text, offset) => say(`<words>${text}</words>`, offset);
const attributes = (inner) => `<attributes>${inner}</attributes>`;
const gather = (n) => attributes(`<measure-style><multiple-rest>${n}</multiple-rest></measure-style>`);
const START = attributes('<divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef>');

const song = (...parts) => importMusicXml(`<score-partwise><part-list>${parts.map((_, i) => `<score-part id="P${i}"><part-name/></score-part>`).join('')}</part-list>${parts.map((bars, i) => `<part id="P${i}">${bars.map((b, k) => `<measure number="${k + 1}">${k ? '' : START}${b}</measure>`).join('')}</part>`).join('')}</score-partwise>`).song;

const draw = (music, width = 900, options = {}) => {
  const box = document.createElement('div');
  const renderer = new ScoreRenderer(options);
  box.innerHTML = renderer.toSvg(music, width);
  return { box, layout: renderer.layout(width), all: (q) => [...box.querySelectorAll(q)] };
};
const digits = (g) => [...g.querySelectorAll('use')].map((u) => u.getAttribute('href').slice(-1)).join('');
const numbers = ({ all }) => all('.multi-rest').map(digits);
const at = (el, name) => Number(el.getAttribute(name));
const xs = (el) => [at(el, 'x'), at(el, 'x') + at(el, 'width')];
const barlinesOf = ({ all }) => all('.barlines *').map((l) => at(l, 'x1') || at(l, 'x')).sort((a, b) => a - b);

describe('rests over several bars', () => {
  test('print as one bar with their number, without any option', () => {
    const page = draw(song([NOTES, gather(12) + REST, ...Array(11).fill(REST), NOTES]));
    expect(numbers(page)).toEqual(['12']);
    expect(page.all('.rest')).toHaveLength(0);
  });

  test('no other empty bars are gathered', () => {
    const page = draw(song([NOTES, REST, REST, gather(2) + REST, REST, REST, NOTES]));
    expect(numbers(page)).toEqual(['2']);
    expect(page.all('.rest')).toHaveLength(3);
  });

  test('a score gathers them only where every part does', () => {
    const resting = [gather(3) + REST, REST, REST, NOTES];
    expect(numbers(draw(song(resting, resting)))).toEqual(['3', '3']);
    expect(numbers(draw(song(resting, [NOTES, NOTES, NOTES, NOTES])))).toEqual([]);
  });

  test('a bar with notes or a new meter is never swallowed', () => {
    expect(numbers(draw(song([gather(4) + REST, REST, NOTES, REST])))).toEqual(['2']);
    const meter = attributes('<time><beats>2</beats><beat-type>2</beat-type></time>');
    expect(numbers(draw(song([gather(4) + REST, REST, meter + REST, REST])))).toEqual(['2']);
  });

  test('marks print from the first bar only', () => {
    const tempo = say('<metronome><beat-unit>quarter</beat-unit><per-minute>60</per-minute></metronome>');
    const { box, all } = draw(song([NOTES, gather(4) + words('a tempo') + REST, tempo + REST, say('<rehearsal>Q</rehearsal>') + REST, words('slight rit.', 2) + REST, NOTES]));
    expect(box.textContent).toContain('a tempo');
    expect(box.textContent).not.toMatch(/slight rit|60|Q/);
    expect(all('.multi-rest')).toHaveLength(1);
  });

  test('a line from before may end inside; one that begins inside is not printed', () => {
    const wedge = (type, offset) => say(`<wedge type="${type}" number="1"/>`, offset);
    const pieces = (...bars) => draw(song(bars)).all('.hairpin').length;
    expect(pieces(wedge('diminuendo', 2) + NOTES, gather(2) + REST, wedge('stop', 1) + REST, NOTES)).toBe(1);
    expect(pieces(NOTES, gather(2) + REST, wedge('crescendo', 1) + wedge('stop', 3) + REST, NOTES)).toBe(0);
  });

  test.each([375, 1000])('the thick bar stands clear of meter and barlines at %i px', (width) => {
    const meter = attributes('<time><beats>7</beats><beat-type>16</beat-type></time>');
    const short = REST.replace('>4<', '>1.75<');
    const page = draw(song([NOTES, gather(2) + meter + short, short, meter.replace('7', '5').replace('16', '4') + NOTES]), width, { lineBreaks: [0] });
    const [rest] = page.all('.multi-rest');
    const [from, to] = xs(rest.querySelector('rect'));
    const time = page.all('.time-digit').map((d) => at(d, 'x'));
    const before = Math.max(...time.filter((x) => x < from));
    const after = Math.min(...barlinesOf(page).filter((x) => x > from));
    expect(from - before).toBeGreaterThan(20 + 40); // the width of a digit, then at least 2 spaces
    expect(after - to).toBeGreaterThan(40);
    expect(after - to).toBeLessThan(70);
    expect(to - from).toBeGreaterThan(100);
  });

  test('is one bar for line breaks, and lines keep counting the song\'s bars', () => {
    const bars = [NOTES, NOTES, gather(5) + REST, REST, REST, REST, REST, NOTES, NOTES];
    const music = song(bars);
    const fixed = draw(music, 900, { lineBreaks: [7] }).layout.systems;
    expect(fixed.map((s) => [s.firstBar, s.lastBar])).toEqual([[0, 6], [7, 8]]);
    // A break inside the rest falls before it.
    expect(draw(music, 900, { lineBreaks: [4] }).layout.systems.map((s) => s.firstBar)).toEqual([0, 2]);
    for (const width of [300, 375, 600]) {
      const { systems } = draw(music, width).layout;
      let next = 0;
      for (const s of systems) { expect(s.firstBar).toBe(next); next = s.lastBar + 1; }
      expect(next).toBe(bars.length);
      expect(systems.every((s) => s.firstBar <= 2 || s.firstBar >= 7)).toBe(true);
    }
  });

  test('the number after the rest is that of its own bar, and the last barline of the rest prints', () => {
    const music = song([NOTES, gather(4) + REST, REST, REST, `${REST}<barline location="right"><bar-style>light-light</bar-style></barline>`, NOTES]);
    const page = draw(music, 900, { lineBreaks: [5] });
    expect(page.all('.measure-number').map((n) => n.textContent)).toEqual(['6']);
    const [a, b] = barlinesOf({ all: (q) => [...page.all('.system')[0].querySelectorAll(q)] }).slice(-2);
    expect(b - a).toBeLessThan(20); // a double barline
  });
});
