/**
 * Printing. A browser cuts through an SVG where a page ends, and paints all of it again
 * for every page that it is on, which takes minutes for a large score. So while the page
 * prints, every line of music stands in an SVG of its own.
 */
import { sizeAttributes } from './svgText.js';

// A line that is higher than the page gets smaller. Some room is left for the margin above the first one, or a blank page would come before it.
const FIT = '@media print { .score-lines > svg { max-height: 97vh } }';
const INK = 4; // units that ink may reach past the extent of a line, which the end of a page would cut off
const PLACE = { position: 'static', float: 'none', minHeight: 0, margin: 0, padding: 0, border: 0 }; // a rule of the page for its SVGs places the score, not every line
const LOOK = ['color', 'fill', 'font-family', 'font-style', 'font-weight', 'letter-spacing']; // what the drawing takes from its SVG; `color` first, as `fill` follows it

/** Puts the rule in force, also where the page allows no <style> (Content-Security-Policy). Returns what ends that. */
function addRule(box, root, view) {
  const { CSSStyleSheet: Sheet } = view || {};
  if (root.adoptedStyleSheets && Sheet && Sheet.prototype.replaceSync) {
    const sheet = new Sheet();
    sheet.replaceSync(FIT);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    return () => { root.adoptedStyleSheets = [...root.adoptedStyleSheets].filter((other) => other !== sheet); };
  }
  const style = box.ownerDocument.createElement('style');
  style.textContent = FIT;
  box.prepend(style);
  return () => {};
}

/**
 * The lines look as the page's rules for the SVG itself (`#score > svg`) make it look, on paper too. Only what
 * differs is set, so that everything else goes on following the page. Returns what ends that.
 */
function followLook(svg, own, view) {
  if (!view) return () => {};
  const follow = () => {
    for (const name of LOOK) {
      own.forEach((one) => one.style.removeProperty(name));
      const value = view.getComputedStyle(svg).getPropertyValue(name);
      if (value !== view.getComputedStyle(own[0]).getPropertyValue(name)) own.forEach((one) => one.style.setProperty(name, value));
    }
  };
  follow();
  const paper = view.matchMedia && view.matchMedia('print');
  if (!paper) return () => {};
  paper.addEventListener('change', follow); // comes after `beforeprint`
  return () => paper.removeEventListener('change', follow);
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
    const size = { width: right * k, height: (foot - top) * k, viewBox: `0 ${top} ${right} ${foot - top}` };
    for (const [name, value] of Object.entries(sizeAttributes(size))) one.setAttribute(name, value);
    Object.assign(one.style, PLACE, { overflow: 'visible', breakInside: 'avoid', marginBottom: last ? 0 : `${((topOf(i + 1) - foot) / right) * 100}%` });
    one.append(...nodes.slice(i ? starts[i] : 0, starts[i + 1]));
    return one;
  });
  const { display } = svg.style;
  svg.style.setProperty('display', 'none', 'important');
  const { defaultView } = svg.ownerDocument;
  const box = svg.ownerDocument.createElement('div'); // the page may set the SVG in a grid or a flex box, or on top of what is there
  box.className = 'score-lines';
  box.style.width = '100%';
  box.append(...own);
  svg.after(box);
  const dropRule = addRule(box, svg.getRootNode(), defaultView);
  const endLook = followLook(svg, own, defaultView);
  return () => {
    svg.append(...nodes);
    svg.style.display = display;
    box.remove();
    dropRule();
    endLook();
  };
}
