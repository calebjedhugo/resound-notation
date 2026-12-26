/** @jest-environment jsdom */
import { ScoreRenderer } from './ScoreRenderer.js';

const q = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });
const draw = (song, width = 900, options = {}) => {
  const r = new ScoreRenderer(options);
  const div = document.createElement('div');
  div.innerHTML = r.toSvg(song, width);
  return { r, svg: div.firstElementChild, all: (s) => [...div.querySelectorAll(s)] };
};
const bars = (n, make) => Array.from({ length: n }, (_, i) => make(i)).flat();
const melody = (n) => bars(n, () => [q('C5'), q('D5'), q('E5'), q('F5')]);
const song = (notes, extra = {}) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }], ...extra });
const xOf = (el) => Number(el.getAttribute('x'));

describe('ScoreRenderer reflow', () => {
  const long = song(melody(40));

  test.each([320, 480, 768, 1024, 1600])('at %i px every bar prints once and nothing passes the edge', (width) => {
    const r = new ScoreRenderer().setSong(long);
    const l = r.layout(width);
    expect(l.width).toBeLessThanOrEqual(width + 1);
    let next = 0;
    for (const s of l.systems) { expect(s.firstBar).toBe(next); next = s.lastBar + 1; expect(s.right * s.scale).toBeLessThanOrEqual(width / l.k + 1); }
    expect(next).toBe(40);
    expect(l.body).not.toMatch(/NaN|undefined|Infinity/);
  });

  test('lineBreaks fixes where lines start, at any width', () => {
    for (const width of [400, 1200]) {
      const l = new ScoreRenderer({ lineBreaks: [5, 25] }).setSong(long).layout(width);
      expect(l.systems.map((s) => s.firstBar)).toEqual([0, 5, 25]);
      expect(l.width).toBeLessThanOrEqual(width + 1);
    }
  });

  test('narrower windows take more systems', () => {
    const r = new ScoreRenderer().setSong(long);
    expect(r.layout(400).systems.length).toBeGreaterThan(r.layout(1200).systems.length);
  });

  test('one crowded bar shrinks its own line, not the piece', () => {
    const dense = Array.from({ length: 64 }, (_, i) => ({ pitch: i % 2 ? 'C#5' : 'D5', length: '1/64' }));
    const l = new ScoreRenderer().setSong(song([...melody(4), ...dense, ...melody(4)])).layout(360);
    expect(l.systems.some((s) => s.scale < 0.8)).toBe(true);
    expect(l.systems.filter((s) => s.scale === 1).length).toBeGreaterThan(1);
  });

  test('ties and slurs across a line break print on both lines', () => {
    const notes = [...melody(12)];
    for (let i = 3; i < 44; i += 4) { notes[i] = q('F5', { slurs: { id: 1, type: 'start' } }); notes[i + 1] = q('C5', { slurs: { id: 1, type: 'stop' } }); }
    const { all } = draw(song(notes), 420);
    const lines = all('.system').length;
    expect(lines).toBeGreaterThan(1);
    expect(all('.slur')).toHaveLength(11 + (lines - 1));
  });
});

describe('ScoreRenderer notation', () => {
  test('a clef change mid-piece moves the notes after it', () => {
    const { all } = draw(song([...melody(1), { clef: 'bass' }, q('C3'), q('C3'), q('C3'), q('C3')]));
    const ys = all('.note-head').map((e) => e.getAttribute('y'));
    expect(all('.clef')).toHaveLength(2);
    expect(ys[4]).toBe('50'); // C3 in the bass clef: second space from the bottom
  });

  test('a key change cancels and reprints', () => {
    const { all } = draw(song([...melody(1), { keySignature: 'D' }, q('F#5'), q('C#5'), q('D5'), q('D5')]));
    expect(all('.key-accidental')).toHaveLength(2);
    expect(all('.accidental')).toHaveLength(0);
  });

  test('a beam between two staves joins notes on both', () => {
    const e = (pitch, beam, extra) => ({ pitch, length: '1/8', beam, ...extra });
    const grand = {
      timeSignature: [2, 4],
      staffGroups: [{ type: 'brace', voiceIds: ['r', 'l'] }],
      voices: [
        { id: 'r', staff: 'r', clef: 'treble', keySignature: 'C', notes: [e('C5', 'start'), e('C3', 'continue', { staffShift: 1 }), e('C5', 'continue'), e('C3', 'end', { staffShift: 1 })] },
        { id: 'l', staff: 'l', clef: 'bass', keySignature: 'C', notes: [{ length: '1/2', hidden: true }] },
      ],
    };
    const { all, svg } = draw(grand);
    const [top, bottom] = all('.staff');
    expect(top.querySelectorAll('.note-head')).toHaveLength(2);
    expect(bottom.querySelectorAll('.note-head')).toHaveLength(2);
    expect(svg.querySelectorAll('.beam')).toHaveLength(1);
    expect(svg.outerHTML).not.toMatch(/NaN|Infinity/);
  });

  test('voices that rest together each print their rest', () => {
    const rests = [q('C5'), { length: '1/4' }, q('C5'), q('C5')];
    const two = { timeSignature: [4, 4], voices: ['a', 'b'].map((id) => ({ id, staff: 's', clef: 'treble', keySignature: 'C', notes: rests })) };
    expect(draw(two).all('.rest')).toHaveLength(2);
  });

  test('a tuplet that asks for no bracket gets only its number', () => {
    const triplet = (extra) => [{ tuplet: [3, 2], notes: [q('C5'), q('C5'), q('C5')], ...extra }, { pitch: 'C5', length: '1/2' }];
    expect(draw(song(triplet({}))).all('.tuplet path')).toHaveLength(1);
    expect(draw(song(triplet({ bracket: false }))).all('.tuplet path')).toHaveLength(0);
  });

  test('neighbouring dynamics do not overlap', () => {
    const { all } = draw(song([{ ...q('C5'), dynamics: ['ff', 'pp'] }, q('C5'), q('C5'), q('C5')]));
    const [a, b] = all('.dynamic').map((g) => [...g.querySelectorAll('use')].map(xOf));
    expect(Math.min(...b)).toBeGreaterThan(Math.max(...a));
  });

  test('parts can gather empty bars, scores can hide silent staves', () => {
    const rest = bars(8, () => [{ length: '1/1', fullMeasure: true }]);
    const part = new ScoreRenderer({ multiMeasureRests: true }).setSong(song([...melody(1), ...rest, ...melody(1)]));
    expect(part.model.bars.map((b) => b.rests)).toEqual([undefined, 8, undefined]);
    const pair = { timeSignature: [4, 4], voices: [{ id: 'a', clef: 'treble', notes: melody(20) }, { id: 'b', clef: 'bass', notes: bars(20, () => [{ length: '1/1', fullMeasure: true }]) }] };
    const staves = (o) => draw(pair, 500, o).all('.system').map((s) => s.querySelectorAll('.staff').length);
    expect(new Set(staves({}))).toEqual(new Set([2]));
    expect(staves({ hideEmptyStaves: true }).slice(0, 2)).toEqual([2, 1]);
  });

  test('text from a song is escaped', () => {
    const { svg, all } = draw(song([{ text: '<b onclick=x>dolce & light' }, ...melody(1)], { title: 'A < B' }));
    expect(svg.querySelector('b')).toBeNull();
    expect(all('.title')[0].textContent).toBe('A < B');
  });

  test('render() fills its container and destroy() empties it', () => {
    const container = document.createElement('div');
    const r = new ScoreRenderer({ container, width: 500 });
    expect(r.render(song(melody(2)))).toBe(container.firstElementChild);
    r.destroy();
    expect(container.innerHTML).toBe('');
  });
});
