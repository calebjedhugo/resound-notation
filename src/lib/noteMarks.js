/**
 * What a text of one run says about the note at its beat: 'harmonic' (a diamond),
 * 'string' (a letter), 'finger' (a digit from 0 to 4, or some under each other),
 * or null for any other text.
 */
export function noteMarkOf({ text }) {
  if (text === undefined || (Array.isArray(text) && text.length !== 1)) return null;
  const run = Array.isArray(text) ? text[0] : { text: String(text) };
  if (/^noteheadDiamond/.test(run.glyph || '')) return 'harmonic';
  if (/^\s*[A-EG]\s*$/.test(run.text || '')) return 'string';
  return !run.enclosure && /^\s*[0-4](\s*\n\s*[0-4])*\s*$/.test(run.text || '') ? 'finger' : null;
}
