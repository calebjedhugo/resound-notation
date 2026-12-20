/** @jest-environment jsdom */

/**
 * Mid-piece time-signature changes (SPEC-time-signature-changes.md).
 *
 * An inline `{ timeSignature: [beats, beatType] }` marker at a measure
 * boundary changes the meter from that measure on. Rendered through the
 * real NotationRenderer: barlines follow the changing measure lengths, the
 * new signature is drawn after its barline (mid-system) or in the prelude
 * (system start) with a courtesy signature closing the previous system,
 * beaming and accidental memory follow the current meter, and bad markers
 * throw.
 */

import { NotationRenderer } from './NotationRenderer.js';
import {
  buildMeterMap,
  rebaseMeterMap,
  measureStartBeat,
  measureIndexAt,
  isMeasureBoundary,
  measureFillLength,
  meterAtMeasure,
  meterChangeAtMeasure,
} from './lib/measureGrid.js';
import { sliceVoiceByMeasure } from './lib/sliceVoiceByMeasure.js';
import { computeBeamGroups } from './lib/beaming.js';

const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const ts = (b, t) => ({ timeSignature: [b, t] });
const quarters = (count, pitch = 'B4') => Array.from({ length: count }, () => n(pitch, '1/4'));
const eighths = (count, pitch = 'B4') => Array.from({ length: count }, () => n(pitch, '1/8'));

function renderSong(song, width = 3000) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const renderer = new NotationRenderer({ container, width });
  const warn = console.warn;
  console.warn = () => {};
  try {
    renderer.render(song);
  } finally {
    console.warn = warn;
  }
  return {
    svg: container.querySelector('svg'),
    cleanup() {
      renderer.clear();
      container.remove();
    },
  };
}

function translateX(el) {
  const m = /translate\(\s*([-\d.]+)/.exec(el.getAttribute('transform') || '');
  return m ? parseFloat(m[1]) : null;
}

const barXs = (scope) => [...scope.querySelectorAll('.bar-line line')]
  .map((l) => parseFloat(l.getAttribute('x1')))
  .sort((a, b) => a - b);

const noteGroups = (scope) => [...scope.querySelectorAll('.note')]
  .filter((g) => !g.closest('.grace-note'));

// 5/4 | 6/4 | 7/4 | 4/4 — one quarter-note measure each, two voices.
const twoVoiceSong = () => ({
  voices: [
    {
      id: 'vn',
      clef: 'treble',
      timeSignature: [5, 4],
      notes: [
        ...quarters(5, 'D5'),
        ts(6, 4), ...quarters(6, 'E5'),
        ts(7, 4), ...quarters(7, 'F5'),
        ts(4, 4), ...quarters(4, 'G5'),
      ],
    },
    {
      id: 'sx',
      clef: 'treble',
      timeSignature: [5, 4],
      notes: [
        n('B4', '1/1'), n('B4', '1/4'),
        ts(6, 4), n('A4', '1/1'), n('A4', '1/2'),
        { dynamic: 'p' }, ts(7, 4), n('G4', '1/1', { dotted: true }), n('G4', '1/4'),
        ts(4, 4), n('F4', '1/1'),
      ],
    },
  ],
});

describe('meter map (lib/measureGrid.js)', () => {
  const map = buildMeterMap(twoVoiceSong().voices);

  it('builds one segment per meter, at the right beats and measures', () => {
    expect(map.segments.map((s) => [s.startMeasure, s.startBeat, s.timeSignature.join('/')]))
      .toEqual([[0, 0, '5/4'], [1, 5, '6/4'], [2, 11, '7/4'], [3, 18, '4/4']]);
  });

  it('routes the grid helpers through the map', () => {
    expect([0, 1, 2, 3, 4].map((m) => measureStartBeat(m, map))).toEqual([0, 5, 11, 18, 22]);
    expect([0, 4.9, 5, 10.9, 11, 18, 21.9, 22].map((b) => measureIndexAt(b, map)))
      .toEqual([0, 0, 1, 1, 2, 3, 3, 4]);
    expect([5, 11, 18, 22].every((b) => isMeasureBoundary(b, map))).toBe(true);
    expect([4, 6, 12, 20].some((b) => isMeasureBoundary(b, map))).toBe(false);
    expect([0, 1, 2, 3].map((m) => measureFillLength(m, map))).toEqual([5, 6, 7, 4]);
    expect(meterAtMeasure(map, 2)).toEqual([7, 4]);
    expect(meterChangeAtMeasure(map, 2)).toEqual([7, 4]);
    expect(meterChangeAtMeasure(map, 0)).toBeNull();
  });

  it('rebases to a system start: a plain number for one meter, a map otherwise', () => {
    expect(rebaseMeterMap(map, 3)).toBe(4);
    const r = rebaseMeterMap(map, 1);
    expect(r.segments.map((s) => [s.startMeasure, s.startBeat, s.measureLength]))
      .toEqual([[0, 0, 6], [1, 6, 7], [2, 13, 4]]);
  });

  it('returns null without change markers (legacy constant grid)', () => {
    expect(buildMeterMap([{ id: 'a', timeSignature: [4, 4], notes: quarters(8) }])).toBeNull();
  });

  it('honours a pickup: measure 0 is the pickup, changes count from there', () => {
    const p = buildMeterMap([{
      id: 'a',
      timeSignature: [3, 4],
      notes: [n('G4', '1/4'), ...quarters(3), ts(2, 4), ...quarters(2)],
    }], 1);
    expect([0, 1, 2, 3].map((m) => measureStartBeat(m, p))).toEqual([0, 1, 4, 6]);
    expect(measureFillLength(0, p)).toBe(1);
  });

  it('slices measures (markers lead the measure they open)', () => {
    const notes = twoVoiceSong().voices[0].notes;
    const m2 = sliceVoiceByMeasure(notes, map, 2, 2);
    expect(m2[0]).toEqual({ timeSignature: [7, 4] });
    expect(m2.filter((e) => e.pitch).length).toBe(7);
  });
});

describe('rendering meter changes in one system', () => {
  it('puts barlines on the changing grid, shared across both staves', () => {
    const { svg, cleanup } = renderSong(twoVoiceSong());
    try {
      const vn = svg.querySelector('[data-voice-id="vn"]');
      const notes = noteGroups(vn);
      const bars = barXs(vn);
      // Interior boundaries after notes 5, 11, 18 (closing = final barline).
      expect(bars.length).toBe(3);
      const xs = notes.map(translateX);
      expect(bars[0]).toBeGreaterThan(xs[4]);
      expect(bars[0]).toBeLessThan(xs[5]);
      expect(bars[1]).toBeGreaterThan(xs[10]);
      expect(bars[1]).toBeLessThan(xs[11]);
      expect(bars[2]).toBeGreaterThan(xs[17]);
      expect(bars[2]).toBeLessThan(xs[18]);
      expect(barXs(svg.querySelector('[data-voice-id="sx"]'))).toEqual(bars);
      // The downbeats (data-beat) land on the meter-map grid.
      expect([5, 11, 18].map((i) => Number(notes[i].getAttribute('data-beat'))))
        .toEqual([5, 11, 18]);
    } finally {
      cleanup();
    }
  });

  it('draws each new signature right of its barline, left of the downbeat, on every staff', () => {
    const { svg, cleanup } = renderSong(twoVoiceSong());
    try {
      for (const id of ['vn', 'sx']) {
        const staff = svg.querySelector(`[data-voice-id="${id}"]`);
        const changes = [...staff.querySelectorAll('.time-signature-change')];
        expect(changes.map((c) => `${c.getAttribute('data-beats')}/${c.getAttribute('data-beat-value')}`))
          .toEqual(['6/4', '7/4', '4/4']);
        // The opening signature is still the plain prelude one.
        const opening = [...staff.querySelectorAll('.time-signature')]
          .filter((e) => !e.classList.contains('time-signature-change'));
        expect(opening.length).toBe(1);
        expect(opening[0].getAttribute('data-beats')).toBe('5');
        const bars = barXs(staff);
        const firstAfter = (x) => noteGroups(staff).map(translateX).find((nx) => nx > x);
        changes.forEach((c, k) => {
          const cx = translateX(c);
          expect(cx).toBeGreaterThan(bars[k]);
          // Glyph (half width ~17) clears the barline and the next note.
          expect(cx - 17).toBeGreaterThan(bars[k]);
          expect(firstAfter(bars[k]) - (cx + 17)).toBeGreaterThan(20);
        });
      }
    } finally {
      cleanup();
    }
  });

  it('beams by the current meter: 4/4 pairs eighths per quarter, 6/8 in threes', () => {
    const song = {
      timeSignature: [4, 4],
      notes: [...eighths(8), ts(6, 8), ...eighths(6), ts(2, 4), ...eighths(4)],
    };
    const groups = computeBeamGroups(song.notes, song.timeSignature);
    expect(groups.map((g) => g.length)).toEqual([2, 2, 2, 2, 3, 3, 2, 2]);
    const { svg, cleanup } = renderSong(song);
    try {
      const beamGroups = [...svg.querySelectorAll('.beam-group')];
      expect(beamGroups.map((g) => g.querySelectorAll('.note').length))
        .toEqual([2, 2, 2, 2, 3, 3, 2, 2]);
    } finally {
      cleanup();
    }
  });

  it('resets accidental memory at a barline that changes meter', () => {
    const song = {
      timeSignature: [3, 4],
      notes: [
        n('F#4', '1/4'), n('F#4', '1/4'), n('G4', '1/4'),
        ts(2, 4), n('F#4', '1/4'), n('F#4', '1/4'),
      ],
    };
    const { svg, cleanup } = renderSong(song);
    try {
      // One sharp per measure: the second F# of each measure inherits it.
      expect(svg.querySelectorAll('.accidental.sharp').length).toBe(2);
    } finally {
      cleanup();
    }
  });

  it('leaves output untouched when no change marker is present', () => {
    const plain = { timeSignature: [4, 4], notes: [...quarters(8), ...eighths(8)] };
    const a = renderSong(plain);
    const html = a.svg.outerHTML;
    a.cleanup();
    expect(html).not.toContain('time-signature-change');
    expect(html).not.toContain('time-signature-courtesy');
  });
});

describe('meter changes across systems', () => {
  // Six measures of eighths (wide): 3 x 3/4 then 3 x 5/4.
  const wideSong = () => ({
    voices: ['a', 'b'].map((id) => ({
      id,
      clef: 'treble',
      timeSignature: [3, 4],
      notes: [
        ...eighths(18, id === 'a' ? 'D5' : 'G4'),
        ts(5, 4),
        ...eighths(30, id === 'a' ? 'D5' : 'G4'),
      ],
    })),
  });

  function systems(svg) {
    return [...svg.querySelectorAll('[data-voice-id="a"]')].map((g) => ({
      g,
      start: Number(g.getAttribute('data-start-measure')),
      end: Number(g.getAttribute('data-end-measure')),
    }));
  }

  it('breaks only at measure boundaries and prints the new meter at a system start, with a courtesy signature before it', () => {
    // Find a width where the change lands exactly on a system start.
    let found = null;
    for (let width = 600; width <= 2400 && !found; width += 25) {
      const r = renderSong(wideSong(), width);
      const sys = systems(r.svg);
      const k = sys.findIndex((s) => s.start === 3);
      if (k > 0) found = { r, sys, k };
      else r.cleanup();
    }
    expect(found).not.toBeNull();
    const { r, sys, k } = found;
    try {
      // Contiguous measure ranges covering all 6 measures (3 x 3/4 + 3 x 5/4).
      expect(sys[0].start).toBe(0);
      expect(sys[sys.length - 1].end).toBe(5);
      for (let i = 1; i < sys.length; i += 1) expect(sys[i].start).toBe(sys[i - 1].end + 1);

      // The change system: 5/4 in the prelude, no mid-system glyph.
      const opening = sys[k].g.querySelectorAll('.time-signature');
      expect(opening.length).toBe(1);
      expect(opening[0].getAttribute('data-beats')).toBe('5');
      expect(sys[k].g.querySelector('.time-signature-change')).toBeNull();
      // Downbeats of its measures land on 5/4 measure starts.
      const firstNote = noteGroups(sys[k].g)[0];
      expect(Number(firstNote.getAttribute('data-beat'))).toBe(0);

      // The previous system closes with a courtesy 5/4 past its barline.
      const prev = sys[k - 1].g;
      const courtesy = prev.querySelector('.time-signature-courtesy');
      expect(courtesy).not.toBeNull();
      expect(courtesy.getAttribute('data-beats')).toBe('5');
      const lastBar = barXs(prev).pop();
      expect(translateX(courtesy)).toBeGreaterThan(lastBar);
      // Other systems after the change reprint nothing.
      for (let i = k + 1; i < sys.length; i += 1) {
        expect(sys[i].g.querySelectorAll('.time-signature').length).toBe(0);
      }
      // Earlier systems (none but the first) don't print a meter either.
      for (let i = 1; i < k; i += 1) {
        expect(sys[i].g.querySelectorAll('.time-signature').length)
          .toBe(sys[i].g.querySelectorAll('.time-signature-courtesy').length);
      }
    } finally {
      r.cleanup();
    }
  });

  it('counts measures on the changing grid at every width', () => {
    for (const width of [700, 1100, 1700]) {
      const r = renderSong(wideSong(), width);
      try {
        const sys = systems(r.svg);
        expect(sys[sys.length - 1].end).toBe(5);
        // Each system's interior barline count = its measures - 1.
        for (const s of sys) {
          const bars = barXs(s.g).length;
          expect(bars).toBeGreaterThanOrEqual(s.end - s.start);
          expect(bars).toBeLessThanOrEqual(s.end - s.start + 1);
        }
      } finally {
        r.cleanup();
      }
    }
  });
});

describe('validation', () => {
  it('throws when a change marker is not on a measure boundary', () => {
    const song = { timeSignature: [4, 4], notes: [...quarters(3), ts(3, 4), ...quarters(4)] };
    expect(() => renderSong(song)).toThrow(/not on a measure boundary/);
  });

  it('throws when voices disagree on the changes', () => {
    const song = {
      voices: [
        { id: 'a', timeSignature: [4, 4], notes: [...quarters(4), ts(3, 4), ...quarters(3)] },
        { id: 'b', timeSignature: [4, 4], notes: [...quarters(4), ts(2, 4), ...quarters(3)] },
      ],
    };
    expect(() => renderSong(song)).toThrow(/disagree/);
  });

  it('throws when one voice is missing a change the other has', () => {
    const song = {
      voices: [
        { id: 'a', timeSignature: [4, 4], notes: [...quarters(4), ts(3, 4), ...quarters(3)] },
        { id: 'b', timeSignature: [4, 4], notes: quarters(7) },
      ],
    };
    expect(() => renderSong(song)).toThrow(/missing the time-signature change/);
  });

  it('throws on a malformed signature or a marker carrying other keys', () => {
    expect(() => renderSong({ timeSignature: [4, 4], notes: [...quarters(4), ts(3, 5), ...quarters(3)] }))
      .toThrow(/invalid time-signature change/);
    expect(() => renderSong({
      timeSignature: [4, 4],
      notes: [...quarters(4), { timeSignature: [3, 4], dynamic: 'p' }, ...quarters(3)],
    })).toThrow(/must stand alone/);
  });

  it('allows a voice that has already ended to omit later changes', () => {
    const song = {
      voices: [
        { id: 'a', timeSignature: [4, 4], notes: [...quarters(4), ts(3, 4), ...quarters(3)] },
        { id: 'b', timeSignature: [4, 4], notes: quarters(4) },
      ],
    };
    const r = renderSong(song);
    expect(r.svg.querySelectorAll('.time-signature-change').length).toBeGreaterThan(0);
    r.cleanup();
  });
});
