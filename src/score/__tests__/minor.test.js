/** Trill lines, augmentation dots beside flags, doubled marks and the arranger's credit. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box, SP } from '../metrics.js';

const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices });
const trill = (pitch, length, extra = {}) => n(pitch, length, { ornament: 'trill', trillLine: 'start', ...extra });
const WIDTHS = [375, 700, 1000];

/** Glyph ink of the first staff of the first line, and that line's first barline. */
function read(source, width = 1000) {
  const { body } = new ScoreRenderer().setSong(source).layout(width);
  expect(body).not.toMatch(/NaN|undefined/);
  const svg = body.split('<g class="system"')[1];
  const drawn = svg.split('<g class="barlines">')[1].split('</g>')[0];
  const barline = Math.min(...[...drawn.matchAll(/<line x1="([\d.-]+)"[^>]*stroke-width="([\d.]+)"/g)].map((m) => m[1] - m[2] / 2));
  const staff = svg.split('<g class="staff"')[1];
  const ink = [...staff.matchAll(/<use href="#rs-([\w-]+)" (?:x="([\d.-]+)" y="([\d.-]+)"|transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)")/g)]
    .map(([, name, x, y, tx, ty, k = 1]) => {
      const b = box(name);
      const [ox, oy] = [Number(x ?? tx), Number(y ?? ty)];
      return { name, x: ox, x0: ox + b.x0 * k, x1: ox + b.x1 * k, y0: oy + b.y0 * k, y1: oy + b.y1 * k };
    });
  const pick = (re) => ink.filter((i) => re.test(i.name)).sort((a, b) => a.x0 - b.x0);
  const waves = pick(/^wiggleTrill$/);
  return {
    barline, pick, waves, end: Math.max(...waves.map((w) => w.x1)), heads: pick(/^notehead/),
  };
}

describe.each(WIDTHS)('trill line at %i px', (width) => {
  test('stops before the next note when the stop stands on that note', () => {
    const { end, heads } = read(song(voice([trill('A4', '1/2'), n('B4', '1/4', { trillLine: 'stop' }), n('B4', '1/4')])), width);
    const gap = (heads[1].x0 - end) / SP;
    expect(gap).toBeGreaterThan(0.3);
    expect(gap).toBeLessThan(1.6);
  });

  test('runs over a note that is tied to the trilled one', () => {
    const { end, heads } = read(song(voice([trill('A4', '1/2', { tie: 'start' }), n('A4', '1/4', { tie: 'stop', trillLine: 'stop' }), n('B4', '1/4')])), width);
    expect(end).toBeGreaterThan(heads[1].x1);
    expect((heads[2].x0 - end) / SP).toBeGreaterThan(0.3);
  });

  test('stops before a rest that holds the stop', () => {
    const { end, pick } = read(song(voice([trill('A4', '1/2'), { rest: true, length: '1/4', trillLine: 'stop' }, n('B4', '1/4')])), width);
    expect((pick(/^rest/)[0].x0 - end) / SP).toBeGreaterThan(0.3);
  });

  test('stops at the barline, level with its sign, whatever the next bar begins with', () => {
    const graces = ['E5', 'F5'].map((pitch) => ({ pitch, length: '1/16' }));
    const { end, barline, waves, pick } = read(song(voice([n('B4', '1/2'), trill('D5', '1/2', { trillLine: ['start', 'stop'] }), n('D5', '1/1', { grace: graces })])), width);
    expect(end).toBeLessThanOrEqual(barline);
    expect((barline - end) / SP).toBeLessThan(1.4);
    const [sign] = pick(/^ornamentTrill$/);
    expect(waves[0].y0).toBeGreaterThan(sign.y0);
    expect(waves[0].y1).toBeLessThan(sign.y1);
  });

  test('a short trill still has room for its line', () => {
    const { waves, barline, end } = read(song(voice([n('B4', '1/2'), n('B4', '1/4'), n('B4', '1/8', { dotted: true }), trill('B4', '1/16', { trillLine: ['start', 'stop'] })])), width);
    expect(waves.length).toBeGreaterThan(0);
    expect(end).toBeLessThanOrEqual(barline);
  });

  test('two trills in a row do not touch', () => {
    const { waves, pick } = read(song(voice([trill('F5', '1/2'), n('D5', '1/2', { ornament: 'trill', trillLine: ['stop', 'start', 'stop'] })])), width);
    const signs = pick(/^ornamentTrill$/);
    waves.forEach((w) => signs.forEach((s) => expect(w.x0 < s.x1 && s.x0 < w.x1).toBe(false)));
    signs.forEach((s, i) => {
      const own = waves.filter((w) => w.x0 > s.x1 && !(signs[i + 1] && w.x0 > signs[i + 1].x0));
      expect(own.length).toBeGreaterThan(0);
      own.forEach((w) => { expect(w.y0).toBeGreaterThan(s.y0); expect(w.y1).toBeLessThan(s.y1); });
    });
  });
});

describe('augmentation dots', () => {
  const dotted = (pitch, extra = {}) => song(voice([n(pitch, '1/8', { dotted: true, ...extra }), { rest: true, length: '1/16' }, { rest: true, length: '1/4' }, { rest: true, length: '1/2' }]));
  const dotGap = (source) => { const { heads, pick } = read(source); return (pick(/^dot$/)[0].x0 - heads[0].x1) / SP; };

  test('stand one space farther out beside the flag of an up-stem', () => {
    const flagged = dotGap(dotted('F4'));
    const plain = dotGap(dotted('F5'));
    expect(plain).toBeCloseTo(0.35, 1);
    expect(flagged - plain).toBeCloseTo(1, 1);
  });

  test('keep that distance at cue size', () => {
    const { heads, pick } = read(dotted('F4', { cue: true }));
    const flag = pick(/^flag/)[0];
    expect(pick(/^dot$/)[0].x0).toBeGreaterThan(flag.x + 24.4 * 0.75);
    expect(pick(/^dot$/)[0].x0 - heads[0].x1).toBeLessThan(1.35 * SP);
  });

  test.each([240, 1000])('the next note leaves room for them at %i px', (width) => {
    const pair = [n('F4', '1/8', { dotted: true }), n('F4', '1/4')];
    const { heads, pick } = read(song(voice([...pair, ...pair, { rest: true, length: '1/8' }])), width);
    const flags = pick(/^flag8thUp$/);
    const dots = pick(/^dot$/);
    expect(flags).toHaveLength(2);
    dots.forEach((d, i) => {
      expect(d.x0).toBeGreaterThan(flags[i].x + 24.4);
      expect(heads[2 * i + 1].x0).toBeGreaterThan(d.x1);
    });
  });

  // An outer tie passes over the dots (rule ties); one between the notes starts after them.
  test('ties from a flagged chord never touch its dots', () => {
    const chord = (length, extra) => ['E4', 'G4', 'B4'].map((pitch) => n(pitch, length, extra));
    const source = song(voice([chord('1/8', { dotted: true, tie: 'start' }), chord('1/4', { tie: 'stop' }), { rest: true, length: '1/16' }, { rest: true, length: '1/2' }]));
    const { body } = new ScoreRenderer().setSong(source).layout(1000);
    const ties = [...body.matchAll(/class="tie" d="M([\d.-]+) ([\d.-]+)C([\d. -]+)/g)].map((m) => [m[1], m[2], ...m[3].trim().split(' ')].map(Number)).sort((p, q) => p[1] - q[1]);
    const dots = read(source).pick(/^dot$/);
    expect(ties).toHaveLength(3);
    expect(dots).toHaveLength(3);
    expect(ties[1][0]).toBeGreaterThan(dots[0].x1);
    expect(ties[2][0]).toBeLessThan(dots[0].x0); // the lowest one starts by its head, as from a single note
    for (const [x0, y0, x1, y1, x2, y2, x3, y3] of ties) {
      for (let i = 0; i <= 40; i += 1) {
        const [t, m] = [i / 40, 1 - i / 40];
        const at = (a, b, c, d) => m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
        const [x, y] = [at(x0, x1, x2, x3), at(y0, y1, y2, y3)];
        dots.forEach((d) => expect(x > d.x0 - 1 && x < d.x1 + 1 && y > d.y0 - 1 && y < d.y1 + 1).toBe(false));
      }
    }
  });
});

test('a mark given twice is drawn once', () => {
  const xml = `<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type>
    <notations><articulations><tenuto/><tenuto/></articulations></notations></note></measure></part></score-partwise>`;
  expect(read(importMusicXml(xml).song).pick(/^tenuto/)).toHaveLength(1);
  const grace = { pitch: 'D5', length: '1/8', articulation: ['tenuto', 'tenuto'] };
  expect(read(song(voice([n('C5', '1/1', { grace })]))).pick(/^tenuto/)).toHaveLength(1);
});

test.each([
  ['Caleb Hugo', 'arr. Caleb Hugo'],
  ['arr. Caleb Hugo', 'arr. Caleb Hugo'],
  ['Arr. Caleb Hugo', 'Arr. Caleb Hugo'],
  ['Arranged by Caleb Hugo', 'Arranged by Caleb Hugo'],
  ['Arrieta', 'arr. Arrieta'],
])('the arranger "%s" is credited as "%s"', (arranger, shown) => {
  const { body } = new ScoreRenderer({ title: true }).setSong({ ...song(voice([n('C5', '1/1')])), title: 'Song', arranger }).layout(1000);
  expect(body).toContain(`>${shown}</text>`);
});

describe.each(WIDTHS)('a trill over other marks at %i px', (width) => {
  const level = ({ pick, waves }) => {
    const [sign] = pick(/^ornamentTrill$/);
    expect(waves[0].y0).toBeGreaterThan(sign.y0);
    expect(waves[0].y1).toBeLessThan(sign.y1);
    return sign;
  };

  test('sign and line stay level when only the line has something under it', () => {
    level(read(song(voice([trill('A4', '1/2', { tie: 'start' }), n('A4', '1/2', { tie: 'stop', articulation: 'fermata', trillLine: 'stop' })])), width));
    level(read(song(voice([trill('C5', '1/2'), n('A5', '1/2', { grace: ['E6', 'F6'].map((pitch) => ({ pitch, length: '1/16' })) })])), width));
  });

  test('stands over the fermata of its own note', () => {
    const seen = read(song(voice([trill('B4', '1/1', { articulation: 'fermata' })])), width);
    expect(level(seen).y1).toBeLessThan(seen.pick(/^fermata/)[0].y0);
  });
});
