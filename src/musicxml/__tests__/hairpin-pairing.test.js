/** @jest-environment jsdom */
import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const DIVISIONS = 256;
const q = (step) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${DIVISIONS}</duration><voice>1</voice><type>quarter</type></note>`;
const quarters = (n) => 'CDEFGAB'.slice(0, n).split('').map(q).join('');
const direction = (type, beats) => `<direction placement="below"><direction-type>${type}</direction-type>${beats ? `<offset>${Math.round(beats * DIVISIONS)}</offset>` : ''}</direction>`;
const wedge = (type, beats = 0, number = 1) => direction(`<wedge type="${type}" number="${number}"/>`, beats);
const dynamic = (name, beats = 0) => direction(`<dynamics><${name}/></dynamics>`, beats);
const score = (...bars) => `<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>${DIVISIONS}</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`}${b}</measure>`).join('')}</part></score-partwise>`;

/** Hairpins as { type, x0, x1 }, dynamics as { name, x }, and the x of the barlines, on one line. */
function drawn(xml, width = 1600) {
  const svg = new ScoreRenderer({ lineBreaks: [0] }).toSvg(importMusicXml(xml).song, width);
  const pins = [...svg.matchAll(/class="hairpin" d="M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)M[\d.]+ ([\d.]+)L[\d.]+ ([\d.]+)/g)].map((m) => m.slice(1).map(Number))
    .map(([x0, y0, x1, y1, y2, y3]) => ({ type: y2 - y0 < y3 - y1 ? '<' : '>', x0, x1 }));
  const dynamics = [...svg.matchAll(/class="dynamic" data-dynamic="(\w+)"><use[^>]*? x="([\d.]+)"/g)].map((m) => ({ name: m[1], x: Number(m[2]) }));
  return { pins, dynamics };
}
/** Everything on the dynamics line from left to right, as "f > mp <". */
const line = (xml, width) => {
  const { pins, dynamics } = drawn(xml, width);
  return [...pins.map((p) => [p.x0, p.type]), ...dynamics.map((d) => [d.x, d.name])].sort((a, b) => a[0] - b[0]).map((m) => m[1]).join(' ');
};

describe('which stop belongs to which hairpin', () => {
  test('a stop moved past the next start by its offset still ends its own hairpin', () => {
    const { pins } = drawn(score(
      `${wedge('diminuendo')}${quarters(4)}${wedge('stop', 0.5)}`,
      `${wedge('crescendo')}${quarters(4)}`,
      `${q('C')}${wedge('stop')}${quarters(3)}`,
    ));
    expect(pins.map((p) => p.type)).toEqual(['>', '<']);
    expect(pins[1].x1 - pins[1].x0).toBeGreaterThan(pins[0].x1 - pins[0].x0);
    expect(pins[1].x0).toBeGreaterThan(pins[0].x1);
  });

  test('one that the file holds twice is drawn once', () => {
    const twice = score(`${wedge('crescendo').repeat(2)}${quarters(3)}${wedge('stop').repeat(2)}${q('C')}`, quarters(4));
    const once = score(`${wedge('crescendo')}${quarters(3)}${wedge('stop')}${q('C')}`, quarters(4));
    expect(drawn(twice).pins).toEqual(drawn(once).pins);
  });

  test('without a stop it still ends at the next hairpin', () => {
    const { pins } = drawn(score(`${wedge('crescendo')}${quarters(2)}${wedge('diminuendo')}${q('C')}${wedge('stop')}${q('C')}`, quarters(4)));
    expect(pins.map((p) => p.type)).toEqual(['<', '>']);
    expect(pins[0].x1).toBeLessThan(pins[1].x0);
  });
});

describe('a pickup', () => {
  const half = quarters(2);
  test('a dynamic exactly at its end belongs to its first note', () => {
    const pickup = score(`${half}${dynamic('pp')}${wedge('crescendo', 0.9)}`, `${quarters(4)}${wedge('stop')}`);
    for (const width of [375, 1000]) expect(line(pickup, width)).toBe('pp <');
  });

  test('a stop exactly at its end stays there', () => {
    const { pins } = drawn(score(`${wedge('crescendo')}${half}${wedge('stop')}`, quarters(4)));
    expect(pins).toHaveLength(1);
    expect(pins[0].x1 - pins[0].x0).toBeGreaterThan(40);
  });
});

describe('hairpins that the end of a short bar cuts off', () => {
  test('without any length left they run from dynamic to dynamic', () => {
    const bars = score(
      quarters(4),
      `${dynamic('mp')}${q('C')}${dynamic('f')}${q('D')}${wedge('diminuendo', 0.2)}${wedge('stop', 1.9)}${wedge('crescendo', 2)}${wedge('stop', 2)}`,
      `${dynamic('mp')}${quarters(4)}`,
      `${dynamic('ff')}${quarters(4)}`,
    );
    for (const width of [375, 1000]) expect(line(bars, width)).toBe('mp f > mp < ff');
  });

  test('two that were cut off at one point meet at the dynamic inside the second', () => {
    const bars = score(
      quarters(4),
      `${dynamic('f')}${wedge('diminuendo', 0.5)}${quarters(3)}${wedge('stop', 1)}${wedge('crescendo', 1)}`,
      quarters(4),
      `${dynamic('mp')}${quarters(3)}${wedge('stop')}${q('C')}`,
    );
    for (const width of [375, 1000]) expect(line(bars, width)).toBe('f > mp <');
  });

  test('with no dynamic inside, the second starts at the barline', () => {
    const { pins } = drawn(score(quarters(4), `${dynamic('mp')}${quarters(3)}${wedge('crescendo', 1)}`, quarters(4), `${wedge('stop')}${dynamic('ff')}${quarters(4)}`));
    expect(pins).toHaveLength(1);
    expect(pins[0].x1 - pins[0].x0).toBeGreaterThan(200);
  });
});
