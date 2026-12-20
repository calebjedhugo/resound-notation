/**
 * Main notation renderer.
 * Converts musical data to SVG staff notation.
 */

import { createSvgElement, createGroup, createLine } from './lib/svgHelpers.js';
import {
  createSmuflGlyph,
  injectSmuflDefs,
  smuflTip,
  NOTEHEAD_BLACK_GLYPH,
  NOTEHEAD_HALF_GLYPH,
  NOTEHEAD_WHOLE_GLYPH,
  NOTEHEAD_X_BLACK_GLYPH,
  SMUFL_SCALE,
  FLAG_GLYPHS,
} from './assets/glyphs.js';
import { appendAugmentationDots, DOT_DIAMETER } from './components/AugmentationDots.js';
import { parseNoteData } from './lib/dataParser.js';
import { measureIntrinsicWidths } from './lib/measureIntrinsicWidths.js';
import { inferClef } from './lib/clefInference.js';
import { getDurationInfo, fractionToBeats, dotCount, dotFactor } from './lib/durationSymbols.js';
import { pitchToStaffY, parsePitch } from './lib/notePositions.js';
import { effectiveStemLength } from './lib/stemLength.js';
import { createStaffLines } from './components/Staff.js';
import { createNote } from './components/Note.js';
import { createClef } from './components/Clef.js';
import { createRest } from './components/Rest.js';
import { createLedgerLines, createChordLedgerLines } from './components/LedgerLine.js';
import { chordHeadOffsets, chordHasSecond } from './lib/chordHeads.js';
import { createAccidental, accidentalWidth } from './components/Accidental.js';
import { createKeySignature, keySignatureAdvance } from './components/KeySignature.js';
import { createBarLine } from './components/BarLine.js';
import { createTimeSignature } from './components/TimeSignature.js';
import { getKeySignature } from './lib/keySignatures.js';
import { computeBeamGroups, beamGroupStemDown } from './lib/beaming.js';
import {
  createBeams,
  computeBeamLine,
  beamLineYAt,
  BEAM_THICKNESS,
  BEAM_GAP,
} from './components/Beam.js';
import { resolveTies } from './lib/tieResolver.js';
import { createTieArc } from './components/Tie.js';
import {
  renderDynamic,
  dynamicLeftVisualOffset,
  dynamicCenterYOffset,
  dynamicVerticalExtent,
} from './components/Dynamic.js';
import { renderHairpin, HAIRPIN_HALF_HEIGHT } from './components/Hairpin.js';
import { renderArticulations } from './components/Articulation.js';
import { resolveSlurs } from './lib/slurGrouping.js';
import { createSlurArc } from './components/Slur.js';
import { getTupletNoteDuration } from './lib/tuplets.js';
import { renderTupletBracket } from './components/TupletBracket.js';
import { renderGraceNotes, GRACE_LEAD_IN_PAD, GRACE_SPACING } from './components/GraceNote.js';
import { renderRepeatBarline } from './components/RepeatBarline.js';
import {
  LINE_SPACING,
  MIDDLE_LINE_Y,
  REPEAT_BARLINE_DOT_EDGE_OFFSET,
  REPEAT_BARLINE_INNER_PAD,
  STEM_LENGTH,
  STEM_THICKNESS,
  THIN_BARLINE_THICKNESS,
} from './lib/engravingDefaults.js';
import { renderEnding } from './components/Ending.js';
import { renderNavigationMarker } from './components/NavigationMarker.js';
import { renderTempoMarking, renderTempoChange } from './components/TempoMarking.js';
import { renderExpressionText } from './components/ExpressionText.js';
import { renderRehearsalMark } from './components/RehearsalMark.js';
import {
  renderLyric,
  renderMelisma,
  renderVerseNumber,
  LYRIC_BASE_Y,
  LYRIC_FONT_SIZE,
  LYRIC_ASCENDER_RATIO,
  VERSE_LINE_HEIGHT,
  estimateLyricWidth,
} from './components/Lyric.js';
import {
  applyLyricSpacing,
  computeBarlineLyricFloors,
  verseNumberLeadReservation,
  lyricSyllableForVerse,
  maxLyricVerseCount,
  VERSE_NUMBER_GAP,
} from './lib/lyricSpacing.js';
import { createBrace, getBraceWidth } from './components/Brace.js';
import { createBracket } from './components/Bracket.js';
import { createSharedBarLine } from './components/SharedBarLine.js';
import { analyzeOttava } from './lib/segmentOttava.js';
import { createOttavaBracket } from './components/OttavaBracket.js';
import { breakIntoSystems, breakIntoSystemsOptimal, justifySystemSpring, LAST_SYSTEM_STRETCH_CAP } from './lib/breakIntoSystems.js';
import { MARKER_KEYS, sliceVoiceByMeasure } from './lib/sliceVoiceByMeasure.js';
import {
  isMeasureBoundary,
  measureIndexAt,
  measureFillLength,
  validatePickup,
  buildMeterMap,
  rebaseMeterMap,
  meterAtMeasure,
  meterChangeAtMeasure,
  meterMapMeasureCount,
  isMeterMap,
  timeSignatureLength,
} from './lib/measureGrid.js';

// Chromatic offsets for converting scientific pitch (C4 = MIDI 60) to MIDI.
const PITCH_CHROMATIC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ACCIDENTAL_CHROMATIC = { '##': 2, '#': 1, b: -1, bb: -2, '': 0 };

function pitchToMidi(pitchString) {
  const m = /^([A-G])(##|#|bb|b)?(\d)$/.exec(pitchString);
  if (!m) return null;
  const [, letter, accidental, octaveStr] = m;
  const octave = parseInt(octaveStr, 10);
  return (
    (octave + 1) * 12
    + PITCH_CHROMATIC[letter]
    + ACCIDENTAL_CHROMATIC[accidental || '']
  );
}

function shiftPitchOctave(pitchString, delta) {
  const m = /^([A-G])(##|#|bb|b)?(\d)$/.exec(pitchString);
  if (!m) return pitchString;
  const [, letter, accidental, octaveStr] = m;
  const newOctave = parseInt(octaveStr, 10) + delta;
  return `${letter}${accidental || ''}${newOctave}`;
}

/**
 * Build the ottava-event stream for a voice. Each event's index matches
 * the index in voice.notes — so segmentation indices can be looked up
 * directly against the original voice.notes array.
 */
function buildOttavaEvents(voiceNotes) {
  const events = [];
  for (let i = 0; i < voiceNotes.length; i += 1) {
    const el = voiceNotes[i];
    if (!el) continue;
    if (Array.isArray(el)) {
      // Chord — use highest MIDI as representative pitch (spec OQ-5)
      const midis = el.filter((n) => n && n.pitch).map((n) => pitchToMidi(n.pitch)).filter((x) => x !== null);
      if (midis.length === 0) continue;
      events.push({ kind: 'note', midi: Math.max(...midis), index: i });
    } else if (el.pitch) {
      const midi = pitchToMidi(el.pitch);
      if (midi !== null) events.push({ kind: 'note', midi, index: i });
    } else if (el.length && !el.pitch) {
      events.push({ kind: 'rest', index: i });
    } else if (el.barline) {
      events.push({ kind: 'barline', index: i });
    }
  }
  return events;
}

/**
 * Apply an octave shift to every pitched element inside [startIndex,
 * endIndex] (inclusive). Returns a shallow clone of voice.notes with the
 * shifted elements replaced.
 */
function applyOttavaShift(voiceNotes, segments) {
  if (!segments || segments.length === 0) return voiceNotes;
  const inSegment = new Map(); // index -> octave delta
  for (const seg of segments) {
    const delta = seg.kind === '8va' ? -1 : +1;
    for (let i = seg.startIndex; i <= seg.endIndex; i += 1) {
      inSegment.set(i, delta);
    }
  }
  if (inSegment.size === 0) return voiceNotes;
  return voiceNotes.map((el, i) => {
    const delta = inSegment.get(i);
    if (delta === undefined || !el) return el;
    if (Array.isArray(el)) {
      return el.map((n) => (n && n.pitch ? { ...n, pitch: shiftPitchOctave(n.pitch, delta) } : n));
    }
    if (el.pitch) {
      return { ...el, pitch: shiftPitchOctave(el.pitch, delta) };
    }
    return el;
  });
}

const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 200;
// Display calibration: scale 1.0 renders a PROFESSIONAL staff size. The
// renderer's internal unit is 20 px per staff space (STAFF_HEIGHT / 4 = 80/4).
// Engraving standard is a staff space ≈ 1.75 mm (LilyPond default global staff
// size 20; MuseScore default spatium ≈ 1.76 mm) — a full 4-space staff ≈ 7 mm.
// At 96 CSS dpi that is (1.75 × 96/25.4) ≈ 6.61 px per space, so the base
// display scale converting internal units to professional output is:
//   6.61 / 20 ≈ 0.331
// The `scale` constructor option multiplies THIS base: scale 1 = professional,
// scale 2 = twice professional, etc.
export const PROFESSIONAL_BASE_SCALE = (1.75 * 96) / 25.4 / 20; // ≈ 0.331
const STAFF_START_X = 20;
const STAFF_TOP_OFFSET = 10;
// Bravura clefs render at ~54px (gClef) to ~56px (cClef). 90 leaves
// ~1 staff space between the clef glyph's visible right edge and the
// first key-sig/time-sig element when one is present. When NEITHER
// sits between the clef and the first note (a continuation system in
// C-major, or any clef-only system start), the head's left edge ends
// up only ~24 px past the clef — visibly tight per Gould "Behind Bars"
// (Spacing). For that one case we add CLEF_ONLY_EXTRA_PAD below.
const CLEF_WIDTH = 90;
// Extra trailing pad (px) applied past the clef when no key-sig and
// no time-sig sits between clef and first note. Computed:
//   gap_target ≈ 2.75 staff spaces = 55 px (visually generous; matches
//                the openness Gould describes as a "clear" prelude→note
//                gap, especially when an accidental sits at the head)
//   gap_current ≈ 24 px (CLEF_WIDTH 90 − gClef right edge 54 − head
//                        half-width 12)
//   delta = 55 − 24 = 31 px
// Applied ONLY when the clef is the rightmost prelude element so other
// header geometries (clef+key-sig, clef+time-sig) are unaffected.
const CLEF_ONLY_EXTRA_PAD = 31;
// Gap (px) between the brace's right edge and the system-start barline
// center. The system-start barline draws at THIN_BARLINE_THICKNESS
// (3.2 px) centered on x=0, so its left face sits at x ≈ -1.6. A gap of
// 8 leaves ~6 px of visible whitespace between brace and barline —
// matches the open feel Gould describes for grand-staff prelude.
const BRACE_TO_BARLINE_GAP = 8;
const VOICE_HEIGHT = 200;
const VOICE_GAP = 40;
// Trailing margin (px) below a staff band's bottom line, reserved for
// descenders (down-stems, low ledgers) and bracket bottom hooks. Used as
// the band's bottom edge everywhere a system's vertical extent is
// measured, so the four sites below cannot drift apart.
const STAFF_BAND_TRAILING_MARGIN = 40;
const STAFF_HEIGHT = 80; // 5 lines, 20px apart
// --- Content-aware inter-staff spacing (Gould "Behind Bars",
// staff-to-staff distance; LilyPond `staff-staff-spacing`) -------------
// The vertical gap between one staff's bottom line and the next staff's
// top line is no longer a fixed constant. It is:
//   gap = max(MIN_STAFF_GAP,
//             upperStaff.descentBelowBottomLine
//             + lowerStaff.ascentAboveTopLine
//             + STAFF_CLEARANCE_PADDING)
// so the upper staff's lowest ink and the lower staff's highest ink
// always clear by ~the padding, while empty/simple staves still sit at
// least the floor apart.
//
// MIN_STAFF_GAP — floor between adjacent staff lines. 80px = 4 staff
// spaces, giving ~8 sp top-line-to-top-line for empty staves, matching
// LilyPond's ~8-9 sp minimum grand-staff distance. TUNABLE.
export const MIN_STAFF_GAP = 80;
// STAFF_CLEARANCE_PADDING — clear air (px) required between the nearest
// ink of the two staves when content reaches into the gap. 30px = 1.5
// staff spaces. TUNABLE.
export const STAFF_CLEARANCE_PADDING = 30;
// White space between independent (un-braced) staves within one system,
// per Elaine Gould "Behind Bars" p. 488 ("Distance between staves"):
// ~6 staff spaces (120px at 20px/space). Keeps the intra-system gap
// distinguishable from — but tighter than — the inter-system gap,
// without crowding the staves into a grand-staff-like pair.
const INDEPENDENT_STAFF_WHITE_SPACE = 120;
// Vertical gap between systems (Gould "Behind Bars", Systems p.595).
// 6 staff spaces ≈ enough room for cross-system dynamics/lyrics without
// the next system crowding.
const SYSTEM_GAP = 120;
// Distance (px) from notehead center back to accidental center.
// Bravura sharp ≈ 20 wide, head half-width ≈ 12, plus ~5px breathing
// room → 30 keeps the accidental clear of the head.
const ACCIDENTAL_OFFSET = 30;
// When the prior element is a beamed sibling (the same beam group's
// previous note), there's no clef/barline/rest buffer between the two
// noteheads, so the visual gap from the *prior* head to this accidental
// reads tightest. Per Gould "Behind Bars" (Accidentals chapter),
// breathing room from the preceding element is the priority — the
// accidental's gap to its own notehead can shrink toward Gould's
// minimum (~1/4 staff space). Pulling the accidental ~6px closer to
// its own head buys ~6px of breathing room from the prior head.
const ACCIDENTAL_OFFSET_BEAMED_PRIOR = ACCIDENTAL_OFFSET - 6;
// Max center-to-center distance (px) from the prior beamed sibling at
// which the beamed-prior shrink still earns its keep. Beyond this the
// prior head is far enough that the accidental needs no help clearing it,
// so the shrink would only cost the accidental its own-head clearance
// (and, on a ledgered note, push the sharp into the ledger's left
// overhang). 90px = 4.5 staff spaces: comfortably above a packed beam
// (eighths sit ~3.5 sp apart) yet below a justified-wide beam (the
// accidentals-sweep preset stretches to ~5 sp+), so the shrink applies
// to exactly the tight case it was built for.
const ACCIDENTAL_PRIOR_NEAR = 90;
// Stagger threshold for stacked accidentals (Gould "Behind Bars",
// Accidentals chapter): accidentals on notes less than a sixth apart
// cannot share a vertical column — the lower one steps left. A diatonic
// step is half a staff space (10px); a sixth = 5 steps = 50px.
const ACCIDENTAL_STAGGER_CLEARANCE = 50;
// Horizontal air between staggered accidental columns.
const ACCIDENTAL_STAGGER_GAP = 3;

/**
 * Place an accidental in its attack column, staggering it left of any
 * already-placed accidental it would collide with (same column key, within
 * a sixth vertically, horizontally overlapping). Voices render top-first
 * (slot 0 stems up) and chords outside-in, so the greedy left-shift lands
 * the standard layout: nearest column to the chord for the top accidental,
 * lower ones stepping left. Wide glyphs (doubleFlat) right-align to the
 * same edge a single accidental would get, then claim their full width.
 *
 * @param {Map<string, Array<{y:number,left:number,right:number}>>} columns
 * @param {string} key - `${staffIdx}|${cursorX}` attack-column identity
 * @param {number} y - staff-local y of the modified note
 * @param {number} width - rendered glyph width (px)
 * @param {number} noteCenterX - the notehead center x
 * @param {number} accOffset - base center offset for a single accidental
 * @returns {number} the x to translate the (center-anchored) glyph to
 */
function staggeredAccidentalX(columns, key, y, width, noteCenterX, accOffset) {
  const list = columns.get(key) || [];
  // Right edge a standard-width accidental would get; wider glyphs grow left.
  let right = noteCenterX - accOffset + Math.min(width, 20) / 2;
  for (let guard = 0; guard < 12; guard += 1) {
    const clash = list.find((e) =>
      Math.abs(e.y - y) < ACCIDENTAL_STAGGER_CLEARANCE &&
      right > e.left - ACCIDENTAL_STAGGER_GAP + 1e-6 &&
      right - width < e.right + ACCIDENTAL_STAGGER_GAP - 1e-6);
    if (!clash) break;
    right = clash.left - ACCIDENTAL_STAGGER_GAP;
  }
  list.push({ y, left: right - width, right });
  columns.set(key, list);
  return right - width / 2;
}
// Trailing padding (px) after the time-sig glyph before the first note.
// Three terms add up here:
//   ~19 — overshoot. createTimeSignature returns width = digit bbox
//         (xMax - xMin) in px and the digits center on that cursor
//         extent, but each digit's visible content extends past the
//         cursor's right edge by ~xMin*scale + half the (xMax+xMin)
//         skew (≈18–19 px for Bravura time-sig digits at scale 0.08).
//   ~12 — notehead half-width. The cursor advance lands at the first
//         note's CENTER (HEAD_TIP_X ≈ 11.8 px).
//    20 — ≥1 staff space of clear visual gap (Gould "Behind Bars",
//         Spacing — prelude→first-note minimum).
// Was 25, which left a visible gap of only ~1 px — the digit's right
// scroll sat almost ON the first notehead. Mirror of
// KEY_SIG_TRAILING_PAD on the right side of the prelude.
const TIME_SIG_PADDING = 51;
// Mid-piece time-signature change (SPEC-time-signature-changes.md). The
// glyph's left edge sits TIME_SIG_CHANGE_LEAD past its barline, and
// TIME_SIG_CHANGE_TRAIL widens the daylight between its ink and the next
// note's leading barline pad (accidentals live in that pad).
// COURTESY_TIME_SIG_TAIL is the staff run past a courtesy signature's ink.
const TIME_SIG_CHANGE_LEAD = 18;
const TIME_SIG_CHANGE_TRAIL = 16;
const COURTESY_TIME_SIG_TAIL = 8;
/** Horizontal room a mid-system time-signature change adds after its barline. */
function timeSigChangeWidth(ts) {
  return TIME_SIG_CHANGE_LEAD + createTimeSignature(ts).width + TIME_SIG_CHANGE_TRAIL;
}
/** Room a courtesy time signature needs past a system's closing barline. */
function courtesyTimeSigWidth(ts) {
  return TIME_SIG_CHANGE_LEAD + createTimeSignature(ts).width + COURTESY_TIME_SIG_TAIL;
}
// Padding (px) before and after each barline. The cursor advance lands
// at the next/previous note's CENTER, but stems sit ~10px to one side of
// the head (HEAD_TIP_X for stem-up on the right; -HEAD_TIP_X for stem-down
// on the left), so the worst-case gap from the barline to the nearest
// stem is `BAR_LINE_PADDING - 10`. Use 30 to buy ~20px (≈1 staff space)
// of visible clearance between the stem and the barline — enough that a
// stem-down first note in the next measure has clear breathing room.
const BAR_LINE_PADDING = 30;
// Minimum (and natural-width default) note→barline padding, in px,
// measured from the VISIBLE rightmost extent of the last note's glyph
// (notehead right edge, ≈ HEAD_TIP_X from note center; for stem-up
// notes the stem sits at the same x, so notehead-right suffices) to
// the LEFT edge of the barline. Per Gould "Behind Bars" (Spacing) and
// Lilypond's `BarLine.padding` convention, the relevant gap is the
// daylight the eye sees between glyphs — NOT the distance from the
// note's logical x (center) to the barline. Set at 1.5 staff spaces
// — comfortably past Lilypond's 1.0-staff-space default (Dorico's
// too) so the gap never reads cramped even when the system has no
// slack to grow into. LINE_SPACING (= ONE_SPACE) is 20px in this
// codebase.
// 40 = 2 * LINE_SPACING (ONE_SPACE = 20, declared below) — Henle/
// Bärenreiter published-score territory; chosen over the tighter 1.5
// staff-space minimum for visibly more comfortable breathing room.
const MIN_BARLINE_PADDING = 40;
// Target ratio of note→barline gap to median inter-note gap when the
// system has been justified out past natural width. Industry standard
// per Gould "Behind Bars" (Spacing) is a 1.5–2.5× inter-to-barline
// ratio; 0.35 hits the middle of that band (1/0.35 ≈ 2.86×). The actual
// applied padding is `max(MIN_BARLINE_PADDING, BARLINE_GAP_RATIO ×
// medianInterNoteGap)` so at heavy stretch the barline gap grows but
// never drops below the floor.
const BARLINE_GAP_RATIO = 0.35;
// SMuFL Bravura black notehead stem-up tip (in local pixel coords). All
// chord rendering paths use the black-notehead tip; quarter/8th/16th heads
// share this geometry. Half/whole chord rendering uses the same tip vertex
// (Bravura noteheadHalf has identical max-x at fu (295,42)).
const BLACK_TIP = smuflTip(NOTEHEAD_BLACK_GLYPH);
const HEAD_TIP_X = BLACK_TIP.x;
const HEAD_TIP_Y = BLACK_TIP.y;
// Per Gould "Behind Bars" (Dynamics): point dynamics below the staff
// sit ≥1.5 staff spaces clear of the bottom staff line — measured from
// the TOP of the letter glyph. Bravura's tallest dynamic letter here
// is 'f' with bbox.yMax = 444 fu × SMUFL_SCALE (0.08) = 35.5px above
// the glyph origin (after the inner y-flip). Staff bottom on a single
// staff sits at y = STAFF_TOP_OFFSET + STAFF_HEIGHT = 10 + 80 = 90.
// To clear the 'f'-hood by ≥30px: 90 + 30 + 35.5 = 155.5 → 160 buys
// a small safety margin. Previously 110, which put the 'p' top
// (origin - 21.9) at y≈88 — virtually ON the bottom staff line.
// Floor for the dynamic letter origin — never closer to the staff than this,
// even when the target note sits high. Per-instance computation below may
// push the y LOWER (further from staff) when the target note's lowest
// visual extent reaches near or past this floor.
const DYNAMICS_Y_MIN = 160;
const STAFF_CENTER_Y = STAFF_TOP_OFFSET + STAFF_HEIGHT / 2; // midpoint of 5-line staff
const ONE_SPACE = LINE_SPACING; // one staff space in px (= 20).

/**
 * Estimate the lowest visual y of a music element (note/chord) for the
 * purpose of placing point dynamics below it. Per Gould "Behind Bars"
 * (Dynamics): point dynamics sit below the LOWEST point of the music they
 * pertain to, with ≥1 staff space of clearance.
 *
 * Approximate model:
 *   - Single note: lowest is notehead bottom (y + ~5px) when stem-up;
 *     for stem-down, stem bottom = y + STEM_LENGTH.
 *   - Chord: same, but use the chord's max pitch-y (lowest pitch).
 *   - Stem direction here matches the renderer's rule: stemDown when the
 *     governing y ≤ MIDDLE_LINE_Y (high notes get stems down).
 *   - Rests and unknown shapes: return 0 (let DYNAMICS_Y_MIN dominate).
 *
 * Ledger lines below add a small ~5px bonus but the notehead bottom already
 * captures most of the visual extent, so we keep this simple.
 */
function lowestExtentOf(element, clef, forcedStemDown) {
  if (element == null) return 0;
  if (Array.isArray(element)) {
    const ys = element
      .filter((n) => n && n.pitch)
      .map((n) => pitchToStaffY(n.pitch, clef));
    if (ys.length === 0) return 0;
    const maxY = Math.max(...ys);
    const minY = Math.min(...ys);
    // Renderer picks stem direction from the note furthest from middle line
    // (unless a shared-staff voice forces the direction).
    const distMax = Math.abs(maxY - MIDDLE_LINE_Y);
    const distMin = Math.abs(minY - MIDDLE_LINE_Y);
    const governingY = distMax >= distMin ? maxY : minY;
    const stemDown =
      forcedStemDown !== undefined ? forcedStemDown : governingY <= MIDDLE_LINE_Y;
    if (stemDown) {
      const attachY = maxY - HEAD_TIP_Y;
      return attachY + effectiveStemLength({ attachY, stemDown, baseLength: STEM_LENGTH, middleLineY: MIDDLE_LINE_Y });
    }
    return maxY + 5; // notehead bottom for stem-up chord
  }
  if (!element.pitch) return 0;
  const y = pitchToStaffY(element.pitch, clef);
  const stemDown = forcedStemDown !== undefined ? forcedStemDown : y <= MIDDLE_LINE_Y;
  if (stemDown) {
    const attachY = y - HEAD_TIP_Y;
    return attachY + effectiveStemLength({ attachY, stemDown, baseLength: STEM_LENGTH, middleLineY: MIDDLE_LINE_Y });
  }
  return y + 5;
}

/**
 * Where a slur goes (Gould, "Behind Bars", Slurs): its side, its two
 * endpoints and the arc height that clears every note, stem, beam and
 * articulation under it. Returns the createSlurArc parameters.
 *
 * - Side: opposite the stems when they agree; above when they are mixed
 *   (shared staves: voice 1 above, voice 2 below).
 * - Endpoints: just off the notehead, or, when the end note's stem points
 *   toward the slur, at the stem tip; outside an articulation on that side.
 * - Height: the arc rises until it clears each interior note's extent on
 *   the slur's side by SLUR_CLEARANCE; past SLUR_MAX_RISE the whole slur
 *   moves out instead, so long slurs stay flat.
 */
const SLUR_CLEARANCE = 9;
const SLUR_MAX_RISE = 44;
const SLUR_HEAD_OFFSET = 14;
const ARTICULATION_ROOM = 16;
function placeSlur({
  notes, startIndex, stopIndex, depth, xOf, clef, forcedStemDown, isSharedStaff, voiceSlot,
  beamLookup, beamGroups, beamGroupStemDownArr,
}) {
  const HEAD_HALF = ONE_SPACE / 2;
  const beamLines = new Map();
  const beamLineFor = (gi) => {
    if (beamLines.has(gi)) return beamLines.get(gi);
    const stemDown = beamGroupStemDownArr[gi];
    const pts = [];
    let maxBeams = 1;
    for (const idx of beamGroups[gi]) {
      const x = xOf(idx);
      const el = notes[idx];
      if (x === undefined || !el) continue;
      const ps = Array.isArray(el) ? el.filter((n) => n && n.pitch).map((n) => n.pitch) : (el.pitch ? [el.pitch] : []);
      if (!ps.length) continue;
      const ys = ps.map((p) => pitchToStaffY(p, clef));
      const len = Array.isArray(el) ? (el.find((n) => n && n.length) || {}).length : el.length;
      const info = len ? getDurationInfo(len) : { beams: 1 };
      maxBeams = Math.max(maxBeams, info.beams || 1);
      pts.push({ x, y: stemDown ? Math.max(...ys) : Math.min(...ys), beams: Math.max(1, info.beams || 1) });
    }
    const line = pts.length >= 2 ? computeBeamLine(pts, stemDown) : null;
    const v = line && { line, stemDown, stack: (maxBeams - 1) * (BEAM_THICKNESS + BEAM_GAP) + BEAM_THICKNESS };
    beamLines.set(gi, v);
    return v;
  };
  // Per element: head extents, stem direction and stem tip, articulation side.
  const info = (i) => {
    const el = notes[i];
    const x = xOf(i);
    if (!el || x === undefined || getMarkerType(el)) return null;
    const members = Array.isArray(el) ? el.filter((n) => n && n.pitch) : (el.pitch ? [el] : []);
    if (!members.length) {
      // a rest: roughly the middle of the staff
      return { x, rest: true, top: 30, bottom: 70 };
    }
    const ys = members.map((n) => pitchToStaffY(n.pitch, clef));
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const len = members[0].length || (Array.isArray(el) ? (el.find((n) => n.length) || {}).length : el.length);
    const hasStem = len !== '1/1';
    const beam = beamLookup.get(i);
    let stemDown;
    let tip;
    if (beam) {
      const bl = beamLineFor(beam.groupIndex);
      stemDown = beamGroupStemDownArr[beam.groupIndex];
      if (bl) {
        const { x1, y1, x2, y2 } = bl.line;
        const sx = stemDown ? x - HEAD_TIP_X : x + HEAD_TIP_X;
        const t = x2 === x1 ? 0 : (sx - x1) / (x2 - x1);
        const y = y1 + t * (y2 - y1);
        tip = stemDown ? y + bl.stack : y - bl.stack;
      }
    } else {
      const governing = Math.abs(maxY - MIDDLE_LINE_Y) >= Math.abs(minY - MIDDLE_LINE_Y) ? maxY : minY;
      stemDown = forcedStemDown !== undefined ? forcedStemDown : governing <= MIDDLE_LINE_Y;
    }
    if (tip === undefined && hasStem) {
      tip = stemDown ? lowestExtentOf(el, clef, forcedStemDown) : topExtentOf(el, clef, forcedStemDown);
    }
    const arts = members.flatMap((n) => (n.articulation ? [].concat(n.articulation) : []))
      .filter((a) => a !== 'fermata');
    let top = minY - HEAD_HALF;
    let bottom = maxY + HEAD_HALF;
    if (hasStem && tip !== undefined) {
      if (stemDown) bottom = Math.max(bottom, tip);
      else top = Math.min(top, tip);
    }
    // articulations sit on the head side, away from the stem
    const artAbove = arts.length > 0 && stemDown;
    const artBelow = arts.length > 0 && !stemDown;
    return { x, minY, maxY, stemDown: hasStem ? stemDown : null, top, bottom, artAbove, artBelow };
  };

  const first = info(startIndex);
  const last = info(stopIndex);
  const inner = [];
  let up = 0;
  let down = 0;
  for (let i = startIndex; i <= stopIndex; i += 1) {
    const n = info(i);
    if (!n) continue;
    if (i !== startIndex && i !== stopIndex) inner.push(n);
    if (n.stemDown === true) down += 1;
    else if (n.stemDown === false) up += 1;
  }
  let direction;
  if (isSharedStaff) direction = voiceSlot === 0 ? 'above' : 'below';
  else if (up && !down) direction = 'below';
  else direction = 'above';
  const above = direction === 'above';
  const dir = above ? -1 : 1;

  const endpoint = (n, isStart) => {
    if (!n || n.rest) return { x: n ? n.x : 0, y: above ? 0 : 100 };
    let x = n.x;
    let y;
    const stemToward = n.stemDown !== null && (above ? n.stemDown === false : n.stemDown === true);
    if (stemToward) {
      // just beyond the stem's end (and its beam)
      y = above ? n.top - 5 : n.bottom + 5;
      x = n.stemDown ? x - HEAD_TIP_X : x + HEAD_TIP_X;
      if (isStart && !n.stemDown) x -= 2;
    } else {
      y = above ? n.minY - SLUR_HEAD_OFFSET : n.maxY + SLUR_HEAD_OFFSET;
      if (above && n.artAbove) y -= ARTICULATION_ROOM;
      if (!above && n.artBelow) y += ARTICULATION_ROOM;
    }
    return { x, y };
  };
  const s = endpoint(first, true);
  const e = endpoint(last, false);
  // Never start inside the staff when the slur is outside the notes it
  // spans: the endpoints may need to come out to meet a high interior.
  const span = e.x - s.x;
  let need = 0; // control-point height required
  let lift = 0; // extra endpoint shift when the arc alone would be too tall
  for (const n of inner) {
    if (span <= 0) break;
    const t = Math.min(0.95, Math.max(0.05, (n.x - s.x) / span));
    const chord = s.y + (e.y - s.y) * t;
    let edge = above ? n.top : n.bottom;
    if (above && n.artAbove) edge -= ARTICULATION_ROOM;
    if (!above && n.artBelow) edge += ARTICULATION_ROOM;
    const gap = above ? chord - edge + SLUR_CLEARANCE : edge - chord + SLUR_CLEARANCE;
    if (gap <= 0) continue;
    const bulge = 3 * t * (1 - t); // cubic Bezier displacement factor
    const h = gap / bulge;
    if (h <= SLUR_MAX_RISE) need = Math.max(need, h);
    else {
      need = SLUR_MAX_RISE;
      lift = Math.max(lift, gap - SLUR_MAX_RISE * bulge);
    }
  }
  return {
    x1: s.x,
    x2: e.x,
    y1: s.y,
    y2: e.y,
    startY: s.y + dir * lift,
    endY: e.y + dir * lift,
    direction,
    depth,
    minArcHeight: need,
  };
}

/**
 * Topmost y of a single music element (note/chord) — mirror of
 * lowestExtentOf for above-staff layout work (Gould "Behind Bars",
 * Voltas: the volta bracket clears the highest visual element in its
 * span by ≥1 staff space).
 *
 * Returns the smallest (most-negative) y reached by:
 *   - the topmost notehead's TOP edge (y − HEAD_TIP_Y),
 *   - the stem TOP when the chord/note is stem-up
 *     (highestY − HEAD_TIP_Y − STEM_LENGTH; stem-up uses HEAD_TIP_Y as
 *     the attachment offset and STEM_LENGTH as the run, matching the
 *     stem geometry emitted at lines ~1864 / ~2005).
 * Rests / unknown shapes return +Infinity (no contribution).
 */
function topExtentOf(element, clef, forcedStemDown) {
  // Notehead vertical half-height: a Bravura black notehead is ~1
  // staff space tall, so its top edge sits ONE_SPACE/2 above the
  // note's translate-y center. Using ONE_SPACE keeps this in lockstep
  // with LINE_SPACING (one source of truth for "1 staff space").
  const HEAD_HALF_Y = ONE_SPACE / 2; // 10px
  if (element == null) return Infinity;
  if (Array.isArray(element)) {
    const ys = element
      .filter((n) => n && n.pitch)
      .map((n) => pitchToStaffY(n.pitch, clef));
    if (ys.length === 0) return Infinity;
    const maxY = Math.max(...ys);
    const minY = Math.min(...ys);
    const distMax = Math.abs(maxY - MIDDLE_LINE_Y);
    const distMin = Math.abs(minY - MIDDLE_LINE_Y);
    const governingY = distMax >= distMin ? maxY : minY;
    const stemDown =
      forcedStemDown !== undefined ? forcedStemDown : governingY <= MIDDLE_LINE_Y;
    const headTop = minY - HEAD_HALF_Y;
    if (stemDown) return headTop;
    // Stem-up: stem rises by the effective length (lengthened to reach the
    // middle line for far-below ledger notes) from the highest notehead.
    return minY - effectiveStemLength({ attachY: minY, stemDown, baseLength: STEM_LENGTH, middleLineY: MIDDLE_LINE_Y });
  }
  if (!element.pitch) return Infinity;
  const y = pitchToStaffY(element.pitch, clef);
  const stemDown = forcedStemDown !== undefined ? forcedStemDown : y <= MIDDLE_LINE_Y;
  const headTop = y - HEAD_HALF_Y;
  if (stemDown) return headTop;
  return y - effectiveStemLength({ attachY: y, stemDown, baseLength: STEM_LENGTH, middleLineY: MIDDLE_LINE_Y });
}

/**
 * Staff y of every sounding head of a beam-group entry: a note's one, each
 * pitched member of a chord, the middle line for anything else. A beamed
 * chord counts ALL its heads for the group's stem direction (the head
 * farthest from the middle line governs, as for single notes).
 */
function beamEntryYs(el, clef) {
  if (Array.isArray(el)) {
    const ys = el.filter((n) => n && n.pitch).map((n) => pitchToStaffY(n.pitch, clef));
    return ys.length > 0 ? ys : [MIDDLE_LINE_Y];
  }
  return el && el.pitch ? [pitchToStaffY(el.pitch, clef)] : [MIDDLE_LINE_Y];
}

/**
 * The head a beamed entry's stem is measured from at the beam end: the top
 * head of a stem-up chord, the bottom of a stem-down one (the beam slopes
 * with the outer entries' beam-side heads; the stem starts at the far head).
 */
function beamSideY(ys, stemDown) {
  return stemDown ? Math.max(...ys) : Math.min(...ys);
}

/**
 * Per-voice intrinsic vertical skyline, used to make inter-staff spacing
 * content-aware (Gould "Behind Bars", staff-to-staff distance; LilyPond
 * `staff-staff-spacing`).
 *
 * A voice's content extent RELATIVE TO ITS OWN STAFF is independent of
 * the staff's absolute y — it's fixed by pitches/stems (and ledgers,
 * captured by the head/stem reach). So we can compute it BEFORE placing
 * the staves, then stack them with content-aware gaps. We reuse the SAME
 * geometry helpers the renderer uses for stems/noteheads
 * (`lowestExtentOf` / `topExtentOf`), keeping placement in lockstep with
 * rendering.
 *
 * In the pitchToStaffY frame the top staff line sits at y=10 and the
 * bottom line at y=90 (= STAFF_TOP_OFFSET .. STAFF_TOP_OFFSET +
 * STAFF_HEIGHT). Returns:
 *   - descent: max downward reach BELOW the bottom staff line (≥0)
 *   - ascent:  max upward reach ABOVE the top staff line (≥0)
 *
 * @param {Array} notes - the voice's (ottava-shifted) note elements
 * @param {string} clef
 * @returns {{ descent: number, ascent: number }}
 */
function voiceSkyline(notes, clef, opts = {}) {
  const {
    timeSignature = null,
    voiceIndex,
    voiceCount,
    forcedStemDown,
    pickupBeats = 0,
  } = opts;
  const TOP_LINE = STAFF_TOP_OFFSET; // 10
  const BOTTOM_LINE = STAFF_TOP_OFFSET + STAFF_HEIGHT; // 90
  let lowest = BOTTOM_LINE; // most-positive y reached by ink
  let highest = TOP_LINE; // most-negative y reached by ink

  // Indices that belong to a beam group are handled by the beam-aware pass
  // below (their stems follow the shared beam line, not the per-note
  // estimate). Everything else uses the per-note head/stem extent.
  const beamGroups = timeSignature
    ? computeBeamGroups(notes, timeSignature, { pickupBeats })
    : [];
  const beamedIdx = new Set();
  for (const group of beamGroups) for (const idx of group) beamedIdx.add(idx);

  notes.forEach((el, i) => {
    if (el == null) return;
    if (beamedIdx.has(i)) return; // counted via beam line below
    // Skip barline markers and bare rests (no pitch contribution).
    if (!Array.isArray(el) && !el.pitch) return;
    const lo = lowestExtentOf(el, clef, forcedStemDown);
    const hi = topExtentOf(el, clef, forcedStemDown);
    if (Number.isFinite(lo) && lo > lowest) lowest = lo;
    if (Number.isFinite(hi) && hi < highest) highest = hi;
  });

  // Beam-aware pass: for each beamed group, reuse the SAME stem-direction
  // rule (Gould farthest-from-middle, FIX 1) and the SAME slope-capped beam
  // geometry the renderer draws (computeBeamLine, Beam.js). The beam line's
  // outer endpoints are the outermost stem tips / primary-beam far edge, so
  // they bound the group's true vertical reach (heads + stems + beam) — the
  // per-note lowestExtentOf/topExtentOf estimate misses this because it
  // classifies each note's stem independently of the group direction.
  for (const group of beamGroups) {
    const headYs = group.map((idx) => beamEntryYs(notes[idx], clef));
    const yValues = headYs.flat();
    const stemDown =
      forcedStemDown !== undefined
        ? forcedStemDown
        : beamGroupStemDown(yValues, { voiceIndex, voiceCount });
    // x-spacing here is nominal (uniform); the beam-line ENDPOINT y values
    // are what bound the reach, and computeBeamLine's slope cap / shift
    // logic depends only on relative x, so uniform spacing is faithful.
    // A chord's stem reaches the beam from its beam-side head.
    const beamNotes = headYs.map((ys, k) => ({ x: k * 70, y: beamSideY(ys, stemDown), beams: 1 }));
    const line = computeBeamLine(beamNotes, stemDown);
    const beamLo = Math.max(line.y1, line.y2);
    const beamHi = Math.min(line.y1, line.y2);
    if (stemDown) {
      // Stems + beam reach DOWN; heads are at the smaller y values.
      if (beamLo > lowest) lowest = beamLo;
      const headTop = Math.min(...yValues) - ONE_SPACE / 2;
      if (headTop < highest) highest = headTop;
    } else {
      // Stems + beam reach UP; heads are at the larger y values.
      if (beamHi < highest) highest = beamHi;
      const headBottom = Math.max(...yValues) + ONE_SPACE / 2;
      if (headBottom > lowest) lowest = headBottom;
    }
  }

  // CONTENT-ONLY skyline (JOB 4): the lyric verse block is folded in at
  // the STAFF level (see staffSkylines in render()) because the block's
  // baseline depends on the lowest content across ALL voices sharing the
  // staff — a down-stem partner voice pushes the lyric-bearing voice's
  // text down.
  return {
    descent: Math.max(0, lowest - BOTTOM_LINE),
    ascent: Math.max(0, TOP_LINE - highest),
  };
}

/**
 * The width a chord's second column adds (a head a second from another
 * takes the stem's far side: lib/chordHeads.js), 0 for a chord without a
 * second. Which side it lands on depends on the stem direction, which the
 * spacing pass cannot know yet (beam groups, a shared staff's voice), so
 * spacing reserves it on BOTH sides.
 */
function chordClusterWidth(chord, info) {
  if (!chordHasSecond(chord.filter((n) => n && n.pitch).map((n) => n.pitch))) return 0;
  const glyph = chordGlyphFor(info);
  return (glyph.bbox.xMax - glyph.bbox.xMin) * SMUFL_SCALE;
}

// Daylight (px) kept between a chord's displaced column and the head of
// the note before or after it in the voice.
const CLUSTER_NOTE_CLEARANCE = LINE_SPACING / 2;
// A black notehead's full width (HEAD_TIP_X is the stem's attach x, a hair
// inside the head's edge)
const BLACK_HEAD_WIDTH =
  (NOTEHEAD_BLACK_GLYPH.bbox.xMax - NOTEHEAD_BLACK_GLYPH.bbox.xMin) * SMUFL_SCALE;

/**
 * Widen the natural beat->x map so a chord with a second column never
 * crowds its neighbours in the voice: consecutive onsets in one measure
 * are at least a head + CLUSTER_NOTE_CLEARANCE apart, plus each side's
 * second column. (Across a barline the pads carry it instead:
 * chordClusterBarlineFloors.) Applied to the NATURAL map, the single
 * shared metric, so the breaker sees the wider measure and justification
 * (which only stretches) keeps it. Only chords with a second add
 * constraints: any other input leaves the map untouched.
 *
 * @param {Map<number, number>} beatToX - natural map (mutated)
 * @param {Array<{notes: Array}>} voices
 * @param {(beat: number) => boolean} isBoundary - a measure boundary
 */
function applyChordClusterSpacing(beatToX, voices, isBoundary) {
  const constraints = [];
  for (const voice of voices) {
    const events = collectVoiceEvents(voice.notes);
    for (let k = 0; k < events.length - 1; k += 1) {
      const a = events[k];
      const b = events[k + 1];
      if (!a.cluster && !b.cluster) continue;
      if (isBoundary(b.startBeat)) continue;
      constraints.push({
        fromBeat: a.startBeat,
        toBeat: b.startBeat,
        minAdvance:
          BLACK_HEAD_WIDTH + CLUSTER_NOTE_CLEARANCE + (a.cluster || 0) + (b.cluster || 0),
      });
    }
  }
  if (constraints.length === 0) return;
  const beats = [...beatToX.keys()].sort((p, q) => p - q);
  const indexOf = (beat) => beats.findIndex((x) => Math.abs(x - beat) < 1e-6);
  const gaps = [];
  for (let i = 0; i < beats.length - 1; i += 1) {
    gaps.push(beatToX.get(beats[i + 1]) - beatToX.get(beats[i]));
  }
  let changed = false;
  for (const c of constraints) {
    const i0 = indexOf(c.fromBeat);
    const i1 = indexOf(c.toBeat);
    if (i0 < 0 || i1 <= i0) continue;
    let sum = 0;
    for (let i = i0; i < i1; i += 1) sum += gaps[i];
    if (sum >= c.minAdvance - 1e-9) continue;
    changed = true;
    if (sum > 1e-9) {
      const factor = c.minAdvance / sum;
      for (let i = i0; i < i1; i += 1) gaps[i] *= factor;
    } else {
      for (let i = i0; i < i1; i += 1) gaps[i] += c.minAdvance / (i1 - i0);
    }
  }
  if (!changed) return;
  let x = beatToX.get(beats[0]);
  for (let i = 1; i < beats.length; i += 1) {
    x += gaps[i - 1];
    beatToX.set(beats[i], x);
  }
}

/**
 * Barline pad floors for chords with a second column: the barline keeps
 * its usual MIN_BARLINE_PADDING daylight from the column too — the pre
 * floor at the chord's end beat (it is the last thing before the bar),
 * the post floor at its start (the first thing after). Same shape as the
 * lyric floors (lib/lyricSpacing computeBarlineLyricFloors), merged with
 * them by max. Empty without such a chord.
 */
function chordClusterBarlineFloors(voices) {
  const pre = new Map();
  const post = new Map();
  for (const voice of voices) {
    for (const e of collectVoiceEvents(voice.notes)) {
      if (!e.cluster) continue;
      const floor = MIN_BARLINE_PADDING + e.cluster;
      pre.set(e.endBeat, Math.max(pre.get(e.endBeat) || 0, floor));
      post.set(e.startBeat, Math.max(post.get(e.startBeat) || 0, floor));
    }
  }
  return { pre, post };
}

/**
 * Walk a voice's notes, emitting (startBeat, endBeat, spacing) events for
 * every note/rest/chord/tuplet element. Used to build a shared beat→x
 * map across voices so notes at the same beat align vertically.
 */
// Horizontal duration-spacing multiplier for the render in progress (the
// `spacingScale` constructor option). render() is synchronous and sets/restores
// it around the layout, so every collectVoiceEvents caller sees the same value.
let activeSpacingScale = 1;

function collectVoiceEvents(voiceNotes) {
  const events = [];
  let beat = 0;

  for (const element of voiceNotes) {
    if (Array.isArray(element)) {
      // Chord — duration from any note's length
      const lengths = element.filter((e) => e && e.length).map((e) => e);
      if (lengths.length === 0) continue;
      const first = lengths[0];
      const info = getDurationInfo(first.length);
      const dur = fractionToBeats(first.length) * dotFactor(first.dotted);
      const spacing = info.spacing * activeSpacingScale * dotFactor(first.dotted);
      events.push({
        startBeat: beat, endBeat: beat + dur, spacing, cluster: chordClusterWidth(element, info),
      });
      beat += dur;
      continue;
    }

    if (element.tuplet !== undefined && element.notes) {
      // Tuplet: nested notes with a ratio. Pro-rate each sub-note's
      // contribution by ratio[1]/ratio[0] (e.g. triplet = 2/3).
      const [actual, normal] = element.tuplet;
      for (const tEl of element.notes) {
        let length;
        let dotted;
        let chord = null;
        if (Array.isArray(tEl)) {
          // Chord inside tuplet
          const first = tEl.find((e) => e && e.length);
          if (!first) continue;
          length = first.length;
          dotted = first.dotted;
          chord = tEl;
        } else if (tEl && tEl.length) {
          length = tEl.length;
          dotted = tEl.dotted;
        } else {
          continue;
        }
        const info = getDurationInfo(length);
        const dur = fractionToBeats(length) * dotFactor(dotted) * (normal / actual);
        const spacing = info.spacing * activeSpacingScale * dotFactor(dotted) * (normal / actual);
        events.push({
          startBeat: beat,
          endBeat: beat + dur,
          spacing,
          cluster: chord ? chordClusterWidth(chord, info) : 0,
        });
        beat += dur;
      }
      continue;
    }

    // Skip non-note markers
    if (element.barline !== undefined) continue;
    if (
      element.ending !== undefined ||
      element.navigation !== undefined ||
      element.tempo !== undefined ||
      element.tempoChange !== undefined ||
      element.expression !== undefined ||
      element.rehearsal !== undefined ||
      element.dynamic !== undefined ||
      element.hairpin !== undefined
    ) continue;

    if (!element.length) continue;

    const info = getDurationInfo(element.length);
    const dur = fractionToBeats(element.length) * dotFactor(element.dotted);
    const spacing = info.spacing * activeSpacingScale * dotFactor(element.dotted);
    events.push({ startBeat: beat, endBeat: beat + dur, spacing });
    beat += dur;
  }

  return events;
}

/**
 * Build a shared beat → x map from all voices' events. The width of
 * each gap between consecutive layout beats is the maximum width
 * required by any voice covering that gap (pro-rated by event duration).
 */
function computeBeatLayout(voices, startX) {
  const voiceEvents = voices.map((voice) => collectVoiceEvents(voice.notes));

  const beats = new Set([0]);
  for (const events of voiceEvents) {
    for (const ev of events) {
      beats.add(ev.startBeat);
      beats.add(ev.endBeat);
    }
  }
  const sorted = [...beats].sort((a, b) => a - b);

  // A voice's events are contiguous and ascending, so at most ONE of them
  // covers any gap — sweep a per-voice cursor forward with the gaps instead
  // of rescanning every event per gap (which was O(beats x events), the
  // hottest loop in the whole layout).
  const map = new Map([[sorted[0], startX]]);
  const cursors = new Array(voiceEvents.length).fill(0);
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i];
    const z = sorted[i + 1];
    const gap = z - a;
    let maxWidth = 0;
    for (let vi = 0; vi < voiceEvents.length; vi += 1) {
      const events = voiceEvents[vi];
      let c = cursors[vi];
      while (c < events.length && events[c].endBeat < z - 0.0001) c += 1;
      cursors[vi] = c;
      const ev = events[c];
      if (ev && ev.startBeat <= a + 0.0001 && ev.endBeat >= z - 0.0001) {
        const evDur = ev.endBeat - ev.startBeat;
        const contribution = ev.spacing * (gap / evDur);
        if (contribution > maxWidth) maxWidth = contribution;
      }
    }
    map.set(z, map.get(a) + maxWidth);
  }

  return map;
}

function chordGlyphFor(info) {
  if (info.name === 'whole') return NOTEHEAD_WHOLE_GLYPH;
  if (info.name === 'half') return NOTEHEAD_HALF_GLYPH;
  return NOTEHEAD_BLACK_GLYPH;
}

/**
 * A chord's noteheads, into its group (translated to (x, 0)). Heads a
 * second apart take the stem's far side (lib/chordHeads.js), so a cluster
 * reads as two columns meeting at the stem instead of overlapping.
 * @returns {{ offsets: number[], minOffset: number, maxOffset: number,
 *   headWidth: number }} each head's x offset (order of yPositions)
 */
function appendChordHeads(chordGroup, yPositions, info, stemDown) {
  const glyph = chordGlyphFor(info);
  const headWidth = (glyph.bbox.xMax - glyph.bbox.xMin) * SMUFL_SCALE;
  const layout = chordHeadOffsets(yPositions, stemDown, headWidth);
  yPositions.forEach((noteY, k) => {
    const head = createSmuflGlyph(glyph, 'note-head');
    head.setAttribute('transform', `translate(${layout.offsets[k]}, ${noteY})`);
    chordGroup.appendChild(head);
  });
  return { ...layout, headWidth };
}

/**
 * A chord's single stem from its anchor head, and, unless it is beamed,
 * its flag(s) at the stem tip — on the stem's right for stem up and stem
 * down alike (the SMuFL flag glyphs are drawn from the stem), as a single
 * note's (components/Note). Nothing for a stemless (whole) chord.
 */
function appendChordStem(chordGroup, yPositions, info, stemDown, beamed) {
  if (!info.hasStem) return;
  const minY = Math.min(...yPositions);
  const maxY = Math.max(...yPositions);
  const stemX = stemDown ? -HEAD_TIP_X : HEAD_TIP_X;
  const stemY1 = stemDown ? minY - HEAD_TIP_Y : maxY + HEAD_TIP_Y;
  // Stem tip's head end: bottom head (maxY) for stem-down, top head (minY)
  // for stem-up.
  const stemAttachY = stemDown ? maxY - HEAD_TIP_Y : minY + HEAD_TIP_Y;
  const stemLen = effectiveStemLength({
    attachY: stemAttachY,
    stemDown,
    baseLength: STEM_LENGTH,
    middleLineY: MIDDLE_LINE_Y,
  });
  const stemY2 = stemDown ? stemAttachY + stemLen : stemAttachY - stemLen;
  chordGroup.appendChild(
    createLine(stemX, stemY1, stemX, stemY2, {
      class: 'note-stem',
      stroke: 'currentColor',
      'stroke-width': STEM_THICKNESS,
    })
  );
  if (beamed || !(info.flags > 0)) return;
  const dir = stemDown ? 'Down' : 'Up';
  const name = info.flags === 1 ? 'flag8th' : info.flags === 2 ? 'flag16th' : 'flag32nd';
  const flagGlyph = FLAG_GLYPHS[`${name}${dir}`];
  if (!flagGlyph) return;
  const flag = createSmuflGlyph(flagGlyph, 'note-flag');
  // Same anchor and trim as a single note's flag (components/Note).
  flag.setAttribute('transform', `translate(${stemX}, ${stemY2}) scale(0.85)`);
  chordGroup.appendChild(flag);
}

// --- Multi-verse lyrics — SPEC-multi-verse-lyrics.md ----------------------
// Descender allowance (px) below a lyric line's baseline when reserving
// vertical room for the verse block. JOB 2 sized this for a 15px font
// (~4px descender + air = 8); JOB 5 (SPEC-lyric-engraving-scale.md) raises
// LYRIC_FONT_SIZE to 39px, so this is scaled by the same ratio (8 x 39/15
// = 20.8) rather than left stale at the old font's proportions.
const LYRIC_BLOCK_DESCENT_PAD = Math.round(8 * (LYRIC_FONT_SIZE / 15));

// lyricSyllableForVerse / maxLyricVerseCount moved to lib/lyricSpacing.js
// (imported above) so the spacing pass and the renderer share one
// definition of "which verse does this syllable belong to".

// Clear air (px) required between a staff's lowest content ink (down-stem
// tips, beams, low noteheads/ledgers) and the RENDERED lyric glyphs — not
// just the baseline (JOB 4). The flat 8px JOB 4 value only budgeted air
// beyond the baseline; it happened to clear the legacy 15px font's small
// ascenders by coincidence. JOB 5 (SPEC-lyric-engraving-scale.md) raises
// the font to 39px real-hymnal proportions, so the clearance now explicitly
// reserves the measured ascender reach (LYRIC_ASCENDER_RATIO x
// LYRIC_FONT_SIZE = 0.71 x 39 ≈ 28px) plus the original 8px of breathing
// room, so ascenders themselves — not just the baseline — clear the ink.
const LYRIC_BASELINE_AIR_GAP = 8;
const LYRIC_BASELINE_CLEARANCE =
  Math.round(LYRIC_FONT_SIZE * LYRIC_ASCENDER_RATIO) + LYRIC_BASELINE_AIR_GAP;

/**
 * Per-staff lyric baseline (JOB 4): the legacy LYRIC_BASE_Y, pushed down
 * when the staff's content descends into the lyric band so down-stem
 * voices (alto on a shared treble staff) never overlap the text.
 * @param {number} contentLowestY - staff-local lowest ink y (>= bottom line)
 */
function lyricBaselineFor(contentLowestY) {
  return Math.max(LYRIC_BASE_Y, contentLowestY + LYRIC_BASELINE_CLEARANCE);
}

/**
 * Bottom edge (staff-local y) of a staff's lyric verse block below the
 * given baseline, or 0 when nothing needs reserving. A single verse at
 * the LEGACY baseline contributes nothing so legacy output stays
 * pixel-identical (SPEC-multi-verse-lyrics.md rule 5) — but a SHIFTED
 * single verse (JOB 4) must reserve room, since it now reaches below
 * where the legacy layout put it.
 */
function lyricBlockBottomAt(baseY, verseCount) {
  if (!(verseCount > 0)) return 0;
  if (verseCount === 1 && baseY <= LYRIC_BASE_Y) return 0; // legacy layout
  return baseY + (verseCount - 1) * VERSE_LINE_HEIGHT + LYRIC_BLOCK_DESCENT_PAD;
}

// --- Two voices per staff (close score) — SPEC-multi-voice-staff.md -------
// Rightward shift applied to the down-stem (second) voice's notehead when
// it collides with the up-stem voice at the same beat: a unison or second
// (diatonic distance ≤ 1 → staff-Y distance ≤ 10px), or a voice crossing
// (the lower voice's head ABOVE the upper voice's). ~One notehead width.
const SHARED_STAFF_COLLISION_OFFSET = 22;
// Staff-Y distance (px) at or below which the two voices' heads count as
// colliding. A diatonic second is one half-space = 10px in the
// pitchToStaffY frame; the extra 0.5 is float slop so an exact 10.0 always
// compares as "collides". A NEGATIVE difference means the lower voice's
// head sits ABOVE the upper voice's (a crossing), which also collides —
// hence the single `<=` test rather than an absolute-value band.
const SHARED_STAFF_COLLISION_MAX_DY = 10.5;

/** Stable float key for beat-position maps used by shared-staff logic. */
const sharedBeatKey = (beat) => beat.toFixed(4);

/**
 * Build the staff model for shared-staff (close score) rendering, and
 * validate the shared-staff constraints from SPEC-multi-voice-staff.md:
 *   - at most 2 voices per `staff` value (throw otherwise),
 *   - voices sharing a staff must agree on the clef (first voice's
 *     resolved clef wins when the second omits it; a declared mismatch
 *     throws),
 *   - voices sharing a staff must have equal total duration.
 *
 * Voices WITHOUT a `staff` key each get their own staff (exactly today's
 * behavior), so with no `staff` keys the model is a 1:1 voice→staff map.
 *
 * @param {Array} voices - parsed (canonical) voices
 * @returns {{
 *   staves: Array<{key: string, voiceIndices: number[], clef: string|undefined}>,
 *   voiceStaffIndex: number[],
 *   voiceSlot: number[],
 *   staffCount: number,
 *   hasSharedStaves: boolean,
 * }}
 */
function buildStaffModel(voices) {
  const staves = [];
  const keyToStaff = new Map();
  const voiceStaffIndex = new Array(voices.length);
  const voiceSlot = new Array(voices.length);
  let hasSharedStaves = false;

  voices.forEach((voice, vi) => {
    const hasKey = voice.staff !== undefined && voice.staff !== null;
    let staff;
    if (hasKey && keyToStaff.has(voice.staff)) {
      staff = keyToStaff.get(voice.staff);
    } else {
      staff = {
        key: hasKey ? voice.staff : `voice-${vi}`,
        index: staves.length,
        voiceIndices: [],
        clef: undefined,
      };
      staves.push(staff);
      if (hasKey) keyToStaff.set(voice.staff, staff);
    }
    voiceStaffIndex[vi] = staff.index;
    voiceSlot[vi] = staff.voiceIndices.length;
    staff.voiceIndices.push(vi);
  });

  for (const staff of staves) {
    if (staff.voiceIndices.length > 2) {
      throw new Error(
        `Staff "${staff.key}" is declared by ${staff.voiceIndices.length} voices; `
        + 'at most 2 voices may share a staff.'
      );
    }
    if (staff.voiceIndices.length !== 2) continue;
    hasSharedStaves = true;
    const [ai, bi] = staff.voiceIndices;
    const a = voices[ai];
    const b = voices[bi];
    // First declared voice's resolved clef wins; a declared mismatch throws.
    const resolvedClef = a.clef || inferClef(a.notes);
    if (b.clef && b.clef !== resolvedClef) {
      throw new Error(
        `Voices "${a.id}" and "${b.id}" share staff "${staff.key}" but have `
        + `different clefs ("${resolvedClef}" vs "${b.clef}").`
      );
    }
    staff.clef = resolvedClef;
    // Equal total duration — shared-staff voices are implicitly
    // barline-synchronized (same rule as brace groups).
    const totalBeats = (notes) => {
      let end = 0;
      for (const ev of collectVoiceEvents(notes)) {
        if (ev.endBeat > end) end = ev.endBeat;
      }
      return end;
    };
    const da = totalBeats(a.notes);
    const db = totalBeats(b.notes);
    if (Math.abs(da - db) > 1e-6) {
      throw new Error(
        `Voices "${a.id}" and "${b.id}" share staff "${staff.key}" but have `
        + `unequal total durations (${da} vs ${db} beats).`
      );
    }
  }

  return {
    staves,
    voiceStaffIndex,
    voiceSlot,
    staffCount: staves.length,
    hasSharedStaves,
  };
}

/**
 * Walk one voice's (system-sliced, ottava-shifted) notes and collect the
 * cross-voice information shared-staff rendering needs about the PARTNER
 * voice:
 *   - onsets: beatKey → { maxY, minY, ys, dotted, length }. maxY is the
 *     LOWEST staff-Y (largest y) of the pitched event starting at that
 *     beat — collision rule 4 compares the down-stem voice's highest head
 *     against the up-stem voice's lowest. minY (highest head) is the
 *     mirror: it lets the UP-STEM voice predict whether its partner will
 *     shift, so its augmentation dot can clear the offset cluster. ys /
 *     dotted / length feed the dotted-unison dedupe (a same-value dotted
 *     unison in a space renders ONE dot for both voices).
 *   - rests: beatKey → duration in beats for top-level rests (rest
 *     dedupe/shift rule 5). Rests inside tuplets are not collected — the
 *     tuplet render path keeps its legacy placement.
 *
 * @param {Array} voiceNotes
 * @param {string} clef
 * @returns {{ onsets: Map<string, {maxY:number}>, rests: Map<string, number> }}
 */
function collectSharedStaffEvents(voiceNotes, clef) {
  const onsets = new Map();
  const rests = new Map();
  let beat = 0;
  const addOnset = (b, ys, dotted, length) => {
    if (ys.length === 0) return;
    onsets.set(sharedBeatKey(b), {
      maxY: Math.max(...ys),
      minY: Math.min(...ys),
      ys,
      dotted: dotCount(dotted),
      length,
    });
  };

  for (const element of voiceNotes) {
    if (!element) continue;
    if (Array.isArray(element)) {
      const first = element.find((n) => n && n.length);
      if (!first) continue;
      const dur = fractionToBeats(first.length) * dotFactor(first.dotted);
      addOnset(
        beat,
        element.filter((n) => n && n.pitch).map((n) => pitchToStaffY(n.pitch, clef)),
        first.dotted,
        first.length
      );
      beat += dur;
      continue;
    }
    if (element.tuplet !== undefined && element.notes) {
      const [actual, normal] = element.tuplet;
      for (const tEl of element.notes) {
        let length;
        let dotted;
        let ys = [];
        if (Array.isArray(tEl)) {
          const f = tEl.find((n) => n && n.length);
          if (!f) continue;
          length = f.length;
          dotted = f.dotted;
          ys = tEl
            .filter((n) => n && n.pitch)
            .map((n) => pitchToStaffY(n.pitch, clef));
        } else if (tEl && tEl.length) {
          length = tEl.length;
          dotted = tEl.dotted;
          if (tEl.pitch) ys = [pitchToStaffY(tEl.pitch, clef)];
        } else {
          continue;
        }
        const dur = fractionToBeats(length) * dotFactor(dotted) * (normal / actual);
        addOnset(beat, ys, dotted, length);
        beat += dur;
      }
      continue;
    }
    if (getMarkerType(element) !== null) continue;
    if (element.position !== undefined && element.length) {
      // Percussion — occupies time but contributes no collision pitch.
      beat += fractionToBeats(element.length) * dotFactor(element.dotted);
      continue;
    }
    if (!element.length) continue;
    const dur = fractionToBeats(element.length) * dotFactor(element.dotted);
    if (element.pitch) {
      addOnset(beat, [pitchToStaffY(element.pitch, clef)], element.dotted, element.length);
    } else {
      rests.set(sharedBeatKey(beat), dur);
    }
    beat += dur;
  }

  return { onsets, rests };
}

/**
 * Check if an element needs a dedicated render branch rather than the
 * note/rest/chord path. Returns the branch name, or null.
 *
 * `tuplet` is checked first and is NOT in MARKER_KEYS: unlike the true
 * inline markers it occupies time, so the beat-walkers in lib/ treat it as
 * sounding. Only the renderer's dispatch calls it a "marker type".
 * MARKER_KEYS is ordered, and first match wins, so the result for an
 * element carrying two marker keys is unchanged from the old if-chain.
 */
function getMarkerType(element) {
  if (Array.isArray(element)) return null;
  if (element.tuplet !== undefined) return 'tuplet';
  return MARKER_KEYS.find((k) => element[k] !== undefined) || null;
}

const ACCIDENTAL_TYPE_MAP = {
  '#': 'sharp',
  b: 'flat',
  '##': 'doubleSharp',
  bb: 'doubleFlat',
};

/**
 * Decide which accidental glyph (if any) to draw before a note,
 * honouring in-measure accidental memory per standard engraving
 * (Gould "Behind Bars" pp. 80-85): an accidental is drawn only when the pitch's
 * alteration differs from what is currently in effect for that exact
 * letter+octave — which starts as the key signature and is updated by any
 * earlier accidental in the same measure. A repeated same-alteration note in
 * the measure draws nothing; a note returning to the key state draws a natural
 * (or the key's own accidental) to cancel. `memory` is a Map keyed by
 * `letter+octave` -> the alteration last shown, reset per measure by the
 * caller (see `measureAccidentalMemory`).
 *
 * @param {string} pitchAccidental - "" | "#" | "b" | "##" | "bb"
 * @param {string} pitchLetter - "A".."G"
 * @param {number} octave
 * @param {{ type: 'sharp'|'flat'|'none', accidentals: string[] }} keyInfo
 * @param {Map<string,string>} memory
 * @returns {'sharp'|'flat'|'natural'|'doubleSharp'|'doubleFlat'|null}
 */
function accidentalGlyphWithMemory(pitchAccidental, pitchLetter, octave, keyInfo, memory) {
  const key = `${pitchLetter}${octave}`;
  let inEffect;
  if (memory.has(key)) {
    inEffect = memory.get(key);
  } else {
    const keyAlters =
      keyInfo && keyInfo.type !== 'none' && keyInfo.accidentals.includes(pitchLetter);
    inEffect = keyAlters ? (keyInfo.type === 'sharp' ? '#' : 'b') : '';
  }
  if (pitchAccidental === inEffect) return null;
  memory.set(key, pitchAccidental);
  if (pitchAccidental === '') return 'natural';
  return ACCIDENTAL_TYPE_MAP[pitchAccidental] || null;
}

/**
 * Return the accidental-memory Map for the measure containing `beat`, clearing
 * it whenever the measure changes so accidentals reset at every barline.
 * Unmetered voices (`measureLength` null) reset at every distinct beat, so each
 * note re-shows its accidental. `state` is a per-voice `{ memory, marker }`
 * carried across the note loop.
 */
function measureAccidentalMemory(beat, measureLength, state, pickupBeats = 0) {
  const marker = measureLength
    ? measureIndexAt(beat, measureLength, pickupBeats)
    : beat;
  if (marker !== state.marker) {
    state.memory.clear();
    state.marker = marker;
  }
  return state.memory;
}

/**
 * SHARED NATURAL-WIDTH METRIC + per-system spring layout.
 *
 * THE single source of truth for "how wide is a run of measures laid out as
 * one system, and where does every note land". Both the system BREAKER (to
 * decide break points) and the RENDERER (to lay each system out and to floor
 * justification) call this — so breaking and rendering agree by construction.
 *
 * Estimate ≠ actual was the root-cause bug class: the breaker used to decide
 * breaks from an approximate additive per-measure intrinsic-width table while
 * the renderer laid systems out with this exact spring pipeline (natural
 * `computeBeatLayout` + per-interior-boundary daylight + a trailing gap
 * PROPORTIONAL to the last note's duration + the per-system prelude). Any
 * mismatch overpacked some width; since justification only stretches (never
 * compresses below natural), the last note got crammed under its minimum
 * trailing or pushed past the viewBox. Computing both from this one function
 * removes the mismatch entirely.
 *
 * @param {Array<{notes:Array}>} sliceVoices  the system's voices, notes
 *   already sliced to this system's measure range.
 * @param {Array<Array>} slicedVoiceNotes  per-voice sliced notes (for
 *   leading-marker offset detection).
 * @param {number} perSystemMusicStartX  x where music begins after the
 *   prelude (clef + key sig + time sig). This carries the prelude term.
 * @param {?number} sharedMeasureLength  beats per measure (barline cadence).
 * @param {?number} systemRightX  if null/undefined, returns the NATURAL
 *   (unstretched) layout and `naturalRightX`. If a number > naturalRightX,
 *   the inter-note springs stretch to fill out to it (justified system).
 * @returns {{
 *   naturalRightX: number,        // closing-barline x at natural (= the metric)
 *   stretchedBeatToX: Map<number,number>,
 *   prePadMap: Map<number,number>,
 *   postPadMap: Map<number,number>,
 *   barlineGap: number,
 *   trailingBarlineGap: number,
 *   systemEndBeat: number,
 *   measureCountFromBeats: number,
 * }}
 */
function computeSystemSpringLayout(
  sliceVoices,
  slicedVoiceNotes,
  perSystemMusicStartX,
  sharedMeasureLength,
  systemRightX = null,
  opts = {},
) {
  // Natural beat→x for this system (no stretch).
  const naturalBeatToX = computeBeatLayout(sliceVoices, perSystemMusicStartX);

  // Syllable-width-aware minima (SPEC-lyric-spacing.md JOB 1): widen the
  // NATURAL map so consecutive same-verse syllables never crowd. Applied
  // here — the single shared metric — so the breaker sees wider measures
  // and justification (which only stretches from natural) preserves the
  // minima. No-op (map untouched) for lyric-free input.
  applyLyricSpacing(naturalBeatToX, sliceVoices);
  // A chord's second column (heads across the stem) widens it the same way
  applyChordClusterSpacing(
    naturalBeatToX,
    sliceVoices,
    (beat) => Boolean(sharedMeasureLength) && beat > 0 &&
      isMeasureBoundary(beat, sharedMeasureLength, opts.pickupBeats || 0),
  );

  // Last beat across all voices (system end).
  let systemEndBeat = 0;
  for (const v of sliceVoices) {
    for (const e of collectVoiceEvents(v.notes)) {
      if (e.endBeat > systemEndBeat) systemEndBeat = e.endBeat;
    }
  }

  const sortedBeats = [...naturalBeatToX.keys()].sort((a, b) => a - b);

  // Interior measure boundary: a measure-grid boundary (pickup-shifted —
  // lib/measureGrid.js), strictly inside the system. The spring whose RIGHT
  // endpoint lands here crosses a barline (Gould "Behind Bars", Spacing).
  const layoutPickupBeats = opts.pickupBeats || 0;
  const isInteriorBoundary = (beat) => {
    if (!sharedMeasureLength) return false;
    if (beat <= 0) return false;
    if (beat >= sortedBeats[sortedBeats.length - 1] - 1e-6) return false;
    return isMeasureBoundary(beat, sharedMeasureLength, layoutPickupBeats);
  };

  const activeBeats = sortedBeats;

  // Leading-offset: leading repeat-barline markers advance the cursor at
  // music start without updating barlineOffset; the first spring's space is
  // anchored past them. Mirrors the voice-loop's cursorX advances.
  let leadingMusicOffset = 0;
  const firstSliceWithNotes = slicedVoiceNotes.find((n) => n && n.length > 0);
  if (firstSliceWithNotes) {
    for (const el of firstSliceWithNotes) {
      if (getMarkerType(el) === null && el && (el.length || el.position !== undefined || Array.isArray(el))) {
        break;
      }
      if (el && (el.barline === 'repeat-start' || el.barline === 'repeat-both')) {
        leadingMusicOffset +=
          REPEAT_BARLINE_DOT_EDGE_OFFSET + REPEAT_BARLINE_INNER_PAD + HEAD_TIP_X;
      }
    }
  }

  // Verse-number leading reservation (SPEC-lyric-spacing.md JOB 1): when the
  // system opens on a lyric-bearing note of a multi-verse voice, shift the
  // music start right so the end-anchored verse numbers clear the prelude
  // block. Rides the same leading-offset mechanism as leading repeat
  // barlines, so it flows into fixedOffsetSum / naturalRightX and the
  // breaker accounts for it. Zero for lyric-free / single-verse input.
  leadingMusicOffset += verseNumberLeadReservation(
    sliceVoices,
    opts.voiceVerseCounts || null
  );

  // A chord opening the system with a second column (it may land left of
  // the stem) keeps the prelude's daylight from that column.
  let leadingCluster = 0;
  for (const v of sliceVoices) {
    const first = collectVoiceEvents(v.notes)[0];
    if (first && first.startBeat === 0 && first.cluster > leadingCluster) {
      leadingCluster = first.cluster;
    }
  }
  leadingMusicOffset += leadingCluster;

  // Per-boundary natural pre/post (last-note duration before the bar, first-
  // note duration after) for duration-proportional gap splits.
  let interiorBoundaryCount = 0;
  const preBarlineNatural = new Map();
  const postBarlineNatural = new Map();
  if (sharedMeasureLength && activeBeats.length > 1) {
    const lastBeat = activeBeats[activeBeats.length - 1];
    for (let i = 1; i < activeBeats.length - 1; i += 1) {
      const b = activeBeats[i];
      if (b > 0 && b < lastBeat &&
          isMeasureBoundary(b, sharedMeasureLength, layoutPickupBeats)) {
        interiorBoundaryCount += 1;
        const preNat = naturalBeatToX.get(b) - naturalBeatToX.get(activeBeats[i - 1]);
        const postNat = naturalBeatToX.get(activeBeats[i + 1]) - naturalBeatToX.get(b);
        preBarlineNatural.set(b, preNat);
        postBarlineNatural.set(b, postNat);
      }
    }
  }

  // Barline↔syllable clearance (SPEC-pickup-and-barline-lyrics.md JOB A):
  // per-boundary FLOORS for the barline pads so a wide syllable centered on
  // a measure's first (or last) note never reaches under the barline. The
  // floors ride the pad mechanism (not the map) because the LEADING
  // post-pad is capped at barlinePadCap — widening the natural map alone
  // could never guarantee the clearance. Computed from the (lyric-widened)
  // natural map, whose gaps justification only ever stretches, so a floor
  // sufficient at natural stays sufficient at any width. Empty for
  // lyric-free input — every pad keeps its exact legacy value.
  const lyricBarlineFloors = computeBarlineLyricFloors(
    sliceVoices,
    sortedBeats.length > 1
      ? [...preBarlineNatural.keys(), sortedBeats[sortedBeats.length - 1]]
      : [],
    naturalBeatToX,
    HEAD_TIP_X,
  );
  // A chord's second column keeps the barline's daylight too (merged by max)
  const clusterFloors = chordClusterBarlineFloors(sliceVoices);
  for (const side of ['pre', 'post']) {
    for (const [b, floor] of clusterFloors[side]) {
      const lyric = lyricBarlineFloors[side].get(b) || 0;
      if (floor > lyric) lyricBarlineFloors[side].set(b, floor);
    }
  }
  // Fold the floors into the boundary NATURALS so the spring solver budgets
  // for them: pads are paid out of each boundary spring's stretched length
  // (split preNat:postNat), so a pad floor above its share would otherwise
  // push the closing barline past the justify target, where the edge clamp
  // in emitAutoBarline would crush the very daylight the floor guarantees.
  // Raising the naturals keeps pads ≤ shares at every stretch. No-op (maps
  // untouched) when the floors are empty.
  for (const [b, floor] of lyricBarlineFloors.pre) {
    if (preBarlineNatural.has(b) && floor > preBarlineNatural.get(b)) {
      preBarlineNatural.set(b, floor);
    }
  }
  for (const [b, floor] of lyricBarlineFloors.post) {
    if (postBarlineNatural.has(b) && floor > postBarlineNatural.get(b)) {
      postBarlineNatural.set(b, floor);
    }
  }
  const trailingLyricFloor = sortedBeats.length > 1
    ? lyricBarlineFloors.pre.get(sortedBeats[sortedBeats.length - 1]) || 0
    : 0;

  // Mid-system time-signature changes (SPEC-time-signature-changes.md): the
  // new signature is drawn right after its barline, so the boundary's
  // LEADING pad grows by the glyph's width. A fixed (unstretchable) extra,
  // budgeted like the barline offsets so justification still lands on the
  // target edge. Keyed by the layout's own boundary beat (float-tolerant).
  // Empty without change markers — every pad keeps its legacy value.
  const timeSigExtraByBeat = new Map();
  if (opts.timeSigChanges && opts.timeSigChanges.length) {
    for (const { beat, width } of opts.timeSigChanges) {
      for (const b of preBarlineNatural.keys()) {
        if (Math.abs(b - beat) < 1e-6) {
          timeSigExtraByBeat.set(b, width);
          break;
        }
      }
    }
  }
  let timeSigExtraSum = 0;
  for (const w of timeSigExtraByBeat.values()) timeSigExtraSum += w;

  // Build springs. Barline-crossing springs carry the FULL across-bar
  // daylight (pre + post gap) — the (possibly lyric-raised) boundary
  // naturals; the trailing spring's natural is floored at the trailing
  // lyric clearance for the same budget reason.
  const allSprings = [];
  const trailingSpringBuildIdx = sortedBeats.length - 2;
  for (let i = 0; i < sortedBeats.length - 1; i += 1) {
    const a = sortedBeats[i];
    const z = sortedBeats[i + 1];
    let natLength = naturalBeatToX.get(z) - naturalBeatToX.get(a);
    if (isInteriorBoundary(z)) {
      natLength = preBarlineNatural.get(z) + postBarlineNatural.get(z);
    } else if (i === trailingSpringBuildIdx && trailingLyricFloor > natLength) {
      natLength = trailingLyricFloor;
    }
    const K = Math.max(natLength, 1);
    allSprings.push({ natLength, K });
  }

  // Each interior boundary needs HEAD_TIP_X on each side (glyph-edge gaps);
  // the trailing barline needs one HEAD_TIP_X on its pre-side.
  const interiorBarlineOffset = 2 * HEAD_TIP_X * interiorBoundaryCount;
  const trailingBarlineOffset = HEAD_TIP_X;
  const measureCountFromBeats = interiorBoundaryCount + 1;

  // Solve the spring stretch toward systemRightX. When systemRightX is null
  // we pass a budget that forces slack ≤ 0, yielding natural lengths — the
  // breaker only needs naturalRightX, and an unjustified system renders at
  // natural too. (We then recompute naturalRightX below and the caller may
  // re-call us with a real systemRightX to justify.)
  const targetRightX = systemRightX == null ? 0 : systemRightX;
  const fixedOffsetSum =
    perSystemMusicStartX
    + leadingMusicOffset
    + trailingBarlineOffset
    + interiorBarlineOffset
    + timeSigExtraSum;
  const stretchableBudget = targetRightX - fixedOffsetSum;

  // LAST-SYSTEM STRETCH CAP (Gould "Behind Bars", Systems; LilyPond/Dorico).
  // The spring solver applies a single force F to every spring, and because
  // each spring's stretchability K ≈ its natural length, the stretch RATIO
  // (natLength + F·K)/natLength ≈ 1 + F is UNIFORM across springs. So the
  // median inter-note gap reaches LAST_SYSTEM_STRETCH_CAP× natural exactly at
  // F = cap − 1. `cappedRightX` is the system right edge at that force:
  //   stretchableBudget = sumNat + (cap−1)·sumK  →  + fixed offsets.
  // The renderer renders a last/only system at min(container, cappedRightX):
  // below cappedRightX it justifies normally; past it the springs freeze at
  // the cap and the system is left RAGGED-LEFT. Continuous — no snap.
  const sumNatForCap = allSprings.reduce((a, s) => a + s.natLength, 0);
  const sumKForCap = allSprings.reduce((a, s) => a + s.K, 0);
  const cappedRightX =
    fixedOffsetSum + sumNatForCap + (LAST_SYSTEM_STRETCH_CAP - 1) * sumKForCap;
  const stretchedGaps = justifySystemSpring(
    allSprings,
    0,
    stretchableBudget,
    { isLast: false, measureCount: measureCountFromBeats },
  );

  // Median inter-note gap from the STRETCHED non-boundary springs — the
  // reference scale for the across-barline cap. Inter-note springs are every
  // spring whose right endpoint is NOT an interior boundary and is NOT the
  // trailing (closing-barline) spring. Per Gould "Behind Bars" (Spacing) and
  // LilyPond/Dorico BarLine.padding (~1 staff space) the across-barline
  // daylight is a modest roughly-fixed gap, NOT a full note allocation.
  const trailingSpringIdxForMedian = sortedBeats.length - 2;
  const interNoteStretched = [];
  for (let i = 0; i < sortedBeats.length - 1; i += 1) {
    const z = sortedBeats[i + 1];
    if (preBarlineNatural.has(z) || i === trailingSpringIdxForMedian) continue;
    interNoteStretched.push(stretchedGaps[i]);
  }
  let medianInterNoteGap = 0;
  if (interNoteStretched.length > 0) {
    const vals = [...interNoteStretched].sort((a, b) => a - b);
    const m = Math.floor(vals.length / 2);
    medianInterNoteGap = vals.length % 2 ? vals[m] : 0.5 * (vals[m - 1] + vals[m]);
  }
  // The documented cap: applied pad = max(MIN_BARLINE_PADDING,
  // BARLINE_GAP_RATIO × medianInterNoteGap). When there are NO inter-note
  // springs to scale against (one note per measure, e.g. whole-note bars)
  // the across-barline spring is the ONLY horizontal spacing mechanism and
  // there is nowhere to redistribute freed slack — so the cap is disabled
  // (Infinity) and the boundary spring stretches freely, exactly as before.
  // Capping it there would cram every whole-note measure to the floor and
  // dump all justification slack onto the trailing spring.
  const barlinePadCap = medianInterNoteGap > 0
    ? Math.max(MIN_BARLINE_PADDING, BARLINE_GAP_RATIO * medianInterNoteGap)
    : Infinity;

  // Build per-boundary pads, splitting each barline-crossing spring's
  // stretched length into pre/post in proportion to the adjacent note
  // durations. The two sides of a barline are NOT symmetric — the barline
  // coincides with the NEXT measure's downbeat (Gould "Behind Bars", Spacing):
  //   • PRE-pad  = last note → barline = TRAILING daylight. The last note
  //     occupies real time UP TO the barline, so this is duration-PROPORTIONAL
  //     (its stretched share), floored at MIN_BARLINE_PADDING. NOT capped — a
  //     half is owed ~1.4× a quarter's trailing.
  //   • POST-pad = barline → first note = LEADING daylight. The first note IS
  //     the downbeat (no duration between it and the barline), so this is a
  //     small FIXED gap — floored at MIN_BARLINE_PADDING and CAPPED at
  //     barlinePadCap (commit 466a53c).
  // Only the LEADING (post) cap frees slack; it is redistributed to the inter-
  // note springs below so the system still justifies fully to its right edge.
  const prePadMap = new Map();
  const postPadMap = new Map();
  let freedBarlineSlack = 0;
  for (let i = 0; i < sortedBeats.length - 1; i += 1) {
    const z = sortedBeats[i + 1];
    if (!preBarlineNatural.has(z)) continue;
    const preNat = preBarlineNatural.get(z);
    const postNat = postBarlineNatural.get(z);
    const span = preNat + postNat;
    const stretched = stretchedGaps[i];
    const preShare = span > 0 ? stretched * (preNat / span) : stretched / 2;
    const postShare = span > 0 ? stretched * (postNat / span) : stretched / 2;
    // Lyric clearance floors (JOB A) — 0 when no wide syllable abuts this
    // boundary, so lyric-free pads are untouched.
    const preLyricFloor = lyricBarlineFloors.pre.get(z) || 0;
    const postLyricFloor = lyricBarlineFloors.post.get(z) || 0;
    // TRAILING: proportional, floored only (no cap).
    const prePad = Math.max(preLyricFloor, MIN_BARLINE_PADDING, preShare);
    // LEADING: floored AND capped — but the lyric floor OVERRIDES the cap
    // (the cap exists to keep downbeats tight, never to strike text).
    const postPad = Math.max(
      postLyricFloor,
      Math.min(barlinePadCap, Math.max(MIN_BARLINE_PADDING, postShare))
    );
    // Freed slack = ONLY the leading (post) excess; the boundary spring's full
    // stretched length is preShare + postShare, and we now spend prePad (≈
    // preShare, the trailing keeps its proportional length) + postPad (capped),
    // so the released amount is postShare − postPad.
    freedBarlineSlack += Math.max(0, postShare - postPad);
    prePadMap.set(z, prePad);
    postPadMap.set(z, postPad + (timeSigExtraByBeat.get(z) || 0));
  }

  const trailingSpringIdx = sortedBeats.length - 2;
  // Redistribute the freed LEADING across-barline slack across the non-boundary
  // springs (inter-note springs AND the trailing closing-barline spring)
  // PROPORTIONAL to each spring's current stretched length — the leading-cap
  // commit (466a53c). This keeps the system justified to systemRightX and
  // preserves the rhythm-proportional invariant: scaling every recipient by the
  // same factor keeps equal inter-note gaps equal AND lets the trailing
  // (closing-barline) spring keep its duration-proportional length (a half note
  // gets more trailing than a quarter).
  if (freedBarlineSlack > 0) {
    const targetIdx = [];
    let targetTotal = 0;
    for (let i = 0; i < sortedBeats.length - 1; i += 1) {
      const z = sortedBeats[i + 1];
      if (preBarlineNatural.has(z)) continue; // boundary springs stay zeroed
      targetIdx.push(i);
      targetTotal += stretchedGaps[i];
    }
    if (targetTotal > 0) {
      for (const i of targetIdx) {
        stretchedGaps[i] += freedBarlineSlack * (stretchedGaps[i] / targetTotal);
      }
    } else if (targetIdx.length > 0) {
      const perSpring = freedBarlineSlack / targetIdx.length;
      for (const i of targetIdx) stretchedGaps[i] += perSpring;
    }
  }

  // The last measure's trailing (closing-barline) daylight is NOT capped: the
  // barline coincides with the next downbeat, so the last note occupies real
  // time up to it and its trailing is duration-PROPORTIONAL — a half is owed
  // ~1.4× a quarter, a whole ~2×. The trailing spring keeps its
  // natural/stretched length (floored at MIN_BARLINE_PADDING below); on a
  // justified system the spring solver already grew it proportionally, and the
  // breaker reserves only the MIN_BARLINE_PADDING floor in naturalRightX so the
  // run still fits and justification only STRETCHES the trailing from its floor
  // (cram-bug / trailing-clip invariants f6d8426/9ce0b20/102018a).
  //
  // A MEASURE-FILLING lone note (e.g. a single whole note, no inter-note
  // springs in its measure) is NOT special-cased: it falls through to the same
  // path as every other measure's first note. Per Gould "Behind Bars"
  // (Spacing) a whole NOTE — unlike a whole REST — sits at its rhythmic onset
  // (the downbeat), i.e. LEFT-ALIGNED at the small leading-cap daylight, with
  // its duration's worth of space TRAILING to the barline. Centering is only
  // for full-bar rests, not notes. So the LEADING post-pad stays at the
  // 466a53c cap and the TRAILING fills the proportional measure width out to
  // the pinned closing barline — never balanced/centered.

  // Trailing (last) spring → closing-barline pre-gap, floored at
  // MIN_BARLINE_PADDING. PROPORTIONAL to the last note's duration (its
  // stretched spring length). A wide syllable on (or near) the system's
  // last note raises the floor (JOB A) so the closing barline clears it.
  const trailingBarlineGap = trailingSpringIdx >= 0
    ? Math.max(trailingLyricFloor, MIN_BARLINE_PADDING, stretchedGaps[trailingSpringIdx])
    : Math.max(trailingLyricFloor, MIN_BARLINE_PADDING);

  // Median of pre-pads for the legacy uniform-`barlineGap` API.
  let barlineGap = MIN_BARLINE_PADDING;
  if (prePadMap.size > 0) {
    const vals = [...prePadMap.values()].sort((a, b) => a - b);
    const m = Math.floor(vals.length / 2);
    barlineGap = vals.length % 2 ? vals[m] : 0.5 * (vals[m - 1] + vals[m]);
  }

  // Zero the barline-crossing springs (right endpoint = boundary) and the
  // trailing spring; the render loop re-emits these via barlineOffset.
  for (let i = 0; i < sortedBeats.length - 1; i += 1) {
    const z = sortedBeats[i + 1];
    if (preBarlineNatural.has(z) || i === trailingSpringIdx) {
      stretchedGaps[i] = 0;
    }
  }

  // Build the OFFSET-FREE beat→x map (the render loop adds barlineOffset on
  // top via `xForBeat`, so this must NOT pre-bake the barline pads — doing so
  // would double-count). Anchor the first beat past the leading-barline
  // advance so the first inter-note spring's full length is visible.
  const stretchedBeatToX = new Map();
  let runX = perSystemMusicStartX + leadingMusicOffset;
  if (activeBeats.length > 0) {
    stretchedBeatToX.set(activeBeats[0], runX);
    for (let i = 0; i < stretchedGaps.length; i += 1) {
      runX += stretchedGaps[i];
      stretchedBeatToX.set(activeBeats[i + 1], runX);
    }
  }

  // naturalRightX = the renderer's TRUE MINIMUM rightmost extent (closing
  // barline) — the smallest system width below which the last note would be
  // crammed under its floor or pushed off the staff. It is:
  //   last note's natural x
  //   + the accumulated interior barline daylight (preGap + HEAD_TIP_X +
  //     postGap + HEAD_TIP_X at each interior boundary — proportional to the
  //     surrounding note durations, the across-bar reservation from f6d8426)
  //   + the MINIMUM trailing gap (MIN_BARLINE_PADDING) + the trailing
  //     notehead half-width.
  //
  // The trailing term uses the FLOOR, not the proportional trailing
  // `trailingBarlineGap`: above this width the renderer has slack and the
  // trailing spring grows the trailing gap proportionally (a half note gets
  // MORE than a quarter); AT this width the trailing sits exactly at its
  // floor. Counting the full proportional trailing as required would wrap
  // pieces a whole note-width too early (e.g. two whole notes would never
  // share a system). Because the breaker keeps a run only when this minimum
  // ≤ the system width, justification can only STRETCH the trailing from its
  // floor — so the last note always keeps ≥ MIN_BARLINE_PADDING and never
  // crams or clips. Mirrors the render loop's `xForBeat` + barlineOffset
  // accumulation up to the last note.
  let accumBarlineOffset = 0;
  for (let i = 0; i < activeBeats.length; i += 1) {
    const z = activeBeats[i];
    if (prePadMap.has(z)) {
      accumBarlineOffset += prePadMap.get(z) + HEAD_TIP_X;
      accumBarlineOffset += postPadMap.get(z) + HEAD_TIP_X;
    }
  }
  const lastBeatX = activeBeats.length > 0
    ? stretchedBeatToX.get(activeBeats[activeBeats.length - 1])
    : perSystemMusicStartX;
  // The trailing reservation is the FLOOR — raised past MIN_BARLINE_PADDING
  // only when a wide final syllable demands closing-barline clearance
  // (JOB A), so the breaker keeps runs that can honor it.
  const naturalRightX =
    lastBeatX + accumBarlineOffset
    + Math.max(MIN_BARLINE_PADDING, trailingLyricFloor) + trailingBarlineOffset;

  // naturalRenderRightX = the same extent but with the PROPORTIONAL trailing
  // (`trailingBarlineGap`, floored at MIN_BARLINE_PADDING) instead of the bare
  // floor. This is the RENDER right edge for a RAGGED last system: the breaker
  // reserves only `naturalRightX` (the floor) so it never wraps a piece a
  // whole-note-width too early, but once a run is kept ragged the closing
  // barline must sit at the last note's duration-proportional trailing (Gould
  // "Behind Bars", Spacing: the last note keeps its rhythmic space even ragged-
  // right — a half ending gets ~1.4× a quarter's trailing). On a JUSTIFIED
  // system the spring solver already grows the trailing past this; only the
  // ragged path uses it. naturalRenderRightX ≥ naturalRightX always (the gap
  // term is floored at MIN_BARLINE_PADDING), so it never pulls the barline IN.
  const naturalRenderRightX =
    lastBeatX + accumBarlineOffset + trailingBarlineGap + trailingBarlineOffset;

  return {
    naturalRightX,
    naturalRenderRightX,
    cappedRightX,
    stretchedBeatToX,
    prePadMap,
    postPadMap,
    barlineGap,
    trailingBarlineGap,
    systemEndBeat,
    measureCountFromBeats,
  };
}

export class NotationRenderer {
  /**
   * @param {Object} options
   * @param {HTMLElement} [options.container] - DOM element to append SVG to
   * @param {number} [options.width] - SVG width
   * @param {number} [options.height] - SVG height
   * @param {number} [options.scale] - Display scale. 1.0 (default) renders a
   *   professional staff size (~7 mm / 1.75 mm staff space at 96 dpi); 2.0 is
   *   twice that, etc. Acts on the output width/height only — the viewBox stays
   *   in internal coordinates.
   * @param {boolean} [options.observeContainer] - explicitly opt in/out of
   *   the construction-time ResizeObserver. When omitted, auto-observe
   *   defaults ON if a container is present and no explicit width was given
   *   ("container owns width"), and OFF otherwise (explicit width = fixed).
   * @param {number} [options.spacingScale=1] - Multiplier on the horizontal
   *   space each duration gets (a quarter is 5 staff spaces at 1). Below 1
   *   packs more measures per system without shrinking glyphs or lyrics, for
   *   print layouts; lyric and accidental minima still apply.
   * @param {'reflow'|'zoom-to-fit'} [options.responsiveMode='reflow'] -
   *   how the ResizeObserver callback maps container width to render
   *   state. `'reflow'` updates width (more/fewer measures per system);
   *   `'zoom-to-fit'` updates scale (same layout, scaled).
   */
  constructor({
    container,
    width,
    height,
    scale,
    observeContainer,
    responsiveMode = 'reflow',
    breakingStrategy = 'optimal',
    spacingScale = 1,
    systemGap = SYSTEM_GAP,
    minStaffGap = MIN_STAFF_GAP,
  } = {}) {
    this._spacingScale = spacingScale > 0 ? spacingScale : 1;
    this._systemGap = systemGap >= 0 ? systemGap : SYSTEM_GAP;
    this._minStaffGap = minStaffGap >= 0 ? minStaffGap : MIN_STAFF_GAP;
    this._container = container || null;
    // Record whether the caller pinned an explicit width BEFORE defaulting.
    // Explicit width means "fixed layout" (no auto-observe); a bare
    // { container } means "container owns width" (responsive by default).
    this._widthExplicit = width != null;
    this._width = width != null ? width : DEFAULT_WIDTH;
    this._height = height || DEFAULT_HEIGHT;
    this._scale = scale || 1.0;
    this._breakingStrategy = breakingStrategy;
    this._svg = null;
    this._noteData = [];
    this._intrinsicWidths = null;

    // Reactive layout state.
    this._song = null;
    this._responsiveMode = responsiveMode;
    this._resizeObserver = null;
    this._rafId = null;
    // Natural width for zoom-to-fit reference. Captured on the first
    // render(song) call so subsequent ResizeObserver callbacks can
    // compute scale = container.clientWidth / naturalWidth.
    this._naturalWidth = null;

    // Auto-observe decision. An explicit observeContainer:true/false always
    // wins. Otherwise default ON when a container is present and width was
    // NOT explicit — that's the "container owns width" responsive case.
    const shouldObserve =
      observeContainer != null
        ? observeContainer
        : !!this._container && !this._widthExplicit;
    if (shouldObserve) {
      this.observe();
    }
  }

  /**
   * Layout width that, after the display scale is applied, makes the SVG
   * exactly fill a container of clientWidth `cw`. The on-screen SVG width is
   * `this._width * this._scale * PROFESSIONAL_BASE_SCALE`, so to land at `cw`
   * the layout width must be `cw / (scale * PROFESSIONAL_BASE_SCALE)`.
   * @param {number} cw - container.clientWidth in CSS pixels
   * @returns {number} layout width in internal units
   * @private
   */
  _layoutWidthFor(cw) {
    const eff = (this._scale || 1) * PROFESSIONAL_BASE_SCALE;
    return eff > 0 ? cw / eff : cw;
  }

  /**
   * Compute the intrinsic minimum width of each measure (per voice and
   * combined). Foundation for upcoming responsive system breaking — this
   * iteration only computes/caches the table; layout is unchanged.
   * @private
   */
  _computeIntrinsicWidths(songData) {
    this._intrinsicWidths = measureIntrinsicWidths(songData);
  }

  /**
   * Return the intrinsic-width table for the most recent render's song.
   * Computed lazily on first call (nothing in the render path reads it, so
   * eager computation was pure waste on every resize frame) and cached until
   * the next render.
   * @returns {Object|null}
   */
  getIntrinsicWidths() {
    if (!this._intrinsicWidths && this._song) {
      this._computeIntrinsicWidths(this._song);
    }
    return this._intrinsicWidths;
  }

  /**
   * Render notation from song data. Replaces any previous output.
   * @param {Array|Object} songData - Level 1, 2, or 3 input
   * @returns {SVGElement}
   */
  render(songData) {
    const previous = activeSpacingScale;
    activeSpacingScale = this._spacingScale;
    try {
      return this._renderSong(songData);
    } finally {
      activeSpacingScale = previous;
    }
  }

  _renderSong(songData) {
    this._removeSvg();
    this._song = songData;
    // Container-owns-width: when no explicit width was given and we're in
    // reflow mode, measure the container and fit on the FIRST paint so there
    // is no 800px flash before the ResizeObserver fires. Idempotent with the
    // observer (both route through _layoutWidthFor). Not done for zoom-to-fit,
    // which keeps the natural layout and only changes scale.
    if (
      this._responsiveMode === 'reflow' &&
      !this._widthExplicit &&
      this._container &&
      this._container.clientWidth > 0
    ) {
      this._width = this._layoutWidthFor(this._container.clientWidth);
    }
    if (this._naturalWidth == null) {
      this._naturalWidth = this._width;
    }

    const parsed = parseNoteData(songData);
    const voiceCount = parsed.voices.length;
    const staffGroups = parsed.staffGroups || [];

    // Pickup (anacrusis) measure — SPEC-pickup-and-barline-lyrics.md JOB B.
    // Measure 0 spans [0, pickupBeats); every later boundary shifts by
    // pickupBeats (lib/measureGrid.js). 0 = no pickup (exact legacy grid).
    const pickupBeats = parsed.pickupBeats || 0;
    if (pickupBeats) {
      const pickupTsig = parsed.voices.find((v) => v.timeSignature)?.timeSignature;
      validatePickup(
        parsed.voices,
        pickupBeats,
        pickupTsig ? pickupTsig[0] * (4 / pickupTsig[1]) : null
      );
    }

    // Mid-piece time-signature changes (SPEC-time-signature-changes.md):
    // validated (on a measure boundary, identical across voices) and folded
    // into ONE piece-wide meter map. null without change markers, which
    // keeps every measure computation on the legacy constant grid.
    const meterMap = buildMeterMap(parsed.voices, pickupBeats);

    // Two-voices-per-staff (close score) model. Validates shared-staff
    // constraints (≤2 voices, clef agreement, equal duration) and maps
    // each voice to its staff. With no `staff` keys this is a 1:1 map and
    // every downstream computation reduces to the legacy per-voice path.
    const staffModel = buildStaffModel(parsed.voices);
    const staffCount = staffModel.staffCount;
    // Per-voice resolved clef (shared staves use the staff's clef so an
    // omitted second-voice clef can't infer differently) and forced stem
    // direction (first voice on a shared staff up, second down).
    const voiceEffectiveClef = parsed.voices.map((v, vi) => {
      const staff = staffModel.staves[staffModel.voiceStaffIndex[vi]];
      return staff.voiceIndices.length === 2
        ? staff.clef
        : v.clef || inferClef(v.notes);
    });
    const voiceForcedStemDown = parsed.voices.map((v, vi) => {
      const staff = staffModel.staves[staffModel.voiceStaffIndex[vi]];
      return staff.voiceIndices.length === 2
        ? staffModel.voiceSlot[vi] === 1
        : undefined;
    });

    // Build group lookup: voiceId -> group info. Both brace and bracket
    // groups participate in same-group tight spacing and shared barlines.
    const braceGroups = staffGroups.filter(
      (g) => g.type === 'brace' || g.type === 'bracket',
    );
    const voiceBraceGroup = new Map();
    for (const group of braceGroups) {
      for (const vid of group.voiceIds) {
        voiceBraceGroup.set(vid, group);
      }
    }

    // Bracket hooks curl outward above the top staff and below the
    // bottom staff. When any bracket group exists, reserve vertical
    // headroom at the top so the upper hook doesn't get clipped by
    // SVG y=0. Bottom hook fits in the existing trailing margin.
    const hasBracketGroup = staffGroups.some((g) => g.type === 'bracket');
    const bracketTopMargin = hasBracketGroup ? 35 : 0;

    // Ottava shift, computed up-front because the rendered (shifted)
    // pitches — not the written pitches — drive the per-voice skyline that
    // determines content-aware inter-staff spacing below.
    const ottavaInputs = parsed.voices.map((v, vi) => ({
      voiceId: vi,
      clef: voiceEffectiveClef[vi],
      events: buildOttavaEvents(v.notes),
    }));
    const ottavaSegmentsPerVoice = analyzeOttava(ottavaInputs);
    const shiftedVoiceNotes = parsed.voices.map((v, vi) =>
      applyOttavaShift(v.notes, ottavaSegmentsPerVoice[vi] || [])
    );

    // Per-voice intrinsic skyline (descent below own bottom line, ascent
    // above own top line) — independent of where the staff is placed.
    // Per-voice lyric verse counts (multi-verse lyric support): drives the
    // skyline's verse-block reservation, the per-system lyric rendering,
    // and the inter-system advance below.
    const voiceVerseCounts = parsed.voices.map((v) => maxLyricVerseCount(v.notes));

    const voiceSkylines = parsed.voices.map((v, vi) =>
      voiceSkyline(shiftedVoiceNotes[vi], voiceEffectiveClef[vi], {
        timeSignature: v.timeSignature || null,
        voiceIndex: vi,
        voiceCount: parsed.voices.length,
        forcedStemDown: voiceForcedStemDown[vi],
        pickupBeats,
      })
    );

    // Compute Y positions for each voice. The gap between adjacent staves
    // is CONTENT-AWARE (Gould "Behind Bars", staff-to-staff distance;
    // LilyPond `staff-staff-spacing`): the bottom-line→top-line distance =
    //   max(MIN_STAFF_GAP,
    //       upperVoice.descent + lowerVoice.ascent + STAFF_CLEARANCE_PADDING)
    // so the upper staff's lowest ink and the lower staff's highest ink
    // always clear by ~the padding, while empty/simple staves still sit at
    // least the floor apart. The staff-to-staff Y INCREMENT (top-line to
    // top-line) adds STAFF_HEIGHT to that line gap.
    //
    // Architecture note: voiceYPositions is a single global set of Y
    // positions shared across all systems, so this is the system-worst-
    // case (uniform-per-pair, global) fidelity the spec calls for — every
    // system uses the same content-aware gaps, sized to the whole piece.
    // Y positions are computed per STAFF (not per voice): with shared
    // staves the two member voices sit at the same Y, and a staff's
    // skyline/brace membership is the merge of its member voices. With
    // one voice per staff this is exactly the legacy per-voice loop.
    const staffSkylines = staffModel.staves.map((staff) => {
      const contentDescent = Math.max(
        ...staff.voiceIndices.map((vi) => voiceSkylines[vi].descent)
      );
      const ascent = Math.max(
        ...staff.voiceIndices.map((vi) => voiceSkylines[vi].ascent)
      );
      // Lyric verse block, folded at STAFF level (JOB 4): its baseline
      // clears the lowest content of ALL voices on the staff, and the
      // reservation below the staff follows the (possibly shifted) block.
      const verseCount = Math.max(
        0,
        ...staff.voiceIndices.map((vi) => voiceVerseCounts[vi])
      );
      const baseY = lyricBaselineFor(
        STAFF_TOP_OFFSET + STAFF_HEIGHT + contentDescent
      );
      const blockBottom = lyricBlockBottomAt(baseY, verseCount);
      return {
        ascent,
        descent: Math.max(
          contentDescent,
          blockBottom - (STAFF_TOP_OFFSET + STAFF_HEIGHT)
        ),
      };
    });
    const staffBraceGroupArr = staffModel.staves.map((staff) => {
      for (const vi of staff.voiceIndices) {
        const g = voiceBraceGroup.get(parsed.voices[vi].id);
        if (g) return g;
      }
      return undefined;
    });

    const staffYPositions = [];
    let currentY = 0;
    for (let si = 0; si < staffCount; si += 1) {
      const staffBandHeight = staffCount > 1 ? VOICE_HEIGHT : this._height;
      const yOffset = staffBandHeight / 2 - STAFF_CENTER_Y;

      if (si === 0) {
        staffYPositions.push(yOffset + bracketTopMargin);
        currentY = yOffset + bracketTopMargin;
      } else {
        const prevInBrace = staffBraceGroupArr[si - 1];
        const currInBrace = staffBraceGroupArr[si];
        const sameGroup = prevInBrace && currInBrace && prevInBrace === currInBrace;
        // Content-aware line gap (bottom of prev staff → top of this one).
        const upperDescent = staffSkylines[si - 1].descent;
        const lowerAscent = staffSkylines[si].ascent;
        const contentLineGap = Math.max(
          this._minStaffGap,
          upperDescent + lowerAscent + STAFF_CLEARANCE_PADDING
        );
        // Same brace/bracket group: tight, content-aware grand-staff gap.
        // Independent staves keep their wider legacy white space (which is
        // already well clear of typical content); take the max so content
        // can still push them apart if it ever exceeds the legacy gap.
        const gap = sameGroup
          ? contentLineGap + STAFF_HEIGHT
          : Math.max(VOICE_HEIGHT + VOICE_GAP, contentLineGap + STAFF_HEIGHT);
        currentY += gap;
        staffYPositions.push(currentY);
      }
    }
    const voiceYPositions = parsed.voices.map(
      (v, vi) => staffYPositions[staffModel.voiceStaffIndex[vi]]
    );

    const hasBraceGroups = braceGroups.length > 0;
    let totalHeight; // mutable: multi-system rendering grows this below.
    if (staffCount <= 1) {
      totalHeight = this._height;
    } else if (hasBraceGroups) {
      // Dynamic height for grouped staves. The trailing 40 covers
      // descenders and bracket bottom hooks.
      const lastStaffBottom =
        staffYPositions[staffCount - 1] + STAFF_TOP_OFFSET + STAFF_HEIGHT
        + STAFF_BAND_TRAILING_MARGIN;
      totalHeight = lastStaffBottom;
    } else {
      // Legacy formula for independent staves
      totalHeight = staffCount * VOICE_HEIGHT + (staffCount - 1) * VOICE_GAP;
    }

    // Extend the viewBox to the left when a bracket OR brace is present so
    // the symbol (which sits entirely outside the staff) isn't clipped.
    //
    // Bracket: trunk's right edge at x = -2, hook tips at x ≈ -39.5.
    // Margin 50 covers it with a hair of headroom.
    //
    // Brace: right edge at x = -2, left edge at x = -2 - braceWidth(h).
    // braceWidth scales sub-linearly with height; at typical grand-staff
    // heights it lands near 8–13 px, so we compute the worst case across
    // brace groups to size the margin.
    const hasBraceGroup = braceGroups.some((g) => g.type !== 'bracket');
    let braceLeftMargin = 0;
    if (hasBraceGroup) {
      let maxBraceWidth = 0;
      for (const group of braceGroups) {
        if (group.type === 'bracket') continue;
        const indices = group.voiceIds
          .map((vid) => parsed.voices.findIndex((v) => v.id === vid))
          .filter((i) => i >= 0);
        if (indices.length < 2) continue;
        const firstIdx = Math.min(...indices);
        const lastIdx = Math.max(...indices);
        const h =
          voiceYPositions[lastIdx] + STAFF_TOP_OFFSET + STAFF_HEIGHT
          - (voiceYPositions[firstIdx] + STAFF_TOP_OFFSET);
        const w = getBraceWidth(h);
        if (w > maxBraceWidth) maxBraceWidth = w;
      }
      // BRACE_TO_BARLINE_GAP + brace width + 4 px viewBox headroom.
      braceLeftMargin = Math.ceil(BRACE_TO_BARLINE_GAP + maxBraceWidth + 4);
    }
    const bracketLeftMargin = hasBracketGroup ? 50 : braceLeftMargin;
    this._svg = createSvgElement('svg', {
      class: 'notation',
      width: this._width + bracketLeftMargin,
      height: totalHeight,
      viewBox: `${-bracketLeftMargin} 0 ${this._width + bracketLeftMargin} ${totalHeight}`,
    });

    // Use first voice's measureLength as the shared barline rhythm.
    const sharedTimeSignature = parsed.voices.find((v) => v.timeSignature)
      ?.timeSignature;
    const sharedMeasureLength = sharedTimeSignature
      ? sharedTimeSignature[0] * (4 / sharedTimeSignature[1])
      : null;
    // The grid every measure computation runs on: the meter map when the
    // piece changes meter, else the plain shared measure length.
    const sharedGrid = meterMap || sharedMeasureLength;
    // Per-system grid (beat 0 = the system's first downbeat): a plain
    // number when the system sits in one meter, else a rebased map.
    const systemGridFor = (startMeasure) => (
      meterMap ? rebaseMeterMap(meterMap, startMeasure) : sharedMeasureLength
    );
    // Interior time-signature changes of a system, as spring-layout extras.
    const systemTimeSigChanges = (systemGrid) => (
      isMeterMap(systemGrid)
        ? systemGrid.segments
          .filter((seg) => seg.startMeasure > 0)
          .map((seg) => ({ beat: seg.startBeat, width: timeSigChangeWidth(seg.timeSignature) }))
        : []
    );
    // Courtesy signature owed at the end of a system ending at `endMeasure`.
    const courtesyWidthAfter = (endMeasure) => {
      const next = meterChangeAtMeasure(meterMap, endMeasure + 1);
      return next ? courtesyTimeSigWidth(next) : 0;
    };

    // Track per-voice barline X positions for shared barlines
    const voiceBarlineXPositions = new Map();

    // Pre-pass: compute 8va/8vb segments per voice and clone voice.notes
    // with pitches inside each segment shifted by an octave (down for 8va,
    // up for 8vb). The renderer then lays out the shifted pitches as if
    // they were normal in-staff notes; the bracket itself is appended
    // after note rendering. Bass voices short-circuit to no segments.
    // (ottava shift + skyline already computed above, before staff Y
    // placement, since the content skyline drives the inter-staff gaps.)

    // Track the absolute SVG-space content bbox so we can grow the viewBox
    // after rendering. Starts as the default staff band; min/max get
    // tightened by any content (ledger lines, brackets, stems) that
    // protrudes above/below.
    const systemContext = { contentMinY: 0, contentMaxY: totalHeight };

    // ---- System breaking + justification ---------------------------------
    // Greedy: pack measures left-to-right. Per-system, justify by uniform
    // stretch (Gould "Behind Bars", Spacing chapter). The first system
    // reserves prelude width for clef + key sig + time sig; subsequent
    // systems drop the time sig from the prelude.
    //
    // For accurate breaking, we measure per-measure widths against the
    // ACTUAL rendered beat-layout (durationSymbols.js spacing) rather than
    // the iteration-A intrinsic-widths approximation (which used a flat
    // MIN_NOTE_GAP per event). Otherwise systems greedily pack measures
    // that don't actually fit when laid out.
    // Walk one voice's measure boundaries to count measures. Use the FIRST
    // voice that has a timeSignature for the cadence.
    const rhythmVoice = parsed.voices.find((v) => v.timeSignature) || parsed.voices[0];
    const rhythmMeasureLength = rhythmVoice && rhythmVoice.timeSignature
      ? rhythmVoice.timeSignature[0] * (4 / rhythmVoice.timeSignature[1])
      : null;
    // Measure count: walk the rhythm voice, flushing on explicit barline
    // tokens and time-signature beat-fills (mirrors sliceVoiceByMeasure's
    // measure-splitting semantics). We only need the COUNT now — the per-
    // measure intrinsic-WIDTH estimate is gone, replaced by the shared
    // natural-width metric (`systemNaturalWidth`) below.
    const measureCount = (() => {
      if (!rhythmVoice || !rhythmVoice.notes) return 0;
      if (meterMap) {
        // Meter-map grid: count measures from the longest voice's length.
        let total = 0;
        for (const v of parsed.voices) {
          let b = 0;
          for (const ev of collectVoiceEvents(v.notes)) b = Math.max(b, ev.endBeat);
          total = Math.max(total, b);
        }
        return meterMapMeasureCount(meterMap, total);
      }
      let count = 0;
      let beat = 0;
      let measureStartBeat = 0;
      let accumBeats = 0;
      // Measure 0 fills at the pickup length when one exists (JOB B);
      // every later measure fills at the full measure length.
      let fillTarget =
        pickupBeats && rhythmMeasureLength ? pickupBeats : rhythmMeasureLength;
      const flush = () => {
        count += 1;
        measureStartBeat = beat;
        accumBeats = 0;
        fillTarget = rhythmMeasureLength;
      };
      for (const el of rhythmVoice.notes) {
        if (!el) continue;
        if (!Array.isArray(el) && el.barline !== undefined) { flush(); continue; }
        if (!Array.isArray(el) && (
          el.ending !== undefined || el.navigation !== undefined
          || el.tempo !== undefined || el.tempoChange !== undefined
          || el.expression !== undefined || el.rehearsal !== undefined
          || el.dynamic !== undefined || el.hairpin !== undefined
        )) continue;
        let evBeats = 0;
        if (Array.isArray(el)) {
          const first = el.find((n) => n && n.length);
          if (!first) continue;
          evBeats = (fractionToBeats(first.length) || 0) * dotFactor(first.dotted);
        } else if (el.tuplet && Array.isArray(el.notes)) {
          const [actual, normal] = el.tuplet;
          for (const inner of el.notes) {
            if (Array.isArray(inner)) {
              const f = inner.find((n) => n && n.length);
              if (f) evBeats += (fractionToBeats(f.length) || 0) * dotFactor(f.dotted) * (normal / actual);
            } else if (inner && inner.length) {
              evBeats += (fractionToBeats(inner.length) || 0) * dotFactor(inner.dotted) * (normal / actual);
            }
          }
        } else if (el.length) {
          evBeats = (fractionToBeats(el.length) || 0) * dotFactor(el.dotted);
        } else {
          continue;
        }
        beat += evBeats;
        accumBeats += evBeats;
        if (rhythmMeasureLength && accumBeats >= fillTarget - 1e-6) flush();
      }
      if (beat > measureStartBeat) flush();
      return count;
    })();

    // Per-system music-start X (shared across voices, since voices sit in
    // the same horizontal coordinate frame): the max over voices of the
    // per-voice header end position (clef + key sig + time sig). All voices
    // jump here after their own header so notes at the same beat align
    // vertically across staves. The time sig only appears on system 0;
    // later systems keep the same cadence but omit the redundant glyph.
    // With a meter map, a system that OPENS on a change also prints its
    // (new) time signature in the prelude.
    const preludeTimeSigFor = (systemIndex, startMeasure, voice) => {
      if (!meterMap) return systemIndex === 0 ? voice.timeSignature : null;
      if (systemIndex === 0 || meterChangeAtMeasure(meterMap, startMeasure)) {
        return meterAtMeasure(meterMap, startMeasure);
      }
      return null;
    };
    const musicStartXForSystem = (systemIndex, startMeasure = 0) => {
      let startX = STAFF_START_X + CLEF_WIDTH + CLEF_ONLY_EXTRA_PAD;
      for (const voice of parsed.voices) {
        let x = STAFF_START_X + CLEF_WIDTH;
        const keyInfo = getKeySignature(voice.keySignature || 'C');
        const hasKeySig = keyInfo.count > 0;
        if (hasKeySig) x += keySignatureAdvance(keyInfo.count);
        const preludeTs = preludeTimeSigFor(systemIndex, startMeasure, voice);
        const hasTimeSig = preludeTs;
        if (hasTimeSig) {
          const { width: tsWidth } = createTimeSignature(preludeTs);
          x += tsWidth + TIME_SIG_PADDING;
        } else if (!hasKeySig) {
          x += CLEF_ONLY_EXTRA_PAD;
        }
        if (x > startX) startX = x;
      }
      return startX;
    };

    // THE SHARED NATURAL-WIDTH METRIC. Returns the renderer's TRUE natural
    // (unstretched) extent of laying out measures [start..end] as one system
    // on `systemIndex` — computed by the exact same `computeSystemSpringLayout`
    // the renderer uses below. The breaker decides breaks from this number, so
    // breaking and rendering agree by construction: a run fits iff its natural
    // width ≤ this._width, justification therefore only ever STRETCHES, and
    // the last note always keeps its proportional trailing (never crammed,
    // never clipped). This supersedes the old additive intrinsic-width table
    // plus the f6d8426 daylight array and the 9ce0b20 fixed trailingReserve —
    // three overlapping ESTIMATES collapsed into one source of truth.
    // Memoized per render: the Knuth-Plass DP asks for the same runs many
    // times (and the reconstruction pass re-asks for every chosen plan). The
    // width depends on systemIndex only through the prelude, which differs
    // solely between system 0 (time signature) and the rest — so the cache
    // key collapses systemIndex to first/not-first.
    const naturalWidthCache = new Map();
    const systemNaturalWidth = (startMeasure, endMeasure, systemIndex) => {
      const key = `${startMeasure}|${endMeasure}|${systemIndex === 0 ? 0 : 1}`;
      let width = naturalWidthCache.get(key);
      if (width !== undefined) return width;
      const slicedNotes = parsed.voices.map((v, vi) => sliceVoiceByMeasure(
        shiftedVoiceNotes[vi], sharedGrid, startMeasure, endMeasure, pickupBeats
      ));
      const systemGrid = systemGridFor(startMeasure);
      const sliceVoices = parsed.voices.map((v, vi) => ({
        ...v,
        notes: slicedNotes[vi],
        ...(meterMap ? { timeSignature: meterAtMeasure(meterMap, startMeasure) } : {}),
      }));
      const startX = musicStartXForSystem(systemIndex, startMeasure);
      const { naturalRightX } = computeSystemSpringLayout(
        sliceVoices, slicedNotes, startX, systemGrid, null,
        // Slice-relative grid: only the system containing measure 0 opens
        // with the (short) pickup measure; later systems start on a full-
        // measure boundary, so their slice-relative boundaries are plain
        // multiples of the measure length.
        {
          voiceVerseCounts,
          pickupBeats: startMeasure === 0 ? pickupBeats : 0,
          timeSigChanges: systemTimeSigChanges(systemGrid),
        }
      );
      // A system followed by a meter change also carries the courtesy
      // signature past its closing barline (0 without a meter map).
      width = naturalRightX + courtesyWidthAfter(endMeasure);
      naturalWidthCache.set(key, width);
      return width;
    };

    // Single-system fast path: when the whole piece fits the container as
    // one system (the ribbon's effectively-infinite width, or any short
    // piece), both strategies can only answer "one system of everything" —
    // splitting would trade the soft ragged-last cost for an interior
    // stretch penalty that is strictly worse. Skipping the DP here is what
    // keeps ribbon renders O(measures) instead of O(measures²).
    let systemPlans;
    if (
      measureCount > 0
      && systemNaturalWidth(0, measureCount - 1, 0) <= this._width
    ) {
      systemPlans = [{
        startMeasure: 0,
        endMeasure: measureCount - 1,
        intrinsicSum: systemNaturalWidth(0, measureCount - 1, 0),
        isLast: true,
      }];
    } else {
      const breakFn = this._breakingStrategy === 'greedy' ? breakIntoSystems : breakIntoSystemsOptimal;
      systemPlans = breakFn(
        measureCount,
        this._width,
        systemNaturalWidth,
      );
    }

    // Multi-system tightening: when the piece wraps onto >1 system AND
    // the voices are independent (no brace group), the per-voice Y
    // gaps computed above (VOICE_HEIGHT + VOICE_GAP = 240) are visually
    // too large — adjacent staves end up looking like separate systems
    // rather than a paired system. Compress so intra-system stays
    // smaller than the SYSTEM_GAP visually inserted between systems,
    // but per Elaine Gould "Behind Bars" p. 488 leave ~6 staff spaces
    // (= INDEPENDENT_STAFF_WHITE_SPACE) of empty space between the
    // staff lines so the two staves still read as paired rather than
    // cramped. The original single-system layout is preserved when
    // there's only one system.
    const multiSystem = systemPlans.length > 1;
    let effectiveVoiceYPositions = voiceYPositions;
    if (multiSystem && !hasBraceGroups && staffCount > 1) {
      const effectiveStaffYPositions = [];
      let y = bracketTopMargin;
      for (let si = 0; si < staffCount; si += 1) {
        effectiveStaffYPositions.push(y);
        y += STAFF_HEIGHT + INDEPENDENT_STAFF_WHITE_SPACE;
      }
      effectiveVoiceYPositions = parsed.voices.map(
        (v, vi) => effectiveStaffYPositions[staffModel.voiceStaffIndex[vi]]
      );
    }

    // Voice-level slicing prep: shared time-sig drives measure length used
    // by the slicer; voices without their own time sig fall back to this.
    const sliceGrid = sharedGrid;

    let systemYOffset = 0;
    let lastSystemBottomY = totalHeight;
    let maxSystemEndX = 0;

    if (systemPlans.length === 0) {
      // Empty piece — still render one bare system (clefs + staff lines).
      const musicStartX = musicStartXForSystem(0);
      this._renderSystem({
        voices: parsed.voices,
        shiftedVoiceNotes,
        ottavaSegmentsPerVoice,
        voiceYPositions,
        voiceBarlineXPositions,
        beatToX: computeBeatLayout(parsed.voices, musicStartX),
        musicStartX,
        startMeasure: 0,
        endMeasure: -1,
        isFirstSystem: true,
        isLastSystem: true,
        systemYOffset: 0,
        systemEndX: this._width,
        renderTimeSignature: true,
        systemContext,
        braceGroups,
        systemIndex: 0,
        staffModel,
        voiceVerseCounts,
      });
    } else {
      for (let si = 0; si < systemPlans.length; si += 1) {
        const plan = systemPlans[si];
        const isFirst = si === 0;
        const isLast = si === systemPlans.length - 1;

        // System slice per voice. Slice indices use the shared measure
        // length (driving the system break). The slicer assigns markers
        // to the next sounding note's measure.
        const slicedVoiceNotes = parsed.voices.map((v, vi) => sliceVoiceByMeasure(
          shiftedVoiceNotes[vi], sliceGrid, plan.startMeasure, plan.endMeasure, pickupBeats
        ));
        // Meter-map grid for this system (plain number when one meter, or
        // no changes at all), its interior changes, the meter it opens in,
        // and the courtesy signature owed at its end.
        const systemGrid = systemGridFor(plan.startMeasure);
        const timeSigChanges = systemTimeSigChanges(systemGrid);
        const openingChange = meterChangeAtMeasure(meterMap, plan.startMeasure);
        const courtesyTimeSignature = meterChangeAtMeasure(meterMap, plan.endMeasure + 1);
        const courtesyWidth = courtesyWidthAfter(plan.endMeasure);
        // The width the music (up to the closing barline) may use.
        const musicWidth = this._width - courtesyWidth;
        // Slice-relative pickup: only the system that starts at measure 0
        // opens with the short pickup measure (see systemNaturalWidth).
        const systemPickupBeats = plan.startMeasure === 0 ? pickupBeats : 0;

        // Per-system Y offsets. We need to know the system's total
        // vertical span (top/bottom from contentMinY/MaxY equivalents).
        // For now, use a fixed estimate: voice band + bracket margins.
        // The per-voice Y positions stay the same shape; we just shift by
        // systemYOffset.
        const shiftedVoiceYPositions = effectiveVoiceYPositions.map((y) => y + systemYOffset);

        // Use the sliced voices for layout. The shared beat→x layout is
        // rebuilt per system from the sliced voice notes.
        const sliceVoices = parsed.voices.map((v, vi) => ({
          ...v,
          notes: slicedVoiceNotes[vi],
          ...(meterMap ? { timeSignature: meterAtMeasure(meterMap, plan.startMeasure) } : {}),
        }));

        // Per-system music start: same musicStartX rule, but recompute
        // since later systems skip the time sig.
        const perSystemMusicStartX = musicStartXForSystem(si, plan.startMeasure);

        // ONE SHARED METRIC. Compute this system's TRUE natural extent via
        // the same helper the breaker used to decide breaks. Because the
        // breaker only kept this run if naturalRightX ≤ this._width,
        // justification can only STRETCH from here — never compress below
        // natural — so the last note always keeps its proportional trailing.
        const naturalLayout = computeSystemSpringLayout(
          sliceVoices, slicedVoiceNotes, perSystemMusicStartX, systemGrid, null,
          { voiceVerseCounts, pickupBeats: systemPickupBeats, timeSigChanges }
        );
        const naturalRightX = naturalLayout.naturalRightX;
        // RAGGED RENDER edge: the proportional-trailing extent. The breaker
        // decides breaks from naturalRightX (the floor) so it never wraps a
        // run a whole-note-width too early, but a ragged last system must
        // RENDER its closing barline at the last note's duration-proportional
        // trailing (Gould "Behind Bars", Spacing). naturalRenderRightX is
        // floored at MIN_BARLINE_PADDING, so it is always ≥ naturalRightX and
        // never pulls the barline in below the floor.
        const naturalRenderRightX = naturalLayout.naturalRenderRightX;
        // cappedRightX = the system right edge at which the inter-note springs
        // reach LAST_SYSTEM_STRETCH_CAP× natural. Only a LAST/ONLY system caps;
        // interior systems always fully justify to this._width.
        const cappedRightX = naturalLayout.cappedRightX;
        const systemEndBeat = naturalLayout.systemEndBeat;
        const measureCountInSystem = plan.endMeasure - plan.startMeasure + 1;

        // LAST-SYSTEM STRETCH CAP (Gould "Behind Bars", Systems; LilyPond/
        // Dorico): a last/only system is NOT justified to the container at any
        // density. It justifies only up to cappedRightX (springs at 1.5×);
        // past that it freezes at the cap and goes RAGGED-LEFT. Three regimes:
        //   • container ≤ naturalRightX  → ragged at natural (incl. a solo
        //     1-measure final — the cap fires immediately there).
        //   • naturalRightX < container ≤ cappedRightX → justify to container
        //     (stretch ≤ 1.5×). This is CONTINUOUS with the next regime.
        //   • container > cappedRightX   → justify the springs to cappedRightX
        //     (1.5×) and render RAGGED-LEFT: staff lines + closing barline end
        //     at cappedRightX, whitespace fills the rest of the container.
        // Interior systems ignore the cap and justify to this._width.
        const soloFinal = isLast && measureCountInSystem === 1;
        // PAGE CLAMP (final-system overflow fix). A ragged system renders
        // its closing barline at naturalRenderRightX — the last note's
        // duration-PROPORTIONAL trailing — but the breaker reserved only
        // the MIN_BARLINE_PADDING floor when deciding the run fits. A
        // final long note (whole / dotted-whole) could therefore push the
        // ragged render extent PAST the container: singHarmony2 hymns
        // (o-holy-night, crown-him-with-many-crowns, …) rendered last
        // systems up to 16% overfull while every other system justified to
        // exactly the page width. Ragged may be NARROWER than the page
        // (traditional ragged-right) but never wider: clamp the ragged
        // render edge to the container. The clamp only shortens trailing
        // whitespace after the last note — note positions are untouched,
        // and the trailing gap stays ≥ MIN_BARLINE_PADDING because the
        // breaker guarantees naturalRightX (which reserves exactly that
        // floor) ≤ container for every kept run. A DEGENERATE system whose
        // minimum extent already exceeds the container (naturalRightX >
        // width — a single measure that cannot fit; breaker warns and
        // renders it solo) keeps its full proportional extent as before:
        // clamping it would compress below natural (the cram-bug class).
        const raggedRenderEdge =
          naturalRightX <= musicWidth + 1e-6
            ? Math.min(naturalRenderRightX, musicWidth)
            : naturalRenderRightX;
        // The right edge the SPRINGS are solved toward (the justify target).
        let springTargetRightX;
        // The right edge the STAFF / closing barline render at (= springs'
        // target when justified-or-capped; the proportional-trailing natural
        // extent when ragged at natural).
        let systemRightX;
        let raggedAtNatural;
        if (isLast && !soloFinal && naturalRightX < musicWidth - 1e-6) {
          // The container is wider than natural — the last MULTI-measure system
          // would otherwise justify. Cap it at cappedRightX (springs at 1.5×).
          // A solo-final (single-measure last/only) system is excluded here and
          // falls through to the ragged-at-natural branch below: with one
          // measure there is nowhere to redistribute justification slack across
          // measures, so the only spring free to absorb it is the trailing
          // (closing-barline) spring — pinning the barline to cappedTarget
          // would balloon the last note's trailing to fill the container (a
          // measure-ending tuplet showed ~6–11× the inter-note gap). Per Gould
          // "Behind Bars" (Spacing) the closing barline sits at the last note's
          // duration-proportional trailing regardless of container width, so a
          // solo final renders RAGGED at naturalRenderRightX.
          const cappedTarget = Math.min(musicWidth, cappedRightX);
          // Never pull the closing barline IN below naturalRenderRightX (the
          // proportional-trailing ragged extent). For a sparse final whose
          // natural render extent already exceeds cappedRightX — e.g. a solo
          // long-note measure whose duration-proportional trailing reaches
          // near the container — the cap would otherwise compress it; instead
          // leave it ragged at natural (preserving the proportional trailing).
          if (cappedTarget > naturalRenderRightX + 1e-6) {
            // Justify the springs out to the capped target, render ragged-left
            // (staff + closing barline end at cappedTarget, whitespace after
            // when cappedTarget < this._width).
            springTargetRightX = cappedTarget;
            systemRightX = cappedTarget;
            raggedAtNatural = false;
          } else {
            // Cap doesn't bind past the natural render extent: ragged at the
            // proportional-trailing natural extent (the pre-cap behavior),
            // page-clamped so the system never overflows the container.
            springTargetRightX = null;
            systemRightX = raggedRenderEdge;
            raggedAtNatural = true;
          }
        } else if (!soloFinal && naturalRightX < musicWidth - 1e-6) {
          // Interior system with slack: justify fully to the container.
          springTargetRightX = musicWidth;
          systemRightX = musicWidth;
          raggedAtNatural = false;
        } else {
          // No slack (or solo final): ragged at the proportional-trailing
          // natural extent, page-clamped (degenerate overfull systems keep
          // their natural extent — see raggedRenderEdge above).
          springTargetRightX = null;
          systemRightX = raggedRenderEdge;
          raggedAtNatural = true;
        }

        // Lay the system out at the chosen right edge. When justifying (or
        // capping) we pass springTargetRightX and the inter-note springs
        // stretch into the slack; when ragged-at-natural we keep the natural
        // inter-note layout untouched and only push the closing barline
        // (systemEndX) out to naturalRenderRightX — the notes stay at their
        // natural onsets, but the final barline sits at the last note's
        // duration-proportional trailing (floored), not the floor.
        const layout = raggedAtNatural
          ? naturalLayout
          : computeSystemSpringLayout(
              sliceVoices, slicedVoiceNotes, perSystemMusicStartX, systemGrid, springTargetRightX,
              { voiceVerseCounts, pickupBeats: systemPickupBeats, timeSigChanges }
            );
        const {
          stretchedBeatToX,
          prePadMap,
          postPadMap,
          barlineGap,
          trailingBarlineGap,
        } = layout;
        // Re-slice ottava segments to be relative to the slice'd voice
        // notes array. Build a mapping from original-index → slice-index
        // using sliceVoiceByMeasure's logic — easiest: re-walk and match
        // by reference identity.
        const slicedOttavaSegs = parsed.voices.map((v, vi) => {
          const segs = ottavaSegmentsPerVoice[vi] || [];
          if (segs.length === 0) return []; // no ottava: skip the index map
          const origNotes = shiftedVoiceNotes[vi];
          const sliceNotes = slicedVoiceNotes[vi];
          // Build index map by element identity (Array elements unique
          // per measure since they're freshly created clones from the
          // shift step).
          const indexInSlice = new Map();
          let cursor = 0;
          for (let i = 0; i < origNotes.length; i += 1) {
            if (cursor < sliceNotes.length && sliceNotes[cursor] === origNotes[i]) {
              indexInSlice.set(i, cursor);
              cursor += 1;
            }
          }
          const out = [];
          for (const seg of segs) {
            const ns = indexInSlice.get(seg.startIndex);
            const ne = indexInSlice.get(seg.endIndex);
            if (ns !== undefined && ne !== undefined) {
              out.push({ ...seg, startIndex: ns, endIndex: ne });
            } else if (ns !== undefined || ne !== undefined) {
              // Cross-system ottava — split: render the in-system portion
              // up to (or from) the slice boundary as its own bracket
              // with proper hook/glyph. Per Gould, each system gets its
              // own "8" glyph and right-end hook.
              const startInSlice = ns !== undefined
                ? ns
                : 0;
              const endInSlice = ne !== undefined
                ? ne
                : sliceNotes.length - 1;
              if (startInSlice <= endInSlice) {
                out.push({ ...seg, startIndex: startInSlice, endIndex: endInSlice });
              }
            }
          }
          return out;
        });

        // Cross-system tie/slur detection (warn-only this iteration).
        for (let vi = 0; vi < parsed.voices.length; vi += 1) {
          const origNotes = shiftedVoiceNotes[vi];
          const sliceNotes = slicedVoiceNotes[vi];
          if (sliceNotes.length === 0 || sliceNotes.length === origNotes.length) continue;
          // If first/last sliced note has a tie/slur start that resolves
          // outside the slice, it'll silently fail to render. Warn once.
          const last = sliceNotes[sliceNotes.length - 1];
          const first = sliceNotes[0];
          const hasTieOut = last && ((Array.isArray(last)
            ? last.some((n) => n && (n.tie === 'start' || n.tie === 'continue'))
            : last.tie === 'start' || last.tie === 'continue'));
          const hasSlurIn = first && ((Array.isArray(first)
            ? first.some((n) => n && n.slur === 'stop')
            : first.slur === 'stop'));
          if (hasTieOut) {
            // eslint-disable-next-line no-console
            console.warn('Cross-system tie truncated at system boundary (not yet drawn across).');
          }
          if (hasSlurIn) {
            // eslint-disable-next-line no-console
            console.warn('Cross-system slur truncated at system boundary (not yet drawn across).');
          }
        }

        if (systemRightX + courtesyWidth > maxSystemEndX) {
          maxSystemEndX = systemRightX + courtesyWidth;
        }

        this._renderSystem({
          voices: sliceVoices,
          shiftedVoiceNotes: slicedVoiceNotes,
          ottavaSegmentsPerVoice: slicedOttavaSegs,
          voiceYPositions: shiftedVoiceYPositions,
          voiceBarlineXPositions,
          beatToX: stretchedBeatToX,
          musicStartX: perSystemMusicStartX,
          startMeasure: plan.startMeasure,
          endMeasure: plan.endMeasure,
          isFirstSystem: isFirst,
          isLastSystem: isLast,
          systemYOffset,
          systemEndX: systemRightX,
          renderTimeSignature: isFirst || Boolean(openingChange),
          systemContext,
          braceGroups,
          systemIndex: si,
          barlineGap,
          trailingBarlineGap,
          systemEndBeat,
          prePadMap,
          postPadMap,
          staffModel,
          voiceVerseCounts,
          pickupBeats: systemPickupBeats,
          meterGrid: isMeterMap(systemGrid) ? systemGrid : null,
          courtesyTimeSignature,
          courtesyWidth,
        });

        // Advance Y for the next system. Use effectiveVoiceYPositions so
        // the per-system band height matches the rendered staves (matters
        // when multiSystem tightens the intra-system voice gap).
        const systemBandTop = Math.min(...effectiveVoiceYPositions);
        const systemBandBottom = Math.max(...effectiveVoiceYPositions)
          + STAFF_TOP_OFFSET + STAFF_HEIGHT + STAFF_BAND_TRAILING_MARGIN;
        const systemBottom = systemBandBottom + systemYOffset;
        lastSystemBottomY = systemBottom;
        // Multi-verse lyric block below the BOTTOM staff eats into the
        // inter-system gap; grow the advance by its reach past the band's
        // trailing margin so the next system never collides (spec rule 3).
        // Zero for single-verse/no-lyric input (legacy spacing unchanged).
        let bottomStaffLyricExcess = 0;
        if (staffCount > 0) {
          const bottomStaff = staffModel.staves[staffCount - 1];
          const bottomVerseCount = Math.max(
            0,
            ...bottomStaff.voiceIndices.map((vi) => voiceVerseCounts[vi])
          );
          // Baseline may be shifted below deep content (JOB 4) — the
          // inter-system advance must clear the SHIFTED block.
          const bottomContentDescent = Math.max(
            ...bottomStaff.voiceIndices.map((vi) => voiceSkylines[vi].descent)
          );
          const bottomBaseY = lyricBaselineFor(
            STAFF_TOP_OFFSET + STAFF_HEIGHT + bottomContentDescent
          );
          bottomStaffLyricExcess = Math.max(
            0,
            lyricBlockBottomAt(bottomBaseY, bottomVerseCount)
              - (STAFF_TOP_OFFSET + STAFF_HEIGHT + STAFF_BAND_TRAILING_MARGIN)
          );
        }
        systemYOffset +=
          (systemBandBottom - systemBandTop) + this._systemGap + bottomStaffLyricExcess;
      }
    }

    // Update totalHeight if we have multiple systems.
    if (systemPlans.length > 1) {
      totalHeight = Math.max(totalHeight, lastSystemBottomY + STAFF_BAND_TRAILING_MARGIN);
      systemContext.contentMaxY = Math.max(systemContext.contentMaxY, totalHeight);
    }

    const { contentMinY, contentMaxY } = systemContext;


    // Content-aware viewport grow. We started with [0, totalHeight] and
    // tightened (contentMinY, contentMaxY) to the actual rendered content.
    // Apply a small visual margin and rewrite width/height/viewBox so the
    // SVG itself contains all rendered ink without consumer-side padding.
    // Rightmost rendered extent (closing barlines), in layout units — the
    // exact number a consumer needs to re-render an unconstrained "probe"
    // layout at its natural width (see getContentWidth) without measuring
    // the SVG itself via getBBox (a forced synchronous layout per element).
    this._contentRightX = maxSystemEndX;

    const MARGIN = 10;
    const grownTop = Math.min(0, Math.floor(contentMinY - MARGIN));
    const grownBottom = Math.max(totalHeight, Math.ceil(contentMaxY + MARGIN));
    let grownHeight = grownBottom - grownTop;
    const widthAttr = this._svg.getAttribute('width');
    let svgPxWidth = parseFloat(widthAttr);
    // Grow width if a degenerate-overflow system pushed its right edge
    // past this._width. This happens when a single measure's natural
    // rendered width exceeds the available music budget — the system
    // breaker logs a warn and renders it solo.
    if (maxSystemEndX > this._width) {
      const newSvgW = Math.ceil(maxSystemEndX + bracketLeftMargin);
      this._svg.setAttribute('width', newSvgW);
      svgPxWidth = newSvgW;
    }
    if (grownTop < 0 || grownBottom > totalHeight || svgPxWidth !== parseFloat(widthAttr)) {
      this._svg.setAttribute('height', grownHeight);
      this._svg.setAttribute(
        'viewBox',
        `${-bracketLeftMargin} ${grownTop} ${svgPxWidth} ${grownHeight}`
      );
    }

    // Uniform display scale. Internal coordinates stay scale-invariant;
    // the SVG width/height are scaled, and the viewBox is rewritten so the
    // same internal coords now occupy `scale × ` more pixels. This avoids
    // wrapping content in a transform group (which would push it past
    // viewBox edges and complicate clipping).
    // The effective multiplier is the user scale × the professional base, so
    // scale 1.0 yields a standard ~7 mm staff. viewBox stays in internal units,
    // so the consumer sees the SVG scaled since width/height differ from it.
    const effectiveScale = this._scale * PROFESSIONAL_BASE_SCALE;
    if (effectiveScale !== 1.0) {
      const heightAttr = this._svg.getAttribute('height');
      const svgPxHeight = parseFloat(heightAttr);
      this._svg.setAttribute('width', svgPxWidth * effectiveScale);
      this._svg.setAttribute('height', svgPxHeight * effectiveScale);
    }

    // Every SMuFL glyph instance is a <use>; materialize the referenced
    // glyph defs into this SVG so it renders (and serializes) standalone.
    injectSmuflDefs(this._svg);

    if (this._container) {
      this._container.appendChild(this._svg);
    }

    return this._svg;
  }

  /**
   * Render one system: a horizontal slice of the piece spanning a measure
   * range. Currently called once with the entire piece (zero-behavior-change
   * seam); upcoming iterations will call this N times for N systems with
   * justified target widths per measure.
   *
   * The caller owns all piece-wide pre-computed state (parsed voices,
   * shifted-pitch voices for ottava, ottava segments, brace groups, beat→x
   * map, music-start X, per-voice Y positions, per-voice barline-X collector
   * keyed by voice id). This method appends every visible element for the
   * system — staff lines, clefs, key sigs, time sigs, notes, beams, ties,
   * slurs, dynamics, hairpins, ottava brackets, voltas, lyrics, braces,
   * brackets, shared barlines — and updates `systemContext.contentMinY` /
   * `contentMaxY` so the caller can grow the viewBox to fit the content.
   *
   * @private
   */
  _renderSystem({
    voices,
    shiftedVoiceNotes,
    ottavaSegmentsPerVoice,
    voiceYPositions,
    voiceBarlineXPositions,
    beatToX,
    musicStartX,
    startMeasure,
    endMeasure,
    isFirstSystem,
    isLastSystem,
    systemYOffset = 0,
    systemEndX,
    renderTimeSignature = true,
    systemContext,
    braceGroups,
    systemIndex = 0,
    barlineGap = BAR_LINE_PADDING,
    trailingBarlineGap = barlineGap,
    systemEndBeat = null,
    prePadMap = null,
    postPadMap = null,
    staffModel = null,
    voiceVerseCounts = null,
    pickupBeats = 0,
    meterGrid = null,
    courtesyTimeSignature = null,
    courtesyWidth = 0,
  }) {
    let contentMinY = systemContext.contentMinY;
    let contentMaxY = systemContext.contentMaxY;

    // Shared-staff (close score) prep — SPEC-multi-voice-staff.md. For each
    // staff hosting two voices, precompute the PARTNER voice's onset/rest
    // events (collision rule 4 / rest rule 5) from this system's sliced
    // notes, and set up a per-staff merged accidental store (rule 6).
    const sharedPartnerEvents = new Map(); // voiceIndex -> partner events
    const staffAccidentalStores = new Map(); // staffIndex -> Map(marker -> memory)
    if (staffModel && staffModel.hasSharedStaves) {
      for (const staff of staffModel.staves) {
        if (staff.voiceIndices.length !== 2) continue;
        const [ui, li] = staff.voiceIndices;
        sharedPartnerEvents.set(
          ui,
          collectSharedStaffEvents(shiftedVoiceNotes[li], staff.clef)
        );
        sharedPartnerEvents.set(
          li,
          collectSharedStaffEvents(shiftedVoiceNotes[ui], staff.clef)
        );
        staffAccidentalStores.set(staff.index, new Map());
      }
    }

    // Shared barline beats — the set of beat positions where EVERY voice
    // in this system has a measure boundary. Used to gate barlineOffset:
    // a barline at a shared beat may safely push subsequent notes to the
    // right (all voices push together → still aligned). A barline at a
    // voice-specific beat (polymetric: 3/4 voice's bar 1 ending inside a
    // 4/4 voice's bar 1) MUST be drawn in the existing inter-note slack
    // WITHOUT advancing barlineOffset — otherwise that voice's downstream
    // notes drift right of their shared-grid x. See Gould "Behind Bars"
    // on polymetric: coincident beats across voices must coincide in x.
    const voiceBarlineBeatSets = voices.map((v) => {
      const set = new Set();
      const tsig = v.timeSignature;
      if (!tsig) return set;
      const mLen = tsig[0] * (4 / tsig[1]);
      const evs = collectVoiceEvents(shiftedVoiceNotes[voices.indexOf(v)]);
      let cum = 0;
      if (meterGrid) {
        // Meter changes inside this system: each measure fills at its own
        // length on the (system-relative) meter map.
        let m = 0;
        let fill = measureFillLength(m, meterGrid);
        for (const ev of evs) {
          cum += ev.endBeat - ev.startBeat;
          while (cum >= fill - 0.001) {
            set.add(ev.endBeat - (cum - fill));
            cum -= fill;
            m += 1;
            fill = measureFillLength(m, meterGrid);
          }
        }
        return set;
      }
      // First measure of a pickup system fills at the pickup length (JOB B).
      let fill = pickupBeats > 0 ? pickupBeats : mLen;
      for (const ev of evs) {
        cum += ev.endBeat - ev.startBeat;
        while (cum >= fill - 0.001) {
          set.add(ev.endBeat - (cum - fill));
          cum -= fill;
          fill = mLen;
        }
      }
      return set;
    });
    // A voice that has already ended (an empty staff, or one the user has
    // only partly written) has no notes past its end to misalign, so it
    // can't veto a barline there. Without this, a grand staff whose bass
    // is empty or shorter treats every later barline as voice-specific:
    // barlineOffset never advances, and each downbeat lands on the note
    // before it (the spring map already folded the barline gap out).
    const voiceEndBeats = voices.map((v, vi) => {
      let end = 0;
      for (const ev of collectVoiceEvents(shiftedVoiceNotes[vi])) {
        if (ev.endBeat > end) end = ev.endBeat;
      }
      return end;
    });
    const sharedBarlineBeats = new Set();
    for (const set of voiceBarlineBeatSets) {
      for (const b of set) {
        if (voiceBarlineBeatSets.every(
          (s, vi) => s.has(b) || voiceEndBeats[vi] < b - 0.001
        )) {
          sharedBarlineBeats.add(b);
        }
      }
    }

    // Per-staff lyric baseline for THIS system (JOB 4): the lowest content
    // extent across the staff's voices (down-stem tips, beams, low heads —
    // the same content-only voiceSkyline geometry used for staff placement)
    // pushes the lyric block down past the legacy LYRIC_BASE_Y so text
    // never collides with ink. Computed per system so a system with
    // shallow content keeps the legacy baseline.
    const staffLyricBaseYByStaff = new Map();
    voices.forEach((voice, vi) => {
      const sIdx = staffModel ? staffModel.voiceStaffIndex[vi] : vi;
      const sDef = staffModel ? staffModel.staves[sIdx] : null;
      const shared = !!(sDef && sDef.voiceIndices.length === 2);
      const vClef = shared
        ? sDef.clef
        : voice.clef || inferClef(shiftedVoiceNotes[vi]);
      const sk = voiceSkyline(shiftedVoiceNotes[vi], vClef, {
        timeSignature: voice.timeSignature || null,
        voiceIndex: vi,
        voiceCount: voices.length,
        forcedStemDown: shared ? sDef.voiceIndices.indexOf(vi) === 1 : undefined,
        pickupBeats,
      });
      const lowest = STAFF_TOP_OFFSET + STAFF_HEIGHT + sk.descent;
      const prev = staffLyricBaseYByStaff.get(sIdx);
      const baseY = lyricBaselineFor(lowest);
      if (prev === undefined || baseY > prev) {
        staffLyricBaseYByStaff.set(sIdx, baseY);
      }
    });

    // Accidental attack columns for this system, shared across the voices
    // of a staff so stacked accidentals (two voices, or chord notes, a
    // sixth or less apart) stagger instead of colliding.
    const accidentalColumns = new Map();

    voices.forEach((voice, index) => {
      // Render against the octave-shifted notes so the heads sit near the
      // staff under the bracket. The original voice.notes is preserved on
      // the model for downstream consumers (playback, serialization).
      voice = { ...voice, notes: shiftedVoiceNotes[index] };

      // Shared-staff context for this voice. On a shared staff the first
      // declared voice ("slot 0") stems up and owns the staff furniture;
      // the second ("slot 1") stems down and draws no furniture.
      const staffIdx = staffModel ? staffModel.voiceStaffIndex[index] : index;
      const staffDef = staffModel ? staffModel.staves[staffIdx] : null;
      const isSharedStaff = !!(staffDef && staffDef.voiceIndices.length === 2);
      const voiceSlot = isSharedStaff ? staffDef.voiceIndices.indexOf(index) : 0;
      const forcedStemDown = isSharedStaff ? voiceSlot === 1 : undefined;
      const partnerEvents = isSharedStaff ? sharedPartnerEvents.get(index) : null;

      const clef = isSharedStaff ? staffDef.clef : voice.clef || inferClef(voice.notes);
      const voiceY = voiceYPositions[index];

      // DOM contract (SPEC-multi-voice-staff.md): each voice keeps its own
      // data-voice-id group. On a DEDICATED staff that group also carries
      // the staff furniture (legacy layout, unchanged). On a SHARED staff
      // the furniture lives in a separate per-staff `data-staff-id` group
      // so per-voice CSS `color` doesn't tint the shared staff lines.
      const staffGroup = createGroup(isSharedStaff ? 'voice' : `staff staff-${index}`, {
        'data-voice-id': voice.id,
        'data-clef': clef,
        'data-system-index': String(systemIndex),
        'data-start-measure': String(startMeasure),
        'data-end-measure': String(endMeasure),
        transform: `translate(0, ${voiceY})`,
      });

      // Furniture target: same group as the voice content on a dedicated
      // staff; a per-staff group created by slot 0 on a shared staff;
      // null for slot 1 (its staff's furniture is already drawn).
      let furnitureGroup = staffGroup;
      if (isSharedStaff) {
        if (voiceSlot === 0) {
          furnitureGroup = createGroup(`staff staff-${staffIdx}`, {
            'data-staff-id': String(staffDef.key),
            'data-clef': clef,
            'data-system-index': String(systemIndex),
            'data-start-measure': String(startMeasure),
            'data-end-measure': String(endMeasure),
            transform: `translate(0, ${voiceY})`,
          });
          this._svg.appendChild(furnitureGroup);
        } else {
          furnitureGroup = null;
        }
      }

      // Staff lines — stop at the system's right edge (barline x), not
      // the full SVG width. Per-system the right edge is `systemEndX`.
      // A courtesy time signature (next system opens in a new meter) sits
      // past the closing barline; the staff lines run on under it.
      const staffLineWidth = (systemEndX !== undefined ? systemEndX : this._width)
        + courtesyWidth;
      if (furnitureGroup) {
        const lines = createStaffLines(staffLineWidth);
        lines.setAttribute('transform', `translate(0, ${STAFF_TOP_OFFSET})`);
        furnitureGroup.appendChild(lines);

        if (courtesyTimeSignature && systemEndX !== undefined) {
          const { element: courtesyEl, width: cw } = createTimeSignature(courtesyTimeSignature);
          courtesyEl.setAttribute('class', `${courtesyEl.getAttribute('class')} time-signature-courtesy`);
          courtesyEl.setAttribute(
            'transform',
            `translate(${systemEndX + TIME_SIG_CHANGE_LEAD + cw / 2}, 0)`
          );
          furnitureGroup.appendChild(courtesyEl);
        }

        // Clef
        const clefGroup = createClef(clef);
        clefGroup.setAttribute('transform', `translate(${STAFF_START_X}, 0)`);
        furnitureGroup.appendChild(clefGroup);
      }

      let cursorX = STAFF_START_X + CLEF_WIDTH;

      // Key signature
      const keySignature = voice.keySignature || 'C';
      if (furnitureGroup) {
        const keySigGroup = createKeySignature(keySignature, clef);
        if (keySigGroup) {
          keySigGroup.setAttribute('transform', `translate(${cursorX}, 0)`);
          furnitureGroup.appendChild(keySigGroup);
          const keyInfo = getKeySignature(keySignature);
          cursorX += keySignatureAdvance(keyInfo.count);
        }
      }

      // Time signature — first system only. Subsequent systems use the
      // same measure cadence (passed via measureLength) but omit the
      // redundant glyph.
      const timeSignature = voice.timeSignature;
      if (timeSignature && renderTimeSignature && furnitureGroup) {
        const { element: timeSigGroup, width: tsWidth } = createTimeSignature(timeSignature);
        // createTimeSignature centers digits on local x=0; offset by half
        // its width so the left edge sits at cursorX.
        timeSigGroup.setAttribute('transform', `translate(${cursorX + tsWidth / 2}, 0)`);
        furnitureGroup.appendChild(timeSigGroup);
        cursorX += tsWidth + TIME_SIG_PADDING;
      }

      // Beat tracking for bar lines. With a pickup (JOB B) the FIRST
      // measure of the system fills at the pickup length; after its
      // barline flushes, every later measure fills at the full length.
      // `let`: a mid-system time-signature change marker swaps it.
      let measureLength = timeSignature ? timeSignature[0] * (4 / timeSignature[1]) : null;
      let cumulativeBeats = 0;
      let measureFillTarget =
        pickupBeats > 0 && measureLength ? pickupBeats : measureLength;

      // Jump to shared music-start X. From here on, note positions are
      // looked up in the shared beatToX map (with cumulative barline
      // padding applied per voice as it crosses measure boundaries).
      // Verse-number leading reservation (SPEC-lyric-spacing.md JOB 1):
      // computeSystemSpringLayout anchored the beat map past this same pad
      // (via leadingMusicOffset), so the cursor must start there too or the
      // first note would render left of its mapped x. Zero for lyric-free /
      // single-verse systems.
      const lyricLeadPad = verseNumberLeadReservation(
        voices,
        voiceVerseCounts || null
      );
      const musicCursorStartX = musicStartX + lyricLeadPad;
      cursorX = musicCursorStartX;
      let barlineOffset = 0;
      const xForBeat = (beat) => {
        const base = beatToX.get(beat);
        return (base !== undefined ? base : cursorX) + barlineOffset;
      };

      // Track barline X positions for shared barlines in brace groups
      const barlineXs = [];
      voiceBarlineXPositions.set(voice.id, barlineXs);

      // Pre-compute beam groups. A pickup groups against the measure END
      // (lib/beaming.js — SPEC-pickup-and-barline-lyrics.md JOB B).
      const beamGroups = timeSignature
        ? computeBeamGroups(voice.notes, timeSignature, { pickupBeats })
        : [];
      const beamLookup = new Map();
      beamGroups.forEach((group, gi) => {
        group.forEach((noteIdx, posInGroup) => {
          beamLookup.set(noteIdx, {
            groupIndex: gi,
            isFirst: posInGroup === 0,
            isLast: posInGroup === group.length - 1,
          });
        });
      });

      // Pre-compute stem direction for each beam group. Per Gould "Behind
      // Bars" (Stems): the note FARTHEST from the middle staff line sets the
      // whole group's direction (farthest below → stems up; above → down).
      // On a symmetric tie the multi-staff convention (upper staff up, lower
      // down) applies — see beamGroupStemDown.
      const beamGroupStemDownArr = beamGroups.map((group) => {
        // Shared staff: beams follow the voice's forced direction (spec
        // rule 1) — the middle-line rule is overridden.
        if (forcedStemDown !== undefined) return forcedStemDown;
        const yValues = group.flatMap((idx) => beamEntryYs(voice.notes[idx], clef));
        return beamGroupStemDown(yValues, {
          voiceIndex: index,
          voiceCount: voices.length,
        });
      });

      let activeBeamGroupEl = null;
      let activeBeamNoteData = [];
      let activeBeamGroupIdx = -1;

      // Close the open beam group: land every stem (notes' and chords')
      // on the slope-capped beam line createBeams draws, then draw it.
      const closeBeamGroup = () => {
        const beamStemDownClose = beamGroupStemDownArr[activeBeamGroupIdx];
        if (activeBeamNoteData.length >= 2) {
          const line = computeBeamLine(activeBeamNoteData, beamStemDownClose);
          for (const noteData of activeBeamNoteData) {
            if (!noteData.noteGroup) continue;
            const stem = noteData.noteGroup.querySelector('.note-stem');
            if (!stem) continue;
            const stemAbsX = beamStemDownClose
              ? noteData.x - HEAD_TIP_X
              : noteData.x + HEAD_TIP_X;
            const targetAbsY = beamLineYAt(line, stemAbsX);
            // A note's group is translated to (x, noteY), a chord's to
            // (x, 0): local y2 = absY - the group's own y.
            stem.setAttribute('y2', targetAbsY - noteData.groupY);
          }
        }
        const beamPaths = createBeams({
          notes: activeBeamNoteData,
          stemDown: beamStemDownClose,
        });
        activeBeamGroupEl.appendChild(beamPaths);
        staffGroup.appendChild(activeBeamGroupEl);
        activeBeamGroupEl = null;
        activeBeamNoteData = [];
        activeBeamGroupIdx = -1;
      };

      // Track note X positions for tie rendering
      const noteXPositions = new Map();
      // A chord's heads' x offsets from its position, by pitch (a displaced
      // head's tie starts and ends at that head)
      const chordHeadDx = new Map();
      let beatPosition = 0;

      // In-measure accidental memory for this voice, reset at each barline.
      const accidentalState = { memory: new Map(), marker: null };

      // Shared staff: accidental memory is per STAFF, merged across its
      // voices (spec rule 6) — a printed accidental applies to the staff.
      // The voices render sequentially (not beat-interleaved), so the
      // shared store keeps every measure's memory Map alive keyed by
      // measure marker instead of clearing on marker change.
      const staffAccStore = isSharedStaff
        ? staffAccidentalStores.get(staffIdx)
        : null;
      const accidentalMemoryFor = (beat) => {
        if (!staffAccStore) {
          return measureAccidentalMemory(
            beat, meterGrid || measureLength, accidentalState, pickupBeats
          );
        }
        const marker = measureLength
          ? measureIndexAt(beat, meterGrid || measureLength, pickupBeats)
          : beat;
        let mem = staffAccStore.get(marker);
        if (!mem) {
          mem = new Map();
          staffAccStore.set(marker, mem);
        }
        return mem;
      };

      // Marker tracking for post-processing
      const pendingDynamics = [];
      const hairpinStarts = [];
      const completedHairpins = [];

      // Ending (volta) tracking
      const endingData = [];
      const activeEndings = new Map();

      // Track the most recently emitted auto-barline so a coincident
      // repeat-end can REPLACE it (Gould "Behind Bars", Repeats: the
      // repeat-end IS the measure barline at that position; never draw
      // both). Reset to null whenever a note/rest/chord renders past it.
      let pendingAutoBarline = null;

      // Emit a closing auto-barline for a measure boundary, clamping it
      // to the system right edge so the closing barline of a wrapped
      // system always aligns with the staff terminus (Gould "Behind
      // Bars", system breaks: every non-final system terminates with a
      // visible barline at the staff right edge — the "system
      // continuation bar"). When an explicit `barline: 'final'` will be
      // drawn at systemEndX on the last system, suppress the auto-bar
      // entirely to avoid a duplicate pair at the same x.
      //
      // SNAP-TO-TERMINUS: on a non-final system, the spring layout
      // targets the last sounding beat at `systemRightX -
      // END_OF_SYSTEM_NOTE_ROOM (= 2*BAR_LINE_PADDING)`. The auto-bar
      // emitted at the end of that measure naturally lands at
      // `xForBeat(endBeat) - BAR_LINE_PADDING`, which (after trailing-
      // spring stretch) sits roughly one BAR_LINE_PADDING short of
      // systemEndX. Snap any auto-bar landing within ~1.5*
      // BAR_LINE_PADDING of systemEndX UP to the terminus — that's the
      // engraving "this bar wraps; here's the visible terminator"
      // glyph. Notes keep their stretched positions; only this final
      // barline glyph moves to the edge.
      const emitAutoBarline = (rawX) => {
        if (
          isLastSystem &&
          systemEndX !== undefined &&
          rawX >= systemEndX - 0.5
        ) {
          // The system-end `final` (renderRepeatBarline at systemEndX)
          // takes over; skip the plain auto-bar.
          return null;
        }
        let clampedX = rawX;
        if (systemEndX !== undefined) {
          // Pull the bar IN by half its stroke width so the glyph's
          // RIGHT EDGE — not its centre — sits flush with the staff
          // terminus. Drawing the line centred on systemEndX clips the
          // outer half against the SVG viewBox boundary, reducing the
          // closing bar to a ~1.6px sliver that reads as absent.
          const halfStroke = THIN_BARLINE_THICKNESS / 2;
          const edgeFlushX = systemEndX - halfStroke;
          if (rawX > systemEndX) {
            clampedX = edgeFlushX;
          } else if (!isLastSystem && systemEndX - rawX <= 1.5 * BAR_LINE_PADDING) {
            // System-final auto-bar — snap to the staff right edge.
            clampedX = edgeFlushX;
          }
        }
        const el = createBarLine(clampedX);
        // Shared staff: barlines are furniture, drawn once (slot 0). Slot 1
        // still runs the full accounting (barlineXs, barlineOffset) so its
        // notes share the same x grid — it just emits no duplicate glyph.
        if (furnitureGroup) furnitureGroup.appendChild(el);
        barlineXs.push(clampedX);
        pendingAutoBarline = { el, x: clampedX };
        return clampedX;
      };
      // Right visual edge (x of notehead's right side) of the most
      // recently rendered note/chord — used to verify repeat-end dot
      // clearance when the barline coincides with a measure boundary.
      let lastNoteRightEdge = -Infinity;

      // Lyric tracking
      const lyricData = [];

      // Notes
      for (let i = 0; i < voice.notes.length; i++) {
        const element = voice.notes[i];

        // Detect inline markers (dynamics, hairpins, etc.)
        const markerType = getMarkerType(element);
        if (markerType === 'timeSignature') {
          // Mid-piece meter change (SPEC-time-signature-changes.md). It sits
          // on a barline (validated), so later measures fill at the new
          // length. At the system's start the prelude already printed it;
          // mid-system, draw it just right of the barline that precedes it
          // — the spring layout widened that barline's leading pad by
          // exactly this glyph's room.
          const ts = element.timeSignature;
          measureLength = timeSignatureLength(ts);
          if (Math.abs(cumulativeBeats) < 0.001) measureFillTarget = measureLength;
          if (beatPosition > 0 && furnitureGroup && barlineXs.length > 0) {
            const { element: tsEl, width: tsW } = createTimeSignature(ts);
            tsEl.setAttribute('class', `${tsEl.getAttribute('class')} time-signature-change`);
            tsEl.setAttribute('data-change-beat', String(beatPosition));
            const barX = barlineXs[barlineXs.length - 1];
            tsEl.setAttribute(
              'transform',
              `translate(${barX + TIME_SIG_CHANGE_LEAD + tsW / 2}, 0)`
            );
            furnitureGroup.appendChild(tsEl);
          }
          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType === 'dynamic') {
          pendingDynamics.push({ dynamic: element.dynamic, noteIndex: i });
          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType === 'hairpin') {
          if (element.start) {
            hairpinStarts.push({ type: element.hairpin, noteIndex: i });
          }
          if (element.stop && hairpinStarts.length > 0) {
            const start = hairpinStarts.pop();
            completedHairpins.push({
              type: start.type,
              startIndex: start.noteIndex,
              stopIndex: i,
              startX: start.startX,
              startY: start.startY,
            });
          }
          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType === 'tuplet') {
          // Render tuplet group inline
          const tupletRatio = element.tuplet;
          const tupletNotes = element.notes;
          const [actual, normal] = tupletRatio;

          const tupletGroup = createGroup('tuplet-group', {
            'data-tuplet': `${actual}:${normal}`,
          });

          const startX = cursorX;
          let allBeamable = true;
          let hasRest = false;
          const tupletNoteData = [];
          const tupletYPositions = [];

          for (let ti = 0; ti < tupletNotes.length; ti += 1) {
            const tEl = tupletNotes[ti];

            if (Array.isArray(tEl)) {
              // Chord inside tuplet
              allBeamable = false; // simplify: chords don't beam in tuplets
              const chordNotes = tEl.filter((n) => n.pitch);
              if (chordNotes.length > 0) {
                const chordLength = chordNotes[0].length;
                const info = getDurationInfo(chordLength);
                const yPositions = chordNotes.map((n) => pitchToStaffY(n.pitch, clef));
                const distances = yPositions.map((y) => Math.abs(y - MIDDLE_LINE_Y));
                const maxDistIdx = distances.indexOf(Math.max(...distances));
                const stemDown =
                  forcedStemDown !== undefined
                    ? forcedStemDown
                    : yPositions[maxDistIdx] <= MIDDLE_LINE_Y;

                const chordGroup = createGroup(`chord note ${info.cssClass}`, {
                  transform: `translate(${cursorX}, 0)`,
                });
                chordGroup.setAttribute('data-beat', String(beatPosition));

                const tupletChordHeads = appendChordHeads(chordGroup, yPositions, info, stemDown);
                tupletYPositions.push(...yPositions);
                // Chords never beam in a tuplet: an eighth or shorter flags
                appendChordStem(chordGroup, yPositions, info, stemDown, false);

                tupletGroup.appendChild(chordGroup);

                const tupletChordLedgers = createChordLedgerLines({
                  x: cursorX,
                  heads: yPositions.map((y, k) => ({ y, dx: tupletChordHeads.offsets[k] })),
                });
                if (tupletChordLedgers) tupletGroup.appendChild(tupletChordLedgers);

                const effectiveBeats = getTupletNoteDuration(
                  chordLength,
                  chordNotes[0].dotted || false,
                  tupletRatio
                );
                this._noteData.push({
                  element: chordGroup,
                  beat: beatPosition,
                  duration: effectiveBeats,
                  x: cursorX,
                  voiceId: voice.id,
                });
                beatPosition += effectiveBeats;
                cursorX += info.spacing * activeSpacingScale * (normal / actual);
              }
            } else if (!tEl.pitch && tEl.length) {
              // Rest inside tuplet
              hasRest = true;
              allBeamable = false;
              const restGroup = createRest({
                length: tEl.length,
                x: cursorX,
                dotted: dotCount(tEl.dotted),
              });
              restGroup.setAttribute('data-beat', String(beatPosition));
              tupletGroup.appendChild(restGroup);

              const info = getDurationInfo(tEl.length);
              const effectiveBeats = getTupletNoteDuration(
                tEl.length,
                tEl.dotted || false,
                tupletRatio
              );
              this._noteData.push({
                element: restGroup,
                beat: beatPosition,
                duration: effectiveBeats,
                x: cursorX,
                voiceId: voice.id,
              });
              beatPosition += effectiveBeats;
              cursorX += info.spacing * activeSpacingScale * (normal / actual);
            } else if (tEl.pitch) {
              // Note inside tuplet
              const noteY = pitchToStaffY(tEl.pitch, clef);
              tupletYPositions.push(noteY);
              const info = getDurationInfo(tEl.length);

              // Check if beamable
              if (info.beams < 1) allBeamable = false;

              const noteGroup = createNote({
                pitch: tEl.pitch,
                length: tEl.length,
                x: cursorX,
                clef,
                beamed: allBeamable && !hasRest,
                stemDown: forcedStemDown,
                dotted: dotCount(tEl.dotted),
                dotBelow: forcedStemDown === true,
              });
              noteGroup.setAttribute('data-beat', String(beatPosition));

              // Articulations
              if (tEl.articulation) {
                const noteStemDown =
                  forcedStemDown !== undefined
                    ? forcedStemDown
                    : noteY <= MIDDLE_LINE_Y;
                const artGroup = renderArticulations({
                  articulation: tEl.articulation,
                  stemDown: noteStemDown,
                });
                if (artGroup) noteGroup.appendChild(artGroup);
              }

              tupletGroup.appendChild(noteGroup);
              tupletNoteData.push({ x: cursorX, y: noteY, beams: info.beams, noteGroup });

              // Ledger lines
              const ledgerGroup = createLedgerLines({ x: cursorX, y: noteY });
              if (ledgerGroup) tupletGroup.appendChild(ledgerGroup);

              const effectiveBeats = getTupletNoteDuration(
                tEl.length,
                tEl.dotted || false,
                tupletRatio
              );
              this._noteData.push({
                element: noteGroup,
                beat: beatPosition,
                duration: effectiveBeats,
                x: cursorX,
                voiceId: voice.id,
              });
              beatPosition += effectiveBeats;
              cursorX += info.spacing * activeSpacingScale * (normal / actual);
            }
          }

          const endX = cursorX;
          const fullyBeamed = allBeamable && !hasRest && tupletNoteData.length >= 2;

          // Beam tuplet notes as a single group if fully beamable
          if (fullyBeamed && tupletNoteData.length >= 2) {
            const avgY = tupletYPositions.reduce((a, b) => a + b, 0) / tupletYPositions.length;
            const stemDown =
              forcedStemDown !== undefined ? forcedStemDown : avgY <= MIDDLE_LINE_Y;

            // Project each stem's far end onto the slope-capped beam line —
            // the SAME line createBeams will draw — so stem and beam share
            // one geometry (Gould "Behind Bars", Stems; Ross). Without this
            // the tuplet stems keep their per-note STEM_LENGTH and so ride
            // the note CONTOUR slope, not the (capped) beam slope: the
            // outermost stem on the high side falls short of the beam while
            // the rest plunge through it. Mirrors the non-tuplet beam
            // close-out below; the ledger-line lower bound from
            // lib/stemLength.js is already baked into computeBeamLine.
            const line = computeBeamLine(tupletNoteData, stemDown);
            for (const noteData of tupletNoteData) {
              if (!noteData.noteGroup) continue;
              const stem = noteData.noteGroup.querySelector('.note-stem');
              if (!stem) continue;
              const stemAbsX = stemDown
                ? noteData.x - HEAD_TIP_X
                : noteData.x + HEAD_TIP_X;
              const targetAbsY = beamLineYAt(line, stemAbsX);
              // Note group is translate(x, noteY): local y2 = absY − noteY.
              stem.setAttribute('y2', targetAbsY - noteData.y);
            }

            const beamPaths = createBeams({
              notes: tupletNoteData,
              stemDown,
            });
            tupletGroup.appendChild(beamPaths);
          }

          // Tuplet bracket and number
          const avgY =
            tupletYPositions.length > 0
              ? tupletYPositions.reduce((a, b) => a + b, 0) / tupletYPositions.length
              : MIDDLE_LINE_Y;
          const stemsDown =
            forcedStemDown !== undefined ? forcedStemDown : avgY <= MIDDLE_LINE_Y;
          // For fully-beamed tuplets the number sits adjacent to the
          // beam stack. Push the bracketY further from the primary beam
          // by the additional thickness contributed by secondary beams
          // (16th = 1 extra level, 32nd = 2). Without this the "6" digit
          // of a 16th sextuplet collides with the lower edge of the
          // double-beam stack (Gould "Behind Bars", Tuplets ch.).
          const maxBeams = fullyBeamed
            ? Math.max(...tupletNoteData.map((n) => n.beams))
            : 1;
          const beamStackExtra = Math.max(0, maxBeams - 1) * (BEAM_THICKNESS + BEAM_GAP);
          const bracketY = stemsDown ? 110 + beamStackExtra : -10 - beamStackExtra;
          const above = !stemsDown;

          // The tuplet number is centered on the bracket/beam span.
          // For a fully-beamed tuplet the visual span is the beam itself,
          // which runs from the first to last *stem-x* (offset from the
          // notehead by HEAD_TIP_X on the flag side; see Beam.js). Using
          // the cursor-after-last-note x biases the number to the side
          // opposite the stem direction. Gould "Behind Bars" (Tuplets ch.)
          // requires horizontal centering on the beam's geometric midpoint.
          let bracketStartX;
          let bracketEndX;
          if (fullyBeamed && tupletNoteData.length >= 2) {
            const firstX = tupletNoteData[0].x;
            const lastX = tupletNoteData[tupletNoteData.length - 1].x;
            const stemOffset = stemsDown ? -HEAD_TIP_X : HEAD_TIP_X;
            bracketStartX = firstX + stemOffset;
            bracketEndX = lastX + stemOffset;
          } else {
            // Bracket case: span the noteheads (first to last), not the
            // cursor position after advancing past the last note.
            bracketStartX = startX;
            bracketEndX =
              tupletNoteData.length > 0
                ? tupletNoteData[tupletNoteData.length - 1].x
                : endX;
          }

          tupletGroup.appendChild(
            renderTupletBracket({
              actual,
              startX: bracketStartX,
              endX: bracketEndX,
              y: bracketY,
              above,
              showBracket: !fullyBeamed,
            })
          );

          staffGroup.appendChild(tupletGroup);

          // Bar line tracking for tuplet
          if (measureLength) {
            const tupletBeats = tupletNotes.reduce((sum, tEl) => {
              if (Array.isArray(tEl)) {
                return (
                  sum + getTupletNoteDuration(tEl[0].length, tEl[0].dotted || false, tupletRatio)
                );
              }
              if (tEl.length) {
                return sum + getTupletNoteDuration(tEl.length, tEl.dotted || false, tupletRatio);
              }
              return sum;
            }, 0);
            cumulativeBeats += tupletBeats;
            while (cumulativeBeats >= measureFillTarget - 0.001) {
              // `barlineGap` is the visible glyph-edge → barline gap
              // (Gould's measurement); the cursor sits at the last
              // note's CENTER, so we add HEAD_TIP_X to step past the
              // notehead's right edge before laying down the visible
              // gap. Symmetric on the post side: HEAD_TIP_X carries us
              // from the barline through to the next note's left edge.
              cursorX += barlineGap + HEAD_TIP_X;
              // Route through emitAutoBarline (not createBarLine directly)
              // so the last-system suppression + edge clamp apply: on the
              // final system the system-end `barline-final` at systemEndX
              // owns the closing glyph, and a tuplet that FILLS the final
              // measure must not draw its own measure-fill bar coincident
              // with / right of it (Gould "Behind Bars", system breaks:
              // exactly one barline at the staff terminus). Interior
              // tuplet barlines still emit normally.
              emitAutoBarline(cursorX);
              cursorX += barlineGap + HEAD_TIP_X;
              cumulativeBeats -= measureFillTarget;
              measureFillTarget = measureLength;
            }
            if (Math.abs(cumulativeBeats) < 0.001) {
              cumulativeBeats = 0;
            }
          }

          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType === 'barline') {
          // Repeat-barlines carry dots on their INSIDE — the side facing the
          // music. Gould "Behind Bars" (Repeats) calls for ≥0.5 staff space
          // of clearance between those dots and any adjacent notehead. The
          // dot's visible edge sits REPEAT_BARLINE_DOT_EDGE_OFFSET past the
          // group's transform x; the cursor advance must clear the dot edge
          // *and* leave REPEAT_BARLINE_INNER_PAD beyond it before the next
          // note lands.
          const type = element.barline;
          // A user-input `{ barline: 'final' }` semantically marks the end
          // of the piece; the system-end emit below ALWAYS draws a final
          // barline at systemEndX on the last system (commit 5279a15).
          // Drawing one here too would produce two `.barline-final` groups
          // — one at the natural cursor x (which may sit past the staff
          // right edge after the wider CLEF_ONLY_EXTRA_PAD) and one at
          // systemEndX. Per Gould "Behind Bars", every system terminates
          // with exactly one barline at its right edge; on the final
          // system that closing barline IS the final. Skip the per-voice
          // emit and let the system-end logic place the single final pair
          // at the staff edge.
          if (type === 'final') {
            // eslint-disable-next-line no-continue
            continue;
          }
          // Pre-pad: a repeat-end (or repeat-both) needs the inner-pad on
          // its left so the closing note of the previous measure clears the
          // dots. BAR_LINE_PADDING (30) is wider than 25.5 so this only
          // matters when the previous element abuts unusually close, but
          // we explicitly take max() to keep the geometry honest.
          //
          // Special case: when this barline is the FIRST music element
          // after the prelude (cursorX still sits at musicStartX), the
          // prelude already opened a note-sized gap (TIME_SIG_PADDING /
          // CLEF_ONLY_EXTRA_PAD include a notehead-half-width term plus
          // ~1 staff space of clearance, sized for a NOTE landing at
          // musicStartX). Stacking another BAR_LINE_PADDING on top would
          // double-pad the prelude→barline gap to ~3.5 staff spaces.
          // Drop the pre-pad so the barline lands at musicStartX itself —
          // its thick stroke's left face then sits ~1 staff space past
          // the prelude's rightmost visible element (Gould "Behind Bars",
          // Repeats: tight-but-clear clearance).
          const atMusicStart = cursorX === musicCursorStartX;
          // Distance from a repeat barline's translate x to the CENTER
          // of the next/prev notehead so the head's left/right edge clears
          // the dot's visible edge by REPEAT_BARLINE_INNER_PAD. The dot
          // edge sits DOT_EDGE_OFFSET (15.5) outside the translate; add a
          // notehead half-width (HEAD_TIP_X) so the EDGE of the head — not
          // its center — measures the clearance. Gould "Behind Bars"
          // (Repeats) wants ≥0.5 staff space between dots and the head.
          const noteCenterAdvance =
            REPEAT_BARLINE_DOT_EDGE_OFFSET + REPEAT_BARLINE_INNER_PAD + HEAD_TIP_X; // 37.3
          // For repeat-end the right side has only the thick stroke
          // (no dots). The thick stroke's outer face sits THICK/2 = 5
          // outside the translate, so the equivalent right-side advance
          // is HEAD_TIP_X + THICK/2 + INNER_PAD ≈ 26.8 → round to 28.
          const thickEdgeAdvance = HEAD_TIP_X + 5 + REPEAT_BARLINE_INNER_PAD; // ~26.8

          // (B) Coincident measure-end + repeat-end: per Gould "Behind
          // Bars" (Repeats) the repeat-end IS the measure barline at
          // that position; never draw both. If the previous element
          // emitted an auto-barline and no note rendered after it,
          // pop that plain barline and reposition the repeat-end at
          // a clearance-respecting x (keeping the measure-boundary x
          // when geometry allows, else nudging right enough to clear
          // the previous notehead's right edge).
          const replaceAutoBarline =
            (type === 'repeat-end' || type === 'repeat-both') &&
            pendingAutoBarline !== null;
          if (replaceAutoBarline) {
            if (pendingAutoBarline.el.parentNode) {
              pendingAutoBarline.el.parentNode.removeChild(pendingAutoBarline.el);
            }
            const idx = barlineXs.lastIndexOf(pendingAutoBarline.x);
            if (idx !== -1) barlineXs.splice(idx, 1);
            const minClearX = lastNoteRightEdge + REPEAT_BARLINE_DOT_EDGE_OFFSET +
              REPEAT_BARLINE_INNER_PAD;
            cursorX = Math.max(pendingAutoBarline.x, minClearX);
            pendingAutoBarline = null;
          } else {
            const prePad = atMusicStart
              ? 0
              : type === 'repeat-end' || type === 'repeat-both'
                ? Math.max(BAR_LINE_PADDING, noteCenterAdvance - HEAD_TIP_X)
                : BAR_LINE_PADDING;
            cursorX += prePad;
          }
          if (furnitureGroup) {
            furnitureGroup.appendChild(renderRepeatBarline({ type, x: cursorX }));
          }
          // Post-advance to next note's CENTER. The right side of the
          // barline has dots (repeat-start / repeat-both) or just the
          // thick stroke (repeat-end). In both cases the next notehead
          // must clear the rightmost visible glyph by INNER_PAD.
          if (type === 'repeat-start' || type === 'repeat-both') {
            cursorX += noteCenterAdvance;
          } else {
            cursorX += thickEdgeAdvance;
          }
          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType === 'ending') {
          if (element.ending.type === 'start') {
            // Per Gould "Behind Bars" (Voltas): the bracket's left
            // tick anchors at the first note's LEFT visual edge so
            // the hook visually claims the note. cursorX at the start
            // marker equals the next note's translate-x (center), so
            // subtract a notehead half-width to land on the head's
            // left edge.
            activeEndings.set(element.ending.number, {
              startX: cursorX - HEAD_TIP_X,
              // Per Gould "Behind Bars" (Voltas): the bracket's Y is
              // determined by the topmost visual element in the span
              // (notehead top / stem top / ledger line). Track the
              // smallest (most-negative, highest on the staff) y here;
              // each note rendered while this ending is active will
              // update it (see updateActiveEndingTopY below).
              topY: Infinity,
            });
          } else if (element.ending.type === 'stop') {
            const start = activeEndings.get(element.ending.number);
            if (start) {
              // Per Gould "Behind Bars" (Voltas): the bracket's right
              // tick lands at the closing barline of the ending. The
              // measure-end auto-barline sits at pendingAutoBarline.x;
              // fall back to the last note's right edge + small pad
              // when no barline emitted in this measure.
              const endX = pendingAutoBarline
                ? pendingAutoBarline.x
                : lastNoteRightEdge + REPEAT_BARLINE_INNER_PAD;
              endingData.push({
                number: element.ending.number,
                startX: start.startX,
                endX,
                isClosed: true,
                topY: start.topY,
              });
              activeEndings.delete(element.ending.number);
            }
          }
          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType === 'navigation') {
          staffGroup.appendChild(renderNavigationMarker({ type: element.navigation, x: cursorX }));
          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType === 'tempo') {
          staffGroup.appendChild(renderTempoMarking({ tempo: element.tempo, x: cursorX }));
          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType === 'tempoChange') {
          staffGroup.appendChild(renderTempoChange({ type: element.tempoChange, x: cursorX }));
          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType === 'expression') {
          staffGroup.appendChild(renderExpressionText({ text: element.expression, x: cursorX }));
          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType === 'rehearsal') {
          staffGroup.appendChild(renderRehearsalMark({ label: element.rehearsal, x: cursorX }));
          // eslint-disable-next-line no-continue
          continue;
        }
        if (markerType) {
          // eslint-disable-next-line no-continue
          continue;
        }

        // We're past every marker `continue`: the element is a real
        // music event (note/chord/rest). Any auto-barline that just
        // emitted is now "consumed" (no longer immediately followed by
        // a repeat-end barline), so clear the pending-replacement slot.
        pendingAutoBarline = null;

        // Track topmost visible y across every note/chord rendered
        // while a volta ending is active. Gould "Behind Bars" (Voltas)
        // pegs the bracket to ≥1 staff space above the highest element
        // in the ending's span, picking ONE y for the whole bracket.
        if (activeEndings.size > 0) {
          const elementTopY = topExtentOf(element, clef);
          if (Number.isFinite(elementTopY)) {
            for (const data of activeEndings.values()) {
              if (elementTopY < data.topY) data.topY = elementTopY;
            }
          }
        }

        // Associate pending dynamics/hairpins with this note's x position.
        // Per Gould "Behind Bars" (Dynamics): each point dynamic sits below
        // the LOWEST point of its target note (chord/single) with ≥1 staff
        // space of clearance, but never closer to the staff than
        // DYNAMICS_Y_MIN. Compute and pin the y per-instance here so a
        // dynamic under a high note stays at the floor while one under a
        // low note (ledger lines below, or stem-down extending far) drops
        // to clear the music.
        const targetLowestY = lowestExtentOf(element, clef);
        const dynamicY = Math.max(DYNAMICS_Y_MIN, targetLowestY + ONE_SPACE);
        for (const pd of pendingDynamics) {
          if (pd.x === undefined) {
            pd.x = cursorX;
            pd.y = dynamicY;
          }
        }
        for (const hs of hairpinStarts) {
          if (hs.startX === undefined) {
            hs.startX = cursorX;
            hs.startY = dynamicY;
          }
        }
        for (const ch of completedHairpins) {
          if (ch.endX === undefined) {
            ch.endX = cursorX;
            ch.endY = dynamicY;
          }
        }

        if (Array.isArray(element)) {
          const chordNotes = element.filter((n) => n.pitch);
          if (chordNotes.length === 0) {
            beatPosition += 0;
          } else {
            const chordLength = chordNotes[0].length;
            const info = getDurationInfo(chordLength);
            const yPositions = chordNotes.map((n) => pitchToStaffY(n.pitch, clef));

            // Grace notes on chord (from first note that has grace property).
            // Graces render LEFTWARD from the principal at GRACE_SPACING
            // intervals, so push the principal right by the full grace-cluster
            // width PLUS a lead-in pad. The leftmost grace then lands
            // GRACE_LEAD_IN_PAD past the previous element (time sig, barline).
            const chordGrace = chordNotes.find((n) => n.grace);
            if (chordGrace) {
              const graceCount = Array.isArray(chordGrace.grace)
                ? chordGrace.grace.length
                : 1;
              cursorX += graceCount * GRACE_SPACING + GRACE_LEAD_IN_PAD;
              const mainY = Math.min(...yPositions);
              const graceResult = renderGraceNotes({
                grace: chordGrace.grace,
                mainX: cursorX,
                mainY,
                clef,
              });
              staffGroup.appendChild(graceResult.element);
            }

            // A chord in a beam group joins it like a single note
            const chordBeamInfo = beamLookup.get(i);
            if (chordBeamInfo && chordBeamInfo.isFirst) {
              activeBeamGroupEl = createGroup('beam-group');
              activeBeamNoteData = [];
              activeBeamGroupIdx = chordBeamInfo.groupIndex;
            }
            const chordTarget = (chordBeamInfo && activeBeamGroupEl) || staffGroup;

            // Stem direction: the beam group's when beamed; else the note
            // furthest from middle line (shared staff: the voice's forced
            // direction overrides).
            const distances = yPositions.map((y) => Math.abs(y - MIDDLE_LINE_Y));
            const maxDistIdx = distances.indexOf(Math.max(...distances));
            let stemDown;
            if (chordBeamInfo) stemDown = beamGroupStemDownArr[chordBeamInfo.groupIndex];
            else if (forcedStemDown !== undefined) stemDown = forcedStemDown;
            else stemDown = yPositions[maxDistIdx] <= MIDDLE_LINE_Y;

            const currentBeatChord = beatPosition;

            // Shared-staff collision (spec rule 4): shift the down-stem
            // voice's heads right when the upper voice sounds a unison or
            // second at this beat, or when the voices cross.
            let chordRenderX = cursorX;
            if (isSharedStaff && voiceSlot === 1 && partnerEvents) {
              const up = partnerEvents.onsets.get(sharedBeatKey(currentBeatChord));
              if (up && Math.min(...yPositions) - up.maxY <= SHARED_STAFF_COLLISION_MAX_DY) {
                chordRenderX += SHARED_STAFF_COLLISION_OFFSET;
              }
            }

            const chordGroup = createGroup(`chord note ${info.cssClass}`, {
              transform: `translate(${chordRenderX}, 0)`,
            });
            chordGroup.setAttribute('data-beat', String(currentBeatChord));

            // Note heads (a second's upper/lower head across the stem)
            const chordHeads = appendChordHeads(chordGroup, yPositions, info, stemDown);
            chordHeadDx.set(
              i,
              new Map(chordNotes.map((n, k) => [n.pitch, chordHeads.offsets[k]]))
            );

            // Augmentation dots (one per head, a double dot two): as a
            // single note's (components/Note), each in a SPACE — an on-line
            // head's in the space above (below for a shared staff's
            // down-stem voice) — and a space two heads would dot (a
            // second) dotted once (Gould pp. 56-57).
            const chordDots = dotCount(chordNotes[0].dotted);
            if (chordDots > 0) {
              const glyph = chordGlyphFor(info);
              const headHalfWidth = ((glyph.bbox.xMax - glyph.bbox.xMin) / 2) * SMUFL_SCALE;
              // One column, right of the rightmost head (a displaced one)
              const dotX =
                chordHeads.maxOffset + headHalfWidth + LINE_SPACING / 4 + DOT_DIAMETER / 2;
              const halfSpace = LINE_SPACING / 2;
              const dotted = new Set();
              for (const noteY of yPositions) {
                const onLine =
                  ((noteY % LINE_SPACING) + LINE_SPACING) % LINE_SPACING === halfSpace;
                const below = forcedStemDown === true;
                const dotY = onLine ? noteY + (below ? halfSpace : -halfSpace) : noteY;
                if (!dotted.has(dotY)) {
                  dotted.add(dotY);
                  appendAugmentationDots(chordGroup, chordDots, dotX, dotY);
                }
              }
            }

            // Single shared stem; an unbeamed chord's flag(s) at its tip
            appendChordStem(chordGroup, yPositions, info, stemDown, Boolean(chordBeamInfo));

            // Articulations on chord (from first note that has the property)
            const chordArticulation = chordNotes.find((n) => n.articulation);
            if (chordArticulation) {
              const artGroup = renderArticulations({
                articulation: chordArticulation.articulation,
                stemDown,
              });
              if (artGroup) {
                const artY = stemDown ? Math.min(...yPositions) : Math.max(...yPositions);
                artGroup.setAttribute('transform', `translate(0, ${artY})`);
                chordGroup.appendChild(artGroup);
              }
            }

            chordTarget.appendChild(chordGroup);

            // Accidentals (on staffGroup with absolute coords). Use the
            // wider beamed-prior offset when this chord is the non-first
            // member of a beam group — same rationale as the single-note
            // path below.
            const chordPriorBeamedX =
              chordBeamInfo && !chordBeamInfo.isFirst && activeBeamNoteData.length
                ? activeBeamNoteData[activeBeamNoteData.length - 1].x
                : null;
            const chordPriorIsNear =
              chordPriorBeamedX != null &&
              cursorX - chordPriorBeamedX <= ACCIDENTAL_PRIOR_NEAR;
            const chordAccOffset = chordPriorIsNear
              ? ACCIDENTAL_OFFSET_BEAMED_PRIOR
              : ACCIDENTAL_OFFSET;
            const chordKeyInfo = getKeySignature(keySignature);
            const chordAccMemory = accidentalMemoryFor(currentBeatChord);
            for (let j = 0; j < chordNotes.length; j += 1) {
              const { accidental, noteName, octave } = parsePitch(chordNotes[j].pitch);
              const accidentalType = accidentalGlyphWithMemory(
                accidental,
                noteName,
                octave,
                chordKeyInfo,
                chordAccMemory
              );
              if (accidentalType) {
                const accGroup = createAccidental(accidentalType);
                // Left of the chord's leftmost head (a stem-down chord's
                // displaced column)
                const accX = staggeredAccidentalX(
                  accidentalColumns,
                  `${staffIdx}|${cursorX.toFixed(1)}`,
                  yPositions[j],
                  accidentalWidth(accidentalType),
                  cursorX + chordHeads.minOffset,
                  chordAccOffset
                );
                accGroup.setAttribute(
                  'transform',
                  `translate(${accX}, ${yPositions[j]})`
                );
                staffGroup.appendChild(accGroup);
              }
            }

            // Ledger lines (on staffGroup with absolute coords): one per
            // line, wide enough for every head that needs it, displaced
            // heads included
            const chordLedgers = createChordLedgerLines({
              x: chordRenderX,
              heads: yPositions.map((y, k) => ({ y, dx: chordHeads.offsets[k] })),
            });
            if (chordLedgers) staffGroup.appendChild(chordLedgers);

            // Record positions for ties
            noteXPositions.set(i, chordRenderX);

            // Track position for beam rendering: the beam end is measured
            // from the beam-side head (its stem starts at the far one)
            if (chordBeamInfo) {
              activeBeamNoteData.push({
                x: chordRenderX,
                y: beamSideY(yPositions, stemDown),
                beams: info.beams,
                noteGroup: chordGroup,
                groupY: 0,
              });
            }

            // Store note data for playback
            const chordBeats = fractionToBeats(chordLength) * dotFactor(chordNotes[0].dotted);
            this._noteData.push({
              element: chordGroup,
              beat: currentBeatChord,
              duration: chordBeats,
              x: chordRenderX,
              voiceId: voice.id,
            });

            const chordElementBeats = fractionToBeats(chordLength);
            const chordAdjBeats = chordElementBeats * dotFactor(chordNotes[0].dotted);
            beatPosition += chordAdjBeats;

            if (chordBeamInfo && chordBeamInfo.isLast && activeBeamGroupEl) closeBeamGroup();

            // Record the chord's rightmost notehead edge so a
            // coincident repeat-end barline can verify dot clearance.
            lastNoteRightEdge = chordRenderX + chordHeads.maxOffset + HEAD_TIP_X;

            // Bar line insertion for chords (shared layout: barline x =
            // beatToX(measureEndBeat) + accumulated barlineOffset + padding).
            if (measureLength && chordElementBeats > 0) {
              cumulativeBeats += chordAdjBeats;
              while (cumulativeBeats >= measureFillTarget - 0.001) {
                const isShared = sharedBarlineBeats.has(beatPosition);
                // Per Gould "Behind Bars" (Spacing), Lilypond
                // `Spacing_spanner`, and Dorico, each note's trailing
                // horizontal space is proportional to ITS OWN duration
                // on the rhythmic grid. preGap is keyed by boundary
                // beat to the preceding note's stretched duration. The
                // system-closing barline uses `trailingBarlineGap` (the
                // trailing spring's duration-proportional pre-gap) and
                // has no post-side.
                const isSystemClosing =
                  systemEndBeat !== null &&
                  Math.abs(beatPosition - systemEndBeat) < 1e-6;
                const preGap = isSystemClosing
                  ? trailingBarlineGap
                  : (prePadMap && prePadMap.has(beatPosition)
                      ? prePadMap.get(beatPosition)
                      : barlineGap);
                const postGap = (postPadMap && postPadMap.has(beatPosition))
                  ? postPadMap.get(beatPosition)
                  : barlineGap;
                // HEAD_TIP_X on each side steps over the notehead
                // half-widths so the gap sits between glyph EDGES (per
                // Gould / Lilypond `BarLine.padding`), not centers.
                if (isShared) barlineOffset += preGap + HEAD_TIP_X;
                const barlineX = isShared
                  ? xForBeat(beatPosition)
                  : xForBeat(beatPosition) - BAR_LINE_PADDING;
                emitAutoBarline(barlineX);
                if (isShared && !isSystemClosing) barlineOffset += postGap + HEAD_TIP_X;
                cumulativeBeats -= measureFillTarget;
                measureFillTarget = measureLength;
              }
              if (Math.abs(cumulativeBeats) < 0.001) {
                cumulativeBeats = 0;
              }
            }
            cursorX = xForBeat(beatPosition);
          }
          // eslint-disable-next-line no-continue
          continue;
        }

        const beamInfo = beamLookup.get(i);
        const isBeamed = !!beamInfo;

        // Start new beam group
        if (beamInfo && beamInfo.isFirst) {
          activeBeamGroupEl = createGroup('beam-group');
          activeBeamNoteData = [];
          activeBeamGroupIdx = beamInfo.groupIndex;
        }

        const target = activeBeamGroupEl || staffGroup;
        // Stem direction: beam group's shared direction when beamed;
        // otherwise the shared-staff forced direction (or auto when
        // undefined — the legacy per-note middle-line rule in createNote).
        const beamStemDown = isBeamed
          ? beamGroupStemDownArr[beamInfo.groupIndex]
          : forcedStemDown;

        // Record position for tie rendering
        noteXPositions.set(i, cursorX);

        const currentBeat = beatPosition;
        let elementBeats = 0;
        // Actual rendered x of this element (differs from cursorX only for
        // a shared-staff collision-shifted down-voice note).
        let renderedX = cursorX;

        if (element.position !== undefined) {
          // Percussion note (position-based, X notehead)
          const noteY = 100 - element.position * 10;
          const info = getDurationInfo(element.length);

          const noteGroup = createGroup(`note ${info.cssClass}`, {
            transform: `translate(${cursorX}, ${noteY})`,
          });
          noteGroup.setAttribute('data-beat', String(currentBeat));

          // X-shaped notehead — Bravura noteheadXBlack glyph.
          noteGroup.appendChild(createSmuflGlyph(NOTEHEAD_X_BLACK_GLYPH, 'note-head-x'));

          // Stem — anchored at the head's long-axis tip.
          if (info.hasStem) {
            const stemDown =
              forcedStemDown !== undefined ? forcedStemDown : noteY <= MIDDLE_LINE_Y;
            const stemX = stemDown ? -HEAD_TIP_X : HEAD_TIP_X;
            const stemY1 = stemDown ? -HEAD_TIP_Y : HEAD_TIP_Y;
            // Group is translated to noteY, so absolute attach = noteY +
            // stemY1; lengthen the stem to reach the middle line if far out.
            const stemLen = effectiveStemLength({
              attachY: noteY + stemY1,
              stemDown,
              baseLength: STEM_LENGTH,
              middleLineY: MIDDLE_LINE_Y,
            });
            const stemY2 = stemDown ? stemY1 + stemLen : stemY1 - stemLen;

            noteGroup.appendChild(
              createLine(stemX, stemY1, stemX, stemY2, {
                class: 'note-stem',
                stroke: 'currentColor',
                'stroke-width': STEM_THICKNESS,
              })
            );
          }

          target.appendChild(noteGroup);

          this._noteData.push({
            element: noteGroup,
            beat: currentBeat,
            duration: fractionToBeats(element.length) * dotFactor(element.dotted),
            x: cursorX,
            voiceId: voice.id,
          });

          elementBeats = fractionToBeats(element.length);
          elementBeats *= dotFactor(element.dotted);
        } else if (!element.pitch) {
          // Rest (no pitch, has length)
          if (element.length) {
            const restInfo = getDurationInfo(element.length);
            const elemBeats = fractionToBeats(element.length) * dotFactor(element.dotted);
            // Center long rests (whole/half) within their full slot;
            // short rests left-align at the beat position.
            const slotEndX = xForBeat(beatPosition + elemBeats);
            const restX = (restInfo.name === 'whole' || restInfo.name === 'half')
              ? (cursorX + slotEndX) / 2
              : cursorX;

            // Shared-staff rests (spec rule 5): up-voice rests shift up
            // one staff space, down-voice rests shift down one. When BOTH
            // voices rest at the same beat with the same duration, ONE
            // centered rest is drawn (by the up voice; the down voice
            // skips its duplicate).
            let restShiftY = 0;
            let skipSharedRest = false;
            if (isSharedStaff && partnerEvents) {
              const partnerDur = partnerEvents.rests.get(sharedBeatKey(currentBeat));
              const samePartnerRest =
                partnerDur !== undefined && Math.abs(partnerDur - elemBeats) < 1e-6;
              if (samePartnerRest) {
                if (voiceSlot === 1) skipSharedRest = true;
              } else {
                restShiftY = voiceSlot === 0 ? -ONE_SPACE : ONE_SPACE;
              }
            }

            if (!skipSharedRest) {
              const restGroup = createRest({
                length: element.length,
                x: restX,
                dotted: dotCount(element.dotted),
              });
              if (restShiftY !== 0) {
                restGroup.setAttribute(
                  'transform',
                  `translate(${restX}, ${restShiftY})`
                );
              }
              restGroup.setAttribute('data-beat', String(currentBeat));

              // Fermata on rest
              if (element.articulation) {
                const artGroup = renderArticulations({
                  articulation: element.articulation,
                  stemDown: false,
                  isRest: true,
                });
                if (artGroup) {
                  artGroup.setAttribute('transform', `translate(${cursorX}, ${MIDDLE_LINE_Y})`);
                  staffGroup.appendChild(artGroup);
                }
              }

              target.appendChild(restGroup);
            }
            elementBeats = elemBeats;
          }
        } else {
          const noteY = pitchToStaffY(element.pitch, clef);

          // Shared-staff collision (spec rule 4): the down-stem voice's
          // head shifts right one notehead width when the upper voice
          // sounds a unison or second (staff-Y distance ≤ 10px) at this
          // beat, or when the voices cross (this head ABOVE the upper
          // voice's). The shift is render-only: cursor and beat→x grid
          // are untouched, so alignment of later notes is preserved.
          let collisionShift = 0;
          // Augmentation-dot cluster rules (Gould pp. 46-49, 56-57): a dot
          // must clear the ENTIRE notehead cluster at its beat — including
          // the partner voice's offset head — never hide under it.
          let dotShiftX = 0;
          let dotSuppressed = false;
          if (isSharedStaff && partnerEvents) {
            const up = partnerEvents.onsets.get(sharedBeatKey(currentBeat));
            if (voiceSlot === 1) {
              if (up && noteY - up.maxY <= SHARED_STAFF_COLLISION_MAX_DY) {
                collisionShift = SHARED_STAFF_COLLISION_OFFSET;
                // Same-value dotted unison IN A SPACE: both voices' dots
                // land on the same point, so ONE dot serves both — the
                // up-stem voice already drew it (cluster-cleared); skip
                // this voice's. On a LINE the dots split above/below and
                // both render.
                const inSpace =
                  ((noteY % LINE_SPACING) + LINE_SPACING) % LINE_SPACING
                    !== LINE_SPACING / 2;
                if (
                  inSpace
                  && element.dotted
                  && up.dotted === dotCount(element.dotted)
                  && up.length === element.length
                  && up.ys.includes(noteY)
                ) {
                  dotSuppressed = true;
                }
              }
            } else if (
              element.dotted
              && up
              && up.minY - noteY <= SHARED_STAFF_COLLISION_MAX_DY
            ) {
              // Mirror of the slot-1 collision test: the partner's head
              // WILL be offset one notehead width right of this one, so
              // push this voice's dot past the offset head.
              dotShiftX = SHARED_STAFF_COLLISION_OFFSET;
            }
          }

          // Grace notes (render before the main note). Graces render
          // LEFTWARD from the principal at GRACE_SPACING intervals, so push
          // the principal right by the full grace-cluster width PLUS a
          // lead-in pad. The leftmost grace lands GRACE_LEAD_IN_PAD past
          // the previous element (time sig, barline, etc.).
          if (element.grace) {
            const graceCount = Array.isArray(element.grace)
              ? element.grace.length
              : 1;
            cursorX += graceCount * GRACE_SPACING + GRACE_LEAD_IN_PAD;
            const graceResult = renderGraceNotes({
              grace: element.grace,
              mainX: cursorX,
              mainY: noteY,
              clef,
            });
            target.appendChild(graceResult.element);
          }

          // Accidental (render before note, to the left). When this note
          // is the non-first member of a beam group, the prior element is
          // a beamed sibling — no clef/barline/rest buffer between the
          // two heads — so the visible gap reads tightest. Bump the
          // offset there to keep ~1.5 staff spaces of breathing room.
          const { accidental, noteName, octave } = parsePitch(element.pitch);
          const accidentalType = accidentalGlyphWithMemory(
            accidental,
            noteName,
            octave,
            getKeySignature(keySignature),
            accidentalMemoryFor(currentBeat)
          );
          if (accidentalType) {
            // The beamed-prior shrink trades the accidental's own-head
            // clearance for breathing room from the prior beamed head —
            // but that trade only pays off when the prior head is
            // actually CLOSE. When justification has stretched the beam
            // wide (e.g. the accidentals-sweep preset's ~9-sp eighths),
            // the prior head is far, the shrink buys nothing, and it only
            // robs the accidental of its own-head clearance — pulling the
            // sharp's right edge into a ledgered note's ledger-line left
            // overhang (Bravura legerLineExtension = 0.4 sp), below
            // Gould's ~1/4-sp minimum. Apply the shrink only when the
            // prior beamed sibling is within reach (ACCIDENTAL_PRIOR_NEAR);
            // otherwise use the full offset.
            const priorBeamedX =
              isBeamed && !beamInfo.isFirst && activeBeamNoteData.length
                ? activeBeamNoteData[activeBeamNoteData.length - 1].x
                : null;
            const priorIsNear =
              priorBeamedX != null &&
              cursorX - priorBeamedX <= ACCIDENTAL_PRIOR_NEAR;
            const accOffset = priorIsNear
              ? ACCIDENTAL_OFFSET_BEAMED_PRIOR
              : ACCIDENTAL_OFFSET;
            const accGroup = createAccidental(accidentalType);
            const accX = staggeredAccidentalX(
              accidentalColumns,
              `${staffIdx}|${cursorX.toFixed(1)}`,
              noteY,
              accidentalWidth(accidentalType),
              cursorX,
              accOffset
            );
            accGroup.setAttribute(
              'transform',
              `translate(${accX}, ${noteY})`
            );
            target.appendChild(accGroup);
          }

          renderedX = cursorX + collisionShift;
          if (collisionShift !== 0) {
            // Ties/slurs must anchor on the shifted head.
            noteXPositions.set(i, renderedX);
          }

          const noteGroup = createNote({
            pitch: element.pitch,
            length: element.length,
            x: renderedX,
            clef,
            beamed: isBeamed,
            stemDown: beamStemDown,
            // On-line dots bias BELOW only for the shared-staff down-stem
            // voice (forcedStemDown), never merely because a beam chose a
            // down stem for a single voice.
            dotted: dotSuppressed ? 0 : dotCount(element.dotted),
            dotBelow: forcedStemDown === true,
            dotShiftX,
          });
          noteGroup.setAttribute('data-beat', String(currentBeat));

          // Articulations on note
          if (element.articulation) {
            const noteStemDown = beamStemDown !== undefined ? beamStemDown : noteY <= MIDDLE_LINE_Y;
            const artGroup = renderArticulations({
              articulation: element.articulation,
              stemDown: noteStemDown,
            });
            if (artGroup) noteGroup.appendChild(artGroup);
          }

          target.appendChild(noteGroup);

          // Store note data for playback position
          this._noteData.push({
            element: noteGroup,
            beat: currentBeat,
            duration: fractionToBeats(element.length) * dotFactor(element.dotted),
            x: renderedX,
            voiceId: voice.id,
          });

          // Track position for beam rendering
          if (isBeamed) {
            const info = getDurationInfo(element.length);
            activeBeamNoteData.push({
              x: renderedX,
              y: noteY,
              beams: info.beams,
              noteGroup,
              groupY: noteY,
            });
          }

          // Ledger lines for notes outside the staff
          const ledgerGroup = createLedgerLines({ x: renderedX, y: noteY });
          if (ledgerGroup) {
            target.appendChild(ledgerGroup);
          }

          // Lyric tracking. `lyric` is a string (verse 1) or an array of
          // strings/nulls, one entry per verse (multi-verse lyrics).
          if (element.lyric !== undefined) {
            lyricData.push({ lyric: element.lyric, x: renderedX, noteIndex: i });
          }

          elementBeats = fractionToBeats(element.length);
          elementBeats *= dotFactor(element.dotted);
        }

        beatPosition += elementBeats;

        // Close beam group
        if (beamInfo && beamInfo.isLast && activeBeamGroupEl) closeBeamGroup();

        // Record the just-rendered note's rightmost edge so a coincident
        // repeat-end barline can verify dot clearance (see pendingAutoBarline).
        if (elementBeats > 0) {
          lastNoteRightEdge = renderedX + HEAD_TIP_X;
        }

        // Bar line insertion (shared layout). See chord-path branch
        // above for the duration-proportional preGap / postGap rule.
        if (measureLength && elementBeats > 0) {
          cumulativeBeats += elementBeats;
          while (cumulativeBeats >= measureFillTarget - 0.001) {
            const isShared = sharedBarlineBeats.has(beatPosition);
            const isSystemClosing =
              systemEndBeat !== null &&
              Math.abs(beatPosition - systemEndBeat) < 1e-6;
            const preGap = isSystemClosing
              ? trailingBarlineGap
              : (prePadMap && prePadMap.has(beatPosition)
                  ? prePadMap.get(beatPosition)
                  : barlineGap);
            const postGap = (postPadMap && postPadMap.has(beatPosition))
              ? postPadMap.get(beatPosition)
              : barlineGap;
            if (isShared) barlineOffset += preGap + HEAD_TIP_X;
            const barlineX = isShared
              ? xForBeat(beatPosition)
              : xForBeat(beatPosition) - BAR_LINE_PADDING;
            emitAutoBarline(barlineX);
            if (isShared && !isSystemClosing) barlineOffset += postGap + HEAD_TIP_X;
            cumulativeBeats -= measureFillTarget;
            measureFillTarget = measureLength;
          }
          if (Math.abs(cumulativeBeats) < 0.001) {
            cumulativeBeats = 0;
          }
        }
        // Advance cursor to next beat's shared X (with current barline offset).
        cursorX = xForBeat(beatPosition);
      }

      // Tie rendering pass (after all notes so ties draw on top)
      const tiePairs = resolveTies(voice.notes);
      if (tiePairs.length > 0) {
        const tiesGroup = createGroup('ties');
        for (const pair of tiePairs) {
          const startBaseX = noteXPositions.get(pair.startIndex);
          const endBaseX = noteXPositions.get(pair.endIndex);
          if (startBaseX === undefined || endBaseX === undefined) continue;
          const headDx = (index) => {
            const dx = chordHeadDx.get(index);
            return (dx && dx.get(pair.pitch)) || 0;
          };
          const startX = startBaseX + headDx(pair.startIndex);
          const endX = endBaseX + headDx(pair.endIndex);

          const noteY = pitchToStaffY(pair.pitch, clef);
          // (a chord tone's tie keeps its own head's side, beamed or not)
          const beamInfoStart = Array.isArray(voice.notes[pair.startIndex])
            ? null
            : beamLookup.get(pair.startIndex);
          const stemDown = beamInfoStart
            ? beamGroupStemDownArr[beamInfoStart.groupIndex]
            : noteY <= MIDDLE_LINE_Y;
          // Shared staff (spec rule 7): up-voice ties curve above,
          // down-voice ties below.
          const direction = isSharedStaff
            ? voiceSlot === 0
              ? 'above'
              : 'below'
            : stemDown
              ? 'above'
              : 'below';

          tiesGroup.appendChild(
            createTieArc({
              x1: startX,
              y1: noteY,
              x2: endX,
              y2: noteY,
              direction,
            })
          );
        }
        staffGroup.appendChild(tiesGroup);
      }

      // Slur rendering pass
      const slurPairs = resolveSlurs(voice.notes);
      if (slurPairs.length > 0) {
        const slursGroup = createGroup('slurs');
        for (const slurPair of slurPairs) {
          const startX = noteXPositions.get(slurPair.startIndex);
          const endX = noteXPositions.get(slurPair.stopIndex);
          if (startX === undefined || endX === undefined) continue;

          slursGroup.appendChild(
            createSlurArc(placeSlur({
              notes: voice.notes,
              startIndex: slurPair.startIndex,
              stopIndex: slurPair.stopIndex,
              depth: slurPair.depth,
              xOf: (i) => noteXPositions.get(i),
              clef,
              forcedStemDown,
              isSharedStaff,
              voiceSlot,
              beamLookup,
              beamGroups,
              beamGroupStemDownArr,
            }))
          );
        }
        staffGroup.appendChild(slursGroup);
      }

      // Dynamics rendering pass.
      // Per Gould "Behind Bars" (Hairpins): the wedge's vertical center
      // aligns with the dynamic letter's visual centerline (so dynamics
      // and hairpins read as a single horizontal line of music-direction
      // marks), and the wedge tip clears the adjacent dynamic letter by
      // ≥0.5 staff space.
      if (pendingDynamics.length > 0 || completedHairpins.length > 0) {
        const dynamicsGroup = createGroup('dynamics-layer');
        const HAIRPIN_DYNAMIC_GAP = 10; // ≥0.5 staff space @ LINE_SPACING=20.

        for (const pd of pendingDynamics) {
          if (pd.x !== undefined) {
            const pdY = pd.y !== undefined ? pd.y : DYNAMICS_Y_MIN;
            dynamicsGroup.appendChild(
              renderDynamic({ dynamic: pd.dynamic, x: pd.x, y: pdY })
            );
            // Fold the dynamic's footprint into the content bbox. Glyphs
            // render in staffGroup-local coords (pdY) but the bbox is
            // tracked in absolute coords, so add voiceY. Without this the
            // below-staff dynamics hang past the grown viewBox bottom and
            // overflow:hidden clips them.
            const ext = dynamicVerticalExtent(pd.dynamic);
            const absY = voiceY + pdY;
            if (absY + ext.top < contentMinY) contentMinY = absY + ext.top;
            if (absY + ext.bottom > contentMaxY) contentMaxY = absY + ext.bottom;
          }
        }

        for (const hp of completedHairpins) {
          let startX = hp.startX !== undefined ? hp.startX : hp.endX;
          let endX = hp.endX !== undefined ? hp.endX : hp.startX;
          if (startX !== undefined && endX !== undefined) {
            // If the closing tip lands on the x of a pending dynamic on the
            // same beat, pull it back past the letter's left visual edge
            // with a 0.5-space gap. (Likewise for the opening side if it
            // collides with a preceding dynamic on the same beat.)
            for (const pd of pendingDynamics) {
              if (pd.x === undefined) continue;
              if (Math.abs(pd.x - endX) < 0.5) {
                const leftOffset = dynamicLeftVisualOffset(pd.dynamic);
                endX = pd.x + leftOffset - HAIRPIN_DYNAMIC_GAP;
              }
              if (Math.abs(pd.x - startX) < 0.5) {
                // Approximate right visual edge ≈ -leftOffset (letters are
                // ~symmetric about anchor; advance is xMax*scale on right,
                // descender extends xMin*scale on left).
                const rightOffset = -dynamicLeftVisualOffset(pd.dynamic);
                startX = pd.x + rightOffset + HAIRPIN_DYNAMIC_GAP;
              }
            }
            // Anchor wedge center to the dynamic letter's visual center.
            // Use the closing dynamic if present; else the opening one;
            // else fall back to the average letter center offset (~-5px).
            let centerYOffset = -5;
            for (const pd of pendingDynamics) {
              if (pd.x === undefined) continue;
              if (
                Math.abs(pd.x - (hp.endX !== undefined ? hp.endX : hp.startX)) <
                0.5
              ) {
                centerYOffset = dynamicCenterYOffset(pd.dynamic);
                break;
              }
            }
            // Hairpin baseline: dynamics now have per-instance y (a low
            // target note pushes its dynamic further below the staff). The
            // hairpin endpoints share a single baseline; pick the LOWER of
            // start/end dynamic y so neither end rises above its target
            // letter. If neither end has a same-x dynamic, fall back to
            // the start-binding y, the end-binding y, then DYNAMICS_Y_MIN.
            let baseY = DYNAMICS_Y_MIN;
            const candidates = [];
            for (const pd of pendingDynamics) {
              if (pd.x === undefined || pd.y === undefined) continue;
              if (Math.abs(pd.x - startX) < 0.5) candidates.push(pd.y);
              if (Math.abs(pd.x - endX) < 0.5) candidates.push(pd.y);
            }
            if (candidates.length > 0) {
              baseY = Math.max(...candidates);
            } else if (hp.startY !== undefined || hp.endY !== undefined) {
              baseY = Math.max(
                hp.startY !== undefined ? hp.startY : DYNAMICS_Y_MIN,
                hp.endY !== undefined ? hp.endY : DYNAMICS_Y_MIN
              );
            }
            const hairpinCenterY = baseY + centerYOffset;
            dynamicsGroup.appendChild(
              renderHairpin({
                type: hp.type,
                startX,
                endX,
                y: hairpinCenterY,
              })
            );
            // Fold the wedge footprint into the content bbox. The wedge
            // opens ±HAIRPIN_HALF_HEIGHT around its center; convert from
            // staffGroup-local to absolute coords with voiceY.
            const hpAbs = voiceY + hairpinCenterY;
            if (hpAbs - HAIRPIN_HALF_HEIGHT < contentMinY)
              contentMinY = hpAbs - HAIRPIN_HALF_HEIGHT;
            if (hpAbs + HAIRPIN_HALF_HEIGHT > contentMaxY)
              contentMaxY = hpAbs + HAIRPIN_HALF_HEIGHT;
          }
        }

        staffGroup.appendChild(dynamicsGroup);
      }

      // Ending (volta bracket) rendering pass
      // Close any open endings (last ending in group has no stop marker)
      for (const [number, data] of activeEndings) {
        // Open ending (no explicit stop): close at the last note's right
        // edge plus a small pad so the open bracket extends just past
        // the final notehead — not all the way to a (non-existent)
        // barline 30+ px further right.
        const openEndX =
          lastNoteRightEdge > -Infinity
            ? lastNoteRightEdge + REPEAT_BARLINE_INNER_PAD
            : cursorX;
        endingData.push({
          number,
          startX: data.startX,
          endX: openEndX,
          isClosed: false,
          topY: data.topY,
        });
      }
      if (endingData.length > 0) {
        const endingsGroup = createGroup('endings-layer');
        // Per Gould "Behind Bars" (Voltas): bracket clears the topmost
        // visual element in its span by ≥1 staff space. With
        // LINE_SPACING=20 the staff space is 20px → require that gap
        // between the bracket's horizontal line and the highest
        // notehead-top / stem-top within the ending.
        const VOLTA_CLEARANCE = 20;
        for (const ed of endingData) {
          const computedBracketY = Number.isFinite(ed.topY)
            ? ed.topY - VOLTA_CLEARANCE
            : undefined;
          endingsGroup.appendChild(
            renderEnding({
              number: ed.number,
              startX: ed.startX,
              endX: ed.endX,
              open: !ed.isClosed,
              bracketY: computedBracketY,
            })
          );
        }
        staffGroup.appendChild(endingsGroup);
      }

      // Lyrics rendering pass. Each verse line renders independently
      // (own syllables, own melismas — SPEC-multi-verse-lyrics.md); verse
      // 1 of bare-string input reproduces the legacy single-verse output
      // exactly. Verse numbers render at the first lyric-bearing note of
      // each verse on every system, but only for multi-verse voices (a
      // single verse stays pixel-identical to today).
      if (lyricData.length > 0) {
        const lyricsGroup = createGroup('lyrics-layer');
        // Staff-level baseline for this system (JOB 4) — legacy
        // LYRIC_BASE_Y unless the staff's content descends into the band.
        const lyricBaseY =
          staffLyricBaseYByStaff.get(staffIdx) !== undefined
            ? staffLyricBaseYByStaff.get(staffIdx)
            : LYRIC_BASE_Y;
        // Multi-verse mode is decided from the WHOLE voice (via render()'s
        // voiceVerseCounts) so a continuation system whose slice happens to
        // hold only verse-1 syllables still numbers its lines.
        const wholeVoiceVerses = voiceVerseCounts ? voiceVerseCounts[index] : 0;
        const multiVerse = wholeVoiceVerses > 1;
        const sliceVerseCount = Math.max(
          1,
          ...lyricData.map((ld) => (Array.isArray(ld.lyric) ? ld.lyric.length : 1))
        );

        for (let v = 0; v < sliceVerseCount; v += 1) {
          const verseEntries = [];
          for (const ld of lyricData) {
            const text = lyricSyllableForVerse(ld.lyric, v);
            if (text !== null) verseEntries.push({ ...ld, text });
          }

          for (let li = 0; li < verseEntries.length; li += 1) {
            const ld = verseEntries[li];

            // Verse number at the system's first syllable of this verse.
            // End-anchored left of the (center-anchored) syllable; the
            // half-width comes from the shared font-size-driven estimator
            // (SPEC-lyric-spacing.md JOB 1) so placement and the leading
            // reservation in lib/lyricSpacing.js agree.
            if (multiVerse && li === 0) {
              const halfWidthEstimate = estimateLyricWidth(ld.text) / 2;
              lyricsGroup.appendChild(
                renderVerseNumber({
                  number: v + 1,
                  x: ld.x - halfWidthEstimate - VERSE_NUMBER_GAP,
                  verseIndex: v,
                  baseY: lyricBaseY,
                })
              );
            }

            lyricsGroup.appendChild(
              renderLyric({ text: ld.text, x: ld.x, verseIndex: v, baseY: lyricBaseY })
            );

            // Melisma for THIS verse: pitched notes after this syllable's
            // note and before the verse's next syllable that carry no
            // syllable for this verse extend the underscore.
            const nextEntry = verseEntries[li + 1];
            const nextNoteIndex = nextEntry ? nextEntry.noteIndex : voice.notes.length;
            let melismaEndX = null;
            for (let mi = ld.noteIndex + 1; mi < nextNoteIndex; mi += 1) {
              const mel = voice.notes[mi];
              // After the voice's FINAL syllable only a tied continuation
              // extends the line — every later untexted note just means the
              // voice has no more words, not a melisma to the double bar.
              if (
                !nextEntry &&
                (!mel || Array.isArray(mel) || !(mel.tie === 'continue' || mel.tie === 'stop'))
              ) {
                break;
              }
              if (
                mel &&
                !Array.isArray(mel) &&
                mel.pitch &&
                lyricSyllableForVerse(mel.lyric, v) === null
              ) {
                const mx = noteXPositions.get(mi);
                if (mx !== undefined) melismaEndX = mx;
              }
            }

            if (melismaEndX !== null) {
              lyricsGroup.appendChild(
                renderMelisma({
                  startX: ld.x + 10,
                  endX: melismaEndX,
                  verseIndex: v,
                  baseY: lyricBaseY,
                })
              );
            }
          }
        }

        staffGroup.appendChild(lyricsGroup);

        // Fold the verse block into the content bbox so the grown viewBox
        // never clips lower verse lines. A single verse at the LEGACY
        // baseline contributes nothing (its line always sits inside the
        // legacy band); a SHIFTED block (JOB 4) always folds.
        const blockBottom = lyricBlockBottomAt(lyricBaseY, sliceVerseCount);
        if (blockBottom > 0 && voiceY + blockBottom > contentMaxY) {
          contentMaxY = voiceY + blockBottom;
        }
      }

      // Content bbox tracking: scan the (shifted) voice for min/max pitch
      // Y, plus stem/flag headroom. Bracket positions are folded in below.
      for (const el of voice.notes) {
        const pitches = Array.isArray(el)
          ? el.filter((n) => n && n.pitch).map((n) => n.pitch)
          : (el && el.pitch ? [el.pitch] : []);
        for (const p of pitches) {
          const y = pitchToStaffY(p, clef);
          // Account for stems/flags reaching STEM_LENGTH past the head.
          const above = voiceYPositions[index] + STAFF_TOP_OFFSET + y - STEM_LENGTH - 10;
          const below = voiceYPositions[index] + STAFF_TOP_OFFSET + y + STEM_LENGTH + 10;
          if (above < contentMinY) contentMinY = above;
          if (below > contentMaxY) contentMaxY = below;
        }
      }

      // Beam-aware content bbox fold. The per-note pass above credits each
      // head STEM_LENGTH of headroom but never sees the SHARED beam line: a
      // beamed group's beam rides above the highest head (stems up) or below
      // the lowest (stems down) by more than any single note's stem estimate,
      // so a stems-up group whose beam reaches above the staff would be cut
      // off by svg.notation { overflow:hidden } once the viewBox is grown from
      // contentMinY (commit 9e5fc31 fixed this same under-count for the
      // inter-staff skyline; 69309c4 folded the dynamics layer in the same
      // way). Reuse the SAME geometry the renderer draws — computeBeamLine
      // (Beam.js) on the actual note x/pitch positions and the precomputed
      // beamGroupStemDownArr direction (Gould farthest-from-middle) — so the
      // bbox sees exactly what is rendered. The beam line's stem-tip endpoints
      // are the outermost edge on the head-facing side; the secondary
      // (16th/32nd) beam levels stack one beam-stack height FARTHER from the
      // heads, so add that on the outward side.
      beamGroups.forEach((group, gi) => {
        if (group.length < 2) return;
        const stemDown = beamGroupStemDownArr[gi];
        const beamNotes = [];
        let maxBeams = 1;
        for (const idx of group) {
          const x = noteXPositions.get(idx);
          if (x === undefined) continue;
          const el = voice.notes[idx];
          // Use the governing (extreme) pitch for the stem side, matching the
          // renderer: chords stem from the farthest head in the stem dir.
          const pitches = Array.isArray(el)
            ? el.filter((n) => n && n.pitch).map((n) => n.pitch)
            : (el && el.pitch ? [el.pitch] : []);
          if (pitches.length === 0) continue;
          const ys = pitches.map((p) => pitchToStaffY(p, clef));
          // Stem starts at the head on the beam side: stems up → highest head
          // (min y); stems down → lowest head (max y).
          const noteY = stemDown ? Math.max(...ys) : Math.min(...ys);
          const length = Array.isArray(el)
            ? (el.find((n) => n && n.length) || {}).length
            : el.length;
          const info = length ? getDurationInfo(length) : { beams: 1 };
          if (info.beams > maxBeams) maxBeams = info.beams;
          beamNotes.push({ x, y: noteY, beams: Math.max(1, info.beams) });
        }
        if (beamNotes.length < 2) return;
        const line = computeBeamLine(beamNotes, stemDown);
        // Secondary beam levels stack one beam-stack height farther from the
        // heads than the primary (computeBeamLine) line.
        const stackHeight = (maxBeams - 1) * (BEAM_THICKNESS + BEAM_GAP);
        const lineLo = Math.max(line.y1, line.y2);
        const lineHi = Math.min(line.y1, line.y2);
        if (stemDown) {
          const beamBottomAbs = voiceY + lineLo + stackHeight;
          if (beamBottomAbs > contentMaxY) contentMaxY = beamBottomAbs;
        } else {
          const beamTopAbs = voiceY + lineHi - stackHeight;
          if (beamTopAbs < contentMinY) contentMinY = beamTopAbs;
        }
      });

      // Ottava brackets for this voice. Per Gould "Behind Bars" (Ottava,
      // p. 75), the bracket sits clear of the highest content within the
      // segment (or lowest, for 8vb), not at a fixed offset from the staff
      // — otherwise high-shifted noteheads (e.g. D7→D6 with two ledger
      // lines) cross through the dashed line. We compute the segment's
      // content extent from the *shifted* pitches and place the bracket
      // ~1 staff space clear, falling back to the previous fixed minimum
      // (~3 spaces from the staff) when the shifted content stays inside
      // the staff.
      // The caller of createOttavaBracket passes `y` as the LINE
      // position, and the component anchors the glyph by direction:
      // 8va puts the line at the top of the "8" (glyph hangs DOWN
      // from the line ~37 px); 8vb puts the line at the bottom of
      // the "8" (glyph rises UP from the line ~37 px). The
      // notehead-clearance math therefore has to add the glyph's
      // overhang on the staff-facing side to the desired visual gap.
      // OTTAVA_GLYPH_OVERHANG ≈ (yMax - yMin) * SMUFL_SCALE for the
      // shared "8va"/"8vb" bbox (473 fu * 0.08 ≈ 37.84 px) — the
      // distance from the line position to the far edge of the digit.
      const VISUAL_GAP = 20; // one staff space between digit edge and notehead
      const OTTAVA_GLYPH_OVERHANG = 38;
      const VA_CLEARANCE = VISUAL_GAP + OTTAVA_GLYPH_OVERHANG; // line above notehead
      const VB_CLEARANCE = VISUAL_GAP + OTTAVA_GLYPH_OVERHANG; // line below notehead
      // Defaults position the LINE (caller's y) so the glyph hangs
      // clear of the staff. With the glyph extending ~38 px toward
      // the staff from the line, the line needs to sit ~38 px
      // farther from the staff than the previous baseline-anchored
      // defaults (which were -50 / +60).
      const DEFAULT_VA_Y = STAFF_TOP_OFFSET - 50 - OTTAVA_GLYPH_OVERHANG;
      const DEFAULT_VB_Y = STAFF_TOP_OFFSET + STAFF_HEIGHT + 60 + OTTAVA_GLYPH_OVERHANG;
      const ottavaSegs = ottavaSegmentsPerVoice[index] || [];
      if (ottavaSegs.length > 0) {
        for (const seg of ottavaSegs) {
          const startX = noteXPositions.get(seg.startIndex);
          const endX = noteXPositions.get(seg.endIndex);
          if (startX === undefined || endX === undefined) continue;
          // Walk the segment's (already shifted) notes and capture the
          // top/bottom pitched-Y. Chords contribute every member.
          let segMinY = Infinity;
          let segMaxY = -Infinity;
          for (let i = seg.startIndex; i <= seg.endIndex; i += 1) {
            const el = voice.notes[i];
            if (!el) continue;
            const pitches = Array.isArray(el)
              ? el.filter((n) => n && n.pitch).map((n) => n.pitch)
              : (el && el.pitch ? [el.pitch] : []);
            for (const p of pitches) {
              const py = pitchToStaffY(p, clef);
              if (py < segMinY) segMinY = py;
              if (py > segMaxY) segMaxY = py;
            }
          }
          const bracketY = seg.kind === '8va'
            ? Math.min(segMinY - VA_CLEARANCE, DEFAULT_VA_Y)
            : Math.max(segMaxY + VB_CLEARANCE, DEFAULT_VB_Y);
          staffGroup.appendChild(
            createOttavaBracket({ kind: seg.kind, startX, endX, y: bracketY })
          );
          // Fold bracket footprint into the content bbox. The line sits
          // at bracketAbs; the glyph hangs ~38px toward the staff (down
          // for 8va, up for 8vb), and the hook on the far end of the
          // line extends ~6px away from the staff.
          const bracketAbs = voiceYPositions[index] + bracketY;
          if (seg.kind === '8va') {
            if (bracketAbs - 6 < contentMinY) contentMinY = bracketAbs - 6;
            if (bracketAbs + 38 > contentMaxY) contentMaxY = bracketAbs + 38;
          } else {
            if (bracketAbs - 38 < contentMinY) contentMinY = bracketAbs - 38;
            if (bracketAbs + 6 > contentMaxY) contentMaxY = bracketAbs + 6;
          }
        }
      }

      // System-end barline: final (thin+thick) on the last system, plain
      // thin elsewhere. The natural voice loop already emits a thin bar-
      // line at each completed measure boundary, so intermediate systems
      // already have their right-edge thin line. For the last system, we
      // emit a `final` barline at systemEndX to mark the piece end. Per
      // Gould "Behind Bars", every system terminates with a barline at
      // its right edge; the final system's is thin-thick.
      //
      // For voices that belong to a brace/bracket group, the per-staff
      // final barline is replaced by a single BRIDGED final barline drawn
      // in the brace-group loop below (so the thick+thin pair runs
      // continuously through the gap between staves — matching the
      // bridged interior barlines). Without this skip, the per-staff
      // pair would still be drawn, leaving a visible gap between staves.
      const voiceInBraceGroup = braceGroups.some((g) =>
        g.voiceIds.includes(voice.id)
      );
      if (isLastSystem && systemEndX !== undefined && !voiceInBraceGroup && furnitureGroup) {
        furnitureGroup.appendChild(
          renderRepeatBarline({ type: 'final', x: systemEndX })
        );
      }

      this._svg.appendChild(staffGroup);
    });

    // Render brace and shared barlines for staff groups
    for (const group of braceGroups) {
      const voiceIndices = group.voiceIds
        .map((vid) => voices.findIndex((v) => v.id === vid))
        .filter((i) => i >= 0);
      if (voiceIndices.length < 2) continue;

      const firstIdx = Math.min(...voiceIndices);
      const lastIdx = Math.max(...voiceIndices);
      const topY = voiceYPositions[firstIdx] + STAFF_TOP_OFFSET;
      const bottomY = voiceYPositions[lastIdx] + STAFF_TOP_OFFSET + STAFF_HEIGHT;

      // Group symbol at the left edge: curly brace (single instrument
      // grand staff) or square bracket (ensemble grouping).
      const groupHeight = bottomY - topY;
      let groupEl;
      if (group.type === 'bracket') {
        // Engraver's "contain" layout: trunk sits OUTSIDE the staff with
        // equal 4 px padding on all sides — vertical padding above/below
        // the staff edges, horizontal padding between trunk's right edge
        // and the staff lines' left edge. Hook curls reach RIGHTWARD
        // INTO the staff area to grasp it.
        // Local footprint: trunk x=[0,10], hook tips at x≈37.5. With
        // translate x=-14, the trunk's right edge lands at x=-4 (4 px
        // before staff lines at x=0); hook tips reach x≈23.5 — overlapping.
        const PAD = 4;
        const bracketTopY = topY - PAD;
        const bracketBottomY = bottomY + PAD;
        const bracketHeight = bracketBottomY - bracketTopY;
        groupEl = createBracket({ height: bracketHeight });
        groupEl.setAttribute('transform', `translate(-14, ${bracketTopY})`);
      } else {
        groupEl = createBrace({ height: groupHeight });
        // Brace sits OUTSIDE the staff. Brace local x range is
        // [0, ~braceWidth] (where braceWidth scales sub-linearly with
        // height); position so the brace's right edge lands at
        // x = -BRACE_TO_BARLINE_GAP. The gap accounts for the
        // system-start barline's half-thickness (1.6 px at the current
        // Bravura-spec stroke) plus visible breathing room.
        const braceWidth = getBraceWidth(groupHeight);
        groupEl.setAttribute('transform', `translate(${-BRACE_TO_BARLINE_GAP - braceWidth}, ${topY})`);
      }
      this._svg.appendChild(groupEl);

      // System-start (initial) shared barline: a single tall line at x=0
      // tying all staves of the group together. Uses the staff-aligned
      // top/bottom (NOT bracket-padded) so it matches the staff lines.
      this._svg.appendChild(createSharedBarLine({ x: 0, topY, bottomY }));

      // Shared barlines: collect X positions common across grouped voices
      const allBarlineXSets = voiceIndices.map((vi) => {
        const vid = voices[vi].id;
        return voiceBarlineXPositions.get(vid) || [];
      });
      // Use the first voice's barline positions (voices in a group share time sig)
      const sharedXPositions = allBarlineXSets[0] || [];
      for (const x of sharedXPositions) {
        this._svg.appendChild(createSharedBarLine({ x, topY, bottomY }));
      }

      // Bridged final barline on the last system: a single thin+thick pair
      // at systemEndX whose vertical extent spans from the upper staff's
      // top line to the lower staff's bottom line. Replaces the per-staff
      // pair that was suppressed above. Matches Gould "Behind Bars": on
      // a braced/bracketed system, ALL barlines (including the closing
      // final pair) are drawn through the gap between staves.
      if (isLastSystem && systemEndX !== undefined) {
        this._svg.appendChild(
          renderRepeatBarline({ type: 'final', x: systemEndX, topY, bottomY })
        );
      }
    }

    systemContext.contentMinY = contentMinY;
    systemContext.contentMaxY = contentMaxY;
  }

  /**
   * Set the playback position, highlighting the current note.
   * @param {number|null} beat - Current beat position (null to clear)
   * @param {Object} [options]
   * @param {string} [options.voiceId] - Voice ID to highlight (all if omitted)
   */
  setPlaybackPosition(beat, options = {}) {
    if (!this._svg) return;

    // Remove existing highlights and cursor
    this._svg.querySelectorAll('.note-active').forEach((el) => {
      el.classList.remove('note-active');
    });
    const existingCursor = this._svg.querySelector('.playback-cursor');
    if (existingCursor) existingCursor.remove();

    if (beat === null || beat === undefined) return;

    const candidates = options.voiceId
      ? this._noteData.filter((d) => d.voiceId === options.voiceId)
      : this._noteData;

    // Find the note whose beat range contains the given beat
    for (let i = candidates.length - 1; i >= 0; i--) {
      const d = candidates[i];
      if (beat >= d.beat && beat < d.beat + d.duration) {
        d.element.classList.add('note-active');

        // Add cursor line. Shared-staff voices live in a `.voice` group
        // (their staff furniture is a sibling `.staff` group).
        const staff = d.element.closest('.voice, .staff') || this._svg;
        staff.appendChild(
          createLine(d.x, STAFF_TOP_OFFSET, d.x, STAFF_TOP_OFFSET + STAFF_HEIGHT, {
            class: 'playback-cursor',
            stroke: 'currentColor',
            'stroke-width': 1,
          })
        );
        break;
      }
    }
  }

  /**
   * Remove just the SVG from the DOM and reset per-render caches.
   * Does NOT detach the ResizeObserver or null out _song — used as
   * the inner pre-render reset from both render() and _flush().
   * @private
   */
  _removeSvg() {
    if (this._svg && this._svg.parentNode) {
      this._svg.parentNode.removeChild(this._svg);
    }
    this._svg = null;
    this._noteData = [];
    this._intrinsicWidths = null;
  }

  /**
   * Remove the SVG, detach any ResizeObserver, and reset state.
   */
  clear() {
    this.unobserve();
    this._removeSvg();
    this._song = null;
    this._naturalWidth = null;
    if (this._rafId != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
    }
    this._rafId = null;
  }

  /**
   * Get the current SVG element.
   * @returns {SVGElement|null}
   */
  getSvgElement() {
    return this._svg;
  }

  /**
   * Rightmost rendered content extent (the widest system's closing barline)
   * of the most recent render, in the same layout units as the `width`
   * option. Lets a consumer that probe-renders at an oversized width (e.g.
   * a one-system ribbon) re-render tight to the music without a getBBox
   * sweep over the live SVG. Null before the first render.
   * @returns {number|null}
   */
  getContentWidth() {
    return this._contentRightX ?? null;
  }

  /**
   * Update the song and schedule a re-render on the next animation frame.
   * Coalesces with any other setSong/setWidth/setScale call in the same tick.
   * @param {Array|Object} songData
   */
  setSong(songData) {
    this._song = songData;
    this._scheduleRender();
  }

  /**
   * Update the SVG width and schedule a batched re-render.
   * @param {number} width
   */
  setWidth(width) {
    if (width === this._width) return; // same-value: don't burn a re-render
    this._width = width;
    this._scheduleRender();
  }

  /**
   * Update the scale and schedule a batched re-render.
   * @param {number} scale
   */
  setScale(scale) {
    this._scale = scale;
    this._scheduleRender();
  }

  /**
   * Attach a ResizeObserver to the container. The callback maps
   * container.clientWidth onto the renderer's width or scale according
   * to responsiveMode, then routes through setWidth/setScale which
   * batches via rAF. Safe to call repeatedly — a second call is a no-op.
   */
  observe() {
    if (this._resizeObserver || !this._container) return;
    if (typeof ResizeObserver === 'undefined') return;
    this._resizeObserver = new ResizeObserver(() => {
      if (!this._container) return;
      const cw = this._container.clientWidth;
      if (!cw) return;
      // Sub-pixel observer noise (scrollbar appearance, transform jitter)
      // must not trigger a full re-render — a reflow below 2px is invisible.
      if (this._lastObservedCw != null && Math.abs(cw - this._lastObservedCw) < 2) return;
      this._lastObservedCw = cw;
      if (this._responsiveMode === 'zoom-to-fit') {
        const ref = this._naturalWidth || this._width;
        if (!ref) return;
        this.setScale(cw / ref);
      } else {
        // 'reflow' (default). Fill the container: the layout width must
        // account for the FULL display scale (user scale × professional
        // base) so svg width == cw. Using cw / scale alone (the old bug)
        // dropped PROFESSIONAL_BASE_SCALE and under-filled to ~1/3.
        this.setWidth(this._layoutWidthFor(cw));
      }
    });
    this._resizeObserver.observe(this._container);
  }

  /**
   * Detach the ResizeObserver, if any.
   */
  unobserve() {
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  /**
   * Schedule a re-render on the next animation frame, coalescing
   * multiple state changes in the same tick into one render. No-op
   * if there is no song yet (initial render(song) is still required).
   * @private
   */
  _scheduleRender() {
    if (!this._song) return;
    if (this._rafId != null) return;
    if (typeof requestAnimationFrame !== 'function') {
      // Fallback: flush synchronously.
      this._flush();
      return;
    }
    this._rafId = requestAnimationFrame(() => this._flush());
  }

  /**
   * Run the render pipeline using the current state. Called by
   * rAF from _scheduleRender. Idempotent and safe to call manually
   * (tests can drive this directly to avoid timer plumbing).
   * @private
   */
  _flush() {
    this._rafId = null;
    if (!this._song) return;
    this.render(this._song);
  }
}
