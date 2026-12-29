/**
 * Printing. A browser cuts through an SVG where a page ends, and paints all of it again
 * for every page that it is on, which takes minutes for a large score. So while the page
 * prints, every line of music stands in an SVG of its own.
 */
import { sizeAttributes } from './svgText.js';

// A line that is higher than the page gets smaller. Some room is left for the margin above the first one, or a blank page would come before it.
const FIT = '@media print { .score-lines > svg { max-height: 97vh } }';

/**
 * Moves the lines out of the SVG of the score, each to one of its own, which look the same on the screen.
 * @param {SVGSVGElement} svg
 * @param {Array<{top: number, foot: number}>} lines - the extent of each `g.system` with its footnotes, in the units of the SVG
 * @returns {() => void} puts them back
 */
export function splitLines(svg, lines) {
  const [right, height] = svg.getAttribute('viewBox').split(' ').slice(2).map(Number);
  const k = svg.getAttribute('width') / right;
  const box = document.createElement('div');
  box.className = 'score-lines';
  box.style.width = '100%';
  const style = document.createElement('style');
  style.textContent = FIT;
  box.append(style);
  const nodes = [...svg.children].slice(1); // without the glyphs, which all lines go on using
  const starts = nodes.flatMap((node, i) => (node.matches('.system') ? [i] : []));
  lines.forEach((line, i) => {
    const next = lines[i + 1];
    const from = i ? line.top : 0; // the title belongs to the first line
    const foot = next ? line.foot : height;
    const own = svg.cloneNode(false);
    const size = { width: right * k, height: (foot - from) * k, viewBox: `0 ${from} ${right} ${foot - from}` };
    for (const [name, value] of Object.entries(sizeAttributes(size))) own.setAttribute(name, value);
    Object.assign(own.style, { overflow: 'visible', breakInside: 'avoid', marginBottom: next ? `${((next.top - foot) / right) * 100}%` : 0 });
    own.append(...nodes.slice(i ? starts[i] : 0, starts[i + 1]));
    box.append(own);
  });
  const { display } = svg.style;
  svg.style.display = 'none';
  svg.after(box);
  return () => {
    svg.append(...nodes);
    svg.style.display = display;
    box.remove();
  };
}
