/**
 * Printing. A browser cuts through an SVG where a page ends, and paints all of it again
 * for every page that it is on, which takes minutes for a large score. So while the page
 * prints, every line of music stands in an SVG of its own.
 */
import { sizeAttributes } from './svgText.js';

// A line that is higher than the page gets smaller. Some room is left for the margin above the first one, or a blank page would come before it.
const FIT = '@media print { .score-line { max-height: 97vh } }';
const INK = 4; // units that ink may reach past the extent of a line, which the end of a page would cut off

/** Puts the rule in force, also where the page allows no <style> (Content-Security-Policy). Returns what ends that. */
function addRule(svg) {
  const root = svg.getRootNode();
  const { CSSStyleSheet: Sheet } = svg.ownerDocument.defaultView || {};
  if (root.adoptedStyleSheets && Sheet && Sheet.prototype.replaceSync) {
    const sheet = new Sheet();
    sheet.replaceSync(FIT);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    return () => { root.adoptedStyleSheets = [...root.adoptedStyleSheets].filter((other) => other !== sheet); };
  }
  const style = svg.ownerDocument.createElement('style');
  style.textContent = FIT;
  svg.after(style);
  return () => style.remove();
}

/** What holds the lines in a flex container, which would set them side by side. Elsewhere they stand beside the SVG, where the page's own `> svg` rules find them. */
function boxFor(svg) {
  const { defaultView } = svg.ownerDocument;
  if (!defaultView || !/flex/.test(defaultView.getComputedStyle(svg.parentNode).display)) return null;
  const box = svg.ownerDocument.createElement('div');
  box.style.width = '100%';
  return box;
}

/**
 * Moves the lines out of the SVG of the score, each to one of its own, which look the same on the screen.
 * @param {SVGSVGElement} svg - in its container
 * @param {Array<{top: number, foot: number}>} lines - the extent of each `g.system` with its footnotes, in the units of the SVG
 * @returns {() => void} puts them back
 */
export function splitLines(svg, lines) {
  const [right, height] = svg.getAttribute('viewBox').split(' ').slice(2).map(Number);
  const k = svg.getAttribute('width') / right;
  const nodes = [...svg.children].slice(1); // without the glyphs, which all lines go on using
  const starts = nodes.flatMap((node, i) => (node.matches('.system') ? [i] : []));
  const topOf = (i) => (i ? lines[i].top - INK : 0); // the title belongs to the first line
  const own = lines.map((line, i) => {
    const last = i === lines.length - 1;
    const top = topOf(i);
    const foot = last ? height : line.foot + INK;
    const one = svg.cloneNode(false);
    one.removeAttribute('id');
    one.classList.add('score-line');
    const size = { width: right * k, height: (foot - top) * k, viewBox: `0 ${top} ${right} ${foot - top}` };
    for (const [name, value] of Object.entries(sizeAttributes(size))) one.setAttribute(name, value);
    Object.assign(one.style, { overflow: 'visible', breakInside: 'avoid', marginBottom: last ? 0 : `${((topOf(i + 1) - foot) / right) * 100}%` });
    one.append(...nodes.slice(i ? starts[i] : 0, starts[i + 1]));
    return one;
  });
  const { display } = svg.style;
  svg.style.setProperty('display', 'none', 'important');
  const box = boxFor(svg);
  if (box) box.append(...own);
  const added = box ? [box] : own;
  svg.after(...added);
  const dropRule = addRule(svg);
  return () => {
    svg.append(...nodes);
    svg.style.display = display;
    added.forEach((element) => element.remove());
    dropRule();
  };
}
