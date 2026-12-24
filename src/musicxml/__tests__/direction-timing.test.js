/** @jest-environment jsdom */
import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const DIVISIONS = 322560; // what Finale writes; 13 beats of it no longer fit its offsets
const q = (step, { chord = '', beats = 1, type = 'quarter' } = {}) => `<note>${chord && '<chord/>'}<pitch><step>${step}</step><octave>4</octave></pitch><duration>${beats * DIVISIONS}</duration><voice>1</voice><type>${type}</type></note>`;
const top = (step) => q(step, { chord: 'yes' });
const direction = (type, beats = 0) => `<direction placement="below"><direction-type>${type}</direction-type>${beats ? `<offset>${Math.round(beats * DIVISIONS)}</offset>` : ''}</direction>`;
const wedge = (type, beats) => direction(`<wedge type="${type}"/>`, beats);
const dynamic = (name) => direction(`<dynamics><${name}/></dynamics>`);
const score = (bars, meter = 4) => `<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>${DIVISIONS}</divisions><time><beats>${meter}</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`}${b}</measure>`).join('')}</part></score-partwise>`;
const four = 'CDEF'.split('').map((s) => q(s)).join('');

const BEATS = { '1/1': 4, '1/2': 2, '1/4': 1, '1/8': 0.5 };
/** [name, beat in the piece] of every dynamic, hairpin, line and text in the song. */
function marks(xml) {
  let at = 0;
  const out = [];
  for (const el of importMusicXml(xml).song.voices[0].notes) {
    const lead = Array.isArray(el) ? el[0] : el;
    if (lead.length && !lead.text) at += lead.beats ?? BEATS[lead.length];
    else out.push([lead.dynamic || lead.hairpin || (lead.line && `line ${lead.line}`) || 'text', Math.round((at + (lead.offset || 0)) * 100) / 100]);
  }
  return out;
}

describe('when a direction takes effect', () => {
  test('written between the notes of a chord, it belongs to the chord onset', () => {
    const chord = (inside) => `${q('C')}${inside}${top('E')}`;
    const words = direction('<words>rit.</words>');
    expect(marks(score([`${chord(wedge('crescendo', 0.25) + wedge('stop', 0.75))}${wedge('diminuendo')}${q('D')}${q('E')}${chord(words)}`])))
      .toEqual([['crescendo', 0.25], ['stop', 0.75], ['diminuendo', 1], ['text', 3]]);
  });

  test('after the whole chord, it counts from the end of the chord', () => {
    expect(marks(score([`${q('C')}${top('E')}${wedge('crescendo', 0.5)}${q('D')}${q('E')}${q('F')}`]))).toEqual([['crescendo', 1.5]]);
  });

  test('an offset past the bar end goes on into the next bar', () => {
    const found = marks(score([`${wedge('crescendo')}${four}${wedge('stop', 3)}`, four]));
    expect(found[0]).toEqual(['crescendo', 0]);
    expect(found[1][0]).toBe('stop');
    expect(found[1][1]).toBeGreaterThan(6.7);
    expect(found[1][1]).toBeLessThanOrEqual(7);
  });

  test('just past the barline is the space before the first note, not time', () => {
    expect(marks(score([`${wedge('crescendo')}${four}${wedge('stop', 0.2)}`, four]))[1]).toEqual(['stop', 4]);
  });

  test('a short bar still counts its full length', () => {
    const held = score([four, `${q('C')}${q('D')}${wedge('crescendo', 2)}`, four]);
    expect(marks(held)).toEqual([['crescendo', 6]]);
  });

  test('a mark on a pickup counts the beats before it', () => {
    expect(marks(score([`${q('C')}${dynamic('p').replace('</direction>', `<offset>${2 * DIVISIONS}</offset></direction>`)}`, four]))).toEqual([['p', 0]]);
  });

  test('an offset too long for its field, written as a negative one, is put back', () => {
    const wrapped = 6.75 - 2 ** 22 / DIVISIONS;
    const seven = four + 'GAB'.split('').map((s) => q(s)).join('');
    expect(marks(score([`${wedge('stop', wrapped)}${wedge('crescendo', 1)}${seven}`, seven], 7))).toEqual([['crescendo', 1], ['stop', 6.75]]);
  });

  test('a genuine negative offset stays', () => {
    expect(marks(score([`${q('C')}${q('D')}${q('E')}${wedge('crescendo', -2.5)}${q('F')}`]))).toEqual([['crescendo', 0.5]]);
  });

  test('mf < > on a chord prints in that order', () => {
    const xml = score([`${dynamic('mf')}${q('C', { beats: 2, type: 'half' })}${wedge('crescendo', 0.5)}${wedge('stop', 1.75)}${q('E', { chord: 'yes', beats: 2, type: 'half' })}${wedge('diminuendo')}${q('D')}${q('E')}${wedge('stop')}`]);
    const pins = [...new ScoreRenderer().toSvg(importMusicXml(xml).song, 900).matchAll(/class="hairpin" d="M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)M[\d.]+ ([\d.]+)L[\d.]+ ([\d.]+)/g)].map((m) => m.slice(1).map(Number));
    expect(pins).toHaveLength(2);
    const [first, second] = pins;
    expect(first[4] - first[1]).toBeLessThan(first[5] - first[3]); // <
    expect(second[4] - second[1]).toBeGreaterThan(second[5] - second[3]); // >
    expect(first[2]).toBeLessThan(second[0]);
  });
});
