# resound-notation

SVG music notation renderer extracted from the [Resound](https://github.com/calebjedhugo/resound-fe) game. Pure browser/jsdom rendering — no audio, no game state, no DOM framework.

## Install

```bash
npm install resound-notation
```

## Usage

The package is shipped as ESM with subpath exports. Import what you need:

```js
import { NotationRenderer } from 'resound-notation';
// or
import { NotationRenderer } from 'resound-notation/NotationRenderer';
import { createNote } from 'resound-notation/components/Note';
import { pitchToStaffY } from 'resound-notation/lib/notePositions';
```

Render a phrase into an existing container:

```js
const container = document.querySelector('#score');
const renderer = new NotationRenderer({ container });
renderer.render([
  { pitch: 'C4', length: '1/4' },
  { pitch: 'E4', length: '1/4' },
  { pitch: 'G4', length: '1/2' },
]);
```

`NotationRenderer` also runs containerless (returns the SVG element) when `container` is omitted.

Changing meter mid-piece: put a `{ timeSignature: [beats, beatType] }` marker
at the measure boundary where the new meter starts (every voice, same beats).
The voice-level `timeSignature` is the opening meter. See
`SPEC-time-signature-changes.md`.

```js
renderer.render({
  timeSignature: [5, 4],
  notes: [
    { pitch: 'D5', length: '1/1' }, { pitch: 'E5', length: '1/4' },
    { timeSignature: [6, 4] },
    { pitch: 'F5', length: '1/1', dotted: true },
  ],
});
```

## Full scores and MusicXML

```js
import { ScoreRenderer } from 'resound-notation/ScoreRenderer';
import { importMusicXml } from 'resound-notation/importMusicXml';

const { song, report } = importMusicXml(xmlText); // uncompressed .musicxml
const score = new ScoreRenderer({ container, scale: 1 });
score.render(song); // follows the container's width from here on
score.destroy(); // when the score is taken out of the page
```

When the page prints, no line of music is cut in two by the end of a page: `render()` gives each line an SVG of its own from `beforeprint` to `afterprint`, and a line higher than the page is made smaller to fit. They stand in a `div.score-lines` beside the hidden SVG and take their color and font from it; other rules of your page for the SVG itself, such as `#score > svg`, do not reach them.

`report.gaps` lists anything the file has that the format cannot hold. Options: `width`, `scale`, `multiMeasureRests` (parts), `hideEmptyStaves` (scores), `measureNumbers`, `title`, `minScale`, `lineBreaks` (fixed line starts). `toSvg(song, width)` needs no DOM. Format: `SPEC-score-format.md`.

### Large scores

A score of more than 4000 notes and rests, which would take about half a second to redraw, keeps only the lines near the window in the page. The others are drawn when the browser has time and come in as the reader scrolls (the window or an element around the container). A change of width keeps the bar at the top of the window in place, and printing gets the whole score. `virtualize: true` or `false` decides it yourself; `layout()` and `toSvg()` are always complete; right after `render()` they take about twice as long, as they first draw the lines that still wait.

```js
const score = new ScoreRenderer({
  container,
  onLines: ({ added, removed }) => { /* g.system elements, with data-start-measure and data-end-measure; one that comes back is new */ },
});
const line = score.showBar(120, { block: 'center' }); // 0-based; scrolls there, returns its g.system
```

`showBar()` takes the options of `scrollIntoView()`; by default it moves only if the line does not show. Both work for small scores too, so one code path does. Handle clicks on the container, not on single notes. Find-in-page, text selection and screen readers reach only the lines that are in the page; `virtualize: false` gives them all.

Use `NotationRenderer` for interactive snippets, polymetric voices and hymns; `ScoreRenderer` for anything with several instruments, or with mid-piece clef and key changes.

## Subpath exports

| Path                                | What it gives you                                             |
| ----------------------------------- | ------------------------------------------------------------- |
| `resound-notation`                  | `NotationRenderer` (re-exported from the root)                |
| `resound-notation/NotationRenderer` | `NotationRenderer` directly                                   |
| `resound-notation/components/*`     | Individual SVG primitives (`Note`, `Clef`, `BarLine`, etc.)   |
| `resound-notation/lib/*`            | Pure helpers (`notePositions`, `keySignatures`, `beaming`, …) |

## Coordinate system gotcha

Staff lines sit at `y = 10, 30, 50, 70, 90` (spacing 20, `STAFF_TOP_OFFSET = 10`). All components have that offset baked into their coordinates. **Apply `STAFF_TOP_OFFSET` only to the `.staff-lines` element — never to a parent group.** Doing so produces a double-offset bug. The renderer pins this with a regression test.

## Consumer Jest config

`resound-notation` ships ESM. If your consumer uses Jest with babel-jest, allow it to transform this package:

```js
// jest.config.{js,mjs}
export default {
  transformIgnorePatterns: ['/node_modules/(?!(resound-notation)/)'],
};
```

DOM-touching tests need jsdom: either set `testEnvironment: 'jsdom'` globally or add `/** @jest-environment jsdom */` to individual files.

## Develop

```bash
npm test            # 925 jest tests across 51 suites (jsdom)
npm run build       # babel CLI per-file → dist/, then tsc emits .d.ts
```

## Release

```bash
npm version patch    # bumps package.json + creates v* tag
git push --follow-tags
```

The tag push triggers `.github/workflows/release.yml`, which runs the suite, builds, verifies the tag matches `package.json`, and publishes. Requires an `NPM_TOKEN` automation token configured in repo secrets.

## License

ISC
