/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box } from '../metrics.js';

const WIDTHS = [375, 1000];
const SP = 20;
const STROKE = 7;
const num = (el, a) => Number(el.getAttribute(a));

const TYPES = { 1: 'quarter', 2: 'half', 4: 'whole' };
const staffTag = (staff) => `<staff>${staff}</staff>`;
const note = (p, { beats = 1, staff = 1, tie = '' } = {}) => `<note><pitch><step>${p[0]}</step><octave>${p[1]}</octave></pitch><duration>${beats * 8}</duration>${tie && `<tie type="${tie}"/>`}<voice>${staff}</voice><type>${TYPES[beats]}</type>${staffTag(staff)}${tie && `<notations><tied type="${tie}"/></notations>`}</note>`;
const unseen = (beats, staff = 1) => `<note print-object="no"><rest/><duration>${beats * 8}</duration><voice>${staff}</voice><type>${TYPES[beats]}</type>${staffTag(staff)}</note>`;
const back = '<backup><duration>32</duration></backup>';
const direction = (inner, place, offset = 0, staff = 1) => `<direction${place ? ` placement="${place}"` : ''}><direction-type>${inner}</direction-type>${offset ? `<offset>${offset}</offset>` : ''}${staffTag(staff)}</direction>`;
const words = (text) => direction(`<words>${text}</words>`, 'above');
const bracket = (type, number, place, offset, staff) => direction(`<bracket type="${type}" number="${number}" line-end="none" line-type="solid"/>`, place, offset, staff);
const frame = (type) => bracket(type, 1, 'above') + bracket(type, 2, 'below');
const lines = (n) => `<attributes><staff-details><staff-lines>${n}</staff-lines></staff-details></attributes>`;
const both = [1, 2].map((n) => `<attributes><staff-details number="${n}"><staff-lines>0</staff-lines></staff-details></attributes>`).join('');
const four = ['B4', 'B4', 'B4', 'B4'].map((p) => note(p)).join('');
const attributes = (staves) => `<attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>${staves}</staves><clef number="1"><sign>G</sign><line>2</line></clef>${staves > 1 ? '<clef number="2"><sign>F</sign><line>4</line></clef>' : ''}</attributes>`;
const score = (bars, staves = 1) => importMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : attributes(staves)}${b}</measure>`).join('')}</part></score-partwise>`).song;

/** A path of straight strokes as [x0, x1, y0, y1], one for each stroke. */
const strokes = (d) => {
  let [x, y, sx, sy] = [0, 0, 0, 0];
  const out = [];
  for (const [, c, a, b] of d.matchAll(/([MHVZ])(-?[\d.]+)?(?: (-?[\d.]+))?/g)) {
    if (c === 'M') { [x, y] = [Number(a), Number(b)]; [sx, sy] = [x, y]; continue; } // eslint-disable-line no-continue
    const [nx, ny] = { H: [Number(a), y], V: [x, Number(a)], Z: [sx, sy] }[c];
    out.push([Math.min(x, nx), Math.max(x, nx), Math.min(y, ny), Math.max(y, ny)]);
    [x, y] = [nx, ny];
  }
  return out;
};
const frameOf = (el) => { const all = strokes(el.getAttribute('d')); return { x0: Math.min(...all.map((q) => q[0])), x1: Math.max(...all.map((q) => q[1])), y0: Math.min(...all.map((q) => q[2])), y1: Math.max(...all.map((q) => q[3])), sides: all.filter((q) => q[0] === q[1]).length, closed: /Z$/.test(el.getAttribute('d')), weight: num(el, 'stroke-width') }; };

/** Heads, boxes, heavy and thin lines of each system, in the coordinates of the staff they are drawn with. */
const draw = (music, width, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(music, width);
  return [...div.querySelectorAll('.system')].map((sys) => {
    const all = (q) => [...sys.querySelectorAll(q)];
    return {
      heads: all('.note-head').map((el) => { const b = box(el.getAttribute('href').slice(4)); return { x0: num(el, 'x') + b.x0, x1: num(el, 'x') + b.x1, y0: num(el, 'y') + b.y0, y1: num(el, 'y') + b.y1 }; }),
      boxes: all('.cell-box').map(frameOf),
      heavy: all('.duration-line').map((el) => ({ ...frameOf(el), strokes: strokes(el.getAttribute('d')) })),
      staff: strokes(sys.querySelector('.staff .staff-lines')?.getAttribute('d') || ''),
      thin: all('.staff > line').filter((el) => num(el, 'stroke-width') === 2.92 && !el.getAttribute('class') && num(el, 'y1') === num(el, 'y2')),
      ties: all('.tie').map((el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number)),
      texts: all('.text').map((el) => el.getAttribute('transform').match(/-?[\d.]+/g).map(Number)),
      staves: all('.staff').map((el) => Number(el.getAttribute('transform').match(/-?[\d.]+/g)[1])),
    };
  });
};

/** Two notes in a box, a line on to the middle of the bar after next, and a note. */
const free = () => score([
  `${note('B4')}${words('freely')}${frame('start')}${note('G4')}${note('C6')}${frame('stop')}${bracket('start', 3)}${unseen(1)}`,
  unseen(4),
  `${unseen(2)}${bracket('stop', 3)}${note('B4', { beats: 2 })}`,
]);

describe('a solid bracket above and one below with the same ends', () => {
  test.each(WIDTHS)('are a closed box, clear of the notes inside and beside it, at %i px', (width) => {
    const [{ heads, boxes, thin }] = draw(free(), width);
    expect(boxes).toHaveLength(1);
    expect(thin).toHaveLength(0);
    const [b] = boxes;
    expect(b).toMatchObject({ closed: true, sides: 2, weight: STROKE });
    const clear = SP / 2 + STROKE / 2 - 0.1;
    expect(b.x0 - heads[0].x1).toBeGreaterThanOrEqual(clear);
    expect(heads[1].x0 - b.x0).toBeGreaterThanOrEqual(clear);
    expect(b.x1 - heads[2].x1).toBeGreaterThanOrEqual(clear);
    expect(Math.min(...heads.slice(1, 3).map((h) => h.y0)) - b.y0).toBeGreaterThanOrEqual(clear);
    expect(b.y0).toBeLessThan(-SP);
    expect(b.y1).toBeGreaterThan(80 + SP);
  });

  test('box the notes when their ends miss each other by an eighth of a beat, and draw nothing for lines without length', () => {
    const [{ boxes, thin, heavy }] = draw(score([
      `${bracket('start', 1, 'above')}${bracket('start', 2, 'below')}${note('B4')}${note('B4')}${bracket('stop', 1, 'above', 1)}${bracket('stop', 2, 'below')}${bracket('start', 3)}${bracket('stop', 3)}${note('B4', { beats: 2 })}`,
    ]), 1000);
    expect([boxes.length, thin.length, heavy.length]).toEqual([1, 0, 0]);
  });

  test('stay above the staff texts and out of their rows', () => {
    const [{ boxes, texts }] = draw(free(), 1000);
    expect(texts).toHaveLength(1);
    expect(texts[0][1]).toBeLessThan(boxes[0].y0);
  });

  test('have staff lines inside, also where the staff has none', () => {
    const [{ heads, boxes: [b], staff }] = draw(score([`${note('B4', { beats: 2 })}${lines(0)}${frame('start')}${note('B4')}${frame('stop')}${bracket('start', 3)}${unseen(1)}${bracket('stop', 3)}`]), 600);
    expect(staff.filter((q) => q[0] < heads[1].x0 && Math.abs(q[1] - b.x1) < 0.2)).toHaveLength(5);
  });

  test('stay open where the line of music breaks between their notes', () => {
    const systems = draw(score([`${note('B4', { beats: 2 })}${frame('start')}${note('B4', { beats: 2 })}`, `${note('B4', { beats: 2 })}${frame('stop')}${note('B4', { beats: 2 })}`]), 600, { lineBreaks: [0, 1] });
    expect(systems.map((s) => s.boxes.map((b) => [b.closed, b.sides]))).toEqual([[[false, 1]], [[false, 1]]]);
    expect(systems[1].boxes[0].x1).toBeLessThan(systems[1].heads[1].x0);
  });

  test('end a tie that comes from outside', () => {
    const [{ boxes, ties }] = draw(score([`${note('B4', { beats: 2, tie: 'start' })}${frame('start')}${note('B4', { tie: 'stop' })}${note('G4')}${frame('stop')}`]), 600);
    expect(ties).toHaveLength(1);
    expect(Math.max(...ties[0].filter((_, i) => i % 2 === 0))).toBeLessThan(boxes[0].x0);
  });
});

describe('a solid bracket after a box is a heavy line', () => {
  test.each(WIDTHS)('in place of the staff, from the box to the next note, at %i px', (width) => {
    const systems = draw(free(), width, { lineBreaks: [0] });
    const [{ heads, boxes, heavy, staff }] = systems;
    expect(heavy).toHaveLength(1);
    const [l] = heavy;
    expect(l).toMatchObject({ y0: 40, y1: 40, weight: STROKE });
    expect(l.strokes).toHaveLength(1);
    expect(l.x0).toBeCloseTo(boxes[0].x1, 1);
    expect(heads[3].x0 - l.x1).toBeGreaterThanOrEqual(SP / 2);
    expect(heads[3].x0 - l.x1).toBeLessThan(2 * SP);
    expect(staff.filter((q) => q[0] < l.x1 - 0.1 && q[1] > l.x0 + 0.1)).toEqual([]);
    expect(staff.filter((q) => q[0] < heads[3].x0 && q[1] > heads[3].x1)).toHaveLength(5);
  });

  test('that goes on over a break between two lines of music', () => {
    const [a, b, c] = draw(free(), 700, { lineBreaks: [0, 1, 2] });
    for (const s of [a, b, c]) expect(s.heavy).toHaveLength(1);
    expect(a.heavy[0].x1).toBeGreaterThan(a.boxes[0].x1 + SP);
    expect(b.heavy[0].x1).toBeCloseTo(a.heavy[0].x1, 0);
    expect(c.heavy[0].x0).toBeCloseTo(b.heavy[0].x0, 0);
    expect(c.heavy[0].x1).toBeLessThan(c.heads[0].x0);
  });
});

describe('a solid bracket on a staff without lines is a heavy line', () => {
  test.each(WIDTHS)('on the middle of the staff, and the lines come back for the notes, at %i px', (width) => {
    const [{ heads, heavy, staff }] = draw(score([four, `${lines(0)}${bracket('start', 1, 'below')}${unseen(2)}${bracket('stop', 1, 'below')}${note('B4', { beats: 2 })}`]), width, { lineBreaks: [0] });
    expect(heavy).toHaveLength(1);
    expect(heavy[0].y0).toBe(40);
    expect(heavy[0].x0).toBeGreaterThan(heads[3].x1);
    expect(heavy[0].x1).toBeLessThan(heads[4].x0);
    expect(staff.filter((q) => q[0] < heads[4].x0 && q[1] > heads[4].x1)).toHaveLength(5);
  });

  test('midway between the hands of a keyboard, if neither has lines', () => {
    const [{ heavy, staves }] = draw(score([`${both}${bracket('start', 1, 'below')}${unseen(4)}${bracket('stop', 1, 'below')}${back}${unseen(4, 2)}`], 2), 600);
    expect(heavy).toHaveLength(1);
    expect(heavy[0].y0).toBeCloseTo((staves[1] - staves[0]) / 2 + 40, 0);
  });

  test('that runs on past a new time, which a bare staff does not show', () => {
    const [{ heavy }] = draw(score([`${note('B4', { beats: 2 })}${lines(0)}${bracket('start', 1, 'below')}${unseen(2)}`, `<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>${unseen(2)}${unseen(1)}${bracket('stop', 1, 'below')}`]), 600);
    expect(heavy).toHaveLength(1);
    expect(heavy[0].strokes).toHaveLength(1);
  });
});

describe('any other solid bracket without hooks', () => {
  test('goes on from its word, thin', () => {
    const [{ boxes, heavy, thin }] = draw(score([`${words('flutter')}${bracket('start', 1, 'above')}${four}`, `${four}${bracket('stop', 1, 'above')}`]), 1000);
    expect([boxes.length, heavy.length, thin.length]).toEqual([0, 0, 1]);
  });

  test('is not drawn if it hardly lasts, however wide the bar', () => {
    const [{ thin, heavy }] = draw(score([`${note('B4', { beats: 2 })}${bracket('start', 1, '', 1)}${bracket('stop', 1, '', 2)}${note('B4')}${words('bend')}${note('B4')}`, four]), 1000, { lineBreaks: [0, 1] });
    expect([thin.length, heavy.length]).toEqual([0, 0]);
  });
});

describe('the mode to improvise in', () => {
  const name = (text = 'B Ionian', place = 'below') => direction(`<words>${text}</words>`, place);
  const mp = direction('<dynamics><mp/></dynamics>', 'below');
  const bare = lines(0);
  const start = (offset) => bracket('start', 1, 'above', offset);
  const stop = bracket('stop', 1, 'above');
  const textsOf = (music, width) => {
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).toSvg(music, width);
    return [...div.querySelectorAll('.text')].map((el) => { const [x, y] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number); return { text: el.textContent, x, y }; });
  };
  const look = (bars, width) => {
    const music = score(bars);
    const [{ heavy }] = draw(music, width, { lineBreaks: [0] });
    return { heavy, names: textsOf(music, width).filter((t) => /Ionian/.test(t.text)) };
  };
  /** Its small letters are crossed by the middle line of the staff, where the heavy line is. */
  const level = ({ y }) => expect(Math.abs(y - 40 - 0.6 * SP)).toBeLessThan(0.3 * SP);

  test.each(WIDTHS)('stands before its line and level with it, not beside a dynamic, at %i px', (width) => {
    const { heavy: [line], names: [text] } = look([four, `${bare}${start()}${mp}${name()}${unseen(4)}`, `${unseen(4)}${stop}`], width);
    level(text);
    expect(line.x0).toBeGreaterThan(text.x + 5 * SP);
    expect(line.x0).toBeLessThan(text.x + 9 * SP);
  });

  test.each(WIDTHS)('also where the line begins later in the bar, at %i px', (width) => {
    const { heavy: [line], names: [text] } = look([four, `${bare}${name()}${start(24)}${unseen(4)}`, unseen(4), `${unseen(4)}${stop}`], width);
    level(text);
    expect(line.x0).toBeGreaterThan(text.x + 5 * SP);
  });

  test('stands in a gap of a line that runs on, and behind one that ends there', () => {
    const inside = look([four, `${bare}${start()}${unseen(4)}`, `${name()}${unseen(4)}`, unseen(4), `${unseen(4)}${stop}`], 1000);
    level(inside.names[0]);
    const pieces = inside.heavy[0].strokes;
    expect(pieces).toHaveLength(2);
    expect(pieces[0][1]).toBeLessThan(inside.names[0].x - 0.5 * SP);
    expect(pieces[1][0]).toBeGreaterThan(inside.names[0].x + 5 * SP);
    const after = look([four, `${bare}${start()}${unseen(4)}`, `${stop}${name()}${unseen(4)}`, unseen(4)], 1000);
    level(after.names[0]);
    expect(after.heavy[0].x1).toBeLessThan(after.names[0].x);
  });

  test('written over and under the staff it is printed once', () => {
    expect(look([four, `${bare}${name('B Ionian', 'above')}${name()}${start()}${unseen(4)}`, `${unseen(4)}${stop}`], 1000).names).toHaveLength(1);
  });

  test('and so are other words there, over the line', () => {
    const texts = (place) => textsOf(score([four, `${bare}${place.map((p) => name('improvise', p)).join('')}${start()}${unseen(4)}`, `${unseen(4)}${stop}`]), 1000);
    const [text, ...more] = texts(['above', 'below']);
    expect(more).toEqual([]);
    expect(text.y).toBeLessThan(40);
    expect(texts(['below'])).toHaveLength(1);
  });

  test('stays in the row of the texts where there are staff lines, and so do other words', () => {
    const [text] = look([`${name()}${four}`, `${bare}${start()}${unseen(4)}`, `${unseen(4)}${stop}`], 1000).names;
    expect(text.y).toBeGreaterThan(80 + SP);
    const [slowly] = textsOf(score([four, `${bare}${start()}${mp}${name('very slowly')}${unseen(4)}`, `${unseen(4)}${stop}`]), 1000);
    expect(slowly.y).toBeGreaterThan(80 + SP);
  });
});
