/**
 * Texts that a file puts on the page and not at a note (<credit>): footnotes
 * and playing instructions. Titles, names and other page furniture stay out.
 */
import { child, childrenOf, childText } from './xml.js';
import { noteRoom } from '../lib/noteRoom.js';

const FOOTNOTE = /^(\*{1,2})\s*[^\s*]/;
const ASTERISK = /^\*{1,2}$/;
const NOTICE = /^(©|@|\(c\)|copyright)/i;
// Where the music of a page is, in tenths of a staff space. Finale states neither the
// widths of its bars nor what was moved by hand, so this is an estimate, checked against PDFs.
const TENTHS = 10;
const STAFF = 4 * TENTHS;
const PITCH = 135; // from a staff to the next one, 120 to 150 in the PDFs
const TOP = 35; // from the margin to the first staff of a later page; the number in the file is for the first page
const LAST = 85; // from the margin up to the last staff: the systems are spread over the page
const INDENT = 70; // of the first system, for the names
const CLEF = 40; // with the room before it
const SIGN = 10; // of a key signature
const METER = 30;
const LEAD = 30; // from a barline to the first note
const BESIDE = 20; // an asterisk stands so far right of what it marks
const NEAR = 110; // a text farther from every staff belongs to the page
const TITLE = 2.6; // staff spaces: type so large is a title
const LEADING = 11; // from line to line, for a staff space of type

const num = (v, d = 0) => (v === undefined || v === '' ? d : Number(v));
const breaks = (measure, kind) => childrenOf(measure, 'print').some((p) => p.attrs[kind] === 'yes');

/** The systems of every page, each as its first and last bar. */
function readPages(partEl) {
  const pages = [[]];
  childrenOf(partEl, 'measure').forEach((m, mi) => {
    if (mi && breaks(m, 'new-page')) pages.push([]);
    const systems = pages[pages.length - 1];
    if (!systems.length || breaks(m, 'new-system')) systems.push({ first: mi });
    systems[systems.length - 1].last = mi;
  });
  return pages;
}

/** The texts of all pages, but for titles, names, page numbers and whatever comes back on other pages. */
function readCredits(root, readRuns) {
  const credits = childrenOf(root, 'credit').map((c) => {
    const texts = childrenOf(c, 'credit-words');
    const runs = texts.flatMap((d) => readRuns(d, texts));
    const { attrs } = texts[0] || { attrs: {} };
    return {
      page: num(c.attrs.page, 1), typed: Boolean(child(c, 'credit-type')), runs, words: runs.map((r) => r.text || '').join('').trim(), x: num(attrs['default-x'], NaN), y: num(attrs['default-y'], NaN),
    };
  });
  const comesBack = (c) => credits.some((o) => o.page !== c.page && o.words === c.words);
  return credits.filter((c) => c.words && !c.typed && !NOTICE.test(c.words) && (ASTERISK.test(c.words) || !comesBack(c)));
}

/** The margins of the page, and where the first staff is. */
function readSheet(defaults) {
  const layout = defaults && child(defaults, 'page-layout');
  const margins = layout && child(layout, 'page-margins');
  if (!margins) return null;
  const margin = (side) => num(childText(margins, `${side}-margin`));
  const system = child(defaults, 'system-layout');
  const [width, height] = ['width', 'height'].map((d) => num(childText(layout, `page-${d}`)));
  return {
    width, left: margin('left'), right: width - margin('right'), top: height - margin('top'), bottom: margin('bottom'), first: system ? num(childText(system, 'top-system-distance')) : TOP,
  };
}

/** Where the notes of a system stand: every beat on which one starts, with its bar and its x. */
function columnsOf({ first, last }, { left, right }, parts) {
  const columns = [];
  const [lead] = parts;
  const key = lead.measures.slice(0, first + 1).flatMap((m) => m.keys).pop();
  let fixed = CLEF + SIGN * (key ? key.signs : 0);
  let free = 0;
  for (let mi = first; mi <= last; mi += 1) {
    const bar = parts.map((p) => p.measures[mi]).filter(Boolean);
    const beats = [...new Set([0, ...bar.flatMap((m) => [...m.voices.values()].flat().map((e) => Math.round(e.beat * 4096) / 4096))])].sort((a, b) => a - b);
    const end = Math.max(...bar.map((m) => m.length), beats[beats.length - 1] + 0.25);
    fixed += LEAD + (lead.measures[mi].times.some((t) => t.print !== 'no') ? METER : 0);
    beats.forEach((beat, i) => {
      columns.push({ mi, beat, fixed, free });
      free += noteRoom((beats[i + 1] ?? end) - beat);
    });
  }
  const stretch = (right - left - fixed) / free;
  if (stretch < TENTHS / 2) return []; // no line is so full: the file does not say where its lines end
  return columns.map((c) => ({ ...c, x: left + c.fixed + c.free * stretch }));
}

/** An asterisk beside an octave sign follows it in one text. Says if there is one. */
function joinOctave({ part, mi, beat, staff, element }) {
  const isOctave = (m) => m.staff === staff && Math.abs(m.beat - beat) < 1 && Array.isArray(m.element.text) && m.element.text.length === 1 && /^ottava/.test(m.element.text[0].glyph || '');
  const sign = part.measures[mi].markers.find(isOctave);
  if (sign) sign.element = { ...sign.element, text: [...sign.element.text, { text: ' ' }, ...element.text] };
  return Boolean(sign);
}

const nearest = (list, far) => list.reduce((best, o) => (far(o) < far(best) ? o : best));

/**
 * The footnotes and the instructions of a file: `footnotes` for the song, each
 * with the bars of its page, and `texts` with the bar, beat and staff they are at.
 */
export function readPageTexts(root, parts, report, readRuns) {
  const footnotes = [];
  const texts = [];
  const pages = readPages(child(root, 'part'));
  const sheet = readSheet(child(root, 'defaults'));
  const staves = parts.flatMap((part) => Array.from({ length: part.staffCount }, (_, k) => ({ part, staff: k + 1 })));
  // What stands in the middle of the page is a title or a notice.
  const inMiddle = (x) => [sheet.left + sheet.right, sheet.width].some((w) => Math.abs(x - w / 2) < 2);
  for (const { page, runs, words, x, y } of readCredits(root, readRuns)) {
    const systems = pages[page - 1];
    const size = runs[0].size || 2;
    const [, mark] = FOOTNOTE.exec(words) || [];
    if (mark && systems) footnotes.push({ text: runs, mark, from: systems[0].first, to: systems[systems.length - 1].last });
    else if (systems && sheet && staves.length && size < TITLE && x > sheet.left && x < sheet.right && !inMiddle(x)) {
      const top = sheet.top - (page === 1 ? sheet.first : TOP);
      const drop = systems.length > 1 ? (top - sheet.bottom - LAST - PITCH * (staves.length - 1)) / (systems.length - 1) : 0;
      const middle = y - (words.split('\n').length * size * LEADING) / 2;
      const places = systems.flatMap((system, i) => staves.map((s, k) => ({ ...s, system, y: top - i * drop - k * PITCH - STAFF / 2 })));
      const place = nearest(places, (p) => Math.abs(p.y - middle));
      if (Math.abs(place.y - middle) > NEAR + STAFF / 2) continue; // eslint-disable-line no-continue
      const left = sheet.left + (place.system === pages[0][0] ? INDENT : 0);
      const at = x - (ASTERISK.test(words) ? BESIDE : 0);
      const columns = columnsOf(place.system, { ...sheet, left }, parts);
      if (!columns.length) { report.add('text of the page left out', `page ${page}`); continue; } // eslint-disable-line no-continue
      const { mi, beat } = nearest(columns, (c) => Math.abs(c.x - at));
      const text = { part: place.part, staff: place.staff, mi, beat, element: { text: runs, placement: middle > place.y ? 'above' : 'below' } };
      if (!ASTERISK.test(words) || !joinOctave(text)) texts.push(text);
    }
  }
  return { footnotes, texts };
}
