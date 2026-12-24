/** @jest-environment jsdom */
import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';
import { box } from '../../score/metrics.js';

const SP = 20;
const z = (more = '') => `<direction><direction-type><symbol>dynamicZ</symbol></direction-type>${more}</direction>`;
const snare = (type, duration, { voice = 1, more = '' } = {}) => `<note><unpitched><display-step>E</display-step><display-octave>4</display-octave></unpitched><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>${more}</note>`;
const pause = (type, duration) => `<note><rest/><duration>${duration}</duration><voice>1</voice><type>${type}</type></note>`;
const score = (bar) => importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>8</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes>${bar}</measure></part></score-partwise>`).song;
const rolls = (song) => song.voices.map((v) => v.notes.filter((n) => n.length).map((n) => n.tremolo));

const num = (el, a) => Number(el.getAttribute(a) || 0);
const draw = (song, width = 700) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song, width);
  const signs = [...div.querySelectorAll('.buzz-roll')].map((el) => {
    const [x, y, k] = el.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
    const b = box('dyn-z');
    return { x: x + ((b.x0 + b.x1) / 2) * k, y0: y + b.y0 * k, y1: y + b.y1 * k };
  });
  const stems = [...div.querySelectorAll('.note-stem')].map((l) => ({ x: num(l, 'x1'), tip: num(l, 'y2') }));
  const head = num(div.querySelector('.note-head'), 'y');
  return { div, signs, stems, head };
};

describe('the z of a buzz roll', () => {
  test('belongs to the note that starts where it is written, and is no text', () => {
    const song = score(`${snare('quarter', 8)}${z()}${snare('quarter', 8)}${pause('half', 16)}`);
    expect(rolls(song)).toEqual([[undefined, 'buzz', undefined]]);
    expect(song.voices[0].notes.some((n) => n.text)).toBe(false);
  });

  test('goes to its own voice where two start together', () => {
    const second = snare('half', 16, { voice: 2 });
    const bar = (voice) => `${z(`<voice>${voice}</voice>`)}${snare('half', 16)}${pause('half', 16)}<backup><duration>32</duration></backup>${second}`;
    expect(rolls(score(bar(1))).map((v) => v[0])).toEqual(['buzz', undefined]);
    expect(rolls(score(bar(2))).map((v) => v[0])).toEqual([undefined, 'buzz']);
  });

  test('an unmeasured tremolo is the same roll', () => {
    const more = '<notations><ornaments><tremolo type="unmeasured">0</tremolo></ornaments></notations>';
    expect(rolls(score(snare('whole', 32, { more })))).toEqual([['buzz']]);
  });

  test('other symbols stay text', () => {
    const song = score(`${z().replace('dynamicZ', 'segno')}${snare('whole', 32)}`);
    expect(rolls(song)).toEqual([[undefined]]);
    expect(song.voices[0].notes.some((n) => n.text)).toBe(true);
  });

  test.each(['whole', 'half', 'quarter', 'eighth', '16th'])('stands on the stem of a %s, clear of head and tip', (type) => {
    const duration = { whole: 32, half: 16, quarter: 8, eighth: 4, '16th': 2 }[type];
    const { signs: [s], stems, head } = draw(score(`${z()}${snare(type, duration)}`));
    const side = Math.sign((s.y0 + s.y1) / 2 - head);
    const [near, far] = side > 0 ? [s.y0, s.y1] : [-s.y1, -s.y0];
    expect((s.y1 - s.y0) / SP).toBeCloseTo(1.42, 1);
    expect((near - side * head) / SP).toBeGreaterThan(0.5 + 0.29);
    if (type === 'whole') { expect(stems).toHaveLength(0); return; }
    expect(s.x).toBeCloseTo(stems[0].x, 0);
    expect((side * stems[0].tip - far) / SP).toBeGreaterThan(0.29);
  });

  test('stands clear of a beam and out of the dynamics', () => {
    const beam = (t) => ({ more: `<beam number="1">${t}</beam>` });
    const { div, signs, stems } = draw(score(`${z()}${snare('eighth', 4, beam('begin'))}${z()}${snare('eighth', 4, beam('end'))}${pause('quarter', 8)}${pause('half', 16)}`));
    expect(signs).toHaveLength(2);
    expect(div.querySelector('.dynamic')).toBeNull();
    const beamEdge = 0.5; // thick
    signs.forEach((s, i) => {
      const gap = stems[i].tip < s.y0 ? s.y0 - stems[i].tip : stems[i].tip - s.y1;
      expect(gap / SP - beamEdge).toBeGreaterThan(0.29);
    });
  });
});
