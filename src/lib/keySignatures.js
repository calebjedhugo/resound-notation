/**
 * Key signature data.
 * Maps key names to their accidentals (sharps or flats).
 */

export const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
export const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

// Key → { type, count } for sharps
const SHARP_KEYS = {
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  'F#': 6,
  'C#': 7,
};

// Key → { type, count } for flats
const FLAT_KEYS = {
  F: 1,
  Bb: 2,
  Eb: 3,
  Ab: 4,
  Db: 5,
  Gb: 6,
  Cb: 7,
};

/**
 * Get the key signature info for a key name.
 * @param {string} key - e.g. "C", "G", "Bb", "F#"
 * @returns {{ type: 'sharp'|'flat'|'none', accidentals: string[], count: number }}
 */
export function getKeySignature(key) {
  if (key === 'C') {
    return { type: 'none', accidentals: [], count: 0 };
  }

  if (key in SHARP_KEYS) {
    const count = SHARP_KEYS[key];
    return {
      type: 'sharp',
      accidentals: SHARP_ORDER.slice(0, count),
      count,
    };
  }

  if (key in FLAT_KEYS) {
    const count = FLAT_KEYS[key];
    return {
      type: 'flat',
      accidentals: FLAT_ORDER.slice(0, count),
      count,
    };
  }

  throw new Error(`Invalid key signature: "${key}"`);
}

/**
 * The signs a key signature prints, left to right: the naturals that cancel the
 * old one, in the old one's places, then its own. `of` and `index` name the place:
 * the first sharp or flat, the second, and so on.
 * Naturals cancel the signs that disappear, or all of them if sharps give way to
 * flats or none to anything, or if `whole`.
 * @param {string} key
 * @param {string|null} [from] - the key before it, if it is to be cancelled
 * @param {{ whole?: boolean, onlyEmpty?: boolean }} [how] - `onlyEmpty`: naturals only
 *   where the new key has no signs
 * @returns {Array<{ type: 'natural'|'sharp'|'flat', of: 'sharp'|'flat', index: number }>}
 */
export function keySigns(key, from = null, { whole = false, onlyEmpty = false } = {}) {
  const now = getKeySignature(key);
  const old = getKeySignature(from || 'C');
  const stay = old.type === now.type && !whole ? Math.min(old.count, now.count) : 0;
  const row = (count, type, of) => Array.from({ length: count }, (_, index) => ({ type, of, index }));
  return [
    ...(onlyEmpty && now.count ? [] : row(old.count, 'natural', old.type).slice(stay)),
    ...row(now.count, now.type, now.type),
  ];
}

/**
 * Check if a key string is a valid key signature.
 * @param {string} key
 * @returns {boolean}
 */
export function isValidKeySignature(key) {
  return key === 'C' || key in SHARP_KEYS || key in FLAT_KEYS;
}
