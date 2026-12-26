/** Footnotes: what an asterisk in the music refers to, printed below the last line of music that has it. */
import { runsWidth } from './tempoText.js';
import { runsOf, wordsOf } from './texts.js';
import { SP } from './metrics.js';

const MARK = /^\s*(\*+)\s*/;
export const FOOTNOTE_AIR = { music: 2 * SP, note: 0.6 * SP }; // to what is over it
const LINE_AIR = 0.3 * SP;
const SIZE = 2; // staff spaces, where the song does not say

/** The mark of a footnote: the asterisks it says, or else those its text begins with. */
const markOf = (note) => note.mark || (MARK.exec(wordsOf(note)) || [])[1];
/** Does a text of the music have just this mark: one asterisk, and not two? */
const refersTo = (el, mark) => el.text !== undefined && (wordsOf(el).match(/\*+/g) || []).includes(mark);

/**
 * The bar, as the song counts them, under whose line a footnote goes: the last one
 * from `from` to `to` that has its mark, or else the last one of them.
 */
export function footnoteBar(note, model) {
  const { from = 0, to = Infinity } = note;
  const mark = markOf(note);
  const at = (b) => model.bars[b].songBar ?? b;
  const bars = model.bars.map((_, b) => b).filter((b) => at(b) >= from && at(b) <= to);
  const has = (b) => model.staves.some((s) => s.bars[b].markers.some((m) => refersTo(m.el, mark)));
  const bar = bars.filter(has).pop() ?? bars.pop();
  return bar === undefined ? at(model.bars.length - 1) : at(bar);
}

/** The runs without the asterisks they begin with. */
function withoutMark(runs) {
  const k = runs.findIndex((r) => !r.glyph && r.text.trim());
  return [{ ...runs[k], text: runs[k].text.replace(MARK, '') }, ...runs.slice(k + 1)];
}

/** The lines of a text, each a list of runs. */
function linesOf(runs) {
  const lines = [[]];
  for (const r of runs) {
    if (r.glyph) lines[lines.length - 1].push(r);
    else r.text.split(/\r?\n/).forEach((text, i) => { if (i) lines.push([]); lines[lines.length - 1].push({ ...r, text }); });
  }
  return lines;
}

/** One line of runs, broken between words so that every piece fits. */
function wrap(runs, room) {
  const words = runs.flatMap((r) => (r.glyph ? [r] : r.text.split(/(?<=\s)(?=\S)/).map((text) => ({ ...r, text }))));
  const lines = [[]];
  words.forEach((w, i) => {
    const line = lines[lines.length - 1];
    const fresh = i && /\s$/.test(words[i - 1].text || '');
    if (line.length && fresh && runsWidth([...line, w]) > room) lines.push([w]);
    else line.push(w);
  });
  return lines;
}

/**
 * A footnote no wider than `width`: its mark, and its text beside it. The
 * line breaks of the song stay where every line fits; else the text flows.
 * @param {(runs:Object[]) => {svg:string, h:number, low:number}} draw - sets one line of runs on y = 0
 * @returns {{ svg:string, h:number }} from y = 0 down
 */
export function footnoteBlock(note, width, draw) {
  const runs = runsOf(note).map((r) => (r.glyph ? r : { ...r, size: r.size ?? SIZE }));
  const mark = markOf(note);
  const { size, italic, bold } = runs.find((r) => !r.glyph) || { size: SIZE };
  const indent = mark ? runsWidth([{ text: `${mark} `, size, italic, bold }]) : 0;
  const text = MARK.test(wordsOf(note)) ? withoutMark(runs) : runs;
  const given = linesOf(text).map((l) => l.map((r, i) => (i || r.glyph ? r : { ...r, text: r.text.trimStart() }))).filter((l) => l.some((r) => r.glyph || r.text.trim()));
  const room = width - indent;
  const lines = given.every((l) => runsWidth(l) <= room) ? given : wrap(given.flatMap((l, i) => (i ? [{ text: ' ', size: l[0].size }, ...l] : l)), room);
  let y = 0;
  const svg = lines.map((l, i) => {
    const { svg: words, h, low } = draw(l);
    y += h - low;
    const row = `<g transform="translate(0 ${Math.round(y)})">${i || !mark ? '' : draw([{ text: mark, size, italic, bold }]).svg}<g transform="translate(${Math.round(indent)} 0)">${words}</g></g>`;
    y += low + LINE_AIR;
    return row;
  });
  return { svg: svg.join(''), h: y - LINE_AIR };
}
