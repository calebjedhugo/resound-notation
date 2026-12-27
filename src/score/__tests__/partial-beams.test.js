/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const SP = 20;
const HALF_STEM = 1.46;
const WIDTHS = [320, 375, 1000];
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });
const song = (notes, timeSignature = [2, 4]) => ({ timeSignature, voices: [voice(notes)] });

/** The strokes, stems and heads of a drawing, line by line, left to right. */
const draw = (score, width = 1000, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(score, width);
  const num = (el, a) => Number(el.getAttribute(a));
  return [...div.querySelectorAll('.system')].map((system) => {
    const all = (query) => [...system.querySelectorAll(query)];
    const strokes = all('.beam').map((el) => {
      const [x0, y0, x1, y1, h] = el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
      return { x0, x1, y0, y1, h, length: x1 - x0 };
    });
    const stems = all('.note-stem').map((el) => num(el, 'x1')).sort((a, b) => a - b);
    return { strokes, stems, flags: all('.flag').length, system };
  });
};
/** The short strokes: at which stem they hang, and on which side. */
const hooks = ({ strokes, stems }) => strokes.filter((s) => s.length < 1.3 * SP).map((s) => {
  const right = stems.findIndex((x) => Math.abs(x + HALF_STEM - s.x1) < 0.1);
  return right >= 0 ? [right, 'backward'] : [stems.findIndex((x) => Math.abs(x - HALF_STEM - s.x0) < 0.1), 'forward'];
});

const note = (type, dur, beams, extra = '', pitch = 'E') => `<note>${extra}<pitch><step>${pitch}</step><octave>4</octave></pitch>${dur ? `<duration>${dur}</duration>` : ''}<voice>1</voice><type>${type}</type>${beams.map((t, i) => `<beam number="${i + 1}">${t}</beam>`).join('')}</note>`;
const file = (notes) => `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1"><measure number="1">
  <attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${notes.join('')}</measure></part></score-partwise>`;
const quarter = note('quarter', 8, []);

describe('the hook of a lone short note', () => {
  const triple = (side) => [note('eighth', 3, ['begin']), note('16th', 2, ['continue', side]), note('eighth', 3, ['end']), quarter];

  test.each(['forward', 'backward'])('takes the side the file states: %s', (side) => {
    const { song: read } = importMusicXml(file(triple(`${side} hook`)));
    WIDTHS.forEach((width) => expect(hooks(draw(read, width)[0])).toEqual([[1, side]]));
  });

  test('stated on a note after a dotted one, it still goes forward', () => {
    const notes = [{ pitch: 'E4', length: '1/8', dotted: true, beam: 'start' }, { pitch: 'E4', length: '1/16', beam: 'continue' }, { pitch: 'E4', length: '1/8', beam: 'end' }, { length: '1/8' }, { length: '1/16' }];
    expect(hooks(draw(song(notes))[0])).toEqual([[1, 'backward']]); // without a word from the song
    notes[1].beamHook = 'forward';
    expect(hooks(draw(song(notes))[0])).toEqual([[1, 'forward']]);
  });

  test('does not join the short notes before it', () => {
    const { song: read } = importMusicXml(file([
      note('16th', 2, ['begin', 'begin']), note('16th', 2, ['continue', 'end']), note('16th', 2, ['continue', 'forward hook']), note('eighth', 2, ['end']), quarter,
    ]));
    const [drawn] = draw(read);
    expect(drawn.strokes).toHaveLength(3);
    expect(hooks(drawn)).toEqual([[2, 'forward']]);
  });
});

describe('a hook in a beam between two staves', () => {
  const lower = { staffShift: 1 };
  const hidden = (length) => ({ length, hidden: true });
  const between = (group) => ({
    timeSignature: [2, 4],
    staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
    voices: [
      voice(Array.from({ length: 6 }, () => [...group, hidden('1/4')]).flat(), { id: 'r', staff: 'r' }),
      voice(Array.from({ length: 6 }, () => hidden('1/2')), { id: 'l', staff: 'l', clef: 'bass' }),
    ],
  });
  /** The length of the first hook of every beam, and the way to the stem after it. */
  const lengths = (group, width) => draw(between(group), width).flatMap(({ strokes, system }) => {
    const xs = [...system.querySelectorAll('line')].filter((l) => l.getAttribute('x1') === l.getAttribute('x2') && !l.closest('.staff')).map((l) => Number(l.getAttribute('x1')));
    return strokes.filter((s) => s.length < 1.3 * SP && xs.some((x) => Math.abs(x - HALF_STEM - s.x0) < 0.1))
      .map((s) => [s.length, Math.min(...xs.filter((x) => x > s.x0 + 2 * HALF_STEM)) - s.x0 - HALF_STEM]);
  });

  test.each(WIDTHS)('has its full length where the next stem comes from the other staff at %i px', (width) => {
    const all = lengths([{ pitch: 'C3', length: '1/16', beam: 'start', ...lower }, { pitch: 'E4', length: '1/8', beam: 'continue' }, { pitch: 'C3', length: '1/16', beam: 'end', ...lower }], width);
    expect(all).toHaveLength(6);
    all.forEach(([long]) => expect(long).toBeCloseTo(23, 0));
    expect(Math.min(...all.map(([, way]) => way))).toBeLessThan(2 * 23); // too near for half the way
  });

  test('ends halfway to a stem that crosses its row', () => {
    const all = lengths([{ pitch: 'C3', length: '1/16', beam: 'start', ...lower }, { pitch: 'E3', length: '1/8', beam: 'continue', ...lower }, { pitch: 'E4', length: '1/16', beam: 'end' }], 320);
    expect(all).toHaveLength(6);
    all.forEach(([long, way]) => expect(long).toBeCloseTo(Math.min(23, way / 2), 0));
    expect(Math.min(...all.map(([long]) => long))).toBeLessThan(22);
  });
});

describe('grace notes', () => {
  const grace = (type, beams) => note(type, 0, beams, '<grace/>', 'C');
  const strokesOf = (...graces) => draw(importMusicXml(file([...graces, quarter, quarter])).song)[0].strokes;

  test('each keeps its own number of beams', () => {
    const [main, hook, ...others] = strokesOf(grace('16th', ['begin', 'forward hook']), grace('eighth', ['end']));
    expect(others).toHaveLength(0);
    expect(hook.x0).toBeCloseTo(main.x0, 1);
    expect(hook.length).toBeGreaterThan(0.45 * SP);
    expect(hook.length).toBeLessThan(0.75 * SP);
    const [whole, back] = strokesOf(grace('eighth', ['begin']), grace('16th', ['end', 'backward hook']));
    expect(back.x1).toBeCloseTo(whole.x1, 1);
    expect(back.length).toBeLessThan(0.75 * SP);
  });

  test('the second beam joins just the notes that have it', () => {
    const strokes = strokesOf(grace('eighth', ['begin']), grace('16th', ['continue', 'begin']), grace('16th', ['end', 'end']));
    expect(strokes).toHaveLength(2);
    expect(strokes[1].x1).toBeCloseTo(strokes[0].x1, 1);
    expect(strokes[1].x0).toBeGreaterThan(strokes[0].x0 + 0.5 * SP);
  });
});

describe('a beam that a line break divides', () => {
  const eighth = (pitch, beam) => ({ pitch, length: '1/8', ...(beam && { beam }) });
  const over = (pitch, length = '1/8', rest = []) => [
    { pitch: 'B4', length: '1/4' }, ...(length === '1/8' ? [{ length: '1/8' }] : [{ length: '1/8' }, { length: '1/16' }]), { pitch, length, beam: 'start' }, ...rest,
    { pitch, length, beam: 'continue' }, { pitch, length, beam: 'end' }, { pitch: 'B4', length: '1/4' }, ...(length === '1/8' ? [] : [{ length: '1/8' }]),
  ];
  const barline = (system) => Math.max(...[...system.querySelectorAll('.staff-lines')].map((el) => Number(el.getAttribute('d').match(/H([\d.]+)/)[1])));

  test.each(WIDTHS)('stays a beam in both lines at %i px', (width) => {
    for (const pitch of ['D5', 'E4']) { // stems down, stems up
      const [one, two] = draw(song(over(pitch)), width, { lineBreaks: [0, 1] });
      expect(one.flags + two.flags).toBe(0);
      expect([one.strokes.length, two.strokes.length]).toEqual([1, 1]);
      const from = one.stems[one.stems.length - 1];
      const past = one.strokes[0].x1 - from;
      expect(past).toBeGreaterThanOrEqual(SP);
      expect(past).toBeLessThanOrEqual(3.1 * SP);
      expect(one.strokes[0].x1).toBeLessThan(barline(one.system) - 0.3 * SP);
      expect(one.strokes[0].x0).toBeCloseTo(from - HALF_STEM, 1);
      const before = two.stems[0] - two.strokes[0].x0;
      expect(before).toBeGreaterThanOrEqual(SP);
      expect(before).toBeLessThanOrEqual(2.2 * SP);
      expect(two.strokes[0].x1).toBeCloseTo(two.stems[1] + HALF_STEM, 1);
    }
  });

  test('all its strokes go on', () => {
    const [one, two] = draw(song(over('D5', '1/16')), 1000, { lineBreaks: [0, 1] });
    for (const { strokes } of [one, two]) {
      expect(strokes).toHaveLength(2);
      expect(strokes[0].x0).toBeCloseTo(strokes[1].x0, 1);
      expect(strokes[0].x1).toBeCloseTo(strokes[1].x1, 1);
    }
  });

  test('without a break it is one beam', () => {
    const [one, ...others] = draw(song(over('D5')), 1000, { lineBreaks: [0] });
    expect(others).toHaveLength(0);
    expect(one.strokes).toHaveLength(1);
    expect(one.flags).toBe(0);
  });

  test('also between two staves', () => {
    const low = (n) => ({ ...n, staffShift: 1 });
    const right = [{ length: '1/4', hidden: true }, eighth('D4', 'start'), low(eighth('C3', 'continue')), eighth('D4', 'continue'), low(eighth('C3', 'end')), { length: '1/4', hidden: true }];
    const score = {
      timeSignature: [2, 4],
      staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
      voices: [{ id: 'r', staff: 'r', ...voice(right) }, { id: 'l', staff: 'l', ...voice([{ length: '1/2', hidden: true }, { length: '1/2', hidden: true }], { clef: 'bass' }) }],
    };
    for (const { strokes, flags, system } of WIDTHS.flatMap((width) => draw(score, width, { lineBreaks: [0, 1] }))) {
      const stems = [...system.querySelectorAll('line')].filter((l) => l.getAttribute('x1') === l.getAttribute('x2')).map((l) => Number(l.getAttribute('x1')))
        .filter((x) => x > strokes[0].x0 && x < strokes[0].x1);
      expect(flags).toBe(0);
      expect(strokes).toHaveLength(1);
      expect(stems).toHaveLength(2);
      const reach = [Math.min(...stems) - strokes[0].x0, strokes[0].x1 - Math.max(...stems)];
      expect(Math.max(...reach)).toBeGreaterThanOrEqual(SP);
      expect(Math.min(...reach)).toBeCloseTo(HALF_STEM, 1);
    }
  });
});
