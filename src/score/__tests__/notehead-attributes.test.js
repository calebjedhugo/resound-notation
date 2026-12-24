/** @jest-environment jsdom */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';

const note = (step, octave, type, duration, rest = '', before = '') => `<note>${before}<pitch><step>${step}</step><octave>${octave}</octave></pitch>${duration ? `<duration>${duration}</duration>` : ''}<voice>1</voice><type>${type}</type>${rest}</note>`;
const head = (attributes) => `<notehead ${attributes}>normal</notehead>`;
const beam = (type) => `<beam number="1">${type}</beam>`;
const songOf = (bar) => importMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${bar}</measure></part></score-partwise>`).song;
const draw = (song, width = 700) => {
  const box = document.createElement('div');
  box.innerHTML = new ScoreRenderer().toSvg(song, width);
  return box;
};
const inOne = (notes) => ({ timeSignature: [4, 4], voices: [{ id: 'v', clef: 'treble', keySignature: 'C', notes }] });

// Width of each glyph used here, in px at 20 px to a space.
const WIDE = { noteheadBlack: 23.6, noteheadHalf: 23.6, sharp: 19.9, accidentalParensLeft: 11.3, accidentalParensRight: 11.3 };
const name = (use) => use.getAttribute('href').replace('#rs-', '');
const heads = (box) => [...box.querySelectorAll('.note-head')].map((u) => name(u).replace('notehead', ''));
/** { x0, x1, y, scale } of a drawn glyph. */
const place = (use) => {
  const at = use.getAttribute('transform');
  const [x, y, scale] = at ? at.match(/translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/).slice(1).map(Number) : [Number(use.getAttribute('x')), Number(use.getAttribute('y')), 1];
  return { x0: x, x1: x + (WIDE[name(use)] || 0) * scale, y, scale };
};
const all = (box, selector) => [...box.querySelectorAll(selector)].map(place);
const pairs = (box) => {
  const p = all(box, '.head-parenthesis');
  return p.filter((_, i) => i % 2 === 0).map((left, i) => ({ left, right: p[2 * i + 1], tall: 39.6 * left.scale }));
};

describe('filled and hollow heads', () => {
  test('the file decides, whatever the note type', () => {
    const song = songOf(note('B', 4, 'eighth', 2, head('filled="no"') + beam('begin')) + note('B', 4, 'eighth', 2, beam('end')) + note('B', 4, 'quarter', 4, head('filled="yes"')));
    expect(heads(draw(song))).toEqual(['Half', 'Black', 'Black']);
    expect(heads(draw(songOf(note('B', 4, 'half', 8, head('filled="yes"')))))).toEqual(['Black']);
  });

  test('each note of a chord has its own', () => {
    const song = songOf(note('G', 4, 'half', 8, head('filled="yes"')) + note('D', 5, 'half', 8, '', '<chord/>'));
    expect(heads(draw(song)).sort()).toEqual(['Black', 'Half']);
  });

  test('grace notes too', () => {
    const song = songOf(note('C', 5, 'eighth', 0, head('filled="no"'), '<grace/>') + note('B', 4, 'half', 8));
    expect(heads(draw(song))).toEqual(['Half', 'Half']);
  });

  test('a hollow and a black head on one pitch stand side by side', () => {
    const two = (filled) => ({ timeSignature: [1, 4], voices: ['up', 'down'].map((stem, i) => ({ id: stem, staff: 's', clef: 'treble', keySignature: 'C', notes: [{ pitch: 'B4', length: '1/4', stem, ...(i ? { filled } : {}) }] })) });
    const xs = (filled) => new Set(all(draw(two(filled)), '.note-head').map((h) => h.x0)).size;
    expect(xs(true)).toBe(1);
    expect(xs(false)).toBe(2);
  });
});

describe('stemless notes in a beam', () => {
  test('the beam runs over them to the last note, but only the others have stems', () => {
    const none = '<stem>none</stem>';
    const bar = (stem) => songOf(note('A', 4, 'eighth', 2, beam('begin')) + note('G', 5, 'eighth', 2, stem + beam('continue')) + note('E', 5, 'eighth', 2, stem + beam('continue')) + note('C', 5, 'eighth', 2, stem + beam('end')));
    const [free, plain] = [draw(bar(none)), draw(bar(''))];
    expect(plain.querySelectorAll('.note-stem')).toHaveLength(4);
    expect(free.querySelectorAll('.note-stem')).toHaveLength(1);
    expect(free.querySelector('.beam').getAttribute('d')).toBe(plain.querySelector('.beam').getAttribute('d'));
  });
});

describe('parentheses round a head', () => {
  const one = (extra) => ({ pitch: 'B4', length: '1/4', headParens: true, ...extra });

  test('come from the file and stand clear of the head', () => {
    const box = draw(songOf(note('B', 4, 'half', 8, head('parentheses="yes"'))));
    const [{ left, right }] = pairs(box);
    const [h] = all(box, '.note-head');
    expect(left.x1).toBeLessThan(h.x0 - 2);
    expect(right.x0).toBeGreaterThan(h.x1 + 2);
    expect(left.y).toBe(h.y);
  });

  test('take in the accidental, ledger line and dot', () => {
    const box = draw(inOne([one({ pitch: 'C#4', accidental: 'show', dotted: true }), { pitch: 'B4', length: '1/4' }]));
    const [{ left, right }] = pairs(box);
    expect(left.x1).toBeLessThan(all(box, '.accidental')[0].x0);
    expect(right.x0).toBeGreaterThan(all(box, '.augmentation-dot')[0].x0 + 8);
  });

  test('notes a fifth apart have a pair each; closer ones share a taller pair', () => {
    const fifth = pairs(draw(inOne([[one({ pitch: 'E4' }), one({ pitch: 'B4' })]])));
    expect(fifth).toHaveLength(2);
    expect(Math.abs(fifth[0].left.y - fifth[1].left.y)).toBeGreaterThan(fifth[0].tall);
    const third = pairs(draw(inOne([[one({ pitch: 'G4' }), one()]])));
    expect(third).toHaveLength(1);
    expect(third[0].tall).toBeGreaterThan(fifth[0].tall + 15);
  });

  test('keep their room however narrow the line', () => {
    const notes = Array.from({ length: 16 }, () => one({ pitch: 'F#4', accidental: 'show', length: '1/16' }));
    for (const width of [200, 375, 1000]) {
      const found = pairs(draw(inOne(notes), width));
      expect(found).toHaveLength(16);
      for (let i = 1; i < 16; i += 1) if (found[i].left.x0 > found[i - 1].left.x0) expect(found[i].left.x0).toBeGreaterThan(found[i - 1].right.x1);
    }
  });

  test('are as small as the grace note, and clear its flag', () => {
    const box = draw(songOf(note('C', 5, 'eighth', 0, `<stem>up</stem>${head('parentheses="yes"')}`, '<grace slash="yes"/>') + note('F', 4, 'half', 8)));
    const [{ left, right }] = pairs(box);
    const [main, grace] = all(box, '.note-head');
    expect(left.scale).toBeLessThan(0.6);
    expect(right.x0).toBeGreaterThan(grace.x1 + 10);
    expect(right.x1).toBeLessThan(main.x0);
  });
});
