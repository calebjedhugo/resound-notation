/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const SP = 20;
const X_HEIGHT = 0.45; // of the type size
const WIDTHS = [320, 375, 1000];

const words = (text, { placement, offset = 0, weight = 'normal', size = 13 }) => `<direction placement="${placement}"><direction-type><words font-style="italic" font-weight="${weight}" font-size="${size}">${text}</words></direction-type><offset>${offset}</offset></direction>`;
const wedge = (type, { placement, offset = 0 }) => `<direction placement="${placement}"><direction-type><wedge type="${type}"/></direction-type><offset>${offset}</offset></direction>`;
const note = (duration = 4, type = 'quarter') => `<note><pitch><step>A</step><octave>4</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type></note>`;
const xml = (...bars) => `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${b}</measure>`).join('')}</part></score-partwise>`;

const draw = (source, width = 1000) => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer({ measureNumbers: false }).toSvg(importMusicXml(source).song, width);
  const num = (el, name) => Number(el.getAttribute(name));
  const n = [...div.querySelectorAll('text')].find((el) => el.textContent === 'n');
  const hairpin = div.querySelector('.hairpin');
  const [x0, y0, x1, , , y2] = hairpin ? hairpin.getAttribute('d').match(/-?[\d.]+/g).map(Number) : [];
  const size = num(n, 'font-size');
  return { x: num(n, 'x'), end: num(n, 'x') + size / 2, middle: num(n, 'y') - (X_HEIGHT * size) / 2, n, size, hairpin: { x0, x1, axis: (y0 + y2) / 2 } };
};
const near = (gap) => { expect(gap).toBeGreaterThanOrEqual(0.5 * SP - 0.2); expect(gap).toBeLessThanOrEqual(SP + 0.2); };
const onAxis = ({ middle, hairpin }) => expect(Math.abs(middle - hairpin.axis)).toBeLessThan(0.3);

describe.each(['below', 'above'])('an n %s the staff', (placement) => {
  const at = { placement };

  test.each(WIDTHS)('ends a diminuendo, also where it stands up to a beat after it, at %i px', (width) => {
    for (const offset of [0, 1, 3]) {
      const it = draw(xml(wedge('diminuendo', at) + note() + note() + wedge('stop', at) + words('n', { ...at, offset }) + note() + note(), note(16, 'whole')), width);
      near(it.x - it.hairpin.x1);
      onAxis(it);
    }
  });

  test.each(WIDTHS)('starts a crescendo, also one that begins up to a beat after it, at %i px', (width) => {
    for (const offset of [0, 1, 3]) {
      const it = draw(xml(words('n', at) + wedge('crescendo', { ...at, offset }) + note() + note() + note() + wedge('stop', at) + note()), width);
      near(it.hairpin.x0 - it.end);
      onAxis(it);
    }
  });

  test('is set in the type of the file', () => {
    const plain = draw(xml(words('n', at) + note(16, 'whole')));
    expect(plain.n.getAttribute('font-style')).toBe('italic');
    expect(plain.n.getAttribute('font-weight')).toBeNull();
    expect(plain.size).toBeCloseTo((13 / 4.96) * SP, 0);
    const heavy = draw(xml(words('n', { ...at, weight: 'bold', size: 10 }) + note(16, 'whole')));
    expect(heavy.n.getAttribute('font-weight')).toBe('bold');
    expect(heavy.size).toBeCloseTo((10 / 4.96) * SP, 0);
  });
});

test('a hairpin does not reach for an n that is farther than a beat, or behind another dynamic', () => {
  const at = { placement: 'below' };
  const p = '<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>';
  const reach = (after) => { const { x, hairpin } = draw(xml(wedge('diminuendo', at) + note() + wedge('stop', at) + after)); return x - hairpin.x1; };
  expect(reach(note() + note() + words('n', at) + note())).toBeGreaterThan(3 * SP);
  expect(reach(p + note() + words('n', at) + note() + note())).toBeGreaterThan(3 * SP);
});
