/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const SP = 20;
const slur = (type, side) => ({ id: 1, type, ...(side ? { side } : {}) });
const g = (pitch, slurs, length = '1/16', extra = {}) => ({ pitch, length, ...(slurs ? { slurs } : {}), ...extra });
const from = (pitch, length = '1/8', side = 'below') => g(pitch, slur('start', side), length);
const stop = { slurs: slur('stop') };
const song = (...notes) => ({
  timeSignature: [4, 4],
  voices: [{ clef: 'treble', keySignature: 'C', notes: [...notes, { length: '1/2', hidden: true }] }],
});
const note = (pitch, extra = {}) => ({ pitch, length: '1/4', ...extra });

/** Slurs (outer edge), noteheads (x at the left edge), stems, beams and accidentals of a one-staff song, left to right. */
const draw = (score, width = 700, options = {}) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer(options).toSvg(score, width);
  const num = (el, a) => Number(el.getAttribute(a));
  const place = (el) => {
    const t = el.getAttribute('transform');
    if (!t) return { x: num(el, 'x'), y: num(el, 'y') };
    const [x, y] = t.match(/-?[\d.]+/g).map(Number);
    return { x, y };
  };
  const numbers = (el) => el.getAttribute('d').match(/-?[\d.]+/g).map(Number);
  const all = (sel) => [...div.querySelectorAll(sel)];
  const heads = all('.note-head').map((h) => ({ ...place(h), grace: h.classList.contains('grace') })).sort((a, b) => a.x - b.x);
  return {
    heads: heads.filter((h) => !h.grace),
    graces: heads.filter((h) => h.grace),
    signs: all('use').filter((u) => /-(sharp|flat|natural)$/.test(u.getAttribute('href'))).map((u) => ({ ...place(u), size: Number(/scale\(([\d.]+)/.exec(u.getAttribute('transform') || '')?.[1] ?? 1) })),
    stems: all('.staff line').filter((l) => num(l, 'x1') === num(l, 'x2')).map((l) => ({ x: num(l, 'x1'), y0: Math.min(num(l, 'y1'), num(l, 'y2')), y1: Math.max(num(l, 'y1'), num(l, 'y2')) })),
    beams: all('.beam').map(numbers),
    slurs: all('.slur').map((p) => {
      const v = numbers(p);
      const at = (t) => [0, 1].map((k) => (1 - t) ** 3 * v[k] + 3 * (1 - t) ** 2 * t * v[2 + k] + 3 * (1 - t) * t * t * v[4 + k] + t ** 3 * v[6 + k]);
      return { xa: v[0], ya: v[1], xz: v[6], yz: v[7], points: Array.from({ length: 101 }, (_, i) => at(i / 100)) };
    }).sort((a, b) => a.xa - b.xa),
  };
};
const inBox = (s, x0, x1, y0, y1) => s.points.some(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1);
const crosses = (s, stem) => s.points.some(([x, y], i) => i && s.points[i - 1][0] <= stem.x && x > stem.x && y > stem.y0 && y < stem.y1);
/** What a slur touches among heads, grace heads, stems and sharps. */
const touched = (s, { heads, graces, stems, signs }) => [
  ...heads.filter((h) => inBox(s, h.x + 3, h.x + 21, h.y - 7, h.y + 7)).map(() => 'head'),
  ...graces.filter((h) => inBox(s, h.x + 2, h.x + 13, h.y - 5, h.y + 5)).map(() => 'grace'),
  ...stems.filter((t) => crosses(s, t)).map(() => 'stem'),
  ...signs.filter((a) => inBox(s, a.x + 2 * a.size, a.x + 18 * a.size, a.y - 24 * a.size, a.y + 24 * a.size)).map(() => 'sign'),
];

describe('slur from a grace note to its own note', () => {
  test('to a stem that points down: from under the grace to the left of the stem', () => {
    const page = draw(song(note('C5', { grace: from('D5'), ...stop }), note('C5')));
    const { slurs: [s], heads: [head], graces: [grace] } = page;
    expect(page.slurs).toHaveLength(1);
    expect(Math.abs(s.xa - (grace.x + 7.4))).toBeLessThan(2);
    expect(s.ya - grace.y).toBeGreaterThan(0.3 * SP);
    expect(s.xz).toBeLessThan(head.x);
    expect(s.yz - head.y).toBeGreaterThan(0.5 * SP);
    expect(s.yz - head.y).toBeLessThan(1.1 * SP);
    expect(touched(s, page)).toEqual([]);
  });

  test('to a stem that points up: to under the middle of the head', () => {
    const page = draw(song(note('F4', { grace: from('G4'), ...stop }), note('F4')));
    const { slurs: [s], heads: [head] } = page;
    expect(Math.abs(s.xz - (head.x + 12))).toBeLessThan(2);
    expect(s.yz - head.y).toBeGreaterThan(0.9 * SP);
    expect(touched(s, page)).toEqual([]);
  });

  test.each([['F#4', 'G4'], ['C#5', 'D5'], ['C#5', 'A4'], ['G#4', 'C5']])('it passes under the accidental of its note (%s after %s)', (pitch, grace) => {
    for (const width of [300, 700]) {
      const page = draw(song(note(pitch, { grace: from(grace), ...stop }), note(pitch)), width);
      expect(page.signs.length).toBeGreaterThan(0);
      expect(touched(page.slurs[0], page)).toEqual([]);
    }
  });

  test('it goes round the other graces and their accidentals', () => {
    for (const [first, second, main] of [['A4', 'C#4', 'F4'], ['A4', 'D4', 'F#4'], ['D5', 'F#4', 'C5']]) {
      const page = draw(song(note(main, { grace: [from(first, '1/16'), g(second)], ...stop }), note(main)));
      expect(touched(page.slurs[0], page)).toEqual([]);
    }
  });

  test.each([['G4', 'F5'], ['E4', 'D5'], ['F4', 'E5']])('far below a stem that points down, a flagged grace keeps a small level arc by the stem (%s to %s)', (grace, main) => {
    for (const width of [375, 700]) {
      const page = draw(song(note(main, { grace: from(grace), ...stop }), note(main)), width);
      const { slurs: [s], graces: [small], heads: [head] } = page;
      expect(Math.abs(s.yz - s.ya)).toBeLessThan(0.4 * SP);
      expect(s.xz).toBeGreaterThan(small.x + 12);
      expect(s.xz).toBeLessThan(head.x);
      expect(Math.min(...s.points.map((p) => p[1]))).toBeGreaterThan(small.y + 7);
      expect(touched(s, page)).toEqual([]);
    }
    // Within reach it still ends under the head.
    const near = draw(song(note(main, { grace: from({ F5: 'E5', D5: 'C5', E5: 'D5' }[main]), ...stop }), note(main)));
    expect(near.slurs[0].yz - near.heads[0].y).toBeLessThan(1.1 * SP);
  });

  test('its bow is that of a small slur', () => {
    const { slurs: [s] } = draw(song(note('C5', { grace: from('D5'), ...stop }), note('C5')));
    const depth = Math.max(...s.points.map(([x, y]) => y - (s.ya + ((s.yz - s.ya) * (x - s.xa)) / (s.xz - s.xa))));
    expect(depth).toBeGreaterThan(0.3 * SP);
    expect(depth).toBeLessThan(0.8 * SP);
  });

  test('above, under the beam of its own note, it stays below the beam', () => {
    const e = (pitch, beam, extra) => ({ pitch, length: '1/8', beam, ...extra });
    const page = draw(song(e('E4', 'start'), e('A4', 'end', { grace: from('A4', '1/16', 'above'), ...stop }), note('A4')));
    const { slurs: [s], beams: [[xa, ya, xz, yz]] } = page;
    for (const [x, y] of s.points) if (x > xa && x < xz) expect(y).toBeGreaterThan(ya + ((yz - ya) * (x - xa)) / (xz - xa) + 8);
  });
});

describe('slur that ends on a grace note', () => {
  test('two slurs in one group of graces each join their own two', () => {
    const run = [g('A4', slur('start', 'below')), g('D4', slur('stop')), g('B4', slur('start', 'below')), g('A4'), g('D4', slur('stop'))];
    const page = draw(song(note('F4', { grace: run }), note('F4')));
    const { slurs, graces } = page;
    const over = (i) => graces[i].x + 7.4;
    expect(slurs.map((s) => [s.xa, s.xz].map(Math.round))).toEqual([[over(0), over(1)], [over(2), over(4)]].map((v) => v.map(Math.round)));
    for (const s of slurs) expect(touched(s, page)).toEqual([]);
    expect(slurs[1].yz - graces[4].y).toBeGreaterThan(0.7 * SP);
  });

  test('a slur from the note before ends under the grace', () => {
    const page = draw(song(note('F4', { slurs: slur('start', 'below') }), note('G4', { grace: g('A4', slur('stop'), '1/8') })));
    const { slurs: [s], graces: [grace] } = page;
    expect(Math.abs(s.xz - (grace.x + 7.4))).toBeLessThan(2);
    expect(s.yz - grace.y).toBeGreaterThan(0.7 * SP);
    expect(touched(s, page)).toEqual([]);
  });
});

describe('grace note printed on the other staff', () => {
  const xml = (graceStaff) => {
    const n = (step, octave, staff, beam) => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>${staff === 1 ? 'down' : 'up'}</stem><staff>${staff}</staff><beam number="1">${beam}</beam>`;
    const grace = `<note><grace slash="yes"/><pitch><step>D</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type><staff>${graceStaff}</staff><notations><slur type="start" number="1" orientation="under"/></notations></note>`;
    const measure = `${n('G', 2, 2, 'begin')}</note>${n('A', 2, 2, 'end')}</note>${grace}${n('E', 4, 1, 'begin')}<notations><slur type="stop" number="1"/></notations></note>${n('G', 2, 2, 'end')}</note>`;
    return `<score-partwise><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><time><beats>2</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>${measure}</measure></part></score-partwise>`;
  };
  const place = (graceStaff) => {
    const div = document.createElement('div');
    div.innerHTML = new ScoreRenderer().toSvg(importMusicXml(xml(graceStaff)).song, 700);
    const down = (el) => Number(/translate\([^ ,)]+[ ,]+([-\d.]+)\)/.exec(el.closest('.staff')?.getAttribute('transform') || '')?.[1] ?? 0);
    const staves = [...div.querySelectorAll('.staff')];
    const head = div.querySelector('.note-head.grace');
    const pos = head.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
    const slur = div.querySelector('.slur');
    const d = slur.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    return { staff: staves.indexOf(head.closest('.staff')), x: pos[0], y: pos[1] + down(head), local: pos[1], slur: { xa: d[0], ya: d[1] + down(slur), xz: d[6], yz: d[7] + down(slur) } };
  };

  test('it stands there, at the height of that staff\'s clef, with its slur beside it', () => {
    const upper = place(1);
    expect(upper.staff).toBe(0);
    expect(upper.local).toBe(90); // D4 under the treble staff
    expect(upper.slur.ya - upper.y).toBeGreaterThan(0.3 * SP);
    expect(upper.slur.ya - upper.y).toBeLessThan(1.2 * SP);
    expect(Math.abs(upper.slur.yz - upper.slur.ya)).toBeLessThan(SP);
    const lower = place(2);
    expect(lower.staff).toBe(1);
    expect(lower.local).toBe(-30); // D4 over the bass staff
  });
});

test.each([375, 700])('the number under a triplet does not pull at the slur of a grace inside it, at %i px', (width) => {
  const eighth = (pitch, extra) => note(pitch, { length: '1/8', ...extra });
  const page = draw(song({ tuplet: [3, 2], notes: [eighth('G5'), eighth('G5', { grace: from('A5'), ...stop }), eighth('D5')] }, note('B4')), width);
  const { slurs: [s], graces: [grace] } = page;
  expect(Math.abs(s.yz - s.ya)).toBeLessThan(1.1 * SP);
  expect(Math.max(...s.points.map(([, y]) => y)) - grace.y).toBeLessThan(2 * SP);
});
