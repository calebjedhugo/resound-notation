/** What the words of a score say, and so where they stand. */
import { textWidth } from './metrics.js';
import { measureRuns, tempoRuns } from './tempoText.js';

/** Words that ask for a gradual change, and "a tempo", which ends one. */
export const CHANGE = /\b(accel|rit|rall|string(endo|\.)|allarg|slarg|calando|morendo|smorz|cresc|decresc|dim|tempo)/i;
/** Words that are one mark with the dynamic after them. */
export const LEADING = /^(sub|subito|pi[uù]|meno|poco)\.?$/i;
export const SUDDEN = /^sub(ito)?\.?$/i; // of these, no word for a hairpin
export const DEGREE = /^molto\.?$/i; // belongs to a hairpin, and may come with the dynamic before it
export const LASTING = /^sempre\.?$/i; // never on the line of the dynamics
/** Words that go on with a pedal sign: how long it lasts, how freely, or what "for". */
export const WITH_PEDAL = /^(sempre|simile|sim|ad lib|((leave|let|hold) )?sustain(ed)?( ad lib)?|(for|until) .+)\.?$/i;
export const PEDALLING = /\bped(\b|al)/i;
const LOUDER = /^((poco|molto|sempre|sub\.?|subito|e|a) )*(cresc|decresc|dim)/i;
/** Words that say how to play, and for how long if a line follows. */
export const PLAYING = /\b(sul|ricochet|spicc|pizz|arco|col legno|(con|senza) sord|mute|trem|flutter|growl)/i;
/** A text mark's words, one string. */
export const wordsOf = (el) => (Array.isArray(el.text) ? el.text.map((r) => r.text || '').join('') : String(el.text ?? el.expression ?? el.tempoChange ?? '')).replace(/\s+/g, ' ').trim();
/** A length of time and nothing else: 6" - 10". */
export const isSeconds = (el) => /^[a-z. ]*\d+["″]( ?[-–] ?\d+["″])?$/i.test(wordsOf(el));
/** The name of a scale and nothing else: "B Ionian". */
export const isMode = (el) => /^[A-G][#b♯♭]? ?(ionian|dorian|phrygian|lydian|mixolydian|aeolian|locrian|major|minor)$/i.test(wordsOf(el));
/** The sign of a footnote at a note, and nothing else: not "8va *". */
export const isAsterisk = (el) => /^\*+$/.test(wordsOf(el)) && !runsOf(el).some((r) => r.glyph);
/** The sign of an octave line, written as text. */
export const isOctave = (el) => runsOf(el).some((r) => /^ottava/.test(r.glyph));
/** How long a fermata lasts, and nothing else. */
export const isPauseLength = (el) => /^((very|molto) )?(long|lunga|lungo|short|breve|corta)\.?$/i.test(wordsOf(el));
/** Words of a glissando that say no more than its line does. */
export const isGliss = (words) => /^gliss(ando)?\.?$/i.test(words);
/** The runs a text mark is printed with. */
export function runsOf(el) {
  if (Array.isArray(el.text)) return el.text;
  if (el.text !== undefined) return [{ text: String(el.text), italic: el.style !== 'normal' && el.style !== 'bold', bold: el.style === 'bold' }];
  if (el.tempo !== undefined) return tempoRuns(typeof el.tempo === 'object' ? el.tempo : { text: String(el.tempo) });
  return [{ text: String(el.expression ?? el.tempoChange), italic: true }];
}
/** A mark of the tempo stands over the staff it is written for, and one of the whole system over the top staff. */
export const isHeading = (el) => Boolean(el.system || el.directive);
export const wordsAbove = (el) => isHeading(el) || (el.placement ? el.placement !== 'below' : el.expression === undefined);
/** The width of a text mark, and how far its ink reaches over and under its baseline, if it is one line of plain words. */
export const plainWords = (el) => {
  const runs = measureRuns(runsOf(el));
  if (!/[a-z]{2}/i.test(wordsOf(el)) || runs.some((r) => r.glyph || r.enclosure || /\n/.test(r.text.trim()))) return null;
  const size = Math.max(...runs.map((r) => r.px));
  return {
    w: runs.reduce((w, r) => w + textWidth(r.text.replace(/\s+/g, ' '), r.px, r), 0),
    top: -0.72 * size,
    bottom: /[gjpqy,(]/.test(wordsOf(el)) ? 0.22 * size : 0,
    bold: runs.some((r) => r.bold),
  };
};
/** "cresc." and the like stand on the line of the dynamics. */
export const levelWord = (el) => !el.system && LOUDER.test(wordsOf(el));
/** The hairpin that says the same as such a word. */
export const hairpinOf = (el) => (/\b(decresc|dim)/i.test(wordsOf(el)) ? 'diminuendo' : 'crescendo');

/** The name of a movement, not of its tempo or character. */
export const isTitle = (el) => /^(movement|mvmt|mvt)\b/i.test(wordsOf(el));
/** Words that go back to a tempo. */
export const isReturn = (el) => /^(a tempo|in tempo|in time|tempo primo|tempo i)\b/i.test(wordsOf(el));

/** Texts over one place, from the staff outward: signs that belong to a note, how to play it, then the tempo and what heads the section, last a line of the poem behind the music. */
export const LAYER = {
  sign: 0, words: 1, aside: 2, boxed: 3, line: 4, tempo: 5, heading: 6, quotation: 7, letter: 8,
};
const QUOTATION = /^["“„«].*[a-z].*["”“»]$/i;
const ASIDE = /^(\(.*\)|((molto|poco|much|sempre) )?ad lib\.?)$/i;

export function layerOf(el) {
  if (el.rehearsal !== undefined || el.navigation !== undefined) return LAYER.letter;
  if (el.tempo !== undefined || el.tempoChange !== undefined) return LAYER.tempo;
  const runs = Array.isArray(el.text) ? measureRuns(el.text) : [];
  const words = wordsOf(el);
  if (runs.some((r) => r.kind === 'note')) return LAYER.tempo;
  if (/^\**$/.test(words)) return LAYER.sign;
  if (runs.some((r) => r.enclosure)) return LAYER.boxed;
  if (QUOTATION.test(words)) return LAYER.quotation;
  if (ASIDE.test(words)) return LAYER.aside;
  if (CHANGE.test(words) && !LOUDER.test(words)) return LAYER.tempo;
  return isHeading(el) || el.style === 'bold' || runs.some((r) => r.bold) ? LAYER.heading : LAYER.words;
}

/** A metric modulation: one note value equals another. */
export const isModulation = (el) => (el.tempo !== undefined ? el.tempo.equals !== undefined
  : Array.isArray(el.text) && measureRuns(el.text).filter((r) => r.kind === 'note').length > 1);

/** Marks that stand over a time signature: a rehearsal letter, and whatever has a metronome mark or notes in it. */
export function overTime(el) {
  if (el.rehearsal !== undefined || el.navigation !== undefined) return true;
  if (el.tempo !== undefined) return el.tempo.bpm !== undefined || el.tempo.equals !== undefined;
  return Array.isArray(el.text) && measureRuns(el.text).some((r) => r.kind === 'note');
}

export const ON_MARK = 0.05; // beats after a metronome mark: so near a text belongs to the same place
const BESIDE_MARK = 1.5; // and before this it was moved to stand beside the mark
const WITH_MARK = 4; // the same for the words of a heading
/**
 * Whether a text at some beat goes to the right of a metronome mark in its bar: the song has
 * it a little later than that, or it says that this is the tempo to go back to, or it is
 * the metronome mark that comes with a metric modulation.
 */
export function standsBeside(el, at, mark) {
  const since = isReturn(el) || (overTime(el) && isModulation(mark.el) && !isModulation(el)) ? -ON_MARK : ON_MARK;
  return at > mark.at + since && at < mark.at + (layerOf(el) === LAYER.heading ? WITH_MARK : BESIDE_MARK);
}
