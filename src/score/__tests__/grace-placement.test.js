/** Where grace notes stand, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box, SP } from '../metrics.js';

const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const g = (pitch, extra = {}) => ({ pitch, length: '1/16', ...extra });
const slashed = (pitch) => ({ pitch, length: '1/8', type: 'acciaccatura' });
const rest = (length, extra = {}) => ({ length, ...extra });
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices });

/** Every line's staves: glyph ink and beams, left to right, and the barlines' ink. */
function lines(source, width = 1000) {
  const { body } = new ScoreRenderer().setSong(source).layout(width);
  expect(body).not.toMatch(/NaN|undefined/);
  return body.split('<g class="system"').slice(1).map((svg) => {
    const drawn = svg.split('<g class="barlines">')[1].split('</g>')[0];
    const barlines = [...drawn.matchAll(/<line x1="([\d.-]+)"[^>]*stroke-width="([\d.]+)"/g)].map((m) => m[1] - m[2] / 2).sort((a, b) => a - b);
    const staves = svg.split('<g class="staff"').slice(1).map((staff) => {
      const ink = [...staff.matchAll(/<use href="#rs-([\w-]+)" (?:x="([\d.-]+)" y="([\d.-]+)"|transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)")([^>]*)/g)]
        .map(([, name, x, y, tx, ty, k = 1, rest_]) => {
          const [ox, oy, b] = [Number(x ?? tx), Number(y ?? ty), box(name)];
          return {
            name, grace: / grace"/.test(rest_), x0: ox + b.x0 * k, x1: ox + b.x1 * k, y0: oy + b.y0 * k, y1: oy + b.y1 * k,
          };
        }).sort((a, b) => a.x0 - b.x0);
      return {
        ink, graces: ink.filter((i) => i.grace), heads: ink.filter((i) => /^notehead/.test(i.name) && !i.grace), rests: ink.filter((i) => /^rest/.test(i.name)), beams: (staff.match(/class="beam"/g) || []).length,
      };
    });
    return { barlines, staves };
  });
}
const gap = (a, b) => (b.x0 - a.x1) / SP;

describe.each([375, 1000])('at %i px', (width) => {
  const eighths = Array.from({ length: 8 }, () => n('C4', '1/8'));

  test('graces before a rest are drawn, close to it', () => {
    const [{ staves: [top] }] = lines(song(voice([n('E5', '1/2'), rest('1/2', { grace: [slashed('F5')] })]), voice(eighths)), width);
    expect(top.graces).toHaveLength(1);
    expect(gap(top.graces[0], top.rests[0])).toBeGreaterThan(1);
    expect(gap(top.graces[0], top.rests[0])).toBeLessThan(1.8);
    expect(gap(top.heads[0], top.graces[0])).toBeGreaterThan(3);
  });

  test('closing graces of a long note stand before the barline', () => {
    const bar = [n('E5', '1/1', { graceAfter: [g('E5'), g('D5'), g('C5')] })];
    for (const { barlines, staves: [top] } of lines(song(voice([...bar, ...bar, ...bar]), voice([...eighths, ...eighths, ...eighths])), width)) {
      top.heads.forEach((head, i) => {
        const mine = top.graces.slice(i * 3, i * 3 + 3);
        const bl = barlines.find((x) => x > head.x1);
        expect((bl - mine[2].x1) / SP).toBeGreaterThan(0.6);
        expect((bl - mine[2].x1) / SP).toBeLessThan(1);
        expect(gap(head, mine[0])).toBeGreaterThan(3);
      });
    }
  });

  test('closing graces inside a bar stand before the next note', () => {
    const [{ staves: [top] }] = lines(song(voice([n('E5', '1/2', { graceAfter: [g('D5'), g('C5')] }), n('B4', '1/2')]), voice(eighths)), width);
    expect(gap(top.graces[1], top.heads[1])).toBeGreaterThan(0.4);
    expect(gap(top.graces[1], top.heads[1])).toBeLessThan(0.8);
  });

  test('graces on an invisible rest are drawn', () => {
    const [{ barlines, staves: [top] }] = lines(song(voice([n('E5', '1/2'), rest('1/2', { hidden: true, graceAfter: [slashed('F5')] })]), voice(eighths)), width);
    expect(top.graces).toHaveLength(1);
    expect((barlines.find((x) => x > top.graces[0].x1) - top.graces[0].x1) / SP).toBeLessThan(1.8);
  });

  test('graces around a whole-bar rest keep clear of it', () => {
    const bar = rest('1/1', { fullMeasure: true, grace: [g('C5')], graceAfter: [g('E5'), g('D5'), g('C5')] });
    const drawn = lines(song(voice([bar, bar, bar, bar, bar, bar])), width).flatMap((l) => l.staves);
    expect(drawn.flatMap((s) => s.graces)).toHaveLength(24);
    drawn.forEach((s) => s.rests.forEach((r) => s.graces.forEach((q) => { expect(q.x1 < r.x0 - 8 || q.x0 > r.x1 + 8).toBe(true); })));
  });

  test('nothing in a crowded line touches a grace note', () => {
    const run = [g('G#5'), g('C6'), g('Eb6'), g('F#5')];
    const bar = [
      n('A5', '1/8', { dotted: true, graceAfter: run }), rest('1/16', { grace: [slashed('G#5')] }),
      n('C#6', '1/4', { grace: run }), n('C6', '1/2', { articulation: 'fermata', grace: [slashed('E6')], graceAfter: [slashed('D6')] })];
    const drawn = lines(song(voice([...bar, ...bar, ...bar, ...bar])), width).flatMap((l) => l.staves);
    expect(drawn.flatMap((s) => s.graces)).toHaveLength(44);
    for (const { ink, graces } of drawn) {
      for (const q of graces) for (const i of ink) if (i !== q) expect(Math.min(i.x1, q.x1) - Math.max(i.x0, q.x0) > 0.5 && Math.min(i.y1, q.y1) - Math.max(i.y0, q.y0) > 0.5).toBe(false);
      const flags = ink.filter((i) => /^flag/.test(i.name) && graces.some((q) => i.x0 > q.x0 && i.x0 < q.x1 + 1));
      for (const f of flags) for (const i of ink) if (/^(notehead|rest|fermata|sharp)/.test(i.name)) expect(Math.min(i.x1, f.x1) - Math.max(i.x0, f.x0) > 0.5 && Math.min(i.y1, f.y1) - Math.max(i.y0, f.y0) > 0.5).toBe(false);
    }
  });
});

test('a flagged grace leaves more room than a beamed one, and ledger lines add their own', () => {
  const drawn = (grace) => { const [{ staves: [s] }] = lines(song(voice([n('C5', '1/2'), n('C5', '1/2', { grace })]))); return s; };
  const last = (grace) => { const s = drawn(grace); return gap(s.graces[s.graces.length - 1], s.heads[1]); };
  expect(last([slashed('D5')])).toBeCloseTo(1.4, 1);
  expect(last([g('D5'), g('E5')])).toBeCloseTo(0.55, 1);
  const inner = (...pitches) => { const s = drawn(pitches.map((p) => g(p))); return gap(s.graces[0], s.graces[1]); };
  expect(inner('A5', 'B5')).toBeGreaterThan(inner('D5', 'E5') + 0.3);
});

test('graces beam in the groups the song marks, else all together', () => {
  const marks = ['start', 'continue', 'end', 'start', 'end'];
  const run = (marked) => marks.map((beam, i) => g('CDEFG'[i] + 5, marked ? { beam } : {}));
  const beams = (grace) => lines(song(voice([n('C5', '1/1', { grace })])))[0].staves[0].beams;
  expect(beams(run(false))).toBe(2); // two strokes of one beam
  expect(beams(run(true))).toBe(4);
});

test('room for graces opens the gaps under them evenly', () => {
  const sixteenths = Array.from({ length: 16 }, () => n('C5', '1/16'));
  const run = Array.from({ length: 9 }, () => g('D5'));
  const [{ staves: [, low] }] = lines(song(voice([n('E5', '1/4', { graceAfter: run }), rest('1/4'), rest('1/2')]), voice(sixteenths)), 500);
  const steps = [0, 1, 2, 3].map((i) => low.heads[i + 1].x0 - low.heads[i].x0);
  expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(2);
});

test('a slur between two graces of a rest joins them', () => {
  const slurs = (type) => ({ slurs: [{ type, id: 1 }] });
  const { body } = new ScoreRenderer().setSong(song(voice([n('E5', '1/2'), rest('1/2', { grace: [g('F5', slurs('start')), g('D5'), g('C5', slurs('stop'))] })]))).layout(800);
  expect(body.match(/class="slur"/g)).toHaveLength(1);
});

test('MusicXML graces keep their beam groups; hidden ones are not drawn', () => {
  const grace = (step, beam, attrs = '') => `<note${attrs}><grace/><pitch><step>${step}</step><octave>5</octave></pitch><voice>1</voice><type>16th</type>${beam ? `<beam number="1">${beam}</beam><beam number="2">${beam}</beam>` : ''}</note>`;
  const whole = '<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>';
  const xml = `<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    ${whole}${grace('E', 'begin')}${grace('D', 'end')}${grace('C', 'begin')}${grace('D', 'end')}</measure>
    <measure number="2">${whole}${grace('D', '', ' print-object="no"')}</measure></part></score-partwise>`;
  const { song: read } = importMusicXml(xml);
  const [{ staves: [s] }] = lines(read);
  expect(s.graces).toHaveLength(4);
  expect(s.beams).toBe(4);
});

describe('a beam over graces', () => {
  /** How far its strokes reach up and down, and where the stems of the graces end: at the feet of their flags. */
  const drawn = (notes, width) => {
    const music = { timeSignature: [2, 4], voices: [voice(notes)] };
    const { body } = new ScoreRenderer().setSong(music).layout(width);
    const edges = [...body.matchAll(/class="beam" d="M[-\d.]+ ([-\d.]+)L[-\d.]+ [-\d.]+v([-\d.]+)/g)].flatMap(([, y, thick]) => [Number(y), Number(y) + Number(thick)]);
    const tips = lines(music, width).flatMap(({ staves: [top] }) => top.ink.filter((i) => /^flag/.test(i.name)).map((i) => i.y1));
    return { upper: Math.min(...edges), lower: Math.max(...edges), tips };
  };
  const run = (grace) => Array.from({ length: 8 }, (_, i) => n('E4', '1/16', { stem: 'up', beam: i ? (i === 7 ? 'end' : 'continue') : 'start', ...(i && grace ? { grace: [slashed(grace)] } : {}) }));

  test.each([375, 1000])('moves out by half spaces until they stand free of it, at %i px', (width) => {
    const plain = drawn(run(), width);
    const { upper, lower, tips } = drawn(run('F4'), width);
    expect(tips).toHaveLength(7);
    expect((Math.min(...tips) - lower) / SP).toBeGreaterThan(0.1);
    expect(((plain.upper - upper) / SP) * 2).toBeCloseTo(Math.round(((plain.upper - upper) / SP) * 2));
    expect(upper).toBeLessThan(plain.upper);
  });

  test('stays where it is if they do', () => {
    expect(drawn(run('C4'), 1000).upper).toBe(drawn(run(), 1000).upper);
  });
});
