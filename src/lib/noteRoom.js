// The natural distance from a quarter to the next note, in staff spaces, and its growth
// when the length doubles, fitted to the bar widths of 33 Finale engravings.
const QUARTER_ROOM = 3.5;
const GROWTH = 1.618;

/** The room a note of so many quarters wants before the next one, in staff spaces. */
export const noteRoom = (beats) => QUARTER_ROOM * GROWTH ** Math.log2(beats);
