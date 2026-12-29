# resound-notation — CLAUDE.md

Published npm package: SVG music notation. Two independent renderers and a MusicXML import.

| Read | For |
| --- | --- |
| `README.md` | usage and options |
| `SPEC.md`, `SPEC-*.md` | song format and rules of `NotationRenderer` |
| `SPEC-score-format.md` | every song field that `ScoreRenderer` reads |
| `ENGRAVING-RULES.md` | what `ScoreRenderer` draws, with the numbers. **Update it with every changed rule** |
| `CHANGELOG.md` | what users must know. **Add to "Unreleased" with every visible change** |

## Commands

```bash
npm test                                   # 3310 jest tests in 181 suites (jsdom), about 30 s. Keep them green
npx jest src/score/__tests__/slur-shape    # one topic
npm run build                              # empties dist/, babel per file (ESM), tsc for .d.ts
cd dev && npm install && npm run dev       # playground; score.html opens MusicXML files
```

## Architecture

### `src/score/`: `ScoreRenderer`, full scores

Draws SVG as text, without a DOM. The song passes through:

1. `model.js`: song → staves, bars, voices, beams, stems, accidentals
2. `ScoreRenderer.js`: pairs slurs, ties, hairpins, lines; `plan()` breaks lines, `drawLine()` draws one, `stack()` places them, `layout()` does all three
3. `spacing.js`: columns, minima, line breaks
4. `drawSystem.js` (the largest, ~6000 lines): `SystemDrawer`, one system; marks stack on the skyline of each staff

Helpers: `beamLine`, `tremolo`, `brackets`, `lyrics`, `texts`, `tempoText`, `titles`, `footnotes`, `svgText`, `metrics` (glyph sizes).

Only these touch the page:

- `ScoreView.js`: large scores (virtualization). Which lines are in the page, and where the window stands. Draws through the same `plan()`, `drawLine()`, `stack()`
- `printLines.js`: from `beforeprint` to `afterprint` each line is an SVG of its own
- `listen.js`: window listeners that do not keep a dropped score alive

Rules:

- **Lines may be drawn alone and in any order.** NEVER let one line's drawing depend on another's; settle shared things in `plan()`
- Units: 20 to a staff space (`SP`). A cue-size staff is laid out full size, then scaled (`useStaff`)
- Functions passed to `listen()` must not hold the score, so they are made outside its methods

### `src/musicxml/`: `importMusicXml`, no DOM

`xml.js` (parser), `importMusicXml.js`, `pageTexts.js` (texts placed on the page), `titleBlock.js`.

### `src/NotationRenderer.js`: snippets, hymns, polymeter

~5500 lines. `_renderSong()` places staves and breaks systems; `_renderSystem()` draws all of one system. Uses:

- `src/components/`: 29 SVG primitives (`create*`, `render*`), each returns an SVG element
- `src/lib/`: 21 pure helpers. `engravingDefaults.js` holds the shared sizes and imports nothing

### Shared

- `src/assets/glyphs.js` (NotationRenderer), `scoreGlyphs.js` (ScoreRenderer): Bravura outlines. Not exported
- `src/index.js` exports only `NotationRenderer`; the rest are subpath exports in `package.json`

## Rules

- **NEVER commit the owner's scores**, their names or parts of them: this repo is public. Try files go in `dev/scores/` (git-ignored)
- **Every relative import needs `.js`.** Without it jest passes and Node fails with `ERR_MODULE_NOT_FOUND`. No absolute imports
- **`components/*` and `lib/*` are public.** Removing or renaming an export there needs a major version, even if nothing here uses it. `src/assets/` and other files in `src/score/` are not public
- **Import `LINE_SPACING`, `MIDDLE_LINE_Y`, `STEM_LENGTH`, `STEM_THICKNESS`** from `lib/engravingDefaults.js`; don't declare them again
- **If the `.staff-lines` test on `STAFF_TOP_OFFSET` fails, fix the code, NEVER the test.** The offset belongs to `.staff-lines` only, not to a parent group
- **`dist/` stays one file per module**: a bundle would break the subpath exports
- **Two Babel modes** in `babel.config.cjs`: CommonJS for jest, ESM for the build. Keep both, and keep the file `.cjs`

## Gotchas

- Glyphs of `components/*` are `<use href="#smufl-N">`. `injectSmuflDefs()` writes their `<defs>` at the end of `render()`; a component used alone shows no glyph without them. Tests read the outlines with `smuflGlyphPaths` (`src/__tests__/helpers/testUtils.js`)
- `TOP_LINE_Y`/`BOTTOM_LINE_Y` are declared in `BarLine.js`, `RepeatBarline.js` and `LedgerLine.js`. If you unify them, change all of them and the renderer's `STAFF_TOP_OFFSET` at once
- In jsdom a container is 0 wide, so `ScoreRenderer.render()` lays out for 900 px unless you pass `width`

## Release

Publish by hand:

```bash
npm version <major|minor|patch>     # package.json, commit and v* tag
npm run build
npm login                           # if `npm whoami` fails
npm publish --access public --otp=<code>
npm view resound-notation version   # confirm
git push --follow-tags
```

- A publish without login fails with a misleading `E404`
- **Pushing a `v*` tag also starts `.github/workflows/release.yml`**, which tests, builds and publishes with the `NPM_TOKEN` secret. After a publish by hand its last step fails, as the version exists

## Unused public exports

Candidates for removal in a major version. Check the consumers before you delete one.

- No caller but tests: `justifySystem` (`lib/breakIntoSystems`), `pickupBeamOffset` (`lib/measureGrid`), `getTupletGroupBeats` (`lib/tuplets`), `createEllipse` (`lib/svgHelpers`)
- No caller at all: `_svgNs` (`components/OttavaBracket`), the re-export of `VALID_ARTICULATIONS` (`components/Articulation`)
- `lib/measureIntrinsicWidths` serves only the public `getIntrinsicWidths()`
- Unused here but used by a consumer, keep: `isValidKeySignature`, `CLEF_CONSTANTS`

## Consumers

- **`singHarmony2`** renders all its hymns in its own tests: the best visual regression check for `NotationRenderer`
- **`resound-fe`** imports `NotationRenderer`, `components/Note` and several `lib/*`

Run their suites before a release. With jest they need `transformIgnorePatterns: ['/node_modules/(?!(resound-notation)/)']`.
