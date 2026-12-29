# Engraving rules

What `ScoreRenderer` does and by which numbers. For maintainers of `src/score/`; the song format is in `SPEC-score-format.md`. `NotationRenderer` has rules of its own.

**How to read it**

- Numbers are staff spaces (`SP` = 20 units in the code) of the staff itself; a small staff or a cue scales them. "Beats" are quarter notes.
- "Clear" is the least white between two pieces of ink. A distance without "at most" or "about" is a least distance.
- Files are in `src/score/`, unless a path says otherwise. Most numbers are named constants at the top of `drawSystem.js` and `spacing.js`; when a rule changes, change the constant and this file.
- `src/score/__tests__/` has a test file for almost every topic (`slur-shape.test.js`, `staff-distance.test.js`): run it when you touch the rule.

**Contents**: [Spacing](#spacing) · [Lines of music](#lines-of-music) · [Staves and systems](#staves-and-systems) · [Beams](#beams) · [Stems](#stems) · [Tremolos](#tremolos) · [Noteheads](#noteheads) · [Accidentals](#accidentals) · [Augmentation dots](#augmentation-dots) · [Rests](#rests) · [Ties](#ties) · [Slurs](#slurs) · [Articulations](#articulations) · [Fermatas, ornaments, breaths](#fermatas-ornaments-breaths) · [Dynamics and hairpins](#dynamics-and-hairpins) · [Texts](#texts) · [Octave lines and pedal](#octave-lines-and-pedal) · [Tuplets](#tuplets) · [Grace notes](#grace-notes) · [Glissandi and rolled chords](#glissandi-and-rolled-chords) · [Lyrics](#lyrics) · [Signatures and barlines](#signatures-and-barlines) · [Page, reflow, printing](#page-reflow-printing) · [May still change](#may-still-change)

**Order of drawing**: `model.js` (what sounds where, beams, stems, accidentals) → `ScoreRenderer.js` (pairs: slurs, ties, hairpins, lines, words) → `spacing.js` (columns, line breaks) → `drawSystem.js` (one system; each mark goes outside what is already in the staff's skyline).

## Spacing

`spacing.js`: `measureBar`, `gapsOf`, `fitLine`.

- **Law.** From one onset to the next: `3.5 x 1.618^log2(d)`, d in beats. So a 16th has 1.3, an eighth 2.2, a quarter 3.5, a half 5.7, a whole note 9.2. A gap that no note fills exactly gets its share, by time, of the shortest value sounding there. (`lib/noteRoom.js`)
- **Ink minima** hold at every width. Where ink needs more than the law gives, the whole bar gets wider and shares it by the law. On a line stretched by more than 1 such a bar gives back half of the width that its ink no longer needs. (`KEPT`, `ownStretch`)
- **Even runs.** Equal notes in a row stand at equal distances. If one gap needs more, all open, up to twice the stretch of the line; on a line below 0.9 of the natural distances no bar gets more than a tenth wider by it. (`EVEN`, `EVEN_COST`, `liftAt`)
- **Air for close notes.** Where a line has room, a note has 0.6 to the next chord, sign, rest or tremolo stroke, taken from the longer gap beside it: a fifth of that gap at most, a tenth in a run. (`NOTE_AIR`, `YIELD`, `gapsOf`)
- **Barlines.** Barline to a head or rest 1.4, to an accidental, grace note or rolled chord 1.0, to a ledger line, dynamic or fermata 0.4. Last note to the barline 0.7. (`LEAD`, `LEAD_INK`, `TAIL`, `MARK`)
- **Columns.** Notes of one beat share a column on all staves. Two voices a second apart overlap by 0.175, so that their stems make one line.
- **Ledger lines** reach 0.35 past the head, on a full line down to 0.15, with 0.25 of white between neighbours. (`LEDGER`)
- **Marks of neighbours.** Accents and tenutos of neighbouring notes stand 0.25 apart; a full line may take back 0.2.
- **Ties** have at least 0.7 between their notes, 1.5 in chords, in two voices and for let-ring.
- **One long note.** A bar with a single column of notes is at least 0.6 of the mean of the equally long bars on its line. (`LONG_NOTE`)
- **Bars of rest** are half as wide as the mean of the bars with music around them, 12 at most, but never narrower than one long note. (`sizeEmptyBars`)
- **Hidden rests** have a column of their own if the bar shows anything else. In a bar with more beats than its meter they have none past the meter's end.
- **Overfull bars** close where the first of the voices ends that sound after the last printed onset, not before the meter is full. What a longer voice holds hangs over the barline. (`musicBeats`)
- **Open bars.** Time left open at the end of a bar takes room by the law where the staff's lines stop in it.
- **Texts** ask for room only where they could not pass over the next bar; see Texts.

## Lines of music

`spacing.js`: `breakSystems`, `solveStretch`.

- Every line is full to the right margin, the last one too. A last line that would have to be stretched more than 2.5 times ends early instead, at 1.5 times. (`LOOSEST`)
- Lines aim at 1.3 times the natural distances. A line of several bars is stretched by 0.9 at least; a bar that does not fit goes to the next line, even if one bar is left alone. (`AIR`, `TIGHTEST`)
- What a break costs, against the squared deviation from that aim: inside a beam 0.5; where a text would have to begin over the bar before its own 2, over the note before its own 0.5. (`BEAM_CUT`, `HEAD_LOST`, `NOTE_LOST`)
- No line ends between the two notes of a tremolo, unless `lineBreaks` says so.
- A bar with a `title` begins a line, also with `lineBreaks`.
- A full line gives up, in this order: even runs, the length of ledger lines, its size.

## Staves and systems

`drawSystem.js`: `inkBetween`, `evenGaps`, `placeStaves`. `ScoreRenderer.js`: `stack`. `brackets.js`.

### Distances

| Between | Least |
| --- | --- |
| staves of two players | 6.0 (`staffGap`) |
| staves of one instrument | 4.4 (`braceGap`), 8.0 where a beam joins them |
| a family and what stands beside it | 3.0 more than the usual gap inside families |
| ink of two staves (notes, stems, beams) | 1.0, down and to the side |
| ink of two staves, where a beam runs between them | 0.6, straight down |
| marks of two staves facing each other (dynamics, hairpins, words, dashes, pedal, lyrics, octave lines) | 2.0 |
| slurs, ties, articulations, tuplet numbers facing each other | 2.0 |
| a mark and the lines of the next player's staff | as far as to its own staff, 4.0 at most |
| a mark and the ink of the next player's staff | 1.5 |
| a tempo mark or heading and the staff above it | 4.0 to its lines, 2.0 to its ink |
| two systems | 1.1 x the widest gap between staves in either |

- **Two parts under one name.** Two unnamed parts that are all there is under one named bracket stand as close as the staves of one instrument. (`areHands`)
- **Octave line of a lower hand.** It is no nearer to the upper staff's lines than to its own, up to 4.0; the staves open for it, also where a beam joins them elsewhere in the line. (`inkBetween`)

- A family is a group with more than one player. In one family, gaps that differ by less than 1.9 become equal, players and hands counted apart. In a longer chain of sizes the way with the fewest sizes and the smallest steps is taken. (`GAP_ALIKE`, `evenOut`)
- Between the hands of one instrument a mark may be for both, so the rule about the next player's lines does not hold there.

### Brackets and names

- Heavy bracket: from 0.625 to 0.25 left of the system line, 0.5 beyond the outer staff lines, with curved hooks that reach 1.21 right of the system line and 1.0 out. Where no heavy bracket joins staves, all have short straight hooks (0.5 and 0.5).
- Thin brackets stand outside heavy ones, 1.0 left of the system line, one round another 0.4 farther. A brace stands 1.2 out. Both only join two staves or more.
- Names: type 2.33, 0.9 left of the signs, baseline 0.4 under the middle of the staff or group. The first line has abbreviations too if full names would take more than a quarter of the line or make its first bar too wide.
- A brace whose staves have a name each joins players, not hands.

### Which staves are printed

- An `extraStaff` is printed only in systems where it has notes, rests, words or dynamics.
- With `hideEmptyStaves`, systems after the first leave out staves without anything to play. Staves of one instrument stay together.

### Lines of a staff

- On a staff without lines there is no clef and no time signature; on one line only a percussion clef, or the clef of an instrument with several staves.
- One line cannot show a pitch: notes off that line bring the five lines back, from 3.6 before the first of them to the end of the bar.
- Five lines that end at a short barline stop 1.3 after the last note, and the middle line runs on for 2.2 at least.
- When lines come back, the clef is printed only if it differs from the last one shown. A line that the renderer breaks itself shows the clef at its start if pitches follow.
- A staff has one size on one line of music: the smaller one if its bars differ.

## Beams

`beamLine.js`; `drawSystem.js`: `drawBeam`, `beamRuns`, `drawCrossBeam`. A beam is 0.5 thick, the next one 0.75 farther.

- **Slope.** Rise 0, 0.25 or 0.5. Level if both ends are at one height, or if an inner note is as near to the beam as the nearer end. An inner note nearer than both: rise 0.5.
- **Level beams**: outer edge 3.5 past the nearest head and at the middle line at least.
- **Slanted beams**: the nearer end has a stem of 3.25, or 2.75 if its note lies 1.5 or more before the middle line. Inside the staff the ends sit on a line, straddle it or hang from it (`INSIDE`); outside, any half space will do.
- A third beam and every further one lengthen the stems by 0.75.
- **Hooks.** A lone short note in a beam has a stub 1.15 long, half the way to the next stem at most. Side: the song's `beamHook`, else the beat. The first note's goes forward, the last one's backward.
- **Rests** under a beam: only the first beam runs over them, 0.4 clear; the rest steps away by whole spaces.
- **Broken over two lines**, a beam runs 1.8 past the last note, 0.4 short of the barline, and begins 1.0 before the first note, also where only one note is left.
- **Between two staves.** The staves stand 8.0 apart. The beam lies midway, 1.5 from the lines of either staff and 0.5 from the ink of other voices, with stems of 3.0 (2.0 if nothing else fits). Rise 0, 0.25 or 0.5. A further beam that only one hand has goes to that hand's side.
- **A chord on both staves** has one stem through all its heads. The beam goes outside: a stated stem says where; else below if at least half of its notes have a head on the lower staff.
- **Wide leaps.** On one staff a beam always lies outside the heads, never between them.
- **Without marks in the song**, beams follow the meter; tuplets beam within themselves.

## Stems

`model.js`: `assignStems`, `followStatedStems`. `beamLine.js`: `stemReach`.

- Length 3.5; 2.5 without a flag where the stem points out of the staff. Every stem reaches the middle line. Cues x 0.75.
- Direction: a stated stem wins. Else the outermost head decides, down if chords balance. In a beam the outermost head of all decides; if they balance, the side with more heads.
- Two voices: the first up, the second down. In a song that states stems, the stem says which voice a note is; a note without one goes by its pitch against what it sounds with.
- A note printed on another staff keeps to its hand's side: up from the staff above, down from the one below.
- On a staff of one line no pitch decides: if all stated stems of notes on such lines point one way, the others follow.

## Tremolos

`tremolo.js`.

- **On one stem**: strokes 1.1 wide, rising 0.6, 0.48 thick, 0.7 apart; the middle of the group 1.5 before the stem's tip, with 0.25 of air to flags, beams and the head. A stem too short grows.
- **Without a stem**: over or under the head as if the stem were 3.5 long, on the column of the heads that are not displaced; past ledger lines.
- **Between two notes**: strokes are beams. All of them join the stems of half notes; of shorter notes only the note's own beams do, and the strokes keep 1.0 from each stem (0.5 at least). They are 1.5 long at least, 2.5 between half and whole notes. Between chords without stems they float with a rise of 0.06 of their length, 0.35 at most.
- **Buzz roll**: a z on the stem, 0.3 clear.

## Noteheads

`spacing.js`: `headFor`, `placeHeads`, `placeParens`, `layoutStack`.

- The shape follows the written value, unless `filled` says otherwise.
- **Seconds** in a chord take opposite sides of the stem, on each staff by itself. A chord without a stem does as if it had one, on the side of its voice or its pitch.
- **Two voices on one pitch** share a head if both have stems, in opposite directions, and heads of one form. A note with `stem: 'none'` always shares. Whole notes stand side by side.
- On one beat the stem-up head stands left, the stem-down one steps right. A dotted upper note goes right instead where its dot would end behind the other head.
- **Parentheses** are 1.7 tall, 0.2 clear of accidentals, dots and ledger lines at their height. Heads less than 1.7 apart share a taller pair.

## Accidentals

`model.js`: `resolveAccidentals`. `spacing.js`: `placeAccidentals`.

- 0.3 before the chord's heads, 0.15 between columns; outer notes take the nearest columns first. A sign clears other voices only where they stand level with it.
- In parentheses: 1.7 tall, 0.1 clear of the sign.
- Alterations hold on the staff where a note is printed, for one bar. Each voice on that staff shows an alteration of its own once, even if another voice has just shown it.
- A tied-in note prints none, but its alteration stays in force beside the others: the next struck note on that line prints its sign, also when it returns to the key.
- Two forms of one step in a chord print two signs. `accidental` in the song always prints.
- A let-ring tie into the same note counts as a tie, except in a new key.

## Augmentation dots

`spacing.js`: `dotPlaces`, `dotColumn`.

- 0.35 after the head or flag, 0.95 from dot to dot. The dots of one voice share a column; so do those of two dotted single notes a second apart.
- A head on a line has its dot in the space above, in the lower of two voices with its stem down in the space below. One dot to a space; if it is taken, one space down.

## Rests

`drawSystem.js`: `restHeight`, `clearRest`, `leaveSlurs`, `drawMultiRest`.

- One voice: in the middle. Several: the first voice's 3.0 higher, the second's 3.0 lower, whole-bar rests too. A third voice, a cue and a rest inside its own beam keep the usual height. `restAt` counts exactly.
- Where all voices rest for the whole bar, one rest is printed.
- A rest steps away by whole spaces, only from ink in its own column, 0.1 clear, then from a slur or tie that runs into it (3 spaces at most). Beside a stem it stands 0.35 right of the chord instead.
- On one line a whole rest hangs from it and a half rest stands on it.
- **Rests of several bars**: a bar 0.5 thick between strokes 2.0 tall, 2.7 from the barlines or signatures, with the number above the staff.

## Ties

`drawSystem.js`: `drawTies`, `tieShape`, `tieUp`, `tieTurns`, `ringEnd`.

- **Outer tie**: from 0.35 right of the middle of the first head to 0.3 left of the middle of the next, 0.78 off the line through the heads. Beside a stem on its side: from 0.8 after it, to 0.75 before it. Dots are passed over.
- **Inner tie** of a chord: in the gap, 0.25 off its note, from 0.8 after heads and dots to 0.7 before the next heads. An accidental at its height stops it.
- **Shape**: 0.19 thick in the middle, 0.04 at the tips. The curve reaches 3/4 of 0.75 up to a length of 7, 1.5 at 12, 2.08 at most. Its top never lies on a staff line. (`tieHeight`)
- **Side**: two voices: the side of the voice. Of two or more tied notes in a chord the top one goes up and the bottom one down. One tied note: the side of the voice it leads into, else away from the stem, and above between opposite stems.
- **Broken over two lines**, both halves keep one side, except between opposite stems, where the first half lies away from its own stem. A half turns where its side runs through ink. It ends 0.15 before the barline and starts after the signatures.
- **Over a signature inside a line** a tie that would touch it is cut, 0.5 clear on both sides; one that clears it when 0.1 higher moves up and stays whole. A large time signature cuts nothing.
- **Let-ring**: into the same note on the next beat it is a whole tie. Else it ends 0.8 before what follows, 1.5 before a head at its height. It crosses the barline a little, but stops there at a line end, a repeat and before a clef. All that ring in one chord end together.
- **From a grace note**: below, as a rule, to the same pitch of its note.

## Slurs

`ScoreRenderer.js`: `pairSlurs`, `matchSlurs`, `addSlur`. `drawSystem.js`: `slurAnchor`, `plainBow`, `fitSlur`, `underStacks`, `drawSlurs`.

### Pairs and side

- A stop takes the latest open start with its `id` in its own voice. Ends left over take the nearest partner of the same instrument; another voice counts as 4 beats farther, another staff as 8.
- The `side` in the song wins. Else the voice's side, else the notehead side, and above where stems are mixed.
- At a beam between two staves: both stems one way, the notehead side; both ways, above.

### Ends

- At a head: 0.55 off, over its middle, never on a staff line (0.175 clear).
- At a stem: beside it, 0.6 after it or 0.45 to 0.65 before it, 0.9 short of the tip. Beside a flag 1.15 after the stem, if at least 1.2 of the slur is left there.
- At a beam: 0.55 off; 0.35 off a beam between two staves, and there never steeper than 45 degrees.
- The line between the ends is never steeper than 45 degrees; the end nearer the notes moves out.
- In two voices the slur goes round the other voice only if its ends move by 2.0 or less.

### Shape

- Height of the control points: the larger of `0.65 + 0.08 x length` and `0.3 + 0.185 x length`, 2.8 at most. The curve reaches 3/4 of that. Weight as for ties; a dashed slur is a line as thin as a staff line.
- Between notes far apart in pitch the bow is lopsided: more at the outer end. (`plainBow`, `BOW_INNER`)
- Obstacles are heads, stems, beams, accidentals by their real outline, grace notes, ties and inner slurs, not staff lines. Clearance 0.8 or 0.5 where a modest bow gives it, else 0.45, and 0.2 to 0.25 near the ends. First the middle rises, up to `0.3 + 0.5 x length` (5.5 at most); only then an end moves.
- Over ties: 0.25 clear at the ends, 0.6 in the middle. Past a length of 30 it arches higher.

### Under and over marks

- A dot or tenuto at the end lies inside the slur.
- An accent or marcato: the slur starts inside it, between mark and head, 0.15 clear, if that leaves a clean way (a bow of 1.5 times its plain height at most, slope 0.7 at most, 1.5 of the slur left). It ends inside when it climbs to that note, outside when it is level or comes down. Without a clean way both ends go outside. Like figures on a line are treated alike. (`underStacks`, `likeSlurs`)

### Broken over two lines

- The first half ends at the last barline, the second starts after the signatures, each at least 1.0 long. The open end is level with the half's own note, 0.3 outside the staff at least, and 0.3 clear of ink in its last space.

## Articulations

`drawSystem.js`: `sideMarks`, `drawArticulations`, `markPlace`, `stackRoom`.

- **Order** from the head outward: dot or tenuto, then accent or marcato. All are centred on the column of the heads that are not displaced.
- **A dot or tenuto alone** stands at the head, inside the staff in the middle of a space. Outside the staff: tenuto 0.45 off the head, dot 0.6; 0.75 beside a stem; 0.65 (tenuto) and 0.6 (dot) at a beam. Never between two ledger lines.
- **Any stack with an accent or marcato** stands wholly outside the staff, 0.4 from ink, 0.15 between its marks. On a staff of one line that line is the edge.
- **Side**: the notehead side; marcato above. A marcato with a dot has the dot inside its wedge, unless `dotApart`.
- **Two voices**: marks stand at the heads, but on the stem side where the other voice is less than 3.5 away, or where the note lies beyond the staff on that side.
- **Far accents**: over a single stem that points away from a head 4.0 or more from the staff's edge on its side, the accent goes to the stem side. Notes under one beam act together, and no two notes share a side in a way that hides whose mark it is.
- **At a beam between two staves** marks stand on the head side.
- Sizes: accent 1.58 x 1.2, tenuto 1.15 x 0.14, dot 0.42, staccatissimo 0.5 x 0.92. (`metrics.js`)

## Fermatas, ornaments, breaths

`drawSystem.js`: `drawOrnaments`, `trillLine`, `drawBreaths`. `spacing.js`: `signX`.

- **Fermata**: 0.9 from its own head or stem, about 0.3 from other ink. Above, but below for the lower of two voices. Two voices on one beat share one. A fermata over a rest keeps 0.35 from the note before.
- A slur that passes over a fermata's note goes over the fermata where there is room for it; one that ends there bows higher.
- **Trill**: the line always begins with "tr", covers the trilled note and what is tied to it, and ends 0.4 to 1.4 before the next ink. Its accidental stands before the sign, at 0.65 of its size, 0.4 clear.
- A grace note in parentheses at a trill names the other note and stands right after the trilled one.
- **Breath mark**: 0.45 above the staff, at the end of the note's time: 0.6 before the next ink, 1.0 before a barline. With much room it stands midway, but no farther than 2.0 from the next ink.
- **Caesura**: 0.6 before the next ink or barline.
- **Harmonic diamonds, string letters, finger numbers**: centred on their note, 0.6 from its ink. The diamond of a beamed note without a stem stands at its head, below the beam, if there is room; a slur there goes round the end of the beam. Letters below stand in a row, 3.5 deeper than usual at most.

## Dynamics and hairpins

`drawSystem.js`: `dynamicLine`, `shareHeights`, `spreadDynamics`, `fitHairpins`, `drawDynamics`. `ScoreRenderer.js`: `pairHairpins`, `breakHairpins`, `pairWords`.

### Height

- The middle of a dynamic or hairpin lies 2.5 under the staff, farther out where ink is in the way: 1.0 clear, 0.5 at the lowest spot if that keeps other marks higher.
- Marks less than 8.0 apart are one gesture and level.
- Gestures of one line share a height while none sinks more than 1.5 for the others: 3.0 in the same bar or less than 12.0 apart, 1.0 across a whole bar of rest. Else the row steps, as seldom as possible.
- A dynamic steps aside by 1.0 at most (and 0.4 for white) if that spares it more than 2.5.

### Across

- A dynamic is centred on the head of its note, 0.2 from barlines; two dynamics stand 0.8 apart, those of one beat close together with an accent (sfz) before the level.
- The first of two gives way to the left by 1.0 at most, then the second to the right; the bar gets the width for the rest.
- `n` (niente) is a letter centred on the line; its hairpin reaches it.

### Hairpins

- Opening 1.5, up to 4.8 where a word or dynamic stands in it. Least length 2.5, also for a piece at a line break.
- 0.8 after a dynamic, 1.0 before one, 0.6 between two hairpins; 0.5 and 0.6 to dynamics where room is short.
- With `atEnd` the hairpin ends 0.5 before the barline; without, it runs on to the note.
- Broken over two lines, the open ends show how far it has come. A piece shorter than 0.1 beat is not drawn.
- Without a stop it ends at the next dynamic or hairpin, after 4 beats at most.
- A dynamic near an end (a sixth of the hairpin's time, 0.25 to 1 beat) is the one it starts from or leads to; others stand in its opening.

### Words on the line

- "sub.", "più", "meno", "poco" right before a dynamic stand 0.6 before it on its baseline. "cresc.", "dim." and their dashes lie on the line of the dynamics; "molto" and short words at a hairpin stand in its opening. "sempre" stays outside. (`texts.js`)
- Dashes without a word, within 1.5 beats after a dynamic, lie on its line.

### Between two staves of one instrument

- Marks of both hands share the space: one place, levelled together. Marks above go over the upper staff.
- At a beam between the staves a dynamic stands 0.5 under it, or before its first stem, up to 4.0 to the left. A hairpin gives up 1.5 at each end for a stem. If nothing fits without opening the staves past 8.0, the marks go under the lower staff together. (`leaveCrossBeams`)

## Texts

`drawSystem.js`: `drawTexts`, `textRows`, `lineUp`, `placeRow`, `headings`. `texts.js`: `layerOf`. `tempoText.js`.

### Layers

From the staff outward: a sign of one note (asterisk), how to play, an aside in brackets or "ad lib.", boxed words, dashed lines, tempo, headings (bold, `system` or `directive`), a quotation, rehearsal letters and segno or coda. Within a layer texts read from the top down.

### Distances

- Above: baseline 1.5 over the staff, ink 0.8 clear of notes and marks. Below: letters 1.0 from the staff, 0.8 from ink. Letters keep 0.4 to the ink of the next note at their height.
- Rehearsal letters: the frame 1.5 from the staff, 0.28 of the type (1.0 at least) round the letter. Other boxes: 0.5.
- Lines of one text: 2.0 apart at the usual size of 1.75, growing with the type.
- No text goes past 0.5 before the last barline of a line; it moves left.
- A text in a bar of rest, or between staves whose barlines are joined, asks its bar for its width: 1.5 times the usual gaps at most. In the last bar of a line all texts do.

### Where a text begins

- Metronome marks, metric modulations and rehearsal letters: at the time signature if the bar prints one, else at the first note. So do tempo words and headings that share that beat.
- All others: at the left edge of the note on their beat (from 0.26 beat before it to 0.35 after it).
- Copies of a mark on several staves (1.1 beats apart at most) stand under each other. The same mark twice on one staff and beat is printed once.

### One line

- Tempo marks and headings of one bar, or less than 2.0 apart across a barline, share a baseline. The later one gives way up to 2.0 to the right. Gap 1.5, down to 0.6 inside a bar.
- A word up to 1.5 beats after a metronome mark (a heading: 4) stands behind it on the same line; a word on exactly its beat stands over it. "a tempo" stands behind it, and a metronome mark 2.5 behind a metric modulation.
- **Dashes** lie 0.45 above the baseline of their word, from 0.8 after it to 0.8 before the next, 0.6 clear of ink, 1.0 of words they pass over, 2.0 of other dashes and octave lines. Without 1.0 of room there are none.
- Dashes go on with a word of change ("accel.", "rit.") before any other. Dashes that start within 2 beats after the last ones continue them.

### Type

- Size from the song, 1.1 to 6; 1.75 without one. Metronome numbers and tempo words 2.0, rehearsal letters 2.2 bold.
- The note of a metronome mark is 1.3 x the size of its number tall, or 1.02 x `noteSize`.

### Boxes and heavy lines

- A solid line above and one below the same notes are a closed box, 0.35 thick, 0.5 clear of the ink inside and 2.0 past the staff.
- A solid line that goes on from a box or runs over a staff without lines is a duration line, 0.35 thick, on the middle line. It opens 0.5 round signs, and 0.8 round the name of a mode ("D Dorian") that stands on it.
- A thin solid line from one note to the next is a bend, drawn like a glissando; one after which a rest follows falls by 2.0. Other solid lines of 0.25 beat or less are not drawn.

## Octave lines and pedal

`drawSystem.js`: `drawOttavas`, `ottavaSpan`, `drawPedals`. `ScoreRenderer.js`: `pairPedals`.

- **Octave line**: from the left edge of the first head it covers to 0.5 past the last, 0.5 before the next ink, 0.3 before the barline; 0.8 clear of the ink it passes. On later systems the figure stands in brackets.
- The line stands next to the notes, inside dynamics and texts. Only between and under the staves of a keyboard it stands outside the dynamics.
- An octave line moves only the notes of its own staff's voices, not those that cross over.
- **Pedal**: one row for each instrument, under its lowest staff, whichever staff the signs are written for, 0.8 under other ink and never higher than the dynamics beside it. From Ped. to release all is level; the row steps like the line of the dynamics.
- Signs stand 0.5 apart: a release gives way up to 1.5 to the left, then the next sign to the right.
- "sempre", "simile", "ad lib.", "sustain" and "until ..." within 4 beats after a pedal sign stand behind it on its line.
- A solid bracket below with both hooks up is a pedal bracket. Equal signs of two hands on one beat are printed once.

## Tuplets

`drawSystem.js`: `findTuplets`, `drawTuplets`, `bracketRise`, `crossNumber`.

- Numbers are bold italic, 1.1 tall.
- **Whole group under one beam**: the number alone, 0.45 from the beam, centred over the heads. Inside a slur if that is 4.0 long and its ends are 1.75 away, else outside.
- **Otherwise** a bracket: 0.6 from ink, 1.0 from the staff, hooks 0.5, 0.35 of white on both sides of the number.
- The bracket climbs like the outer heads of its first and last note: 10 degrees and 1.5 at most. It is level at a rest, at a note of the other staff, and where the end stems on its side only just reach the middle line.
- **Side**: the voice's, else that of most stems; as many up as down: the song's `side`, else the first stem's.
- Voices that share number, length and more than half of the time print it once. Two nested tuplets with one number over the same notes print the outer one.
- A number with neither beam nor bracket stands at the slur that covers just its notes.

## Grace notes

`spacing.js`: `graceRun`. `drawSystem.js`: `drawGraces`, `graceSlur`, `graceAnchors`.

- Size 0.62 (before a cue x 0.75), beams 0.6. Stems up, in the lower of two voices down.
- 0.55 from ink to ink, 0.85 after a flag. The run ends just before the main note, a closing run (`graceAfter`) just before the end of the note's time.
- The slash rises 0.75 from 0.26 left to 0.9 right of the stem.
- Slur from a grace: below, 0.8 off its head and 0.55 off the note's; above, 0.25 over the grace's stem tip. Clear of everything by 0.3.
- Marks on grace notes follow the rules for articulations, at the size of the grace.

## Glissandi and rolled chords

`drawSystem.js`: `drawGliss`, `glissText`, `drawArpeggio`. `ScoreRenderer.js`: `pairGlisses`.

- A glissando goes from 0.35 after the first head or its dot to 0.35 before the next head or its accidental, in a straight line from head to head. Its notes stand far enough apart for 1.5 of it, 2.5 on a new line.
- Signatures in its way interrupt it, 0.5 clear.
- Words stand along it, 1.3 in size, 0.4 above. "gliss." alone is left out where it is longer than the line.
- A glissando that starts and stops on one note is a fall: 2.0 down, 3.0 wide (1.5 where room is short).
- The wave of a rolled chord stands 0.7 left of all ink on the staves it covers and reaches past the outer heads.

## Lyrics

`lyrics.js`; `drawSystem.js`: `drawLyrics`.

- Type 2.0, verses 1.1 times that apart, the first line clear of all ink under the staff.
- A syllable is centred under its note; one that is held begins at the note's left edge. Syllables stand 0.5 em apart.
- The line after a held syllable is 0.15 thick, from 0.3 after the word to the right edge of the last head, 0.5 before the next word. Shorter than 0.8 it is left out.
- Hyphens stand in the gap between two syllables, more of them in a wide gap.

## Signatures and barlines

`spacing.js`: `signatureWidth`, `keyRow`. `drawSystem.js`: `drawKey`, `drawTime`, `drawBarlines`, `largeTimeStaves`. `model.js`: `buildModel`, `showClefs`.

- **Distances**: 1.0 before every clef, key and time signature, 0.6 after the last on top of the barline's 1.4. A clef change inside a bar stands 1.0 before its note.
- **Columns at a line start**: the widest clef and key among the printed staves decide.
- **Key**: signs 1.125 (sharp), 1.0 (flat) and 0.95 (natural) apart. Naturals cancel the signs that disappear, and all old ones between sharps and flats, into an empty key and where the mode changes; with `keyCancel: 'empty'` only the empty key has them.
- **Time**: a staff prints a signature where its own meter changes or is written another way, not where it is repeated.
- **Large time signatures** stand on the staff with `largeTime`, or the first of each outer bracketed family, centred on it. Dynamics and hairpins go below the figures.
- **At a line end** a change of key or time on the next line is announced after the barline, by every staff that has lines there.
- **Barlines** run through a group that joins them. `none`, `short`, `tick`, `dashed` and `dotted` may belong to single staves and then break that line. Short barlines, and those on one line, are 2.0 tall. White between two lines: double 0.24, final 0.4. Dashes 0.75 and gaps 0.75.
- **Weights**: staff, stem, barline, ledger line and hairpin 0.146, heavy barline 0.5, or `lineWidths` of the song. On screen no line is thinner than 0.6 device pixels, nor for that reason thicker than 0.25.
- **Bar numbers**: at a line start 1.67 in size, 1.8 above the staff. With `measureNumbers` in the song every bar has one, 2.67 in size, centred on its music, in one row 6 above or 7 below the system.
- **Endings** stand above the top staff; `stop` closes them with a hook, `discontinue` does not.

## Page, reflow, printing

`ScoreRenderer.js`: `fit`, `plan`, `drawLine`, `stack`, `render`. `ScoreView.js`, `printLines.js`, `titles.js`, `footnotes.js`.

- **Size.** `scale: 1` is a staff of 7 mm. A bar wider than the page, its columns as close as they can stand, shrinks the whole score to `minScale` (0.75) at most; past that only its own line shrinks.
- **Title block.** Title 4.7 (smaller if too wide), subtitle 3.5, names 2.3; title and names bold unless `titleBold: false`. Names begin beside the subtitle if they stay 2.0 clear of it. The title of a movement stands over its line, 2.5 above the highest ink.
- **Footnotes.** 2.0 under the ink of the last system with their mark, 0.6 between two.
- **Reflow.** A small score is drawn again on every frame of a change of width; one that took 24 ms or more scales with the page and is drawn again 90 ms after the change pauses.
- **Large scores.** Lines are planned at once and drawn when they are needed. They enter the page within one window height of the window, up to two ahead of fast scrolling, and leave it beyond three. Until a line is drawn its height is an estimate; the bar at the top of the window stays where it is.
- **Any line can be drawn alone and in any order.** So nothing in `SystemDrawer` may depend on another line being drawn before; what lines share is settled in `plan()` (`shareSpanners`, `breakHairpins`).
- **Printing.** From `beforeprint` to `afterprint` each line, with its footnotes, is an SVG of its own that no page break cuts. A line higher than a page is made smaller (97vh). The title belongs to the first line. A large score puts all its lines in the page first.
- **Listeners** on the window hold a score weakly (`listen.js`), so one that is dropped without `destroy()` can be collected.

## May still change

These are under review; the rules above describe what the code does now.

- **Accents and tenutos in two-voice bars**: at the heads, on the stem side where the other voice is near.
- **Slur inside or outside an accent**: inside at the start and at the end of a climb, else outside.
- **Level rows of dynamics**: gestures share a height within 1.5 (3.0 when near), else the row steps.
- **Dynamics at a beam between two staves**: under the beam or left of its first stem, else under the lower staff.
- **Slant of short slides**: from head to head, so nearly flat for a step.
- **Signatures after a final barline**: printed as after any other barline, also as an announcement at a line end.
- **Beam between the heads of a wide two-note leap**: not done; the beam lies outside both heads.
- **Dynamics and 8va lines above the staff**: the line stands next to the notes, dynamics outside it.
- **Empty staves**: a staff with hidden rests only is printed, unless `hideEmptyStaves` or `extraStaff` takes it away.
- **Words at a barline**: they may cross an inner barline and are not moved left of their note for it.
