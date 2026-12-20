# SPEC: Mid-piece time-signature changes

Consumer: a violin + alto sax duet that changes meter bar to bar (5/4, 6/4,
7/4, 4/4). Before this, a voice had one `timeSignature` and every measure
computation assumed a constant measure length.

## Data contract

An inline marker element in a voice's `notes` array:

```js
{ timeSignature: [beats, beatType] }   // e.g. { timeSignature: [6, 4] }
```

- Sits at a measure boundary: after the last element of the previous measure,
  before the first element of the new one. Other markers (`dynamic`, `tempo`,
  `expression`, `rehearsal`, hairpins, ...) may precede or follow it.
- Applies from that measure on. The voice-level `timeSignature` stays the
  opening meter (required when markers are used). A marker at beat 0 (no
  pickup) replaces the opening meter.
- The marker must stand alone (no other keys) and be `[int > 0, power of 2]`.
- Multi-voice: every voice carries the same changes at the same beats, and all
  voices share the opening meter. A voice whose content ends before a change
  may omit it (an empty or unfinished staff).
- Detection: priority 6 in SPEC.md's Canonical Parser Detection Order; it is
  in `MARKER_KEYS` (non-sounding, attaches to the next sounding note).
- Errors (`Error`, thrown from `render()`): not on a measure boundary; voices
  disagree / one is missing a change / extra change; different opening
  meters; malformed signature; extra keys; no opening `timeSignature`.

## Semantics

`lib/measureGrid.js` `buildMeterMap(voices, pickupBeats)` validates the
markers and returns ONE piece-wide meter map
(`{ kind: 'meterMap', pickupBeats, segments: [{ startMeasure, startBeat,
measureLength, timeSignature }] }`), or `null` when no voice has a marker.
`measureStartBeat` / `measureIndexAt` / `isMeasureBoundary` /
`measureFillLength` accept the map in place of a measure length (the map
carries its own pickup). `rebaseMeterMap(map, m)` re-expresses it in a
system's frame (beat 0 = measure m's downbeat); it returns a plain number
when the system sits in one meter. Without markers nothing builds a map and
every path keeps the legacy arithmetic: output is byte-identical.

- Measures, slicing and system breaking follow the map. With a map, explicit
  `{ barline }` tokens decorate but do not start measures (the grid is
  authoritative).
- Barlines follow the changing lengths; accidental memory resets per measure.
- Auto-beaming (`computeBeamGroups`) switches to the marker's meter
  (compound x/8 rules as before).
- Mid-system change: the new signature (`.time-signature.time-signature-change`,
  `data-change-beat` = system-relative beat) is drawn after the barline on
  every staff; the spring layout widens that barline's leading pad by its
  room (a fixed extra the breaker budgets for).
- Change at a system start: the signature prints in the prelude after the
  clef/key signature, and the previous system ends with a courtesy signature
  (`.time-signature-courtesy`) past its closing barline; the staff lines run
  on under it and the breaker reserves its width.
- `data-beat` stays system-relative; `data-start-measure`/`data-end-measure`
  count measures on the map.
- Playback (resound-sound `timeline.js`) skips the marker: no length, no pitch.

## Limitations

- Rests are explicit lengths; there is no auto whole-measure rest (write
  e.g. `'1/1'` + `'1/4'` for a 5/4 bar of rest).
- Ties/slurs crossing a system break are still truncated (pre-existing).
- Polymetric voices (different opening meters) cannot also use change markers.

Dev preset: `time-signature-changes`. Tests: `src/timeSignatureChanges.render.test.js`.
