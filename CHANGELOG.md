# Changelog

## Unreleased

Two large additions, `ScoreRenderer` for full scores and `importMusicXml`, and
many repairs in `NotationRenderer`. No export was removed and every song that
1.0.0 accepts still renders; read "Breaking" if you use `components/*`
directly.

### Breaking

- **Glyphs of `components/*` need their definitions in the page.** A
  notehead, clef, rest, accidental, time signature, dynamic or articulation is
  now a `<use href="#smufl-N">` instead of a path of its own. Only
  `NotationRenderer.render()` writes the `<defs>` they point to. If you put the
  result of `createNote()`, `createClef()` and the like in an SVG yourself, its
  glyphs are invisible until you add the `<defs>` of a rendered SVG that shows
  the same glyphs (example in the README). The same goes for a part cut out of
  a rendered SVG, and for code that reads the glyphs' `<path>` elements.
- **`parseFraction()`, `getDurationInfo()` and `parsePitch()` return shared,
  frozen objects.** Copy the result before you change it.
- **`beamStemExtension()` always returns 0**, as further beams now lie inside
  the first one, toward the noteheads.

### Worth a look when you upgrade

These change the look, not the API:

- Lyrics are larger, at the proportions of printed hymnals: syllables 39 units
  (were 11), verse numbers 33. They stand lower and widen the music where they need
  room, so songs with lyrics break into other lines and get higher.
- Chords of eighths and shorter are beamed, slurs keep clear of the notes under
  them, long ties and slurs are flatter, and an accidental is not repeated
  within its bar.
- `dotted: 2` is a double dot; 1.0.0 read it as one dot.
- `ResizeObserver` changes below 2 px no longer cause a new render, nor does
  `setWidth()` with the width it has.

### Added: full scores

- **`ScoreRenderer`** (`resound-notation/ScoreRenderer`) prints scores for any
  number of staves and breaks them into lines for the width of the container.
  It has clef, key and meter changes, two and more voices to a staff, beams and
  chords across staves, cue-size staves, staves that come and go, nested
  tuplets, grace notes, slurs and ties over line breaks, tremolos, trills,
  glissandi, octave lines, pedal, lyrics, rests of several bars, title block
  and footnotes. The engraving rules are in `ENGRAVING-RULES.md`. Songs for
  `NotationRenderer` work in it too, except voices with different meters.
- **`importMusicXml`** (`resound-notation/importMusicXml`) turns an uncompressed
  `score-partwise` MusicXML file into a song, with a report of what it could
  not keep. No DOM needed.
- **The song format has the fields of `SPEC-score-format.md`.** Of these,
  `NotationRenderer` skips the markers `clef`, `keySignature`, `text`,
  `ottava`, `line`, `pedal`, `staffLines` and `staffSize`.
- **Following the width.** `render()` follows the container unless you give a
  `width`. A small score is laid out again on every frame of a resize; a large
  one scales with the page and is laid out again when the resize pauses.
- **`destroy()`** takes the score out of its container and ends its listeners.
  Call it when a score is no longer needed. A second `render()` on the same
  renderer needs no `destroy()`.
- **Large scores.** Above 4000 notes and rests `render()` keeps only the
  lines near the window in the page. The option `virtualize` turns this on or
  off, `onLines` tells which lines come and go, and `showBar(bar)` scrolls to a
  bar. `layout()`, `toSvg()` and printing are always complete.
- **Printing.** While the page prints, each line of music is an SVG of its own,
  so no page break cuts a line in two. They stand in a `div.score-lines` beside
  the hidden SVG.
- **Title and names are bold.** `titleBold: false` in the song prints them
  regular; `title: false` in the options leaves the title block out.
- `src/assets/BRAVURA-LICENSE.txt`: the Open Font License notice for the
  Bravura outlines in the package.

### Added: `NotationRenderer`

- **Two voices on one staff** (close score): voices with the same `staff` key
  share a staff, the first with its stems up, the second with its stems down.
  More than two voices on a staff, different clefs or unequal lengths throw.
  (`SPEC-multi-voice-staff.md`)
- **Several verses**: `lyric` also takes an array, one string or `null` for each
  verse. Verses are numbered at the start of each line.
  (`SPEC-multi-verse-lyrics.md`)
- **Pickup measures**: `pickupBeats` on the song. Throws if the pickup is as long
  as a measure or a voice does not fill it exactly.
  (`SPEC-pickup-and-barline-lyrics.md`)
- **Meter changes**: a `{ timeSignature: [beats, beatType] }` marker on a measure
  boundary, in every voice. Misplaced or disagreeing markers throw.
  (`SPEC-time-signature-changes.md`)
- **Double dots** (`dotted: 2`, 1.75 x the written length) and **double
  accidentals** (`##`, `bb`).
- **Tempo marks** accept `beat: '3/8'`, a dotted quarter.
- Options **`spacingScale`** (default 1: horizontal room per duration),
  **`systemGap`** (120: space between systems) and **`minStaffGap`** (80: least
  space between the staves of a system).
- **`getContentWidth()`**: how far the last render reaches to the right, in layout
  units.
- `components/AugmentationDots`, `lib/chordHeads`, `lib/lyricSpacing` and
  `lib/measureGrid`; also `accidentalWidth`, `createChordLedgerLines`,
  `estimateLyricWidth`, `renderVerseNumber`, `dotCount`, `dotFactor`,
  `elementBeats`, `isMarker`, `MARKER_KEYS`, and the staff and stem sizes in
  `lib/engravingDefaults`.

### Changed

- **Lyrics** stand below the lowest ink of their staff, and syllables of one
  verse never touch each other or a barline. Widths are estimated letter by
  letter. (`SPEC-lyric-spacing.md`, `SPEC-lyric-engraving-scale.md`)
- **Slurs** take their side from the stems (above if they are mixed), start
  outside stems and articulations, and rise or move out until they clear every
  note under them.
- **Long ties and slurs** are flatter: their height grows more slowly than their
  length.
- **Accidentals** hold until the barline: one that is already in force is not
  printed again, and a natural cancels it.

### Performance

- Four hymns in jsdom: pages about 1060 ms before, 300 ms now; one long line
  2790 ms before, 210 ms now.
- `getIntrinsicWidths()` computes its table when it is called, not on every
  render.

### Fixed

- Augmentation dots are drawn, on notes, rests and every head of a chord.
  Before, the note only took the time of a dotted one.
- Seconds in a chord stand on both sides of the stem and no longer overlap.
- Chords outside a beam have flags, and chords inside a beamed group join it.
- Secondary beams lie inside the first one, also where only some notes have them.
- Accidentals that sound together stand side by side and no longer collide.
- A last system never gets wider than the page.
- A melody over an empty or shorter staff no longer piles up.
- The line after a syllable ends with its own note and no longer runs on to the
  last barline.
- The package can be imported in Node without a bundler. In 1.0.0 one import
  without `.js` stopped `NotationRenderer` too.
- `npm run build` empties `dist/` first, so deleted files are no longer
  published.

## 1.0.0 — 2026-06-25

First stable release. The package is feature-complete for real engraving use and
has been driving `resound-fe` in production. From this point the **public API**
— the input JSON schema (`pitch`/`length`/`tuplet`/`voices`/…), the exported JS
surface, and the subpath-export structure — follows semver; breaking any of
those means a 2.0. Engraving *output* will keep being refined and such visual
changes are **not** considered breaking.

### Added

- **Automatic system breaking & wrapping.** Long phrases flow onto multiple
  justified staff systems using Knuth–Plass optimal break-point selection, with
  visible continuation barlines and per-system right-justification.
- **Responsive-by-default rendering.** The container owns the width; the
  renderer re-lays-out reactively via `ResizeObserver` + `requestAnimationFrame`
  batching (`scheduleRender`). A `scale` parameter zoom-reflows the bars.
- **Ottava (8va/8vb) auto-engraving** — automatic high/low-passage detection,
  bracket segmentation, dashed-line anchoring, and bass-clef 8vb support.
- **Rhythm-proportional horizontal spacing** via a spring-model justification
  (each note's trailing space scales with its own duration).
- `PROFESSIONAL_BASE_SCALE` named export from `NotationRenderer.js` — the
  internal-units → professional-pixels base, for consumers doing visual ↔ layout
  width math.

### Changed

- **`scale: 1.0` now renders a professional staff size** (~7 mm / 1.75 mm staff
  space at 96 dpi). Previously `scale: 1.0` left the renderer's internal
  20 px-per-staff-space unit unscaled (~5.3 mm/space at 96 dpi — about 3× the
  engraving norm). The professional base (`PROFESSIONAL_BASE_SCALE` ≈ 0.331) is
  now baked into the scale, so `scale: N` renders N × professional size.
  **Output-only change:** the rendered SVG's `width`/`height` attributes are
  ≈0.331× their former values; the `viewBox` is unchanged, so consumers that
  size the SVG via CSS or the viewBox — or rasterize it stretched-to-fit — are
  visually unaffected. Only code reading the intrinsic `width`/`height`
  attributes (expecting them to equal the input `width`) sees a difference.
- **Bravura/SMuFL conformance** — SMuFL flag glyphs for unbeamed notes, and
  spec-accurate thicknesses for staff lines, stems, barlines, ledger lines,
  slurs, ties, and hairpins.
- **Extensive engraving refinements** — Gould-correct beamed stem direction,
  ledger-line stem lengths (reach the middle line), beamed-tuplet stem
  projection onto the beam line, content-aware inter-staff spacing, the
  barline padding/spacing model, repeat-barline + volta geometry, and
  dynamics/hairpin/accidental placement.

### Fixed

- Suppressed a duplicate closing barline when a measure ends in a tuplet.
- Folded beams, dynamics, and hairpins into the content bounding box so the
  `viewBox` grows to fit them (no clipping of stems-up beams or trailing edges).

This release also accumulates the many smaller engraving/spacing refinements
committed since 0.1.0; see the git history for the full detail.

## 0.1.0 — 2026-05-08

Initial release. Extracted from `resound-fe/src/notation/`.

- `NotationRenderer` — top-level entry; renders a phrase into an SVG (with or without a container).
- 27 SVG component builders under `components/` (`Note`, `Clef`, `Staff`, `KeySignature`, `TimeSignature`, `BarLine`, `Beam`, `Tie`, `Slur`, `Articulation`, `Dynamic`, `Hairpin`, `RepeatBarline`, `Ending`, `GraceNote`, `TupletBracket`, …).
- 11 pure helpers under `lib/` (`notePositions`, `keySignatures`, `beaming`, `clefInference`, `dataParser`, `durationSymbols`, `slurGrouping`, `svgHelpers`, `tieResolver`, `tuplets`).
- Subpath exports (`resound-notation/components/*`, `resound-notation/lib/*`); deep imports preserved from the resound-fe source layout.
- 507 jest tests (jsdom). `dist/` ships per-file ESM with sibling `.d.ts` declarations.
