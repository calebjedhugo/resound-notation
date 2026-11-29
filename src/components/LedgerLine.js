/**
 * Ledger line renderer.
 * Creates ledger lines for notes above or below the staff.
 */

import { createGroup, createLine } from '../lib/svgHelpers.js';
import { LINE_SPACING, THIN_BARLINE_THICKNESS } from '../lib/engravingDefaults.js';

// Staff lines in absolute coords: y = 10, 30, 50, 70, 90
const TOP_LINE_Y = 10;
const BOTTOM_LINE_Y = 90;
const LINE_STEP = LINE_SPACING;

// First ledger line positions extending the staff pattern
const FIRST_LEDGER_ABOVE = TOP_LINE_Y - LINE_STEP; // y = -10
const FIRST_LEDGER_BELOW = BOTTOM_LINE_Y + LINE_STEP; // y = 110

// Bravura engravingDefaults at LINE_SPACING=20px:
//   legerLineExtension = 0.4 spaces = 8px past each notehead edge
//   legerLineThickness = 0.16 spaces = 3.2px
// noteheadBlack is ~23.6px wide → half-width 11.8px; add 8px extension
// each side ⇒ half-width 19.8px, total span ~39.6px.
const NOTEHEAD_HALF_WIDTH = 11.8;
const LEGER_EXTENSION = 8;
const LEDGER_HALF_WIDTH = NOTEHEAD_HALF_WIDTH + LEGER_EXTENSION;
// legerLineThickness == thinBarlineThickness in Bravura (both 0.16 spaces).
const LEDGER_THICKNESS = THIN_BARLINE_THICKNESS;

/**
 * Create ledger lines for a note at the given position.
 * Returns null if no ledger lines are needed.
 *
 * @param {Object} params
 * @param {number} params.x - Note horizontal center position
 * @param {number} params.y - Note absolute Y coordinate
 * @returns {SVGGElement|null}
 */
export function createLedgerLines({ x, y }) {
  const lines = [];

  if (y <= FIRST_LEDGER_ABOVE) {
    // Notes above the staff
    for (let lineY = FIRST_LEDGER_ABOVE; lineY >= y; lineY -= LINE_STEP) {
      lines.push(lineY);
    }
  } else if (y >= FIRST_LEDGER_BELOW) {
    // Notes below the staff
    for (let lineY = FIRST_LEDGER_BELOW; lineY <= y; lineY += LINE_STEP) {
      lines.push(lineY);
    }
  }

  if (lines.length === 0) {
    return null;
  }

  const group = createGroup('ledger-lines');

  for (const lineY of lines) {
    group.appendChild(
      createLine(x - LEDGER_HALF_WIDTH, lineY, x + LEDGER_HALF_WIDTH, lineY, {
        class: 'ledger-line',
        stroke: 'currentColor',
        'stroke-width': LEDGER_THICKNESS,
      })
    );
  }

  return group;
}

/**
 * Ledger lines for a chord: ONE line per ledger position (never a stack of
 * coincident copies, one per head), each spanning every head that needs it
 * — a head on or beyond that line. A head displaced across the stem (a
 * second: lib/chordHeads.js) widens the lines it needs to cover it too,
 * with the same extension past its edge.
 * Returns null if no head needs a ledger line.
 *
 * @param {Object} params
 * @param {number} params.x - the chord's normal-column center
 * @param {Array<{y: number, dx?: number}>} params.heads - each head's
 *   absolute staff y and x offset from the normal column
 * @returns {SVGGElement|null}
 */
export function createChordLedgerLines({ x, heads }) {
  const spans = new Map(); // ledger y -> { left, right }
  const claim = (lineY, dx) => {
    const span = spans.get(lineY);
    const left = x + dx - LEDGER_HALF_WIDTH;
    const right = x + dx + LEDGER_HALF_WIDTH;
    if (!span) spans.set(lineY, { left, right });
    else {
      span.left = Math.min(span.left, left);
      span.right = Math.max(span.right, right);
    }
  };
  for (const { y, dx = 0 } of heads) {
    if (y <= FIRST_LEDGER_ABOVE) {
      for (let lineY = FIRST_LEDGER_ABOVE; lineY >= y; lineY -= LINE_STEP) claim(lineY, dx);
    } else if (y >= FIRST_LEDGER_BELOW) {
      for (let lineY = FIRST_LEDGER_BELOW; lineY <= y; lineY += LINE_STEP) claim(lineY, dx);
    }
  }
  if (spans.size === 0) return null;

  const group = createGroup('ledger-lines');
  // Nearest the staff first, as createLedgerLines draws them
  const ys = [...spans.keys()].sort((a, b) => Math.abs(a - 50) - Math.abs(b - 50));
  for (const lineY of ys) {
    const { left, right } = spans.get(lineY);
    group.appendChild(
      createLine(left, lineY, right, lineY, {
        class: 'ledger-line',
        stroke: 'currentColor',
        'stroke-width': LEDGER_THICKNESS,
      })
    );
  }
  return group;
}
