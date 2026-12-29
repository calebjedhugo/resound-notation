/** Where breath marks and caesuras stand, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import { box, SP } from '../metrics.js';

const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const breath = (pitch, length, extra = {}) => n(pitch, length, { articulation: 'breath', ...extra });
const caesura = (pitch, length, extra = {}) => n(pitch, length, { articulation: 'caesura', ...extra });
const voice = (notes, extra = {}) => ({ clef: 'treble', keySignature: 'C', notes, ...extra });
const song = (...voices) => ({ timeSignature: [4, 4], voices });
const eighths = Array.from({ length: 8 }, () => n('C4', '1/8'));
const times = (count, bar) => Array.from({ length: count }, () => bar).flat();

/** Every line's barlines and staves: glyph ink from left to right, in staff coordinates. */
function lines(source, width = 1000) {
  const { body } = new ScoreRenderer().setSong(source).layout(width);
  expect(body).not.toMatch(/NaN|undefined/);
  return body.split('<g class="system"').slice(1).map((svg) => {
    const drawn = svg.split('<g class="barlines">')[1].split('</g>')[0];
    const barlines = [...drawn.matchAll(/<line x1="([\d.-]+)"[^>]*stroke-width="([\d.]+)"/g)].map((m) => m[1] - m[2] / 2).sort((a, b) => a - b);
    const staves = svg.split('<g class="staff"').slice(1).map((staff) => {
      const ink = [...staff.matchAll(/<use href="#rs-([\w-]+)" (?:x="([\d.-]+)" y="([\d.-]+)"|transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)")/g)]
        .map(([, name, x, y, tx, ty, k = 1]) => {
          const [ox, oy, b] = [Number(x ?? tx), Number(y ?? ty), box(name)];
          return {
            name, x0: ox + b.x0 * k, x1: ox + b.x1 * k, y0: oy + b.y0 * k, y1: oy + b.y1 * k,
          };
        }).sort((a, b) => a.x0 - b.x0);
      const pick = (re) => ink.filter((i) => re.test(i.name));
      return { ink, signs: pick(/^(breathMarkComma|caesura)$/), heads: pick(/^notehead/) };
    });
    return { barlines, staves };
  });
}
const gap = (a, b) => (b.x0 - a.x1) / SP;
const touches = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const barlineAfter = (line, sign) => (line.barlines.find((x) => x > (sign.x0 + sign.x1) / 2) - sign.x1) / SP;

describe.each([375, 1000])('at %i px', (width) => {
  test('at the end of a bar a comma stands a space before the barline', () => {
    const drawn = lines(song(voice(times(6, [n('A4', '1/2'), breath('A4', '1/2')]))), width);
    expect(drawn.flatMap((l) => l.staves[0].signs)).toHaveLength(6);
    drawn.forEach((l) => l.staves[0].signs.forEach((s) => {
      expect(barlineAfter(l, s)).toBeGreaterThan(0.9);
      expect(barlineAfter(l, s)).toBeLessThan(1.3);
    }));
  });

  test('at the end of a bar a caesura stays left of the barline', () => {
    const drawn = lines(song(voice(times(3, [n('A4', '1/2'), caesura('A4', '1/2')]))), width);
    drawn.forEach((l) => l.staves[0].signs.forEach((s) => expect(barlineAfter(l, s)).toBeGreaterThan(0.4)));
    expect(drawn.flatMap((l) => l.staves[0].signs)).toHaveLength(3);
  });

  test('a sign on a tied note comes after the last note of the tie in its bar', () => {
    const drawn = lines(song(voice(times(4, [breath('A4', '1/2', { tie: 'start' }), n('A4', '1/2', { tie: 'stop' })]))), width);
    expect(drawn.flatMap((l) => l.staves[0].signs)).toHaveLength(4);
    drawn.forEach((l) => l.staves[0].signs.forEach((s) => expect(barlineAfter(l, s)).toBeLessThan(1.3)));
    const [first] = lines(song(voice([breath('A4', '1/4', { tie: 'start' }), n('A4', '1/4', { tie: 'stop' }), n('A4', '1/2')])), width)[0].staves;
    expect(first.signs[0].x0).toBeGreaterThan(first.heads[1].x1);
    expect(first.signs[0].x1).toBeLessThan(first.heads[2].x0);
  });

  test.each(['breath', 'caesura'])('a %s after which the staff shows nothing more stands at the barline, however short its note', (articulation) => {
    const [line] = lines(song(voice([n('A4', '1/4', { articulation }), n('A4', '1/2', { hidden: true, dotted: true })]), voice(eighths)), width);
    const [s] = line.staves[0].signs;
    expect(barlineAfter(line, s)).toBeGreaterThan(0.5);
    expect(barlineAfter(line, s)).toBeLessThan(1.3);
  });

  test('inside a bar a caesura stands just before the next ink', () => {
    const drawn = lines(song(voice(times(4, [caesura('A4', '1/4'), n('F#4', '1/4'), caesura('A4', '1/4'), n('A4', '1/4', { grace: [{ pitch: 'B4', length: '1/8', type: 'acciaccatura' }] })]))), width);
    const all = drawn.flatMap((l) => l.staves[0].signs.map((s) => {
      const { ink } = l.staves[0];
      const others = ink.filter((i) => i !== s && !/^dyn/.test(i.name));
      return [gap(others.filter((i) => i.x0 < s.x0).pop(), s), gap(s, others.find((i) => i.x0 > s.x0))];
    }));
    expect(all).toHaveLength(8);
    all.forEach(([before, after]) => {
      expect(before).toBeGreaterThan(0.45);
      expect(after).toBeGreaterThan(0.5);
      expect(after).toBeLessThan(0.8);
    });
  });

  test.each([['1/8', 'F#4'], ['1/4', 'A4'], ['1/2', 'A4']])('a comma after a %s keeps away from both notes, by two spaces if there is room', (length, pitch) => {
    const count = Number(length.slice(2));
    const drawn = lines(song(voice(times(4, times(count / 2, [breath('A4', length), n(pitch, length)])))), width);
    const all = drawn.flatMap((l) => l.staves[0].signs.map((s) => {
      const { ink } = l.staves[0];
      return [gap(ink.filter((i) => i.x0 < s.x0).pop(), s), gap(s, ink.find((i) => i.x0 > s.x0))];
    }));
    expect(all).toHaveLength(2 * count);
    all.forEach(([before, after]) => {
      const room = before + after;
      expect(before).toBeGreaterThan(0.45);
      expect(after).toBeCloseTo(Math.min(2, Math.max(room / 2, Math.min(1, room - 0.5))), 1);
    });
  });

  test('a fermata and its breath stand side by side', () => {
    const drawn = lines(song(voice(times(8, times(4, [breath('D5', '1/8', { articulation: ['fermata', 'breath'] }), n('D5', '1/8', { articulation: 'fermata' })])))), width);
    drawn.forEach((l) => {
      const { ink, signs } = l.staves[0];
      signs.forEach((s) => {
        ink.filter((i) => i !== s).forEach((i) => expect(touches(i, s)).toBe(false));
        expect(s.y1).toBeCloseTo(-0.45 * SP, 0);
        const fermatas = ink.filter((i) => i.name === 'fermataAbove');
        expect(gap(fermatas.filter((i) => i.x0 < s.x0).pop(), s)).toBeGreaterThan(0.4);
        expect(gap(s, fermatas.find((i) => i.x0 > s.x0))).toBeGreaterThan(0.4);
      });
    });
  });
});

const sign = (notes, extra) => {
  const [line] = lines(song(voice(notes, extra), voice(eighths)));
  return { line, ...line.staves[0], s: line.staves[0].signs[0] };
};

test('a comma stands on the staff, a caesura across its top line', () => {
  const comma = sign([breath('A4', '1/2'), n('A4', '1/2')]).s;
  expect(-comma.y1 / SP).toBeGreaterThan(0.4);
  expect(-comma.y1 / SP).toBeLessThan(0.5);
  expect((comma.x1 - comma.x0) / SP).toBeCloseTo(0.73, 1);
  expect((comma.y1 - comma.y0) / SP).toBeCloseTo(1.31, 1);
  const caes = sign([caesura('A4', '1/2'), n('A4', '1/2')]).s;
  expect(caes.y0).toBeLessThan(-0.8 * SP);
  expect(caes.y1).toBeGreaterThan(0.8 * SP);
  // Both rise with a note above the staff.
  const high = sign([breath('C6', '1/2'), n('A4', '1/2')]);
  expect(high.s.y1).toBeLessThan(high.heads[0].y0 - 0.3 * SP);
  const higher = sign([n('A4', '1/2'), caesura('E6', '1/2')]);
  expect(higher.s.y1).toBeLessThan(higher.heads[1].y1 + 2);
});

test.each([
  ['a note in the staff', n('F4', '1/4'), true],
  ['a rest', { length: '1/4' }, true],
  ['a high note', n('E6', '1/4'), false],
  ['an invisible note', n('F4', '1/4', { hidden: true }), false],
])('after a high note a caesura before %s: across the top line %s', (_, next, across) => {
  const { ink, s } = sign([caesura('E6', '1/2', { dotted: true, articulation: ['fermata', 'caesura'] }), next]);
  if (across) {
    expect(s.y0).toBeLessThan(-0.8 * SP);
    expect(s.y1).toBeGreaterThan(0.8 * SP);
  } else expect(s.y1).toBeLessThan(-2 * SP);
  ink.filter((i) => i !== s).forEach((i) => expect(touches(i, s)).toBe(false));
});

describe('a slur over the sign', () => {
  const under = (mark, pitches) => sign(pitches.map((p, i) => n(p, '1/4', { ...(i === 1 && { articulation: mark }), ...(i === 0 && { slur: 'start' }), ...(i === 3 && { slur: 'stop' }) }))).s;
  const alone = (mark, pitches) => sign(pitches.map((p, i) => n(p, '1/4', i === 1 ? { articulation: mark } : {}))).s;

  test('a comma stays where it is under one that is high enough', () => {
    const high = ['C6', 'E5', 'E5', 'C6'];
    expect(under('breath', high).y1).toBeCloseTo(alone('breath', high).y1, 1);
  });

  test('a comma beside a high note sinks to keep clear of it', () => {
    const top = ['B5', 'D6', 'C5', 'C5'];
    const s = under('breath', top);
    expect(s.y1).toBeGreaterThan(alone('breath', top).y1 + 2);
    expect(s.y1).toBeLessThan(0);
  });

  test('a comma without room under it stands above it', () => {
    const low = ['C5', 'C5', 'C5', 'C5'];
    expect(under('breath', low).y1).toBeLessThan(alone('breath', low).y1 - 10);
  });

  test('a caesura stands above it', () => {
    const low = ['E5', 'E5', 'E5', 'E5'];
    expect(under('caesura', low).y1).toBeLessThan(alone('caesura', low).y1 - 10);
  });
});

test('a breath comes after the graces that close its note', () => {
  const { line, ink, s } = sign([breath('E5', '1/1', { graceAfter: [{ pitch: 'D5', length: '1/16' }, { pitch: 'C5', length: '1/16' }] })]);
  const graces = ink.filter((i) => /^notehead/.test(i.name)).slice(1);
  expect(graces).toHaveLength(2);
  expect(gap(graces[1], s)).toBeGreaterThan(0.4);
  expect(barlineAfter(line, s)).toBeGreaterThan(0.9);
});

test('a breath on the first note of a tremolo pair comes after both', () => {
  const { heads, s } = sign([breath('E5', '1/4', { tremolo: { type: 'start', strokes: 3 } }), n('G5', '1/4', { tremolo: { type: 'stop', strokes: 3 } }), n('A4', '1/2')]);
  expect(s.x0).toBeGreaterThan(heads[1].x1);
  expect(s.x1).toBeLessThan(heads[2].x0);
});

test('two voices that breathe together share one comma', () => {
  const [line] = lines(song(voice([breath('E5', '1/2'), n('E5', '1/2')], { staff: 1 }), voice([breath('F4', '1/2'), n('F4', '1/2')], { staff: 1 })));
  expect(line.staves).toHaveLength(1);
  expect(line.staves[0].signs).toHaveLength(1);
});

test('a whole-bar rest keeps its caesura inside the bar', () => {
  const { line, ink, s } = sign([{ length: '1/1', fullMeasure: true, articulation: ['fermata', 'caesura'] }]);
  ink.filter((i) => i !== s).forEach((i) => expect(touches(i, s)).toBe(false));
  expect(barlineAfter(line, s)).toBeGreaterThan(0.4);
  expect(barlineAfter(line, s)).toBeLessThan(1);
});

test('imported signs before a new key stay in their own bar', () => {
  const note = (extra = '') => `<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>${extra}</note>`;
  const sig = (fifths, more = '') => `<attributes><divisions>1</divisions><key><fifths>${fifths}</fifths></key>${more}</attributes>`;
  const mark = '<notations><fermata/><articulations><caesura/></articulations></notations>';
  const xml = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">
    <measure number="1">${sig(3, '<time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef>')}${note()}${note(mark)}<barline location="right"><bar-style>light-light</bar-style></barline></measure>
    <measure number="2">${sig(-4)}${note()}${note()}</measure></part></score-partwise>`;
  const [line] = lines(importMusicXml(xml).song);
  const { signs: [s], heads } = line.staves[0];
  expect(s.x0).toBeGreaterThan(heads[1].x1);
  expect(barlineAfter(line, s)).toBeGreaterThan(0.4);
  expect(barlineAfter(line, s)).toBeLessThan(1);
});

describe('two fermatas at a note with a caesura', () => {
  const held = (articulation) => [{ text: 'long', placement: 'above' }, { text: '*', placement: 'above' }, caesura('A4', '1/2', { articulation }), n('A4', '1/2')];
  test('the second stands over the caesura, clear of the first and of the next note', () => {
    const { ink, s, heads } = sign(held(['fermata', 'fermata', 'caesura']));
    const fermatas = ink.filter((i) => i.name === 'fermataAbove');
    expect(fermatas).toHaveLength(2);
    expect(fermatas[0].x1).toBeLessThan(fermatas[1].x0);
    expect(fermatas[1].x0 + fermatas[1].x1).toBeCloseTo(s.x0 + s.x1, 0);
    expect(fermatas[1].y1).toBeLessThan(s.y0);
    expect(heads[1].x0).toBeGreaterThan(fermatas[1].x1);
  });

  test('one fermata stays with the note', () => {
    const { ink, s } = sign(held(['fermata', 'caesura']));
    const fermatas = ink.filter((i) => i.name === 'fermataAbove');
    expect(fermatas).toHaveLength(1);
    expect(fermatas[0].x1).toBeLessThan(s.x1);
  });
});
