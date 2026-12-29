/**
 * What the first page of a file prints over the music (<credit>): title, subtitle and
 * names; and the titles of later movements. The <work> and <identification> of a file
 * are data about it, which may name another title than the page does.
 */
import { textWidth } from '../score/metrics.js';
import { TITLE_SIZE, SUBTITLE_SIZE } from '../score/titles.js';

export const TITLE = 2.6; // staff spaces: type so large is a title
const TENTHS = 10; // to a staff space
const OFF_MIDDLE = 0.05; // of the width of the page
const ARRANGER = /^\s*arr(\.|\s|ang)/i;

const sizeOf = (c) => c.runs[0].size || 2;
const lines = (list) => [...new Set(list.flatMap((c) => c.words.split('\n')).map((l) => l.trim()).filter(Boolean))].join('\n');

/** Whether a credit is in the middle of its page. A title may have been put there by hand; its width is an estimate. */
function inMiddle(c, sheet) {
  if (c.align !== 'center' && sizeOf(c) < TITLE) return false;
  const width = Math.max(...c.words.split('\n').map((l) => textWidth(l, sizeOf(c) * TENTHS)));
  const centre = c.x + { left: width / 2, center: 0, right: -width / 2 }[c.align];
  return [sheet.left + sheet.right, sheet.width].some((w) => Math.abs(centre - w / 2) < sheet.width * OFF_MIDDLE);
}

/**
 * The credits over the first staff: the title in the middle, the subtitle below it, the
 * composer and the arranger at the right, the poet opposite them. Where a program says
 * what a credit is, that counts.
 * @returns {{ song: Object, used: Object[] }} the fields of the song, and the credits they are from
 */
export function readTitleBlock(credits, sheet) {
  const over = credits.filter((c) => c.page === 1 && (c.type || (sheet && c.y > sheet.top - sheet.first)));
  const typed = (type) => over.filter((c) => c.type === type);
  const plain = sheet ? over.filter((c) => !c.type) : [];
  const middle = plain.filter((c) => inMiddle(c, sheet));
  const [title] = [...typed('title'), ...middle.filter((c) => sizeOf(c) >= TITLE).sort((a, b) => sizeOf(b) - sizeOf(a))];
  if (!title) return { song: {}, used: [] };
  const subtitles = [...typed('subtitle'), ...middle.filter((c) => c !== title && c.y < title.y)].sort((a, b) => b.y - a.y);
  const right = plain.filter((c) => c.align === 'right' && !middle.includes(c));
  const arrangers = [...typed('arranger'), ...right.filter((c) => ARRANGER.test(c.words))];
  const composers = [...typed('composer'), ...right.filter((c) => !ARRANGER.test(c.words))];
  const opposite = (c) => c.align === 'left' && c.x < sheet.width / 2 && [...composers, ...arrangers].some((o) => Math.abs(o.y - c.y) < TENTHS);
  const lyricists = [...typed('lyricist'), ...typed('poet'), ...plain.filter((c) => !middle.includes(c) && opposite(c))];
  // Large scores have titles in larger type: the subtitle keeps its size beside the title.
  const [large, small] = [title, subtitles[0]].map((c) => c && c.runs[0].size);
  const subtitleSize = large && small ? Math.round((small / large) * TITLE_SIZE * 10) / 10 : SUBTITLE_SIZE;
  const fields = { title: lines([title]), subtitle: lines(subtitles), composer: lines(composers), arranger: lines(arrangers), lyricist: lines(lyricists) };
  return {
    song: {
      ...Object.fromEntries(Object.entries(fields).filter(([, words]) => words)),
      ...(title.light ? { titleBold: false } : {}),
      ...(subtitleSize !== SUBTITLE_SIZE ? { subtitleSize } : {}),
    },
    used: [title, ...subtitles, ...composers, ...arrangers, ...lyricists],
  };
}

/** Whether a credit is the title of a movement: a line in the middle, over the music of a page and in the type of a title. */
export const isMovement = (c, sheet) => sizeOf(c) >= TITLE && !c.type && inMiddle(c, sheet);
