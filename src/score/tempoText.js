/** Sizes of texts, and what is special about notes inside them: "Allegro ♩. = 60-72". */
import {
  SP, GLYPHS, box, width, textWidth,
} from './metrics.js';

/** Sizes of type, in staff spaces. */
export const TYPE = { least: 1.1, usual: 1.75, tempo: 2, letter: 2.2, most: 6 };
export const textSize = (size = TYPE.usual, most = TYPE.most) => Math.max(TYPE.least, Math.min(most, size)) * SP;

// A note from the foot of its head to the tip of its stem, in sizes of the type:
// `metNote...` is a letter of a text font, `note...` with a size a sign of the music font.
const TALL = { text: 1.3, music: 1.02 };
/** Beside a note, on top of the word space; between a word and a note, at least. */
export const NOTE_AIR = 0.1 * SP;
export const NOTE_APART = 0.6 * SP;

const NOTE = /^(met)?note(whole|half|quarter|8th|16th)/i;
const isMusic = (r) => Boolean(r.size) && /^note/.test(r.glyph);
const nameOf = (r) => (isMusic(r) ? r.glyph.replace(/^note(\w+?)(Up|Down)?$/, (_, kind) => `metNote-${kind.toLowerCase()}`) : r.glyph.replace(/^note/, 'metNote'));
const isNote = (r) => Boolean(r && r.glyph) && NOTE.test(r.glyph) && Boolean(GLYPHS[nameOf(r)]);
const isDot = (r, before) => Boolean(r) && (r.glyph === 'metAugmentationDot' || (r.glyph === 'articStaccatoAbove' && isNote(before)));
const isDash = (r, before, after) => r.glyph === 'articTenutoAbove' && Boolean(before && after) && /\d\s*$/.test(before.text) && /^\s*\d/.test(after.text);
const isWord = (r) => !r.glyph && r.text.trim() !== '';

/** The runs of "Allegro ♩ = 120". `size` is that of the numbers; `noteSize` makes the note a sign of the music font in a type of its own. */
export function tempoRuns({
  text, bpm, beat = '1/4', dotted, equals, size = TYPE.tempo, noteSize,
}) {
  const names = {
    '1/1': 'Whole', '1/2': 'Half', '1/4': 'Quarter', '1/8': '8th', '1/16': '16th', '3/8': 'Quarter', '3/4': 'Half', '3/16': '8th',
  };
  const note = (value, dots) => [
    { glyph: `${noteSize ? 'note' : 'metNote'}${names[value] || 'Quarter'}Up`, size: noteSize },
    ...(dots || /^3\//.test(value) ? [{ glyph: 'metAugmentationDot' }] : []),
  ];
  const runs = text ? [{ text: `${text}  `, bold: true, size }] : [];
  if (equals) runs.push(...note(beat, dotted), { text: ' = ', size }, ...note(equals));
  else if (bpm !== undefined) runs.push(...note(beat, dotted), { text: ` = ${bpm}`, size });
  return runs;
}

/** The scale at which the quarter note of a kind has this height, and the other notes theirs. */
const scaleFor = (tall, quarter) => { const b = box(quarter); return tall / (b.y1 - b.y0); };

/**
 * The runs of one line, each with the size of its type, `px`. What belongs to a
 * tempo mark says so: a 'note' with its name and scale, the 'dot' after it, the
 * 'dash' between two numbers. A note without a size of its own is as large as
 * the text it stands with, the number after it or else the words before it; so
 * is a blank beside a note, whatever size it has.
 */
export function measureRuns(runs) {
  return runs.map((r, i) => {
    const [before, after] = [runs[i - 1], runs[i + 1]];
    const word = runs.slice(i + 1).find(isWord) || runs.slice(0, i).reverse().find(isWord) || { size: TYPE.tempo };
    const beside = textSize(word.size);
    if (isNote(r)) {
      const scale = isMusic(r) ? scaleFor(TALL.music * textSize(r.size), 'metNote-quarter') : scaleFor(TALL.text * beside, 'metNoteQuarterUp');
      return { ...r, kind: 'note', name: nameOf(r), scale };
    }
    if (isDot(r, before)) return { ...r, kind: 'dot' };
    if (isDash(r, before, after)) return { ...r, kind: 'dash', px: beside };
    const blank = !r.glyph && !isWord(r);
    return { ...r, px: blank && (isNote(before) || isNote(after) || isDot(before, runs[i - 2])) ? beside : textSize(r.size) };
  });
}

/** How wide a text is about, for the spacing of its bar. */
export function runsWidth(runs) {
  const lines = [0];
  for (const r of measureRuns(runs)) {
    if (r.glyph) lines[lines.length - 1] += GLYPHS[nameOf(r)] ? width(nameOf(r)) * (r.scale || (r.px || SP) / (2 * SP)) : 0;
    else r.text.split('\n').forEach((text, i) => { if (i) lines.push(0); lines[lines.length - 1] += textWidth(text.replace(/\s+/g, ' '), r.px, r); });
  }
  return Math.max(...lines);
}
