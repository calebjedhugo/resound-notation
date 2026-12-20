/**
 * THE measure grid (SPEC-pickup-and-barline-lyrics.md JOB B).
 *
 * One home for the beat↔measure mapping, including pickup (anacrusis)
 * support. With an optional `pickupBeats` p (0 = no pickup):
 *   - measure 0 spans beats [0, p)            (the pickup), else [0, L)
 *   - measure m ≥ 1 spans [p + (m-1)·L, p + m·L)
 * Every site that computes measure boundaries — the system breaker, voice
 * slicing, barline emission, shared barlines, accidental memory, beam
 * grouping — derives its arithmetic from these helpers so the whole
 * pipeline shifts together.
 *
 * Mid-piece time-signature changes (SPEC-time-signature-changes.md): the
 * `measureLength` argument of measureStartBeat / measureIndexAt /
 * isMeasureBoundary / measureFillLength may instead be a METER MAP (see
 * buildMeterMap) — a list of constant-meter segments. A map carries its own
 * pickup, so the `pickupBeats` argument is ignored for it. Pieces without
 * change markers never build a map and keep the plain-number arithmetic.
 *
 * With pickupBeats = 0 each helper reduces to the exact floating-point
 * operations the renderer used before pickup support existed, keeping
 * pickup-free output byte-identical.
 *
 * No DOM, no I/O.
 */

import { elementBeats } from './sliceVoiceByMeasure.js';

/**
 * First beat of measure `m`.
 * @param {number} m - measure index (pickup counts as measure 0)
 * @param {number} measureLength - beats per FULL measure
 * @param {number} [pickupBeats=0]
 * @returns {number}
 */
export function measureStartBeat(m, measureLength, pickupBeats = 0) {
  if (isMeterMap(measureLength)) return mapStartBeat(measureLength, m);
  if (!pickupBeats) return m * measureLength;
  return m === 0 ? 0 : pickupBeats + (m - 1) * measureLength;
}

/**
 * Index of the measure containing `beat` (a beat exactly on a boundary
 * belongs to the measure it OPENS). Callers guarantee measureLength > 0.
 * @param {number} beat
 * @param {number} measureLength
 * @param {number} [pickupBeats=0]
 * @returns {number}
 */
export function measureIndexAt(beat, measureLength, pickupBeats = 0) {
  if (isMeterMap(measureLength)) return mapIndexAt(measureLength, beat);
  if (!pickupBeats) return Math.floor((beat + 1e-6) / measureLength);
  if (beat < pickupBeats - 1e-6) return 0;
  return 1 + Math.floor((beat - pickupBeats + 1e-6) / measureLength);
}

/**
 * Is `beat` on a measure boundary (the END of one measure / start of the
 * next)? beat 0 counts as a boundary; callers exclude it where needed.
 * @param {number} beat
 * @param {?number} measureLength
 * @param {number} [pickupBeats=0]
 * @returns {boolean}
 */
export function isMeasureBoundary(beat, measureLength, pickupBeats = 0) {
  if (!measureLength) return false;
  if (isMeterMap(measureLength)) return mapIsBoundary(measureLength, beat);
  const shifted = pickupBeats ? beat - pickupBeats : beat;
  if (pickupBeats && shifted < -1e-6) return false;
  const ratio = shifted / measureLength;
  return Math.abs(ratio - Math.round(ratio)) < 1e-6;
}

/**
 * The number of beats that fill measure `m`: the pickup length for
 * measure 0 when a pickup exists, the full measure length otherwise.
 * @param {number} m
 * @param {number} measureLength
 * @param {number} [pickupBeats=0]
 * @returns {number}
 */
export function measureFillLength(m, measureLength, pickupBeats = 0) {
  if (isMeterMap(measureLength)) return mapFillLength(measureLength, m);
  return m === 0 && pickupBeats ? pickupBeats : measureLength;
}

/**
 * Beat-cursor offset that makes auto-beaming group a pickup against the
 * measure's END (standard engraving: anacrusis beats are counted from the
 * barline backwards). Adding L − p to every beat maps the pickup span
 * [0, p) onto the TAIL [L−p, L) of a virtual full measure and lands every
 * later downbeat on a beat-group boundary. 0 without a pickup.
 * @param {number} measureLength
 * @param {number} [pickupBeats=0]
 * @returns {number}
 */
export function pickupBeamOffset(measureLength, pickupBeats = 0) {
  return pickupBeats ? measureLength - pickupBeats : 0;
}

/**
 * Validate a `pickupBeats` declaration against the piece
 * (SPEC-pickup-and-barline-lyrics.md JOB B):
 *   - 0 < pickupBeats < measure length,
 *   - requires a time signature (measureLength),
 *   - every voice's content must fill the pickup exactly: no sounding
 *     element may straddle the pickup boundary, and no voice may end
 *     before it.
 * Throws on violation; returns undefined when valid.
 *
 * @param {Array<{id?: string, notes: Array}>} voices - parsed voices
 * @param {number} pickupBeats
 * @param {?number} measureLength - beats per full measure (shared)
 */
export function validatePickup(voices, pickupBeats, measureLength) {
  if (typeof pickupBeats !== 'number' || !Number.isFinite(pickupBeats) || pickupBeats <= 0) {
    throw new Error(`pickupBeats must be a positive number of beats; got ${pickupBeats}.`);
  }
  if (!measureLength) {
    throw new Error('pickupBeats requires a timeSignature (unmetered pieces have no measures).');
  }
  if (pickupBeats >= measureLength - 1e-9) {
    throw new Error(
      `pickupBeats (${pickupBeats}) must be shorter than a full measure (${measureLength} beats).`
    );
  }
  for (const voice of voices || []) {
    let beat = 0;
    for (const el of voice.notes || []) {
      const b = elementBeats(el);
      if (b <= 0) continue;
      if (beat < pickupBeats - 1e-6 && beat + b > pickupBeats + 1e-6) {
        throw new Error(
          `Voice "${voice.id}" does not fill the ${pickupBeats}-beat pickup exactly: `
          + `an element spanning beats ${beat}–${beat + b} crosses the pickup boundary.`
        );
      }
      beat += b;
      if (beat >= pickupBeats - 1e-6) break;
    }
    if (beat < pickupBeats - 1e-6) {
      throw new Error(
        `Voice "${voice.id}" does not fill the ${pickupBeats}-beat pickup exactly: `
        + `its content ends at beat ${beat}.`
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Meter map — mid-piece time-signature changes (SPEC-time-signature-changes.md)
// ---------------------------------------------------------------------------

const EPS = 1e-6;

/** Beats (quarter-note units) in one measure of `ts` = [beats, beatType]. */
export function timeSignatureLength(ts) {
  return ts[0] * (4 / ts[1]);
}

/** True when `x` is a meter map built by buildMeterMap / rebaseMeterMap. */
export function isMeterMap(x) {
  return Boolean(x) && typeof x === 'object' && x.kind === 'meterMap';
}

/** Is `el` an inline time-signature change marker `{ timeSignature: [b, t] }`? */
export function isTimeSignatureMarker(el) {
  return Boolean(el) && !Array.isArray(el) && el.timeSignature !== undefined;
}

function validTimeSignature(ts) {
  return Array.isArray(ts) && ts.length === 2
    && Number.isInteger(ts[0]) && ts[0] > 0
    && Number.isInteger(ts[1]) && ts[1] > 0
    && (ts[1] & (ts[1] - 1)) === 0; // power of two
}

function makeMap(segments, pickupBeats) {
  const key = 'meter:' + pickupBeats + ':' + segments
    .map((s) => `${s.startMeasure}@${s.startBeat}=${s.timeSignature.join('/')}`)
    .join(',');
  return Object.freeze({
    kind: 'meterMap',
    pickupBeats,
    segments: Object.freeze(segments.map((s) => Object.freeze({ ...s }))),
    key,
    toString() { return key; },
  });
}

function segmentForMeasure(map, m) {
  const segs = map.segments;
  let seg = segs[0];
  for (let i = 1; i < segs.length; i += 1) {
    if (segs[i].startMeasure <= m) seg = segs[i];
    else break;
  }
  return seg;
}

function segmentForBeat(map, beat) {
  const segs = map.segments;
  let seg = segs[0];
  for (let i = 1; i < segs.length; i += 1) {
    if (segs[i].startBeat <= beat + EPS) seg = segs[i];
    else break;
  }
  return seg;
}

function mapStartBeat(map, m) {
  if (map.pickupBeats && m === 0) return 0;
  const seg = segmentForMeasure(map, m);
  return seg.startBeat + (m - seg.startMeasure) * seg.measureLength;
}

function mapIndexAt(map, beat) {
  if (map.pickupBeats && beat < map.pickupBeats - EPS) return 0;
  const seg = segmentForBeat(map, beat);
  return seg.startMeasure
    + Math.floor((beat - seg.startBeat + EPS) / seg.measureLength);
}

function mapIsBoundary(map, beat) {
  if (map.pickupBeats && beat < map.pickupBeats - EPS) return false;
  const seg = segmentForBeat(map, beat);
  const ratio = (beat - seg.startBeat) / seg.measureLength;
  return Math.abs(ratio - Math.round(ratio)) < EPS;
}

function mapFillLength(map, m) {
  if (map.pickupBeats && m === 0) return map.pickupBeats;
  return segmentForMeasure(map, m).measureLength;
}

/**
 * The time signature in effect in measure `m` (the pickup measure reports
 * the opening meter).
 * @param {object} map - a meter map
 * @param {number} m
 * @returns {[number, number]}
 */
export function meterAtMeasure(map, m) {
  return segmentForMeasure(map, m).timeSignature;
}

/**
 * The NEW time signature that measure `m` opens with, or null when `m`
 * continues the previous meter. Measure 0 never counts as a change (its
 * meter is the opening one, drawn by the normal prelude).
 * @param {?object} map
 * @param {number} m
 * @returns {?[number, number]}
 */
export function meterChangeAtMeasure(map, m) {
  if (!isMeterMap(map) || m <= 0) return null;
  const seg = map.segments.find((s) => s.startMeasure === m);
  return seg && seg.startMeasure > 0 ? seg.timeSignature : null;
}

/**
 * Measures needed to hold `totalBeats` of music on the map's grid.
 * @param {object} map
 * @param {number} totalBeats
 * @returns {number}
 */
export function meterMapMeasureCount(map, totalBeats) {
  if (!(totalBeats > EPS)) return 0;
  return mapIndexAt(map, totalBeats - EPS) + 1;
}

/**
 * Re-express a meter map relative to the start of measure `startMeasure`
 * (beat 0 = that measure's downbeat, measure 0 = that measure) — the frame
 * a system slice is rendered in. Returns a plain measure-length NUMBER when
 * the slice sees a single meter and no pickup (so it takes the legacy
 * arithmetic), else a rebased map.
 * @param {object} map
 * @param {number} startMeasure
 * @returns {number|object}
 */
export function rebaseMeterMap(map, startMeasure) {
  if (startMeasure === 0) {
    if (map.segments.length === 1 && !map.pickupBeats) return map.segments[0].measureLength;
    return map;
  }
  const baseBeat = mapStartBeat(map, startMeasure);
  const first = segmentForMeasure(map, startMeasure);
  const segments = [{
    startMeasure: 0,
    startBeat: 0,
    measureLength: first.measureLength,
    timeSignature: first.timeSignature,
  }];
  for (const s of map.segments) {
    if (s.startMeasure <= startMeasure) continue;
    segments.push({
      ...s,
      startMeasure: s.startMeasure - startMeasure,
      startBeat: s.startBeat - baseBeat,
    });
  }
  if (segments.length === 1) return first.measureLength;
  return makeMap(segments, 0);
}

/**
 * Collect and validate a voice's inline `{ timeSignature: [b, t] }` change
 * markers. Each must sit on a measure boundary of the grid built so far
 * (opening meter + earlier changes + pickup).
 * @returns {Array<{beat:number, measure:number, timeSignature:[number,number]}>}
 */
function collectVoiceChanges(voice, pickupBeats) {
  const changes = [];
  const opening = voice.timeSignature;
  let segments = null;
  let beat = 0;
  for (const el of voice.notes || []) {
    if (isTimeSignatureMarker(el)) {
      const ts = el.timeSignature;
      if (!validTimeSignature(ts)) {
        throw new Error(
          `Voice "${voice.id}": invalid time-signature change ${JSON.stringify(ts)} `
          + `at beat ${beat}; expected [beats, beatType] with positive integers and a power-of-two beatType.`
        );
      }
      const extra = Object.keys(el).filter((k) => k !== 'timeSignature');
      if (extra.length) {
        throw new Error(
          `Voice "${voice.id}": a time-signature change marker must stand alone; `
          + `found extra key(s) ${extra.join(', ')} at beat ${beat}.`
        );
      }
      if (!opening) {
        throw new Error(
          `Voice "${voice.id}": time-signature change markers require an opening `
          + 'voice timeSignature (unmetered voices have no measures).'
        );
      }
      if (!segments) {
        segments = [{
          startMeasure: pickupBeats ? 1 : 0,
          startBeat: pickupBeats || 0,
          measureLength: timeSignatureLength(opening),
          timeSignature: opening,
        }];
      }
      const grid = makeMap(segments, pickupBeats || 0);
      const onBoundary = beat < EPS
        ? !pickupBeats
        : mapIsBoundary(grid, beat);
      if (!onBoundary) {
        const m = mapIndexAt(grid, beat);
        throw new Error(
          `Voice "${voice.id}": time-signature change ${ts.join('/')} at beat ${beat} `
          + `is not on a measure boundary (measure ${m} spans beats `
          + `${mapStartBeat(grid, m)}–${mapStartBeat(grid, m) + mapFillLength(grid, m)}).`
        );
      }
      const measure = beat < EPS ? 0 : mapIndexAt(grid, beat);
      const seg = {
        startMeasure: measure,
        startBeat: beat,
        measureLength: timeSignatureLength(ts),
        timeSignature: [ts[0], ts[1]],
      };
      const last = segments[segments.length - 1];
      if (last.startMeasure === measure) segments[segments.length - 1] = seg;
      else segments.push(seg);
      changes.push({ beat, measure, timeSignature: seg.timeSignature });
      continue;
    }
    beat += elementBeats(el);
  }
  return changes;
}

function voiceEndBeat(voice) {
  let beat = 0;
  for (const el of voice.notes || []) beat += elementBeats(el);
  return beat;
}

/**
 * Build THE piece-wide meter map from the voices' inline time-signature
 * change markers, validating them (SPEC-time-signature-changes.md):
 *   - each marker is `{ timeSignature: [beats, beatType] }` and nothing else,
 *   - each sits on a measure boundary,
 *   - every voice carries the same changes at the same beats (a voice whose
 *     content ends before a change may omit it), and voices share the same
 *     opening time signature.
 * Returns null when no voice has a change marker — the caller then keeps
 * the legacy constant-measure-length arithmetic (byte-identical output).
 *
 * @param {Array<{id?: string, timeSignature?: ?[number, number], notes: Array}>} voices
 * @param {number} [pickupBeats=0]
 * @returns {?object} meter map
 */
export function buildMeterMap(voices, pickupBeats = 0) {
  const perVoice = (voices || []).map((v) => collectVoiceChanges(v, pickupBeats));
  if (!perVoice.some((c) => c.length > 0)) return null;

  // Reference = the voice with the most changes (the longest timeline).
  let refIdx = 0;
  perVoice.forEach((c, i) => { if (c.length > perVoice[refIdx].length) refIdx = i; });
  const ref = voices[refIdx];
  const refChanges = perVoice[refIdx];
  const sameTs = (a, b) => Boolean(a) && Boolean(b) && a[0] === b[0] && a[1] === b[1];

  voices.forEach((v, vi) => {
    if (vi === refIdx) return;
    const own = perVoice[vi];
    if (!sameTs(v.timeSignature, ref.timeSignature)) {
      throw new Error(
        `Voices "${ref.id}" and "${v.id}" open in different time signatures `
        + `(${ref.timeSignature ? ref.timeSignature.join('/') : 'none'} vs `
        + `${v.timeSignature ? v.timeSignature.join('/') : 'none'}); a piece with `
        + 'time-signature changes needs one shared meter.'
      );
    }
    const end = voiceEndBeat(v);
    for (let k = 0; k < refChanges.length; k += 1) {
      const want = refChanges[k];
      const got = own[k];
      if (!got) {
        if (want.beat >= end - EPS) break; // voice ended before this change
        throw new Error(
          `Voice "${v.id}" is missing the time-signature change to `
          + `${want.timeSignature.join('/')} at beat ${want.beat} that voice "${ref.id}" has; `
          + 'every voice must carry the same changes at the same beats.'
        );
      }
      if (Math.abs(got.beat - want.beat) > EPS || !sameTs(got.timeSignature, want.timeSignature)) {
        throw new Error(
          `Voices disagree on time-signature changes: "${ref.id}" changes to `
          + `${want.timeSignature.join('/')} at beat ${want.beat} but "${v.id}" changes to `
          + `${got.timeSignature.join('/')} at beat ${got.beat}.`
        );
      }
    }
    if (own.length > refChanges.length) {
      const extra = own[refChanges.length];
      throw new Error(
        `Voice "${v.id}" has a time-signature change to ${extra.timeSignature.join('/')} `
        + `at beat ${extra.beat} that voice "${ref.id}" lacks.`
      );
    }
  });

  const opening = ref.timeSignature;
  const segments = [{
    startMeasure: pickupBeats ? 1 : 0,
    startBeat: pickupBeats || 0,
    measureLength: timeSignatureLength(opening),
    timeSignature: [opening[0], opening[1]],
  }];
  for (const c of refChanges) {
    const seg = {
      startMeasure: c.measure,
      startBeat: c.beat,
      measureLength: timeSignatureLength(c.timeSignature),
      timeSignature: c.timeSignature,
    };
    if (segments[segments.length - 1].startMeasure === c.measure) {
      segments[segments.length - 1] = seg;
    } else {
      segments.push(seg);
    }
  }
  return makeMap(segments, pickupBeats || 0);
}
