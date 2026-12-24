/**
 * The words under a staff: the notes each syllable is held on, its place at its
 * own note, and the room it needs. An extender runs after a syllable that is
 * held, to the right edge of the last head.
 */
import { SP, textWidth } from './metrics.js';
import { HEAD_W } from './spacing.js';

const SIZE = 2; // staff spaces, unless `song.lyricSize` says otherwise
const APART = 0.5; // between two syllables, in em; a hyphen has room there
export const EXTENDER = {
  weight: 0.15 * SP,
  rise: 0.06 * SP, // its middle over the baseline
  gap: 0.3 * SP, // after the last letter
  clear: 0.5 * SP, // before the next syllable, and before the barline at the end of a line
  least: 0.8 * SP, // a shorter one is left out, unless a line of music breaks it
  lead: 0.6 * SP, // before the first head on a new line
};

/** The syllables of one voice, each with the notes it is held on until the next one of its verse or a rest. */
function syllablesOf(voice, size) {
  const entries = voice.events.map((ev) => ev.entry).filter((e) => !e.hidden);
  const syllables = [];
  const open = []; // by verse
  for (const e of entries) {
    const texts = [].concat(e.el.lyric === undefined ? [] : e.el.lyric);
    if (e.rest) open.length = 0;
    for (let verse = 0; verse < Math.max(open.length, texts.length); verse += 1) {
      const raw = texts[verse];
      if (raw) {
        const hyphen = raw.endsWith('-');
        const text = hyphen ? raw.slice(0, -1) : raw;
        const syllable = {
          e, verse, text, hyphen, w: textWidth(text, size), held: [],
        };
        syllables.push(syllable);
        open[verse] = hyphen ? undefined : syllable;
      } else if (open[verse]) open[verse].held.push(e);
    }
  }
  // A verse that is over does not last through what the others go on to sing.
  for (const last of open.filter(Boolean)) {
    const sung = last.held.findIndex((e) => e.el.lyric !== undefined);
    if (sung >= 0) last.held.length = sung;
  }
  return syllables;
}

/**
 * Give each staff its `syllables`, and each note the room its words take from
 * its left edge (`lyricL`, `lyricR`). A held syllable begins with its note, any
 * other stands centred under it.
 */
export function layoutLyrics(model) {
  model.lyricSize = (model.song.lyricSize || SIZE) * SP;
  const size = model.lyricSize;
  const widen = (e, x0, x1) => {
    e.lyricL = Math.min(e.lyricL || 0, x0);
    e.lyricR = Math.max(e.lyricR || 0, x1);
  };
  for (const staff of model.staves) {
    staff.syllables = staff.voices.flatMap((voice) => syllablesOf(voice, size)).sort((a, b) => a.e.at - b.e.at);
    for (const s of staff.syllables) {
      s.x = s.held.length ? 0 : (HEAD_W - s.w) / 2;
      // The line may break at the next barline, and the extender must show before it.
      const breaks = s.held.length && s.held[0].bar !== s.e.bar;
      widen(s.e, s.x, s.x + s.w + (breaks ? EXTENDER.gap + EXTENDER.least + EXTENDER.clear : APART * size));
      for (const e of s.held) widen(e, 0, HEAD_W + EXTENDER.clear);
    }
  }
}
