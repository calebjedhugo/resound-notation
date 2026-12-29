# Score format

The song format shared by resound-notation, resound-sound and resound-harmony, extended for full scores. Every older song is still valid (see `dev/SCHEMA.md`); everything here is optional unless it says otherwise.

- `ScoreRenderer` draws what this file describes. Fields it only carries for other readers are listed under "Kept, not drawn".
- `NotationRenderer` skips the new markers and ignores the new fields.
- `importMusicXml(xml)` returns `{ song, report }`; see MusicXML at the end.

Units: times are quarter notes (`beats`, `offset`), sizes and weights are staff spaces, bars are counted from 0. Pitches are written pitches.

```js
{
  title: 'Duo', composer: 'A. Name', timeSignature: [3, 4],
  measures: [{ beats: 3, time: [3, 4] }, { beats: 3, barline: 'final' }],
  staffGroups: [{ type: 'bracket', voiceIds: ['fl', 'vc'] }],
  voices: [
    { id: 'fl', name: 'Flute', clef: 'treble', keySignature: 'G', notes: [{ dynamic: 'p' }, { pitch: 'D5', length: '1/2', dotted: true }, { length: '3/4', fullMeasure: true }] },
    { id: 'vc', name: 'Cello', clef: 'bass', keySignature: 'G', notes: [{ length: '3/4', fullMeasure: true }, { pitch: 'G2', length: '1/2', dotted: true }] },
  ],
}
```

## Song

A bare array of notes, or one voice with its fields at the top level (`{ clef, timeSignature, notes }`), is a song with one voice.

| Field | Type, default | Meaning |
| --- | --- | --- |
| `voices` | array | the voices, from the top staff down |
| `measures` | array | the bar grid. Without it, it comes from `timeSignature`, `pickupBeats` and the `timeSignature`, `barline` and `ending` markers of the first voice with a meter, and the last bar gets a final barline |
| `timeSignature` | `[beats, unit]` | opening meter for voices that state none. Beams follow it where notes have no `beam` |
| `keySignature` | `'C'` | opening key for voices that state none: `'Cb'` to `'C#'`, named as major |
| `pickupBeats` | number | length of a pickup bar, where there is no `measures` |
| `staffGroups` | array | brackets, braces and barlines across staves; see Staff groups |
| `title`, `subtitle` | string | in the middle above the first system. `\n` breaks a line |
| `composer`, `arranger`, `lyricist` | string | the first two at the right, the lyricist at the left. `arranger` gets `arr. ` in front unless it begins with "arr" |
| `titleBold` | `true` | `false`: title and names are not bold (the subtitle never is) |
| `subtitleSize` | 3.5 | type size of the subtitle; the title has 4.7, names 2.3 |
| `footnotes` | array | `{ text, mark?, from?, to? }`; see below |
| `measureNumbers` | `'above' \| 'below'` | a number for every bar, outside the system. Without it, one at the start of every line but the first |
| `lyricSize` | 2 | type size of the lyrics |
| `timeDisplay` | `'large'` | one large meter for each bracketed family |
| `timeSize` | 2 | how many times the normal size such a meter has |
| `keyCancel` | `'empty'` | naturals at a key change only where the new key has no signs; see Key changes |
| `lineWidths` | object | weights of lines: `{ staff, stem, barline, ledger, wedge, heavyBarline }`; 0.146 each, `heavyBarline` 0.5. `wedge` is for hairpins |

**Footnotes.** `text` is a string or runs as in a text marker, with its own line breaks where they fit. `mark` is the asterisks it explains, by default those the text begins with. It is printed below the last system with a text that has this mark in the bars `from` to `to`, or else below bar `to`: `{ text: '* Play the lower notes if needed.' }`.

## Measures

`measures[i]`. Only `beats` is required.

| Field | Type, default | Meaning |
| --- | --- | --- |
| `beats` | number | length of the bar in quarter notes; it decides, whatever the meter says |
| `time` | `[beats, unit]` | a meter that begins here (the opening one too, or none is printed) |
| `timeText` | string | what to print for the upper number, `'3+2'` |
| `timeSymbol` | `'common' \| 'cut'` | print C or cut C |
| `timeHidden` | `false` | the meter holds, but is not printed |
| `staffTimes` | object | meters of staves that differ from the bar's: `{ [staff]: { time, timeText?, timeSymbol?, timeHidden? } }`, `{}` for a staff that states none here |
| `number` | string | the printed bar number; without it, the count from 1 |
| `title` | string | title of a movement: the bar begins a line, under it |
| `barline` | string, `'single'` | at the end: `single`, `double`, `final`, `heavyLight`, `heavyHeavy`, `heavy`, `dashed`, `dotted`, `none`, `short`, `tick` |
| `barlineLeft` | string | the same at the start of the bar |
| `staffBarlines` | object | staves with a barline of their own: `{ [staff]: 'dashed' }` |
| `repeatStart`, `repeatEnd` | `false` | repeat signs at the start and the end |
| `endings` | array | `{ number, type, text? }`; `type` is `'start'`, `'stop'` (with a hook) or `'discontinue'` (open). `text` replaces `1.` |
| `multiRest` | number | this bar and the next n - 1 print as one rest, if they are all empty. The option `multiMeasureRests` does it for every run of empty bars |

`[staff]` is the voices' `staff`, or the `id` of a voice without one:

```js
{ beats: 6, time: [6, 4], staffTimes: { drum: { time: [12, 8] } }, staffBarlines: { drum: 'tick' } }
```

## Voices

| Field | Type, default | Meaning |
| --- | --- | --- |
| `id` | string, the index | used by `staffGroups` |
| `notes` | array | notes, rests, chords (arrays), tuplets and markers |
| `staff` | string | voices with the same value share a staff, the upper voice first. Any number may |
| `part` | string | the instrument. Slurs, glissandi and pedal signs may go from one voice of a part to another; its staves are hidden together. Without it the brace says what belongs together |
| `clef` | from the pitches | `treble`, `bass`, `alto`, `tenor`, `soprano`, `mezzo`, `baritone`, `french`, `percussion`, each also with `-8va`, `-8vb`, `-15ma`, `-15mb` |
| `keySignature`, `timeSignature` | those of the song | opening key and meter |
| `keyMode` | `'major'` | `'minor'` where the opening key is one; it only decides naturals at a change |
| `keyHidden` | `false` | the key rules the accidentals, but is not printed, until the next `keySignature` |
| `name`, `abbreviation` | string | on the first system and on later ones. `\n` breaks a line |
| `lines` | 5 | staff lines, 0 to 5 |
| `size` | 1 | 0.75 is a cue-size staff |
| `extraStaff` | `false` | print the staff only in systems where it has notes, rests or words |
| `largeTime` | `false` | with `timeDisplay: 'large'`: this staff carries the large meter. Where no staff says so, the first of each outer bracketed family does |

On a percussion clef, pitches read as in the treble clef counted from the bottom line, so `E4` is the bottom line, and the only line of a one-line staff.

### Staff groups

`{ type, voiceIds, barlines?, name?, abbreviation? }`, nested by listing voices of another group.

- `type`: `'brace'` (one instrument), `'bracket'`, `'square'` (a thin bracket) or `'none'` (no sign).
- `barlines`: whether barlines run through. Default `true`, but `false` for `'square'`.
- `name`, `abbreviation`: beside the middle of the group.

## Notes

A note has `pitch`; a rest has neither `pitch`, `unpitched` nor `position`. In a chord, the first member with a `length` carries everything that belongs to the whole chord.

### Time and place

| Field | Type, default | Meaning |
| --- | --- | --- |
| `length` | string | written value, any fraction from `'4/1'` to `'1/2048'`. Required, except on further chord members |
| `dotted` | `false` | `true`, or the number of dots |
| `beats` | from `length` | sounding length, where it differs from the written one |
| `pitch` | string | `'F#4'`, `'Bbb3'`, `'C##5'` |
| `unpitched` | string | a place on the staff given as a pitch, `'E4'`; no accidental, no octave line |
| `position` | 1 to 9 | a place on the staff from the bottom line, 5 is the middle; an x unless `notehead` says otherwise |
| `fullMeasure` | `false` | a whole-bar rest, in the middle of its bar |
| `restAt` | string | height of a rest as a pitch in the clef, `'E5'`; a whole rest hangs from that line. Without it a rest stands in the middle, or, where two voices share the staff, 3 spaces above it (first voice) or below it (second) |
| `staffShift` | 0 | printed so many staves down (+) or up (-) from the voice's own; every chord member and grace note has its own |
| `hidden` | `false` | takes its time, prints nothing |
| `cue` | `false` | small note or rest. Its dynamics, words, marks and graces are as small; tempo marks, headings and hairpins are not |

### Heads, stems, beams

| Field | Type, default | Meaning |
| --- | --- | --- |
| `notehead` | string | `x`, `cross`, `circle-x`, `diamond`, `triangle` (drawn as a diamond), `slash`, `none`. Anything else is a normal head |
| `filled` | from the value | `true`: black head, `false`: hollow head, whatever the value |
| `headParens` | `false` | per head: `true`, or `'left'` / `'right'` on the first and last note of a passage in parentheses |
| `accidental` | from key and bar | `'show'` and `'courtesy'` print it anyway, `'parenthesized'` in parentheses |
| `stem` | from the pitch | `'up' \| 'down' \| 'none'`. With two voices on a staff it also says which one a note is |
| `beam` | from the meter | `'start' \| 'continue' \| 'end'`. If one note of a voice has it, only marked notes are beamed in that voice |
| `beamBreak` | number | n: only the first n - 1 beams go on from the note before |
| `beamHook` | from the beat | `'forward' \| 'backward'`: the side of a lone short note's hook |
| `tremolo` | number | strokes on the stem; `'buzz'` for a z; `{ strokes, type: 'start' \| 'stop' }` between two notes, each with its written value |

### Lines from note to note

| Field | Type | Meaning |
| --- | --- | --- |
| `tie` | `'start' \| 'stop' \| 'continue'` | per head |
| `letRing` | `true` | per head: a tie that leads to no note. If the same note follows at once, it reads as a tie to it |
| `slurs` | `{ id, type: 'start' \| 'stop', side?, dashed? }` | or an array. The start says the `side` (`'above' \| 'below'`) and `dashed: true`. The older `slur` still works |
| `gliss` | `{ id, type: 'start' \| 'stop', line?, text? }` | per head, or an array. `line` is `'straight'` (default) or `'wavy'`; wavy between heads that sound together is a rolled chord |
| `trillLine` | `'start' \| 'stop'` | the wave after a trill; the stop may stand on a rest |

### Marks

| Field | Type | Meaning |
| --- | --- | --- |
| `articulation` | string or array | `accent`, `marcato`, `staccato`, `staccatissimo`, `tenuto`, `portato`, `fermata`, `breath`, `caesura`, `upBow`, `downBow`, `snapPizzicato`, `harmonic`, `open`, `stopped` |
| `dotApart` | `true` | marcato and staccato are two signs at the head, not one with the dot inside |
| `fermata` | string | shape of the fermata: `angled`, `square`, `double-angled`, `double-square` |
| `fermataSide` | `'above' \| 'below'` | without it, the side of the voice |
| `signParens` | `true` | the note's breath mark or caesura stands in parentheses |
| `ornament` | string or array | `trill`, `mordent`, `invertedMordent`, `turn`, `invertedTurn` |
| `ornamentAccidental` | string | `sharp`, `flat`, `natural`, `doubleSharp`, `doubleFlat`: before a trill, above other ornaments |
| `arpeggio` | `true` | a wave before the chord. A direction, `'up'` or `'down'`, prints the same wave without an arrow |
| `dynamics` | string or array | a dynamic below the note; `{ dynamic }` can do more |
| `lyric` | string or array | one syllable, or one per verse with `null` for none. A hyphen at its end (`'glo-'`) leads to the next; a syllable without one is held until the next |

### Grace notes

`grace` (before the note) and `graceAfter` (at the end of its time) are arrays of

`{ pitch, length, type, chord?, ... }`

`length` is `'1/8'` by default; `type` is `'acciaccatura'` (with a slash) or `'appoggiatura'` (default); `chord` holds the other members. They also take `unpitched`, `notehead`, `filled`, `headParens`, `accidental`, `staffShift`, `hidden`, `stem`, `beam`, `beamBreak`, `beamHook`, `slurs`, `tie`, `letRing`, `gliss` and `articulation`. Without `beam`, flagged graces share one beam. A `graceAfter` with `headParens` at a trill names its other note.

```js
{ pitch: 'C5', length: '1/2', grace: [{ pitch: 'B4', length: '1/16' }, { pitch: 'D5', length: '1/16' }] }
```

## Tuplets

`{ tuplet: [3, 2], notes, bracket?, number?, show?, side? }`: three in the time of two. They nest.

| Field | Default | Meaning |
| --- | --- | --- |
| `bracket` | where no beam holds just this group | `false`: never; `true` prints none beside such a beam |
| `number` | the first of the two | `'both'` prints 3:2, `'none'` neither number nor bracket |
| `show` | `true` | `false`: nothing is printed |
| `side` | from the stems | `'above' \| 'below'`, where as many stems go up as down |

## Markers

Markers take no time. They stand in `notes[]` before the note they belong to.

| Field of any marker | Meaning |
| --- | --- |
| `offset` | moves it by so many quarter notes |
| `placement` | `'above' \| 'below'` the staff. Default: dynamics, hairpins, pedal and `expression` below, all else above |
| `atEnd: true` | the end of the bar before, not the first note after it. A hairpin whose stop has it ends before the barline; one whose stop has not runs on to that note. So does a pedal bracket, under the graces of that note |
| `system: true` | a mark of the whole system: printed once, above the top staff |
| `directive: true` | makes a text a tempo mark of its own staff: above that staff, outside its other marks. A `{ tempo }` without `system` is one too. To repeat a mark over the brass or the strings, put a copy on that staff; a copy on the top staff is not printed twice |

### Staff

| Marker | Meaning |
| --- | --- |
| `{ clef }` | a new clef from here on |
| `{ keySignature, keyMode?, hidden? }` | a new key. The signature stands at the next barline, so put it at the start of a bar. `hidden: true`: it rules the accidentals and prints nothing |
| `{ staffLines }` | the number of lines from here on. Notes with a pitch bring five lines back |
| `{ staffSize }` | the size of the staff from this bar on; a line of music that holds two sizes has the smaller one |
| `{ timeSignature }`, `{ barline }`, `{ ending: { number, type } }` | only for a song without `measures`. `barline` also takes `repeat-start`, `repeat-end`, `repeat-both` |

### Dynamics and lines

| Marker | Meaning |
| --- | --- |
| `{ dynamic, parens? }` | `'mf'`, `'sfz'`; `parens: true` puts it in parentheses. `'n'` (niente) also takes `size` (2.25), `italic` (`true`) and `bold` |
| `{ hairpin, start: true, id }` … `{ hairpin: 'stop', stop: true, id }` | `hairpin` is `'crescendo'` or `'diminuendo'`. Without a stop it ends at the next dynamic or hairpin, after 4 beats at most |
| `{ ottava, id }` … `{ ottava: 'stop', id }` | `'8va'`, `'8vb'`, `'15ma'`, `'15mb'`. Pitches stay the sounding ones; heads move by the octave |
| `{ line: 'start', id, dash, end? }` … `{ line: 'stop', id, end? }` | `dash: 'solid'` is a solid line, any other value dashes. `end: 'up' \| 'down'` gives that end a hook that points there. Dashes go on with the text before them and lead to the next one |
| `{ pedal: 'start' }`, `{ pedal: 'stop' }` | Ped. and the release sign |

Solid lines without hooks have more meanings: one above and one below the same notes make a box; one that goes on from a box, or lies over a staff without lines, is a heavy duration line; one from a note to the next is a bend.

### Texts

| Marker | Meaning |
| --- | --- |
| `{ text, style? }` | a string, in italics; `style: 'bold'` or `'normal'` |
| `{ text: [run, ...] }` | runs `{ text \| glyph, italic?, bold?, size?, enclosure? }`. `glyph` is a SMuFL name (`accidentalFlat`, `noteQuarterUp`), `size` 1.75 by default and 1.1 to 6 at most; an `enclosure` on any run boxes the whole text |
| `{ expression }`, `{ tempoChange }` | a string in italics, below or above the staff |
| `{ tempo }` | a string, or `{ text?, beat, dotted?, bpm, size?, noteSize? }`, or `{ beat, equals, size?, noteSize? }` for one note value that equals another. `size` is that of the numbers, 2; with `noteSize` the note is a sign of the music font in that size |
| `{ rehearsal, size?, bold? }` | a letter or number in a box, 2.2 and bold |
| `{ navigation }` | `segno`, `coda`, `fine`, `dc`, `ds`, `dc-al-fine`, `dc-al-coda`, `ds-al-fine`, `ds-al-coda`, `to-coda` |

```js
{ text: [{ text: 'arco', italic: true }], placement: 'above' }
{ tempo: { text: 'Allegro', beat: '1/4', dotted: true, bpm: '60-72' } }
{ tempo: { beat: '1/8', equals: '1/16' } }
```

Some texts are signs of a note and stand at it: a digit 0 to 4 (finger), one of the letters A to E and G (string), the glyph `noteheadDiamond...` (harmonic) and asterisks. A text that is only a length of time (`6" - 10"`) over a heavy duration line stands in the middle of the line; several share it evenly.

### Key changes

Naturals before the new key cancel the signs that disappear; all the old ones where sharps give way to flats (or back), where the new key has none, and where `keyMode` changes, even if signs are added. `keyMode` need only be given where it changes. The signature that announces the change at a line end has the same naturals; the line start shows the new key alone. With `keyCancel: 'empty'` in the song, naturals stand only where the new key has no signs.

## Kept, not drawn

The import writes these too, and `ScoreRenderer` prints nothing for them:

| Field | Meaning |
| --- | --- |
| voice `transpose` | `{ diatonic, chromatic }`: from the written to the sounding pitch, octaves included in `chromatic` only |
| marker `playTempo` | quarter notes a minute, on a `tempo` or `text` marker, for playback |
| `measures[i].implicit` | the bar is a pickup |
| `measures[i].times` | how often a repeat is played |
| `measures[i].fermata` | a fermata over the barline |
| hairpin `niente` | the file asks for a circle at its tip |
| note `fingering`, `string` | digits given as notations, not as text |
| `articulation` `stress`, `unstress` | |

## MusicXML

`importMusicXml(xml)` reads an uncompressed `score-partwise` document and throws for anything else.

- `report.gaps` is a list of `{ feature, count, first }`: what the file has that the format does not, how often, and where first.
- Texts that the file puts on the page (`<credit>`) become the title block, titles of movements, footnotes, or texts of the staff and beat they are nearest to. What page 1 prints as title, subtitle and names goes before what the file says about itself (`<work>`, `<identification>`).
- `titleBold: false`, `subtitleSize`, `lyricSize`, `lineWidths`, `measureNumbers`, `timeDisplay` and `timeSize` are written only where the file says so. `keyCancel` never is: set it after the import.
- A staff without lines and without a visible note is left out. If it was there to show a large meter, the next staff gets `largeTime`.
