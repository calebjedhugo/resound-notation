/**
 * Beam grouping logic.
 * Groups notes into beam groups based on time signature and beat boundaries.
 * Pure data module — no DOM.
 */

import { getDurationInfo, fractionToBeats, dotFactor } from './durationSymbols.js';
import { MIDDLE_LINE_Y } from './engravingDefaults.js';

const MAX_GROUP_SIZE = 4;

/**
 * Stem direction for a beamed group, per Gould "Behind Bars" (Stems):
 * the note FARTHEST from the middle staff line sets the whole group's
 * direction. A note below the middle line (larger y) farthest out → stems
 * UP; a note above (smaller y) farthest out → stems DOWN. This replaces
 * the old average-pitch rule, which mishandled wide groups straddling the
 * middle line (e.g. Bach Prelude m2 RH: D4 is farther below than E5 is
 * above, so the group should stem UP, not down).
 *
 * Tie-break (a note equidistant above and below, e.g. a symmetric group
 * centered on the middle line): on a multi-staff system the upper staff
 * stems UP and the lower staff stems DOWN (point away from the other
 * staff — grand-staff convention). On a single staff, fall back to the
 * existing high-note rule (governing y ≤ middle → stems down).
 *
 * @param {number[]} yValues - pitchToStaffY for each note in the group
 * @param {{voiceIndex?: number, voiceCount?: number}} [ctx]
 * @returns {boolean} true if stems point down
 */
export function beamGroupStemDown(yValues, ctx = {}) {
  if (!yValues || yValues.length === 0) return false;
  let governingY = yValues[0];
  let bestDist = Math.abs(yValues[0] - MIDDLE_LINE_Y);
  let tied = false;
  for (let i = 1; i < yValues.length; i++) {
    const d = Math.abs(yValues[i] - MIDDLE_LINE_Y);
    if (d > bestDist) {
      bestDist = d;
      governingY = yValues[i];
      tied = false;
    } else if (d === bestDist && Math.sign(yValues[i] - MIDDLE_LINE_Y) !== Math.sign(governingY - MIDDLE_LINE_Y)) {
      // Equidistant note on the opposite side of the middle line.
      tied = true;
    }
  }
  if (tied || bestDist === 0) {
    const { voiceIndex, voiceCount } = ctx;
    if (typeof voiceIndex === 'number' && typeof voiceCount === 'number' && voiceCount > 1) {
      // Multi-staff: upper staff up, lower staff down.
      return voiceIndex === voiceCount - 1;
    }
    // Single staff: existing high-note rule.
    return governingY <= MIDDLE_LINE_Y;
  }
  // Farthest note below middle (y > middle) → stems up; above → down.
  return governingY < MIDDLE_LINE_Y;
}

/**
 * Compute the beat length in quarter-note-beats for a time signature.
 * Detects compound time (6/8, 9/8, 12/8, 3/8) and uses compound beats.
 */
function getBeatLength(timeSignature) {
  const [beats, beatValue] = timeSignature;
  const baseBeatLength = 4 / beatValue;

  // Compound time: numerator divisible by 3, beat value is 8 or smaller
  if (beats % 3 === 0 && beatValue >= 8) {
    return baseBeatLength * 3;
  }
  return baseBeatLength;
}

/**
 * Get the beat duration for a note element, accounting for dotted flag.
 */
function getElementBeats(element) {
  if (!element.length) return 0;
  let beats = fractionToBeats(element.length);
  beats *= dotFactor(element.dotted);
  return beats;
}

/**
 * Group notes into beam groups based on time signature and beat boundaries.
 *
 * Rules:
 * - Beam 8th notes and smaller within the same beat
 * - Break beams at beat boundaries
 * - Max 4 notes per beam group
 * - Rests break beams
 * - A chord beams like a note of its value (stem direction and beam line:
 *   the renderer counts all its heads)
 * - Unmetered mode (null timeSignature) = no beaming
 *
 * Pickup (SPEC-pickup-and-barline-lyrics.md JOB B): pass
 * `opts.pickupBeats` to group an anacrusis against the measure's END —
 * standard engraving counts pickup beats backwards from the barline. The
 * beat cursor simply starts at `measureLength - pickupBeats`, mapping the
 * pickup onto the tail of a virtual full measure; every later downbeat
 * still lands on a beat-group boundary, so full measures are unaffected.
 *
 * Time-signature change markers (`{ timeSignature: [b, t] }`) switch the
 * grouping to the new meter from that point on.
 *
 * @param {Array} notes - Array of note/rest/chord elements
 * @param {[number, number]|null} timeSignature
 * @param {{pickupBeats?: number}} [opts]
 * @returns {Array<Array<number>>} Array of beam groups (each is array of indices)
 */
export function computeBeamGroups(notes, timeSignature, opts = {}) {
  if (!timeSignature) return [];
  if (notes.length === 0) return [];

  let beatLength = getBeatLength(timeSignature);
  const pickupBeats = opts.pickupBeats || 0;

  // First pass: annotate elements with metadata
  const annotated = [];
  let currentBeat = pickupBeats
    ? timeSignature[0] * (4 / timeSignature[1]) - pickupBeats
    : 0;

  for (let i = 0; i < notes.length; i++) {
    const element = notes[i];

    // Mid-piece time-signature change (SPEC-time-signature-changes.md): the
    // marker sits on a barline, so the new meter's beat grid starts at 0
    // here. A non-beamable entry keeps beams from crossing it.
    if (element && !Array.isArray(element) && element.timeSignature !== undefined) {
      beatLength = getBeatLength(element.timeSignature);
      currentBeat = 0;
      annotated.push({ index: i, beamable: false, beatGroup: -1 });
      continue;
    }

    if (Array.isArray(element)) {
      // Chord: beams like a single note of its (first sounding head's)
      // value; a chord of rests only advances the beat
      const length = element[0]?.length;
      const head = element.find((n) => n && n.pitch && n.length);
      const beamable = Boolean(head) && getDurationInfo(head.length).beams >= 1;
      annotated.push({
        index: i,
        beamable,
        beatGroup: beamable ? Math.floor((currentBeat + 0.001) / beatLength) : -1,
      });
      if (length) {
        let beats = fractionToBeats(length);
        beats *= dotFactor(element[0].dotted);
        currentBeat += beats;
      }
      continue;
    }

    const isRest = !element.pitch;
    const beats = getElementBeats(element);

    let beamable = false;
    let beatGroup = -1;

    if (!isRest && element.length) {
      const info = getDurationInfo(element.length);
      beamable = info.beams >= 1;
      beatGroup = Math.floor((currentBeat + 0.001) / beatLength);
    }

    annotated.push({ index: i, beamable, beatGroup });
    currentBeat += beats;
  }

  // Second pass: group consecutive beamable notes in the same beat
  const groups = [];
  let currentGroup = [];
  let currentGroupBeat = -1;

  for (const el of annotated) {
    if (el.beamable) {
      if (el.beatGroup !== currentGroupBeat) {
        // New beat — flush current group
        if (currentGroup.length >= 2) {
          groups.push(currentGroup.map((e) => e.index));
        }
        currentGroup = [el];
        currentGroupBeat = el.beatGroup;
      } else if (currentGroup.length >= MAX_GROUP_SIZE) {
        // Same beat but group full — flush and start sub-group
        groups.push(currentGroup.map((e) => e.index));
        currentGroup = [el];
      } else {
        currentGroup.push(el);
      }
    } else {
      // Not beamable — flush
      if (currentGroup.length >= 2) {
        groups.push(currentGroup.map((e) => e.index));
      }
      currentGroup = [];
      currentGroupBeat = -1;
    }
  }

  // Flush final group
  if (currentGroup.length >= 2) {
    groups.push(currentGroup.map((e) => e.index));
  }

  return groups;
}
