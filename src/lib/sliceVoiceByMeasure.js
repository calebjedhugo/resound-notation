/**
 * Measure-range slicing for a single voice, plus the shared element-model
 * helpers that slicing is built on (`elementBeats`, `MARKER_KEYS`,
 * `isMarker`) — which `lib/measureGrid.js`, `lib/lyricSpacing.js` and
 * `NotationRenderer.js` also consume, so there is one definition of "how
 * long is this element" and "is this element a marker".
 */
import { fractionToBeats, dotFactor } from './durationSymbols.js';

/**
 * Sounding duration (beats) of one voice element: chords take the first
 * length-bearing member, tuplets sum their pro-rated members, markers are 0.
 * Exported for the measure-grid helpers (lib/measureGrid.js).
 */
export function elementBeats(element) {
  return scaledBeats(element, 1);
}

/**
 * `scale` is the product of the enclosing tuplets' normal/actual. A `beats`
 * override is a true duration, so it is never scaled.
 */
function scaledBeats(element, scale) {
  if (!element) return 0;
  if (Array.isArray(element)) {
    const first = element.find((n) => n && n.length);
    return first ? scaledBeats(first, scale) : 0;
  }
  if (element.beats !== undefined) return element.beats;
  if (element.tuplet && Array.isArray(element.notes)) {
    const [actual, normal] = element.tuplet;
    let total = 0;
    for (const inner of element.notes) total += scaledBeats(inner, scale * (normal / actual));
    return total;
  }
  if (element.length && !isMarker(element)) {
    return fractionToBeats(element.length) * dotFactor(element.dotted) * scale;
  }
  return 0;
}

/**
 * THE canonical list of non-sounding inline marker keys, in the order the
 * renderer's `getMarkerType` tests them (first match wins, so the order is
 * part of the contract). A voice element carrying any of these keys occupies
 * no time and attaches to the next sounding note.
 *
 * Exported because this list was previously copy-pasted into three modules
 * (this one, lib/lyricSpacing.js, and NotationRenderer.js) and had already
 * drifted. Note that `tuplet` is deliberately NOT here: it is a marker to the
 * renderer's dispatch (it needs its own render branch) but a SOUNDING element
 * to every beat-walker, so each caller handles it explicitly.
 */
export const MARKER_KEYS = Object.freeze([
  'barline',
  'ending',
  'navigation',
  'timeSignature',
  'tempo',
  'tempoChange',
  'expression',
  'rehearsal',
  'dynamic',
  'hairpin',
  // Score extensions (SPEC-score-format.md)
  'clef',
  'keySignature',
  'text',
  'ottava',
  'line',
  'pedal',
  'staffLines',
  'staffSize',
]);

/**
 * True when `element` is a non-sounding inline marker (see MARKER_KEYS).
 * Arrays are chords, so never markers.
 */
export function isMarker(element) {
  if (!element || Array.isArray(element)) return false;
  return MARKER_KEYS.some((k) => element[k] !== undefined);
}

/**
 * Slice a voice's note array by measure index range.
 *
 * Used by the system-breaking pass to hand each system a per-voice note
 * array containing exactly the measures that system covers. Non-sounding
 * markers (dynamics, hairpins, navigation, etc.) attach to the *next*
 * sounding note, so they belong to whatever measure that note is in.
 *
 * @param {Array} voiceNotes
 * @param {number|null} measureLength  beats per measure, null = no time sig
 * @param {number} startMeasure  inclusive
 * @param {number} endMeasure    inclusive
 * @param {number} [pickupBeats=0]  anacrusis length; measure 0 fills at this
 *   instead of measureLength (SPEC-pickup-and-barline-lyrics.md JOB B)
 * @returns {Array}  sliced subset of voiceNotes
 */
export function sliceVoiceByMeasure(
  voiceNotes,
  measureLength,
  startMeasure,
  endMeasure,
  pickupBeats = 0
) {
  // The measure-assignment walk below is range-independent, and the system
  // breaker slices the same voice arrays once per candidate run — so cache
  // the assignment per (array, grid). The WeakMap keys on the array object:
  // the renderer builds fresh note arrays each render, so entries die with
  // them and a mutated-then-resliced array cannot serve stale indices
  // within one render (nothing mutates between slices).
  let byGrid = measureOfCache.get(voiceNotes);
  if (!byGrid) {
    byGrid = new Map();
    measureOfCache.set(voiceNotes, byGrid);
  }
  const gridKey = isMeterMapLike(measureLength)
    ? measureLength.key
    : `${measureLength}|${pickupBeats}`;
  let measureOf = byGrid.get(gridKey);
  if (!measureOf) {
    measureOf = isMeterMapLike(measureLength)
      ? assignMeasuresOnMap(voiceNotes, measureLength)
      : assignMeasures(voiceNotes, measureLength, pickupBeats);
    byGrid.set(gridKey, measureOf);
  }

  const out = [];
  for (let i = 0; i < voiceNotes.length; i += 1) {
    const m = measureOf[i];
    if (m >= startMeasure && m <= endMeasure) out.push(voiceNotes[i]);
  }
  return out;
}

const measureOfCache = new WeakMap();

// Duck-typed (not imported) to keep this module free of a measureGrid.js
// import cycle: measureGrid imports elementBeats from here.
function isMeterMapLike(x) {
  return Boolean(x) && typeof x === 'object' && x.kind === 'meterMap';
}

/**
 * Meter-map pass (SPEC-time-signature-changes.md): every sounding element
 * belongs to the measure its ONSET falls in on the map's grid; markers
 * attach to the next sounding element's measure. Explicit barline tokens
 * do not start measures here (the grid is authoritative): a barline that
 * closes a measure stays with it, one at the very start leads measure 0.
 */
function assignMeasuresOnMap(voiceNotes, map) {
  const measureOf = new Array(voiceNotes.length).fill(-1);
  let beat = 0;
  let lastMeasure = 0;
  let pendingStart = null;
  const indexAt = (b) => {
    if (map.pickupBeats && b < map.pickupBeats - 1e-6) return 0;
    let seg = map.segments[0];
    for (const s of map.segments) if (s.startBeat <= b + 1e-6) seg = s;
    return seg.startMeasure + Math.floor((b - seg.startBeat + 1e-6) / seg.measureLength);
  };
  const flushPending = (i, m) => {
    if (pendingStart === null) return;
    for (let j = pendingStart; j < i; j += 1) {
      if (measureOf[j] === -1) measureOf[j] = m;
    }
    pendingStart = null;
  };
  let anySounding = false;
  for (let i = 0; i < voiceNotes.length; i += 1) {
    const el = voiceNotes[i];
    if (!el) continue;
    if (!Array.isArray(el) && el.barline !== undefined) {
      // A barline right after sounding content closes that measure; any
      // markers pending before it go with it.
      if (anySounding) {
        flushPending(i, lastMeasure);
        measureOf[i] = lastMeasure;
      } else if (pendingStart === null) {
        pendingStart = i;
      }
      continue;
    }
    if (isMarker(el)) {
      if (pendingStart === null) pendingStart = i;
      continue;
    }
    const m = indexAt(beat);
    measureOf[i] = m;
    flushPending(i, m);
    lastMeasure = m;
    anySounding = true;
    beat += elementBeats(el);
  }
  flushPending(voiceNotes.length, lastMeasure);
  return measureOf;
}

/** Range-independent pass: the measure index every element belongs to. */
function assignMeasures(voiceNotes, measureLength, pickupBeats) {
  // Assign each note index to its measure index. With a pickup
  // (SPEC-pickup-and-barline-lyrics.md JOB B) measure 0 fills at
  // `pickupBeats`; every later measure fills at `measureLength`.
  const fillFor = (m) => (m === 0 && pickupBeats ? pickupBeats : measureLength);
  const measureOf = new Array(voiceNotes.length).fill(-1);
  let measureIdx = 0;
  let beat = 0;
  // Pending markers attach to next sounding note.
  let pendingMarkerStart = null;
  for (let i = 0; i < voiceNotes.length; i += 1) {
    const el = voiceNotes[i];
    if (!el) continue;
    if (el && !Array.isArray(el) && el.barline !== undefined) {
      // Explicit barline: any pending markers attach to the current
      // measure (where the barline lives), THEN we advance.
      if (pendingMarkerStart !== null) {
        for (let j = pendingMarkerStart; j < i; j += 1) {
          if (measureOf[j] === -1 && isMarker(voiceNotes[j])) measureOf[j] = measureIdx;
        }
        pendingMarkerStart = null;
      }
      measureOf[i] = measureIdx;
      measureIdx += 1;
      beat = 0;
      continue;
    }
    if (isMarker(el)) {
      // Defer: marker attaches to the next sounding note's measure.
      if (pendingMarkerStart === null) pendingMarkerStart = i;
      continue;
    }
    const b = elementBeats(el);
    // This sounding note is in the current measure.
    measureOf[i] = measureIdx;
    // Flush pending markers to current measure.
    if (pendingMarkerStart !== null) {
      for (let j = pendingMarkerStart; j < i; j += 1) {
        if (measureOf[j] === -1 && isMarker(voiceNotes[j])) measureOf[j] = measureIdx;
      }
      pendingMarkerStart = null;
    }
    beat += b;
    if (measureLength && beat >= fillFor(measureIdx) - 1e-6) {
      // Wrap any small overflow forward.
      const overflow = beat - fillFor(measureIdx);
      measureIdx += 1;
      beat = overflow > 1e-6 ? overflow : 0;
    }
  }
  // Trailing markers (no following sounding note) attach to the LAST
  // measure that received content. If `beat > 0` we're still inside the
  // current `measureIdx`; otherwise we just flushed, so the last live
  // measure is `measureIdx - 1`.
  if (pendingMarkerStart !== null) {
    const targetMeasure = beat > 0 ? measureIdx : Math.max(0, measureIdx - 1);
    for (let j = pendingMarkerStart; j < voiceNotes.length; j += 1) {
      if (measureOf[j] === -1 && isMarker(voiceNotes[j])) measureOf[j] = targetMeasure;
    }
  }
  return measureOf;
}
