/** @jest-environment jsdom */

/**
 * Chords inside a beamable group beam like single notes (resound-fe's
 * first-species-counterpoint gate-2: a second head added to the first
 * eighth of a beamed pair used to drop that beat's beam — the chord drew a
 * bare stem and its partner fell back to a flag). The group's stem
 * direction counts every chord head (the head farthest from the middle
 * line governs), each chord's stem runs from its far head to the beam, and
 * the beam slopes from the beam-side heads of the outer entries.
 */

import { createNotationContext } from './__tests__/helpers/testUtils.js';
import { computeBeamGroups } from './lib/beaming.js';
import { pitchToStaffY } from './lib/notePositions.js';

function translateOf(el) {
  const m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)/.exec(el.getAttribute('transform') || '');
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
}

/** A note's or chord's stem in staff coordinates: {x, y1, y2}. */
function stemOf(entry) {
  const stem = entry.querySelector('.note-stem');
  const t = translateOf(entry);
  return {
    x: t.x + Number(stem.getAttribute('x1')),
    y1: t.y + Number(stem.getAttribute('y1')),
    y2: t.y + Number(stem.getAttribute('y2')),
  };
}

/** The primary beam's far (stem-tip) edge as a line {x1, y1, x2, y2}. */
function primaryBeamTips(beamGroup, stemDown) {
  const d = beamGroup.querySelector('.beam').getAttribute('d');
  const n = d.match(/-?[\d.]+/g).map(Number);
  // M x1 a L x2 b L x2 c L x1 e Z — the far edge is the outer of a/e, b/c
  const pick = stemDown ? Math.max : Math.min;
  return { x1: n[0], y1: pick(n[1], n[7]), x2: n[2], y2: pick(n[3], n[5]) };
}

function beamYAt(line, x) {
  return line.y1 + ((x - line.x1) / (line.x2 - line.x1)) * (line.y2 - line.y1);
}

const stemIsDown = (stem) => stem.y2 > stem.y1;

describe('chords in beam groups', () => {
  let ctx;
  beforeEach(() => {
    ctx = createNotationContext();
  });
  afterEach(() => ctx.cleanup && ctx.cleanup());

  function render(notes, timeSignature = [4, 4]) {
    ctx.render({ timeSignature, voices: [{ id: 'v', clef: 'treble', notes }] });
    return [...ctx.getBeamGroups()];
  }

  it("beams a chord on a beamed pair's first eighth (the designer's gate-2 measure)", () => {
    const groups = render([
      [
        { pitch: 'A4', length: '1/8' },
        { pitch: 'C5', length: '1/8' },
      ],
      { pitch: 'E4', length: '1/8' },
      { pitch: 'F4', length: '1/8' },
      { pitch: 'A4', length: '1/8' },
      { pitch: 'D5', length: '1/8' },
      { pitch: 'E5', length: '1/8' },
      { pitch: 'B4', length: '1/4' },
    ]);
    expect(groups).toHaveLength(3); // every eighth pair keeps its beam
    const [first] = groups;
    expect(first.querySelectorAll('.chord')).toHaveLength(1);
    expect(first.querySelectorAll('.note:not(.chord)')).toHaveLength(1);
    expect(first.querySelectorAll('.beam')).toHaveLength(1);
    // No flags on any beamed entry
    expect(ctx.container.querySelectorAll('.note-flag')).toHaveLength(0);
  });

  it("ends every stem in the group, the chord's included, on the beam", () => {
    const groups = render([
      [
        { pitch: 'A4', length: '1/8' },
        { pitch: 'C5', length: '1/8' },
      ],
      { pitch: 'E4', length: '1/8' },
    ]);
    const [group] = groups;
    const entries = [...group.querySelectorAll('.note')];
    const stems = entries.map(stemOf);
    const down = stemIsDown(stems[0]);
    expect(stems.every((s) => stemIsDown(s) === down)).toBe(true);
    const beam = primaryBeamTips(group, down);
    for (const stem of stems) expect(stem.y2).toBeCloseTo(beamYAt(beam, stem.x), 5);
  });

  it("counts every chord head for the group's stem direction", () => {
    // B4 sits on the middle line; the chord's D4 is the farthest head
    // (below): stems UP, though the chord's top head (A4) alone wouldn't say so
    let [group] = render([
      [
        { pitch: 'D4', length: '1/8' },
        { pitch: 'A4', length: '1/8' },
      ],
      { pitch: 'B4', length: '1/8' },
    ]);
    let stems = [...group.querySelectorAll('.note')].map(stemOf);
    expect(stems.map(stemIsDown)).toEqual([false, false]);

    // The chord's A5 is the farthest head (above): stems DOWN for the
    // G4 beside it too
    [group] = render([
      { pitch: 'G4', length: '1/8' },
      [
        { pitch: 'C5', length: '1/8' },
        { pitch: 'A5', length: '1/8' },
      ],
    ]);
    stems = [...group.querySelectorAll('.note')].map(stemOf);
    expect(stems.map(stemIsDown)).toEqual([true, true]);
  });

  it("runs a chord's stem from its far head and slopes the beam from the beam-side heads", () => {
    // Stems up: the beam follows the TOP heads, G4 rising to C5
    const [group] = render([
      [
        { pitch: 'C4', length: '1/8' },
        { pitch: 'G4', length: '1/8' },
      ],
      [
        { pitch: 'E4', length: '1/8' },
        { pitch: 'C5', length: '1/8' },
      ],
    ]);
    const [a, b] = [...group.querySelectorAll('.chord')].map(stemOf);
    expect(stemIsDown(a)).toBe(false);
    // Each stem starts at its chord's bottom head (within half a space)...
    expect(Math.abs(a.y1 - pitchToStaffY('C4', 'treble'))).toBeLessThan(10);
    expect(Math.abs(b.y1 - pitchToStaffY('E4', 'treble'))).toBeLessThan(10);
    // ...and clears its top head by at least a normal stem's reach
    expect(pitchToStaffY('G4', 'treble') - a.y2).toBeGreaterThanOrEqual(60);
    expect(pitchToStaffY('C5', 'treble') - b.y2).toBeGreaterThanOrEqual(60);
    // The beam rises left to right (a smaller y at the right end), as the
    // top heads do — not flat, and not following the bottom heads' wider leap
    const beam = primaryBeamTips(group, false);
    expect(beam.y2).toBeLessThan(beam.y1);
  });

  it('beams sixteenth chords with their secondary beam', () => {
    const [group] = render([
      [
        { pitch: 'E4', length: '1/16' },
        { pitch: 'G4', length: '1/16' },
      ],
      { pitch: 'A4', length: '1/16' },
      [
        { pitch: 'F4', length: '1/16' },
        { pitch: 'A4', length: '1/16' },
      ],
      { pitch: 'B4', length: '1/16' },
    ]);
    expect(group.querySelectorAll('.note')).toHaveLength(4);
    expect(group.querySelectorAll('.beam')).toHaveLength(2);
  });
});

describe('computeBeamGroups with chords', () => {
  it('groups an eighth chord with the eighths of its beat', () => {
    const notes = [
      [
        { pitch: 'A4', length: '1/8' },
        { pitch: 'C5', length: '1/8' },
      ],
      { pitch: 'E4', length: '1/8' },
      { pitch: 'F4', length: '1/8' },
      [
        { pitch: 'A4', length: '1/8' },
        { pitch: 'D5', length: '1/8' },
      ],
    ];
    expect(computeBeamGroups(notes, [4, 4])).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it('leaves quarter chords, and chords of rests, unbeamed', () => {
    const notes = [
      { pitch: 'C4', length: '1/8' },
      [
        { pitch: 'C4', length: '1/4' },
        { pitch: 'E4', length: '1/4' },
      ],
      { pitch: 'D4', length: '1/8' },
      [{ length: '1/8' }],
      { pitch: 'E4', length: '1/8' },
    ];
    expect(computeBeamGroups(notes, [4, 4])).toEqual([]);
  });
});
