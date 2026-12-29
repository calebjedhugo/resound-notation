/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box, textWidth } from '../metrics.js';

const WIDTHS = [320, 375, 1000];
const SP = 20;
const num = (el, a) => Number(el.getAttribute(a));

const note = (p, { stem = '', staff = 0, type = 'quarter', beam = '' } = {}) => `<note><pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch><duration>${type === 'eighth' ? 32 : 64}</duration><voice>1</voice><type>${type}</type>${stem && `<stem>${stem}</stem>`}${staff ? `<staff>${staff}</staff>` : ''}${beam && `<beam number="1">${beam}</beam>`}</note>`;
const direction = (inner, { place = 'above', at = 0, attrs = '', staff = 0 } = {}) => `<direction placement="${place}"${attrs}><direction-type>${inner}</direction-type>${at ? `<offset>${at * 64}</offset>` : ''}${staff ? `<staff>${staff}</staff>` : ''}</direction>`;
const words = (text, options) => direction(`<words font-style="italic">${text}</words>`, options);
const system = (text, options) => words(text, { ...options, attrs: ' system="only-top"' });
const dashes = (type, options) => direction(`<dashes type="${type}" number="1"/>`, options);
const bracket = (type, end, options) => direction(`<bracket type="${type}" number="1" line-end="${end}" line-type="solid"/>`, options);
const dyn = (name) => direction(`<dynamics><${name}/></dynamics>`, { place: 'below' });
const four = (p, options) => [p, p, p, p].map((q) => note(q, options)).join('');
const song = (bars, staves = 1) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>64</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>${staves > 1 ? '<staves>2</staves>' : ''}<clef number="1"><sign>G</sign><line>2</line></clef>${staves > 1 ? '<clef number="2"><sign>F</sign><line>4</line></clef>' : ''}</attributes>`}${b}</measure>`).join('')}</part></score-partwise>`).song;

const at = (el) => (el.getAttribute('transform').match(/-?[\d.]+/g) || []).map(Number);
/** Texts, rules, hooks and the ink they must clear, in the staff's coordinates, system by system. */
const draw = (music, width, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(music, width);
  return [...div.querySelectorAll('.system')].map((sys) => {
    const all = (q, root = sys) => [...root.querySelectorAll(q)];
    const staffOf = (el) => all('.staff').indexOf(el.closest('.staff'));
    const texts = all('.text, .system-text').map((el) => { const [x, y] = at(el); return { text: el.textContent, x, y, el, staff: staffOf(el) }; });
    const lines = all('.staff > line').map((el) => ({ x0: num(el, 'x1'), x1: num(el, 'x2'), y: num(el, 'y1'), z: num(el, 'y2'), dashed: el.hasAttribute('stroke-dasharray'), staff: staffOf(el) }));
    const heads = all('.note-head').map((el) => { const b = box(el.getAttribute('href').slice(4)); return { x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: num(el, 'y') + b.y0, y1: num(el, 'y') + b.y1 }; });
    const strokes = all('.voice line').map((el) => ({ x0: Math.min(num(el, 'x1'), num(el, 'x2')), x1: Math.max(num(el, 'x1'), num(el, 'x2')), y0: Math.min(num(el, 'y1'), num(el, 'y2')), y1: Math.max(num(el, 'y1'), num(el, 'y2')) }));
    return {
      texts, text: (t) => texts.find((q) => q.text.includes(t)), rules: lines.filter((l) => l.y === l.z), hooks: lines.filter((l) => l.y !== l.z), ink: [...heads, ...strokes], dynamics: all('.dynamic').map((el) => num(el.querySelector('use'), 'y')),
    };
  });
};
const RISE = 9; // a rule stands at the middle of the small letters

describe('a word and its dashes', () => {
  // Low notes under the word, high ones under the dashes, middle ones at the end.
  const uneven = song([
    `${words('rit.')}${note('A4')}${dashes('start', { at: 0.9 })}${note('A4')}${note('C6')}${note('E6')}`,
    `${note('C6')}${note('A4')}${note('A4')}${dashes('stop')}${words('a tempo', { at: 0.25 })}${note('A4')}`,
  ]);

  test.each(WIDTHS)('stand on one baseline, with the next word, at %i px', (width) => {
    const systems = draw(uneven, width, { lineBreaks: [0] });
    const [{ text, rules }] = systems;
    expect(rules).toHaveLength(1);
    expect(text('a tempo').y).toBeCloseTo(text('rit.').y, 1);
    expect(rules[0].y).toBeCloseTo(text('rit.').y - RISE, 1);
    expect(rules[0].x0 - text('rit.').x).toBeLessThan(4 * SP);
    expect(text('a tempo').x - rules[0].x1).toBeGreaterThanOrEqual(0.7 * SP);
  });

  test('belong together however late the dashes begin', () => {
    const [{ text, rules }] = draw(song([`${words('rit.')}${note('A4')}${note('E6')}${note('A4')}${dashes('start')}${note('A4')}`, `${four('A4')}${dashes('stop')}`]), 1000);
    expect(rules[0].y).toBeCloseTo(text('rit.').y - RISE, 1);
    expect(rules[0].x0 - text('rit.').x).toBeLessThan(4 * SP);
  });

  test.each(WIDTHS)('are led over a barline and a new time to a word on the beat where they stop, at %i px', (width) => {
    const meter = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    const [{ text, rules: [rule] }] = draw(song([`${words('rit.')}${dashes('start')}${four('A4')}${dashes('stop')}`, `${meter}${words('a tempo')}${note('A4')}${note('A4')}${note('A4')}`]), width, { lineBreaks: [0] });
    expect(text('a tempo').x - rule.x1).toBeCloseTo(0.8 * SP, 1);
  });

  test('but end where the file ends them if notes follow before that word', () => {
    const [{ text, rules: [rule] }] = draw(song([`${words('rit.')}${dashes('start')}${note('A4')}${note('A4')}${dashes('stop')}${note('A4')}${words('a tempo')}${note('A4')}`]), 1000);
    expect(text('a tempo').x - rule.x1).toBeGreaterThan(2 * SP);
  });

  test.each(WIDTHS)('go on from the start of a new line of music that begins between the word and them, at %i px', (width) => {
    const bars = (late) => song([`${note('A4')}${note('A4')}${note('A4')}${words('rit.')}${note('A4')}`, `${late ? '' : dashes('start')}${note('A4')}${late ? dashes('start') : ''}${note('A4')}${note('A4')}${note('A4')}`, `${four('A4')}${dashes('stop')}`]);
    const starts = [true, false].map((late) => draw(bars(late), width, { lineBreaks: [0, 1] })[1].rules[0].x0);
    expect(starts[0]).toBeCloseTo(starts[1], 1);
  });

  test('a word for a change of tempo comes before other texts on the beat', () => {
    const [{ text, rules }] = draw(song([`${words('accel.')}${words('arco')}${note('A4')}${dashes('start')}${four('A4').slice(0, note('A4').length * 3)}`, `${four('A4')}${dashes('stop')}`]), 1000);
    expect(rules[0].y).toBeCloseTo(text('accel.').y - RISE, 1);
    expect(text('arco').y).not.toBeCloseTo(text('accel.').y, 0);
  });

  test('dashes written before their word start after it', () => {
    const [{ text, rules }] = draw(song([`${dashes('start')}${note('A4')}${words('accel.')}${note('A4')}${note('A4')}${note('A4')}${dashes('stop')}`]), 1000);
    expect(rules).toHaveLength(1);
    expect(rules[0].x0).toBeGreaterThan(text('accel.').x + 40);
    expect(rules[0].y).toBeCloseTo(text('accel.').y - RISE, 1);
  });

  test('a text under the dashes stands between them and the staff', () => {
    const [{ text, rules }] = draw(song([`${words('rit.')}${dashes('start', { at: 0.5 })}${note('A4')}${note('A4')}`.concat(words('ossia'), note('A4'), note('A4')), `${four('A4')}${dashes('stop')}`]), 1000);
    expect(text('ossia').y).toBeGreaterThan(rules[0].y + 0.5 * SP);
    expect(rules[0].y).toBeCloseTo(text('rit.').y - RISE, 1);
  });

  test('no dashes where the next word follows at once', () => {
    const [{ text, rules }] = draw(song([`${words('molto rit.')}${dashes('start', { at: 0.3 })}${note('A4')}${dashes('stop')}${words('a tempo')}${note('A4')}${note('A4')}${note('A4')}`]), 320);
    expect(rules).toHaveLength(0);
    expect(text('a tempo').y).toBeDefined();
  });

  test('a mark for the whole system keeps its dashes level too', () => {
    const [{ text, rules }] = draw(song([`${system('accel.')}${dashes('start', { at: 1 })}${note('A4')}${note('E6')}${note('A4')}${note('A4')}`, `${four('A4')}${dashes('stop')}`, `${words('a tempo')}${four('A4')}`]), 1000);
    expect(rules).toHaveLength(1);
    expect(rules[0].y).toBeCloseTo(text('accel.').y - RISE, 1);
    expect(text('a tempo').y).toBeCloseTo(text('accel.').y, 1);
  });
});

describe('rules keep clear', () => {
  const clear = ({ rules, ink }) => {
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) for (const i of ink) if (i.x1 > r.x0 && i.x0 < r.x1) expect(Math.max(i.y0 - r.y, r.y - i.y1)).toBeGreaterThanOrEqual(SP / 2);
  };
  test.each(['above', 'below'])('half a space from notes, stems and ledger lines %s the staff', (place) => {
    const [p, stem] = place === 'above' ? ['C6', 'down'] : ['A3', 'up'];
    const music = song([`${dashes('start', { place })}${four(p, { stem })}`, `${four(place === 'above' ? 'A4' : 'C4', { stem: place === 'above' ? 'up' : 'down' })}${dashes('stop', { place })}`]);
    WIDTHS.forEach((width) => draw(music, width).forEach(clear));
  });

  test('from the staff itself, below it', () => {
    const [{ rules }] = draw(song([`${dashes('start', { place: 'below' })}${four('A4')}${dashes('stop', { place: 'below' })}`]), 1000);
    expect(rules[0].y).toBeGreaterThanOrEqual(80 + SP / 2);
  });

  test.each(WIDTHS)('a whole space from the words that they pass over, at %i px', (width) => {
    const [{ text, rules }] = draw(song([`${words('rit.')}${dashes('start', { at: 0.5 })}${note('A4')}${note('A4')}${words('ossia')}${note('A4')}${note('A4')}`, `${four('A4')}${dashes('stop')}`]), width, { lineBreaks: [0] });
    expect(text('ossia').y - 0.72 * 1.75 * SP - rules[0].y).toBeGreaterThanOrEqual(SP - 0.1);
  });

  test.each(WIDTHS)('two spaces from the line of an octave sign, at %i px', (width) => {
    const music = song([`${words('rit.')}${dashes('start', { at: 0.5 })}${note('A4')}${note('A4')}${direction('<octave-shift type="down" size="8"/>')}${note('A5')}${note('A5')}`, `${four('A5')}${direction('<octave-shift type="stop" size="8"/>')}${dashes('stop')}`]);
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(music, width);
    const octave = Number(div.querySelector('.ottava path').getAttribute('d').match(/^M\S+ (\S+)H/)[1]);
    const [{ rules }] = draw(music, width, { lineBreaks: [0] });
    expect(octave - rules[0].y).toBeGreaterThanOrEqual(2 * SP - 0.1);
  });

  test('from a rehearsal box', () => {
    const [{ rules, texts }] = draw(song([`${words('rit.')}${dashes('start', { at: 0.5 })}${four('A4')}`, `${direction('<rehearsal>B</rehearsal>')}${four('A4')}${dashes('stop')}`]), 1000);
    const [frame] = texts.map((t) => ({ y: t.y, r: t.el.querySelector('rect') })).filter((t) => t.r);
    expect(rules[0].y - (frame.y + num(frame.r, 'y') + num(frame.r, 'height'))).toBeGreaterThanOrEqual(SP / 2);
  });
});

describe('brackets', () => {
  const music = song([`${bracket('start', 'up', { place: 'below' })}${four('A4')}`, `${four('A4')}${bracket('stop', 'up', { place: 'below' })}`]);

  test('have a hook at both ends', () => {
    const [{ rules, hooks }] = draw(music, 1000);
    expect(hooks.map((h) => h.x0)).toEqual([rules[0].x0, rules[0].x1]);
    hooks.forEach((h) => expect(h.z).toBeLessThan(h.y));
    hooks.forEach((h) => expect(h.z).toBeGreaterThanOrEqual(80 + SP / 2));
  });

  test('broken over two lines, a hook only at the true ends', () => {
    const [a, b] = draw(music, 1000, { lineBreaks: [0, 1] });
    expect(a.hooks.map((h) => h.x0)).toEqual([a.rules[0].x0]);
    expect(b.hooks.map((h) => h.x0)).toEqual([b.rules[0].x1]);
  });
});

describe('texts of several lines', () => {
  test('keep the breaks of the file', () => {
    const [{ texts }] = draw(song([`${words('stop here\nadd vib.')}${four('A4')}`]), 1000);
    const lines = [...texts[0].el.querySelectorAll('text')];
    expect(lines.map((l) => l.textContent)).toEqual(['stop here', 'add vib.']);
    const up = at(lines[0].parentNode)[1];
    expect(up).toBeLessThan(-1.5 * SP);
    expect(up).toBeGreaterThan(-2.5 * SP);
    expect(lines[1].parentNode).toBe(texts[0].el); // the last line stands on the baseline
  });

  test.each([[8.75, 2], [12, 2.74], [15, 3.43]])('at %d points stand %d spaces apart', (points, apart) => {
    const [{ texts }] = draw(song([`${direction(`<words font-size="${points}">Play these notes\nrapidly and quietly</words>`)}${four('A4')}`]), 1000);
    expect(at(texts[0].el.querySelector('text').parentNode)[1] / -SP).toBeCloseTo(apart, 1);
  });
});

describe('"cresc." on the line of the dynamics', () => {
  const below = { place: 'below' };
  const music = song([
    `${dyn('mp')}${words('cresc.', { ...below, at: 0.25 })}${dashes('start', { ...below, at: 1 })}${note('A4')}${note('A4')}${note('C4', { stem: 'down' })}${note('A4')}`,
    `${four('A4')}${dashes('stop', below)}`,
    `${dyn('f')}${four('A4')}`,
  ]);

  test.each(WIDTHS)('beside the dynamic, with its dashes, at %i px', (width) => {
    const systems = draw(music, width);
    const [{ text, dynamics, rules }] = systems;
    expect(text('cresc.').y).toBeCloseTo(dynamics[0], 1);
    expect(rules[0].y).toBeCloseTo(dynamics[0] - RISE, 1);
    systems.forEach((s) => expect(new Set([...s.dynamics.map(Math.round), ...s.rules.map((r) => Math.round(r.y + RISE))]).size).toBeLessThanOrEqual(1));
  });

  test('the dashes stop for a dynamic on their way', () => {
    const [{ rules }] = draw(song([`${words('cresc.', below)}${dashes('start', { ...below, at: 1 })}${four('A4')}`, `${dyn('mf')}${four('A4')}`, `${four('A4')}${dashes('stop', below)}`]), 1000);
    expect(rules).toHaveLength(2);
    expect(rules[1].x0 - rules[0].x1).toBeGreaterThan(2 * SP);
    expect(rules[1].y).toBeCloseTo(rules[0].y, 1);
  });
});

describe('beams between two staves', () => {
  test('dashes below go under the lower staff, with their word', () => {
    const on = (p, staff, beam) => note(p, { staff, beam, type: 'eighth', stem: staff === 1 ? 'down' : 'up' });
    const beams = `${on('A4', 1, 'begin')}${on('C3', 2, 'continue')}${on('A4', 1, 'continue')}${on('C3', 2, 'end')}`;
    const place = { place: 'below', staff: 1 };
    const [{ text, rules }] = draw(song([`${words('do not lift pedal', place)}${dashes('start', { ...place, at: 1 })}${beams}${beams}`, `${beams}${beams}${dashes('stop', place)}`], 2), 1000);
    expect(text('do not').staff).toBe(1);
    expect(rules).toHaveLength(1);
    expect(rules[0].staff).toBe(1);
    expect(rules[0].y).toBeCloseTo(text('do not').y - RISE, 1);
    expect(rules[0].y).toBeGreaterThan(80);
  });
});

describe('words beside the next note', () => {
  const tenuto = '<notations><articulations><tenuto/></articulations></notations></note>';
  const music = song([`${direction('<words>bend it</words>')}${note('B4')}${note('B5', { stem: 'down' }).replace('</note>', tenuto)}${note('B4')}${note('B4')}`, four('B4')]);

  test('keep clear of it, or stand over it and its mark', () => {
    const over = new Set();
    for (let width = 300; width <= 420; width += 3) {
      const [{ text, ink }] = draw(music, width, { lineBreaks: [0] });
      const words = text('bend');
      const end = words.x + textWidth('bend it', num(words.el.querySelector('text') || words.el, 'font-size') || 0);
      const next = Math.min(...ink.filter((b) => b.y0 < -25).map((b) => b.x0));
      over.add(words.y < -50);
      if (words.y >= -50) expect(next - end).toBeGreaterThanOrEqual(0.4 * SP);
    }
    expect(over).toEqual(new Set([true, false]));
  });
});

describe('a plain solid line', () => {
  const plain = (type, options) => bracket(type, 'none', options);

  test.each(WIDTHS)('that begins at a later note than the text is no part of it, nor of the next text, at %i px', (width) => {
    const [{ text, rules }] = draw(song([`${words('move the keys')}${note('C5')}${note('C5')}${plain('start', { at: 0.1 })}${note('C5')}${note('C5')}${plain('stop')}${words('Pensive')}`, four('C5')]), width, { lineBreaks: [0] });
    const [line] = rules.filter((r) => !r.dashed);
    expect(line.x0).toBeGreaterThan(text('move').x + 4 * SP);
    expect(line.y).not.toBeCloseTo(text('move').y - RISE, 1);
    expect(line.y).not.toBeCloseTo(text('Pensive').y - RISE, 1);
  });

  test('that begins while the note of the text lasts goes on with it', () => {
    const [{ text, rules }] = draw(song([`${words('flutter')}${plain('start', { at: 0.6 })}${four('C5')}`, `${four('C5')}${plain('stop')}`]), 1000, { lineBreaks: [0] });
    expect(rules[0].y).toBeCloseTo(text('flutter').y - RISE, 1);
  });

  test.each(WIDTHS)('begins behind a text that reaches over its start, and ends before one over its end, at %i px', (width) => {
    const late = song([`${words('randomly move the right hand keys')}${note('C5')}${plain('start', { at: 0.1 })}${note('C5')}${note('C5')}${note('C5')}`, `${four('C5')}${plain('stop')}`]);
    const early = song([`${note('C5')}${plain('start', { at: 0.1 })}${note('C5')}${note('C5')}${note('C5')}`, `${words('Pensive and slow')}${note('C5')}${plain('stop')}${note('C5')}${note('C5')}${note('C5')}`]);
    const end = ({ x, el }, of) => x + textWidth(of, num(el.querySelector('text'), 'font-size'), { italic: true });
    const [first] = draw(late, width, { lineBreaks: [0] });
    const over = first.rules[0].x0 - end(first.text('randomly'), 'randomly move the right hand keys');
    expect(over).toBeGreaterThan(0.7 * SP);
    expect(over).toBeLessThan(SP);
    const [second] = draw(early, width, { lineBreaks: [0] });
    expect(second.text('Pensive').x - second.rules[0].x1).toBeCloseTo(0.8 * SP, 0);
  });

  test('keeps its place under a text that would leave only a crumb of it', () => {
    const long = 'randomly move the right hand keys while the left hand holds the note';
    const [{ text, rules }] = draw(song([`${words(long)}${note('C5')}${plain('start', { at: 0.1 })}${note('C5')}${note('C5')}${plain('stop')}${note('C5')}`]), 320, { lineBreaks: [0] });
    const { x, el } = text('randomly');
    expect(rules).toHaveLength(1);
    expect(rules[0].x0).toBeLessThan(x + textWidth(long, num(el.querySelector('text'), 'font-size'), { italic: true }));
  });

  test('keeps clear of the dots of its notes, too', () => {
    const line = (type) => ({ line: type, id: 'b', dash: 'solid', placement: 'above' });
    const [{ rules }] = draw({ timeSignature: [3, 4], voices: [{ id: 'a', clef: 'treble', notes: [{ ...line('start'), offset: 0.2 }, { pitch: 'A5', length: '1/2', dotted: true }, { pitch: 'A5', length: '1/2', dotted: true }, line('stop')] }] }, 1000);
    // A dot stands in the space over the ledger line of its note and reaches a little higher than its head, 1.5 spaces over the staff.
    expect(rules[0].y).toBeLessThan(-1.5 * SP - 0.7 * SP);
  });
});

describe('a rule that goes on in the next line of music', () => {
  test.each([['above', (y) => -y], ['below', (y) => y - 80]])('stands as far %s the staff as with its word, if it is dashed', (placement, distance) => {
    const line = (type) => ({ line: type, id: 'd', dash: 'dashed', placement });
    const bar = { pitch: 'D3', length: '1/1' };
    const music = { timeSignature: [4, 4], voices: [{ id: 'a', clef: 'bass', notes: [{ text: 'growl', placement }, line('start'), bar, bar, bar, line('stop')] }] };
    WIDTHS.forEach((width) => {
      const [, { rules }] = draw(music, width, { lineBreaks: [0, 1] });
      expect(rules).toHaveLength(1);
      expect(distance(rules[0].y)).toBeGreaterThan(1.7 * SP);
    });
  });

  test.each([['dashes', `${words('rit.')}${dashes('start')}`, 0], ['dashes', `${words('rit.')}${dashes('start')}`, 0.2], ['bracket', bracket('start', 'none'), 0.1]])('leaves no crumb there (%s, %#)', (kind, start, late) => {
    const stop = kind === 'dashes' ? dashes('stop', { at: late }) : bracket('stop', 'none', { at: late });
    WIDTHS.forEach((width) => {
      const [first, second] = draw(song([`${start}${four('C5')}`, `${stop}${four('C5')}`]), width, { lineBreaks: [0, 1] });
      expect(first.rules).toHaveLength(1);
      expect(second.rules).toHaveLength(0);
    });
  });
});
