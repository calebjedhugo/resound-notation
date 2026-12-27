/** The SVG around the lines of music, as text and as attributes. */
import { GLYPHS, FU } from './metrics.js';

export const FONT_STACK = "'Times New Roman', Times, 'Liberation Serif', serif";

export const sizeAttributes = ({ width, height, viewBox }) => ({ width: width.toFixed(2), height: height.toFixed(2), viewBox });

export function openSvg(size) {
  const { width, height, viewBox } = sizeAttributes(size);
  return `<svg xmlns="http://www.w3.org/2000/svg" class="notation score" width="${width}" height="${height}" viewBox="${viewBox}" fill="currentColor" font-weight="normal" font-style="normal" letter-spacing="0" font-family="${FONT_STACK}">`;
}

/** The glyphs that a drawing refers to. */
export const defsOf = (names) => [...names].map((n) => `<path id="rs-${n}" transform="scale(${FU} ${-FU})" d="${GLYPHS[n].d}"${GLYPHS[n].fillRule ? ` fill-rule="${GLYPHS[n].fillRule}"` : ''}/>`).join('');

/** Where a line of music stands, and each of its footnotes. */
export const transformsOf = ({ y, scale, notes }) => [
  `translate(2 ${Math.round(y)})${scale < 1 ? ` scale(${scale.toFixed(4)})` : ''}`,
  ...notes.map((note) => `translate(${Math.round(note.x) + 2} ${Math.round(note.y)})`),
];

/** One line of music and its footnotes. */
export function lineSvg(line) {
  const { sys, firstBar, lastBar, notes } = line;
  const [place, ...below] = transformsOf(line);
  return `<g class="system" data-start-measure="${firstBar}" data-end-measure="${lastBar}" transform="${place}">${sys.svg}</g>${notes.map(({ svg }, i) => `<g class="footnote" transform="${below[i]}">${svg}</g>`).join('')}`;
}
