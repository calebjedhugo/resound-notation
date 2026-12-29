/**
 * Texts that a file puts on the page and not at a note (<credit>): titles and names,
 * footnotes and playing instructions. Other page furniture stays out.
 */
import { child, childrenOf, childText } from './xml.js';
import { noteRoom } from '../lib/noteRoom.js';
import { TITLE, isMovement, readTitleBlock } from './titleBlock.js';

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
// What a bar needs in a line that its program filled by itself, checked against PDFs: so
// much for the barline and for a grace note, and never less than so many spaces to a note.
const BARLINE = 20;
const GRACE = 10;
const LEAST = 2;
const FULL = 10.25; // for a space of music: natural distances
const TIGHTEST = 5; // no line is so full
const BESIDE = 20; // an asterisk stands so far right of what it marks
const BY_REST = 20; // a text beside a rest is so much rather over the next note
const NEAR = 110; // a text farther from every staff belongs to the page
const OVER = 40; // between two systems, a text is so much rather over the lower one than under the upper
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

/** The texts of all pages, but for notices. */
function readCredits(root, readRuns) {
  return childrenOf(root, 'credit').map((c) => {
    const texts = childrenOf(c, 'credit-words');
    const runs = texts.flatMap((d) => readRuns(d, texts));
    const { attrs } = texts[0] || { attrs: {} };
    return {
      page: num(c.attrs.page, 1),
      type: childText(c, 'credit-type'),
      runs,
      words: runs.map((r) => r.text || '').join('').trim(),
      light: attrs['font-weight'] === 'normal',
      align: attrs.halign || attrs.justify || 'left',
      x: num(attrs['default-x'], NaN),
      y: num(attrs['default-y'], NaN),
    };
  }).filter((c) => c.words && !NOTICE.test(c.words));
}

/** Those that belong to the music: no page numbers, nor what comes back on other pages. */
function musicOf(credits, used) {
  const comesBack = (c) => credits.some((o) => o.page !== c.page && o.words === c.words);
  return credits.filter((c) => !c.type && !used.includes(c) && (ASTERISK.test(c.words) || !comesBack(c)));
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

const nearest = (list, far) => list.reduce((best, o) => (far(o) < far(best) ? o : best));
const notesOf = (measure) => (measure ? [...measure.voices.values()].flat() : []);
const isHidden = (e) => e.notes.every((n) => n.hidden);
const signsOf = (keys) => (keys.length ? keys[keys.length - 1].signs : 0);
/** Where the staves of a line begin, and what the clef and the key there take. */
const leftOf = (sheet, first) => sheet.left + (first ? 0 : INDENT);
const headOf = ({ measures }, first) => CLEF + SIGN * signsOf(measures.slice(0, first + 1).flatMap((m) => m.keys));
const meterOf = ({ measures }, mi) => (measures[mi].times.some((t) => t.print !== 'no') ? METER : 0);

/** The beats of a bar on which a note starts, each with the room to the next one. */
function beatsOf(parts, mi) {
  const bar = parts.map((p) => p.measures[mi]).filter(Boolean);
  const beats = [...new Set([0, ...bar.flatMap((m) => notesOf(m).map((e) => Math.round(e.beat * 4096) / 4096))])].sort((a, b) => a - b);
  const end = Math.max(...bar.map((m) => m.length), beats[beats.length - 1] + 0.25);
  return beats.map((beat, i) => ({ beat, room: noteRoom((beats[i + 1] ?? end) - beat) }));
}

/** Where the notes of a system stand: every beat on which one starts, with its bar and its x. */
function columnsOf({ first, last }, sheet, parts) {
  const left = leftOf(sheet, first);
  const columns = [];
  const [lead] = parts;
  let fixed = headOf(lead, first);
  let free = 0;
  for (let mi = first; mi <= last; mi += 1) {
    fixed += LEAD + meterOf(lead, mi);
    for (const { beat, room } of beatsOf(parts, mi)) {
      columns.push({ mi, beat, fixed, free });
      free += room;
    }
  }
  const stretch = Math.max((sheet.right - left - fixed) / free, 0);
  return columns.map((c) => ({ ...c, x: left + c.fixed + c.free * stretch }));
}

/** The lines of a stated system. A program that breaks its lines by itself does not state them: then each takes the bars that fit. */
function linesOf(system, sheet, parts) {
  const [lead] = parts;
  const roomOf = (first) => sheet.right - leftOf(sheet, first) - headOf(lead, first);
  const widthOf = (mi, tenths) => {
    const graces = Math.max(0, ...parts.map((p) => p.measures[mi]).filter(Boolean).map((m) => notesOf(m).reduce((n, e) => n + (e.graces || []).length, 0)));
    return BARLINE + meterOf(lead, mi) + GRACE * graces + tenths * beatsOf(parts, mi).reduce((n, { room }) => n + Math.max(LEAST, room), 0);
  };
  const bars = Array.from({ length: system.last - system.first + 1 }, (_, i) => system.first + i);
  if (bars.reduce((sum, mi) => sum + widthOf(mi, TIGHTEST), 0) <= roomOf(system.first)) return [system];
  const lines = [];
  let room = 0;
  for (const mi of bars) {
    const width = widthOf(mi, FULL);
    room -= width + SIGN * signsOf(lead.measures[mi].keys);
    if (lines.length && room >= 0) lines[lines.length - 1].last = mi;
    else {
      lines.push({ first: mi, last: mi });
      room = roomOf(mi) - width;
    }
  }
  return lines;
}

/** The staves on a page, each with its system and the height of its middle line. A part that prints nothing in a system is not there. */
function placesOf(systems, staves, top, foot) {
  const places = systems.flatMap((system) => {
    const isBare = ({ part }) => part.measures.slice(system.first, system.last + 1).every((m) => !m.blank && notesOf(m).every(isHidden));
    const shown = staves.filter((s) => !isBare(s));
    return (shown.length ? shown : staves).map((s, k) => ({ ...s, system, k }));
  });
  const drops = places.filter((p) => p.k === 0).length - 1;
  const drop = drops ? (top - foot - PITCH * (places.length - 1 - drops)) / drops : 0;
  let y = top - STAFF / 2;
  return places.map((p, i) => {
    if (i) y -= p.k ? PITCH : drop;
    return { ...p, y, isLowest: i < places.length - 1 && !places[i + 1].k };
  });
}

/** The staff and the note that a text of the page is nearest to; null if it is far from the music. */
function spotOf({ words, runs, x, y }, { systems, staves, sheet, top, foot, parts }) {
  const middle = y - (words.split('\n').length * (runs[0].size || 2) * LEADING) / 2;
  const lines = systems.flatMap((system) => linesOf(system, sheet, parts));
  const far = (p) => Math.abs(p.y - middle);
  const place = nearest(placesOf(lines, staves, top, foot), (p) => far(p) + (p.isLowest && p.y > middle ? OVER : 0));
  if (far(place) > NEAR + STAFF / 2) return null;
  const { part, staff } = place;
  // Nothing is printed over notes: a text as high as the lines of its staff is where the staff has none.
  const isFree = ({ mi, beat }) => notesOf(part.measures[mi]).every((e) => isHidden(e) || e.beat > beat || e.beat + e.dur <= beat);
  const isRest = ({ mi, beat }) => notesOf(part.measures[mi]).some((e) => e.staff === staff && Math.abs(e.beat - beat) < 0.01 && e.notes.every((n) => !n.hidden && !n.pitch && !n.unpitched));
  const at = x - (ASTERISK.test(words) ? BESIDE : 0);
  const columns = columnsOf(place.system, sheet, parts);
  const free = far(place) < STAFF / 2 ? columns.filter(isFree) : [];
  const { mi, beat } = nearest(free.length ? free : columns, (c) => Math.abs(c.x - at) + (isRest(c) ? BY_REST : 0));
  return { part, staff, mi, beat, element: { text: runs, placement: free.length || middle > place.y ? 'above' : 'below' } };
}

/** An asterisk beside an octave sign follows it in one text. Says if there is one. */
function joinOctave({ part, mi, beat, staff, element }) {
  const isOctave = (m) => m.staff === staff && Math.abs(m.beat - beat) < 1 && Array.isArray(m.element.text) && m.element.text.length === 1 && /^ottava/.test(m.element.text[0].glyph || '');
  const sign = part.measures[mi].markers.find(isOctave);
  if (sign) sign.element = { ...sign.element, text: [...sign.element.text, { text: ' ' }, ...element.text] };
  return Boolean(sign);
}

/**
 * The title block of a file, its footnotes and its instructions: `heading` and `footnotes`
 * for the song, each note with the bars of its page, `movements` with the bar their title is
 * over, and `texts` with the bar, beat and staff they are at.
 */
export function readPageTexts(root, parts, report, readRuns) {
  const footnotes = [];
  const movements = [];
  const texts = [];
  const pages = readPages(child(root, 'part'));
  const sheet = readSheet(child(root, 'defaults'));
  const staves = parts.flatMap((part) => Array.from({ length: part.staffCount }, (_, k) => ({ part, staff: k + 1 })));
  // What stands in the middle of the page is a title or a notice.
  const inMiddle = (x) => [sheet.left + sheet.right, sheet.width].some((w) => Math.abs(x - w / 2) < 2);
  const credits = readCredits(root, readRuns);
  const { song: heading, used } = readTitleBlock(credits, sheet);
  for (const credit of musicOf(credits, used)) {
    const { page, runs, words, x, y } = credit;
    const systems = pages[page - 1];
    const size = runs[0].size || 2;
    const [, mark] = FOOTNOTE.exec(words) || [];
    if (mark && systems) {
      footnotes.push({ text: runs, mark, from: systems[0].first, to: systems[systems.length - 1].last });
      continue; // eslint-disable-line no-continue
    }
    if (!systems || !sheet || !staves.length) {
      report.add('text of the page left out', `page ${page}`);
      continue; // eslint-disable-line no-continue
    }
    const top = sheet.top - (page === 1 ? sheet.first : TOP);
    const foot = sheet.bottom + LAST;
    if (isMovement(credit, sheet)) {
      const { first } = nearest(placesOf(systems, staves, top, foot).filter((p) => p.k === 0), (p) => Math.abs(p.y + STAFF / 2 - y)).system;
      if (first) movements.push({ mi: first, title: words });
    } else if (size < TITLE && x > sheet.left && x < sheet.right && !inMiddle(x)) {
      const text = spotOf(credit, { systems, staves, sheet, top, foot, parts });
      if (text && !(ASTERISK.test(words) && joinOctave(text))) texts.push(text);
    }
  }
  return { heading, movements, footnotes, texts };
}
