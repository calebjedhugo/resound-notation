/** What the words of a score say, and so where they stand. */
import { measureRuns, tempoRuns } from './tempoText.js';

/** Words that ask for a gradual change, and "a tempo", which ends one. */
export const CHANGE = /\b(accel|rit|rall|string(endo|\.)|allarg|slarg|calando|morendo|smorz|cresc|decresc|dim|tempo)/i;
const LOUDER = /^((poco|molto|sempre|sub\.?|subito|e|a) )*(cresc|decresc|dim)/i;
/** Words that say how to play, and for how long if a line follows. */
export const PLAYING = /\b(sul|ricochet|spicc|pizz|arco|col legno|(con|senza) sord|mute|trem|flutter|growl)/i;
/** A text mark's words, one string. */
export const wordsOf = (el) => (Array.isArray(el.text) ? el.text.map((r) => r.text || '').join('') : String(el.text ?? el.expression ?? el.tempoChange ?? '')).replace(/\s+/g, ' ').trim();
/** A length of time and nothing else: 6" - 10". */
export const isSeconds = (el) => /^[a-z. ]*\d+["″]( ?[-–] ?\d+["″])?$/i.test(wordsOf(el));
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
/** "cresc." and the like stand on the line of the dynamics. */
export const levelWord = (el) => !el.system && LOUDER.test(wordsOf(el));

/** The name of a movement, not of its tempo or character. */
export const isTitle = (el) => /^(movement|mvmt|mvt)\b/i.test(wordsOf(el));
/** Words that go back to a tempo. */
export const isReturn = (el) => /^(a tempo|in tempo|in time|tempo primo|tempo i)\b/i.test(wordsOf(el));

/** Texts over one place, from the staff outward: signs that belong to a note, how to play it, then the tempo and what heads the section. */
export const LAYER = {
  sign: 0, words: 1, aside: 2, boxed: 3, line: 4, tempo: 5, heading: 6, letter: 7,
};
const ASIDE = /^(\(.*\)|((molto|poco|much|sempre) )?ad lib\.?)$/i;

export function layerOf(el) {
  if (el.rehearsal !== undefined || el.navigation !== undefined) return LAYER.letter;
  if (el.tempo !== undefined || el.tempoChange !== undefined) return LAYER.tempo;
  const runs = Array.isArray(el.text) ? measureRuns(el.text) : [];
  const words = wordsOf(el);
  if (runs.some((r) => r.kind === 'note')) return LAYER.tempo;
  if (/^\**$/.test(words)) return LAYER.sign;
  if (runs.some((r) => r.enclosure)) return LAYER.boxed;
  if (ASIDE.test(words)) return LAYER.aside;
  if (CHANGE.test(words) && !LOUDER.test(words)) return LAYER.tempo;
  return isHeading(el) || el.style === 'bold' || runs.some((r) => r.bold) ? LAYER.heading : LAYER.words;
}

/** Marks that stand over a time signature: a rehearsal letter, and whatever has a metronome mark or notes in it. */
export function overTime(el) {
  if (el.rehearsal !== undefined || el.navigation !== undefined) return true;
  if (el.tempo !== undefined) return el.tempo.bpm !== undefined || el.tempo.equals !== undefined;
  return Array.isArray(el.text) && measureRuns(el.text).some((r) => r.kind === 'note');
}
