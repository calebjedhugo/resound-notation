/** The titles over the music: the title block of a song, and the title of a movement. */
import { SP, textWidth } from './metrics.js';

// Type in staff spaces, and from line to line: under the one before, and over the next one
export const TITLE_SIZE = 4.7;
export const SUBTITLE_SIZE = 3.5;
const NAME_SIZE = 2.3;
const [UNDER, OVER] = [0.25, 0.95]; // em
const TOP = 0.08; // em, over the title
const MUSIC = 2.5 * SP; // from the last line to the music
const APART = 2 * SP; // between two texts on one line
const EDGE = 6;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const linesOf = (text) => (text ? String(text).split('\n') : []);

/** Texts set line by line, each as large as its type, or as the width lets it be. */
function setter(width) {
  const parts = [];
  /** Lines of one kind under `from`, a baseline and the size of the type there. Returns the same for the last of them. */
  const set = (lines, { size, bold, name, anchor = 'middle', from }) => lines.reduce((last, text) => {
    const fit = Math.min(size * SP, (size * SP * (width - 40)) / textWidth(text, size * SP, { bold }));
    const y = last.y + UNDER * last.fit + OVER * fit;
    const x = { start: EDGE, middle: width / 2, end: width - EDGE }[anchor];
    parts.push(`<text class="${name}" x="${Math.round(x)}" y="${Math.round(y)}" font-size="${Math.round(fit)}"${bold ? ' font-weight="bold"' : ''} text-anchor="${anchor}">${esc(text)}</text>`);
    return { y, fit };
  }, from);
  return { parts, set };
}

const widest = (lines, size, bold) => Math.max(0, ...lines.map((l) => textWidth(l, size * SP, { bold })));

/**
 * Title and subtitle in the middle, the composer and the arranger at the right, the
 * lyricist at the left. The names begin beside the subtitle if there is room, else below it.
 * @returns {{ svg: string, height: number }} with the distance to the music; no height if there is nothing to print
 */
export function titleBlock(song, width) {
  const { title, subtitle, composer, arranger, lyricist, titleBold: bold = true, subtitleSize = SUBTITLE_SIZE } = song;
  const [subtitles, left] = [linesOf(subtitle), linesOf(lyricist)];
  const right = [...linesOf(composer), ...linesOf(arranger && (/^\s*arr(\.|\s|ang)/i.test(arranger) ? arranger : `arr. ${arranger}`))];
  if (!title && !subtitle && !left.length && !right.length) return { svg: '', height: 0 };
  const { parts, set } = setter(width);
  const under = set(linesOf(title), { size: TITLE_SIZE, bold, name: 'title', from: { y: TOP * TITLE_SIZE * SP, fit: 0 } });
  const last = set(subtitles, { size: subtitleSize, name: 'subtitle', from: under });
  const [atLeft, atRight] = [left, right].map((lines) => widest(lines, NAME_SIZE, bold));
  const room = width / 2 - widest(subtitles, subtitleSize) / 2 - EDGE - APART;
  const beside = subtitles.length > 0 && Math.max(atLeft, atRight) <= room;
  // Beside the subtitle they stand on its first line.
  const from = beside ? { y: under.y + UNDER * under.fit + OVER * (subtitleSize - NAME_SIZE) * SP, fit: 0 } : last;
  const names = { size: NAME_SIZE, bold, from };
  const poet = set(left, { ...names, name: 'lyricist', anchor: 'start' });
  const crossing = left.length > 0 && atLeft + atRight + APART > width - 2 * EDGE;
  const maker = set(right, { ...names, name: 'composer', anchor: 'end', from: crossing ? poet : from });
  return { svg: parts.join(''), height: Math.max(last.y, poet.y, maker.y) + MUSIC };
}

/** The title of a movement in the middle of its line, its foot at y = 0. Returns its height too. */
export function movementTitle(title, width) {
  const { parts, set } = setter(width);
  const { y } = set(linesOf(title), { size: SUBTITLE_SIZE, name: 'subtitle', from: { y: 0, fit: 0 } });
  return { svg: `<g transform="translate(0 ${-Math.round(y + MUSIC)})">${parts.join('')}</g>`, height: y + MUSIC };
}
