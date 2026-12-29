# Score format

The song format shared by resound-notation, resound-sound and resound-harmony, extended for full scores. Every older song is still valid (see `dev/SCHEMA.md`); everything here is optional.

- `ScoreRenderer` draws all of it.
- `NotationRenderer` skips the new markers and ignores the new fields.
- `importMusicXml(xml)` returns `{ song, report }`; `report.gaps` lists what the file has that the format does not. Texts that the file puts on the page (`<credit>`) become the title block, titles of movements, footnotes, or texts of the staff and beat they are nearest to. What page 1 prints as title, subtitle and names goes before what the file says about itself (`<work>`, `<identification>`).

## Song

| Field | Meaning |
| --- | --- |
| `title`, `subtitle`, `composer`, `arranger`, `lyricist` | printed above the first system: title and subtitle in the middle, names at the right, the lyricist at the left. `\n` breaks a line |
| `titleBold` | `false`: title and names are not bold |
| `subtitleSize` | type size of the subtitle in staff spaces, 3.5 without it; the title has 4.7 |
| `footnotes[]` | `{ text, mark?, from?, to? }`: `text` a string or runs as in a text marker, with its own line breaks where they fit; `mark` the asterisks it explains, those the text begins with by default. Printed below the last system with a text that has this mark in the bars `from` to `to` (0-based), or else below bar `to` |
| `measures[]` | the bar grid, when bars are not all one length |
| `voices[]` | as before, plus the fields below |
| `staffGroups[]` | `{ type: 'brace' \| 'bracket' \| 'square' \| 'none', barlines, voiceIds, name?, abbreviation? }`, nestable |
| `timeDisplay: 'large'` | one large meter per bracketed family |
| `timeSize` | how many times the normal size such a meter has, 2 without it |
| `lyricSize` | type size of the lyrics in staff spaces, 2 without it |
| `keyCancel: 'empty'` | naturals at a key change only where the new key has no signs; see Key changes. No file says so: set it after the import |
| `measureNumbers: 'above' \| 'below'` | a number for every bar, outside the system; without it, one at every line start |

`measures[i]`: `{ beats, title?, number?, time?, timeText?, timeHidden?, timeSymbol?, barline?, barlineLeft?, repeatStart?, repeatEnd?, endings? }`. `beats` is in quarter notes and is authoritative. `title` is that of a movement: the bar begins a line, under its title.

Voice: `keyMode` (`'minor'` where the opening key is one; without it, `'major'`), `name`, `abbreviation` (`\n` breaks a line), `lines` (staff lines), `size` (0.75 = cue-size staff), `transpose { diatonic, chromatic }`, `extraStaff` (a staff printed only in systems where it has notes, rests or words). Pitches are written pitches.

## Notes

| Field | Meaning |
| --- | --- |
| `length` | any fraction, `'4/1'` to `'1/2048'` |
| `beats` | sounding length in quarters, when it differs from what is written |
| `fullMeasure`, `hidden`, `cue` | whole-bar rest, invisible, small note or rest. Dynamics, words, marks and graces of `cue` notes are printed as small as they are; tempo marks, headings and hairpins are not |
| `restAt` | height of a rest as a pitch in the clef, `'E5'`; a whole rest hangs from that line. Without it a rest stands in the middle, or, where two voices share the staff, 3 spaces above it (first voice) and below it (second) |
| `staffShift` | staves down (+) or up (-) from the voice's own; every chord member carries its own |
| `beam` | `'start' \| 'continue' \| 'end'`; `beamBreak: n` keeps n - 1 beams; `beamHook: 'forward' \| 'backward'` is the side of a lone short note's hook. Grace notes take them too |
| `slurs` | `{ id, type: 'start' \| 'stop', dashed? }` or an array |
| `tie`, `letRing`, `gliss { id, type, line }` | per notehead |
| `accidental` | `'show' \| 'courtesy' \| 'parenthesized'` |
| `articulation` | also `breath`, `caesura`, `portato`, `upBow`, `downBow`, `snapPizzicato`, `harmonic`, `open`, `stopped` |
| `dotApart` | `true`: marcato and staccato are two signs at the notehead, not one with the dot inside |
| `tremolo` | stroke count, `'buzz'` (a z on the stem), or `{ strokes, type }` between two notes |
| `ornament`, `ornamentAccidental`, `trillLine`, `arpeggio` | |
| `grace`, `graceAfter` | arrays of `{ pitch, length, type, chord?, slurs?, notehead? }` |
| `notehead`, `stem`, `dynamics`, `lyric` | |
| `headParens` | per notehead: `true`, or `'left'` / `'right'` on the first and last note of a passage in parentheses |
| `signParens` | `true`: the note's breath mark or caesura stands in parentheses |

Tuplets nest: `{ tuplet: [3, 2], notes, bracket?, number?, show?, side? }`. `side` (`'above' | 'below'`) counts only for notes beamed between two staves with as many stems up as down; else most stems decide.

## Markers

Take no time; sit in `notes[]` before the note they belong to. `offset` moves one by quarter notes. `atEnd: true` puts one after the last note of its bar at the barline, not at the first note of the next bar: a hairpin whose stop has it ends before the barline, one whose stop has not runs on to that note. So does a pedal bracket, under the graces of that note.

`{ clef }`, `{ keySignature, keyMode? }`, `{ staffLines }`, `{ staffSize }` (from its bar on; a line of music that holds two sizes has the smaller one), `{ dynamic, parens? }`, `{ hairpin, start | stop, id }`, `{ text: [{ text, italic?, bold?, size? }] }` (size in staff spaces), `{ tempo: { beat, dotted?, bpm, size?, noteSize? } | { beat, equals, size?, noteSize? } }` (`size` of the number, 2 without it; `noteSize` where the note is a sign of the music font in its own type), `{ rehearsal, size?, bold? }`, `{ ottava: '8va' | '8vb' | 'stop', id }`, `{ line: 'start' | 'stop', id, dash }`, `{ pedal: 'start' | 'stop' }`, `{ navigation }`.

Key changes: naturals before the new key cancel the signs that disappear; all the old ones where sharps give way to flats (or back), where the new key has none, and where `keyMode` changes, even if signs are added. `keyMode` need only be given where it changes. The signature that announces the change at a line end has the same naturals; the line start shows the new key alone. With `keyCancel: 'empty'` in the song, naturals stand only where the new key has no signs.

A text that is only a length of time (`6" - 10"`) over a heavy duration line stands in the middle of the line; several share it evenly.

`placement: 'above' | 'below'` picks the side. `system: true` prints once, above the top staff. `directive: true` makes a text a tempo mark of its own staff: it is printed above that staff, outside its other marks. A `{ tempo }` without `system` is one too. To repeat a mark over the brass or the strings, put a copy on that staff; a copy on the top staff is not printed twice.
