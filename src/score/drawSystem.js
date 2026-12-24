/**
 * Draw one system. Every staff is drawn in its own coordinates (top line at
 * y = 0) while a skyline records its ink; marks outside the staff are placed
 * against that skyline from the notes outward, and only then are the staves
 * set apart, so nothing collides whatever the line breaks are.
 */
import {
  SP, FU, GLYPHS, box, width, textWidth, Skyline,
} from './metrics.js';
import {
  HEAD_W, GRACE, yOf, restGlyph, keyWidth, timeWidth, timeText, clefWidth, solveStretch, FLAG_NAMES,
} from './spacing.js';
import { clefParts } from './model.js';
import { getKeySignature, SHARP_ORDER, FLAT_ORDER } from '../lib/keySignatures.js';

const EPS = 1e-4;
const STEM = 2.4;
const STAFF_LINE = 2.6;
const THIN = 3.2;
const THICK = 10;
const BEAM = 10;
const BEAM_GAP = 5;
const REST_CLEAR = 0.4 * SP; // between a rest and the beam that runs over it
const CROSS_CLEAR = 0.5 * SP; // from a beam between two staves down to a dynamic
const CROSS_STEMS = [3 * SP, 2 * SP]; // least length of a stem hanging to such a beam; the second if nothing else fits
const CROSS_GAP = 8 * SP; // the widest gap two staves open to keep a dynamic between them
const STAFF_CLEAR = SP; // between the ink of one staff and that of the next, down and sideways
const CROSS_FLOOR = 0.6 * SP; // the same, straight down only, where a beam runs between the two staves
// The line that dynamics and hairpins of one staff share.
const DYN_LINE = 2.5 * SP; // from the staff down to its middle, with nothing in the way
const DYN_CLEAR = SP; // between the line and other ink
const DYN_TIGHT = 0.5 * SP; // the least, before a mark leaves the line
const DYN_DROP = 2.5 * SP; // a mark leaves the line only to go farther than this
const HAIRPIN = 11; // half of a hairpin's full opening
const F_LEAN = 8; // an f leans this far past its width
const HARMONIC = 'noteheadDiamondWhite';
const NAME_GAP = 0.6 * SP; // between a string's letter and the ink next to it
const NAME_DROP = 3.5 * SP; // a letter further below the usual one than a stem is long leaves the row
const NEST = 2.7; // a marcato's open end lies this far off its middle
const LYRIC = 34;
const RULE_GAP = 0.8 * SP; // between a word and its dashes
const RULE_CLEAR = 0.6 * SP; // between a rule and other ink
const RULE_RISE = 9; // a rule lies this far above the baseline of its word
const HOOK = 12;
const ROW_GAP = 0.8 * SP; // from a row under the staff down to the octave line or the pedal
const PEDAL = 0.8; // size of the pedal signs
const PEDAL_GAP = 0.5 * SP; // between two pedal marks side by side
/** Words that ask for a gradual change, and "a tempo", which ends one. */
export const CHANGE = /\b(accel|rit|rall|string(endo|\.)|allarg|slarg|calando|morendo|smorz|cresc|decresc|dim|tempo)/i;
const LOUDER = /^((poco|molto|sempre|sub\.?|subito|e|a) )*(cresc|decresc|dim)/i;
/** A text mark's words, one string. */
export const wordsOf = (el) => (Array.isArray(el.text) ? el.text.map((r) => r.text || '').join('') : String(el.text ?? el.expression ?? el.tempoChange ?? '')).replace(/\s+/g, ' ').trim();
export const wordsAbove = (el) => (el.placement ? el.placement !== 'below' : el.expression === undefined);
/** "cresc." and the like stand on the line of the dynamics. */
export const levelWord = (el) => !el.system && LOUDER.test(wordsOf(el));
const r1 = (v) => Math.round(v * 100) / 100;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const line = (x1, y1, x2, y2, w, extra = '') => `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="currentColor" stroke-width="${w}"${extra}/>`;
const rect = (x, y, w, h) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"/>`;

/**
 * How far a hairpin is open (half) at its two ends. Broken over lines, each
 * piece shows its direction, however little of the time it covers: the narrow
 * end at the break is a third open and the wide one full, but a diminuendo
 * goes on two thirds open, so that it does not read as a new one.
 */
const hairpinEnds = ({ hairpin, opens, closes }) => (hairpin.type === 'crescendo'
  ? [opens ? 0 : HAIRPIN / 3, HAIRPIN]
  : [opens ? HAIRPIN : (HAIRPIN * 2) / 3, closes ? 0 : HAIRPIN / 3]);

const CLEFS = {
  treble: ['gClef', 60], french: ['gClef', 80], bass: ['fClef', 20], baritone: ['fClef', 40], percussion: ['unpitchedPercussionClef1', 40], alto: ['cClef', 40], tenor: ['cClef', 20], soprano: ['cClef', 80], mezzo: ['cClef', 60],
};
// Staff positions of key accidentals in the treble clef, then moved per clef.
const SHARP_POS = [4, 1, 5, 2, -1, 3, 0];
const FLAT_POS = [0, 3, -1, 2, -2, 1, -3];
const KEY_SHIFT = {
  treble: 0, french: -2, bass: -2, baritone: -4, alto: -1, tenor: 1, soprano: 2, mezzo: -3, percussion: 0,
};

export class SystemDrawer {
  constructor(score, range, options) {
    Object.assign(this, { score, options });
    this.model = score.model;
    [this.first, this.last] = range;
    this.isFirst = this.first === 0;
    this.isLast = this.last === this.model.bars.length - 1;
    this.used = score.used;
  }

  glyph(name, x, y, scale = 1, extra = '') {
    if (!GLYPHS[name]) throw new Error(`No glyph "${name}".`);
    this.used.add(name);
    return scale === 1 ? `<use href="#rs-${name}" x="${r1(x)}" y="${r1(y)}"${extra}/>`
      : `<use href="#rs-${name}" transform="translate(${r1(x)} ${r1(y)}) scale(${scale})"${extra}/>`;
  }

  // ---- horizontal ------------------------------------------------------

  layoutX(systemWidth) {
    const { model } = this;
    const bars = [];
    for (let i = this.first; i <= this.last; i += 1) bars.push(this.score.sizes[i]);
    this.preludeW = this.score.preludeWidth(this.first);
    this.nameW = this.score.nameWidth(this.isFirst);
    const x0 = this.nameW;
    this.x0 = x0;
    const courtesy = this.courtesyWidth();
    const fix = bars.reduce((s, b, k) => s + b.lead + b.tail + (k ? b.head : 0), 0);
    const room = systemWidth - x0 - this.preludeW - courtesy - fix;
    let f = solveStretch(bars, room);
    if (this.isLast) {
      // A short last line keeps a natural density instead of stretching.
      const cap = this.isFirst ? 1.35 : 1.25;
      if (f > cap) f = cap;
    }
    let x = x0 + this.preludeW;
    this.bars = bars.map((size, k) => {
      const bi = this.first + k;
      const b = { bi, size, bar: model.bars[bi], x0: x };
      if (k) x += size.head;
      b.headX = b.x0;
      x += size.lead;
      b.colX = size.cols.map((c, i) => {
        const at = x;
        x += Math.max(size.min[i], size.ideal[i] * f);
        return at;
      });
      b.contentEnd = x;
      x += size.tail;
      b.x1 = x;
      return b;
    });
    this.x1 = x;
    this.endX = x + courtesy;
    this.start = this.bars[0].bar.start;
    const lastBar = this.bars[this.bars.length - 1].bar;
    this.end = lastBar.start + lastBar.beats;
  }

  courtesyWidth() {
    const next = this.model.bars[this.last + 1];
    if (!next) return 0;
    const size = this.score.sizes[this.last + 1];
    return (size.keyW ? size.keyW + 10 : 0) + (size.timeW ? size.timeW + 18 : 0);
  }

  /** Work in one staff's own units: a cue-size staff is drawn full size, then scaled. */
  useStaff(s) {
    const k = s ? s.k : 1;
    if (!this.views) this.views = new Map();
    if (!this.views.has(1)) this.views.set(1, { x0: this.x0, x1: this.x1, endX: this.endX, preludeW: this.preludeW, bars: this.bars });
    if (!this.views.has(k)) {
      const v = this.views.get(1);
      this.views.set(k, {
        x0: v.x0 / k, x1: v.x1 / k, endX: v.endX / k, preludeW: v.preludeW / k,
        bars: v.bars.map((b) => ({ ...b, x0: b.x0 / k, x1: b.x1 / k, headX: b.headX / k, contentEnd: b.contentEnd / k, colX: b.colX.map((x) => x / k), headW: b.size.head / k })),
      });
    }
    this.k = k;
    Object.assign(this, this.views.get(k));
  }

  /** x of a beat in the piece, between columns when nothing sounds there. */
  xAt(at, atEnd = false) {
    let b = this.bars[this.bars.length - 1];
    for (const c of this.bars) if (at < c.bar.start + c.bar.beats - (atEnd ? -EPS : EPS)) { b = c; break; }
    const beat = at - b.bar.start;
    const { cols } = b.size;
    if (cols[0].virtual) return b.colX[0] + (beat / b.bar.beats) * (b.contentEnd - b.colX[0]);
    let px = b.colX[0];
    let pb = 0;
    for (let i = 0; i < cols.length; i += 1) {
      if (Math.abs(cols[i].beat - beat) < EPS) return b.colX[i];
      if (cols[i].beat > beat) return px + ((beat - pb) / (cols[i].beat - pb || 1)) * (b.colX[i] - px);
      px = b.colX[i];
      pb = cols[i].beat;
    }
    return px + ((beat - pb) / (b.bar.beats - pb || 1)) * (b.contentEnd - px);
  }

  entryX(e) { return this.xAt(e.at) + (e.dx || 0); }

  // ---- the system ------------------------------------------------------

  draw(systemWidth) {
    this.layoutX(systemWidth);
    this.staves = this.model.staves.map((staff) => ({
      staff, k: staff.size, out: [], voices: new Map(), sky: new Skyline(0, (this.endX + 40) / staff.size), late: [], beams: new Set(), lateRests: [], ledgers: [],
    }));
    this.later = [];
    this.crossBeams = [];
    this.bigTimes = [];
    this.spanners = this.score.spannersIn(this.start, this.end);
    this.staves.forEach((s) => { s.sky.add(this.x0 / s.k, this.endX / s.k, 0, 80); });
    this.staves.forEach((s) => { this.useStaff(s); this.drawStaff(s); });
    this.crossBeams.forEach((c) => this.shapeCrossBeam(c));
    this.staves.forEach((s) => this.attachMarks(s));
    this.staves.forEach((s) => {
      this.useStaff(s);
      this.drawTies(s);
      this.drawArticulations(s, false);
    });
    this.drawSlurs();
    this.staves.forEach((s) => { this.useStaff(s); this.drawArticulations(s, true); });
    this.staves.forEach((s) => {
      this.useStaff(s);
      this.drawTuplets(s);
      this.drawOrnaments(s);
      this.drawStringNames(s);
      this.drawOttavas(s, true);
      this.drawLyrics(s);
      // Under a keyboard staff the octave line goes below the dynamics, under any other staff it stays next to the notes.
      const keys = this.instrument(s).length > 1;
      if (!keys) this.drawOttavas(s, false);
      this.drawDynamics(s);
      if (keys) this.drawOttavas(s, false);
      this.drawTexts(s);
      this.drawPedals(s);
    });
    this.hideSilent();
    const top = this.shown()[0];
    this.useStaff(top);
    this.drawEndings(top);
    this.drawSystemMarks(top);
    this.useStaff(null);
    this.placeStaves();
    if (this.crossBeamsMoved()) return this.draw(systemWidth);
    this.later.forEach((fn) => fn());
    return this.assemble();
  }

  drawStaff(s) {
    const { staff } = s;
    // The number of lines may change along the way (improvised bars, say).
    const changes = [{ x: this.x0, lines: this.linesAt(staff, this.start) }];
    for (const c of staff.lineChanges || []) if (c.at > this.start + EPS && c.at < this.end - EPS) changes.push({ x: this.xAt(c.at) - 6, lines: c.lines });
    const d = changes.map((c, i) => {
      const to = i + 1 < changes.length ? changes[i + 1].x : this.endX;
      const ys = c.lines === 1 ? [40] : Array.from({ length: c.lines }, (_, k) => k * SP);
      return ys.map((y) => `M${r1(c.x)} ${y}H${r1(to)}`).join('');
    }).join('');
    if (d) s.out.push(`<path class="staff-lines" d="${d}" stroke="currentColor" stroke-width="${STAFF_LINE}" fill="none"/>`);
    // Prelude: clef, key, time.
    const sb0 = staff.bars[this.first];
    let x = this.x0 + 12;
    this.drawClef(s, sb0.clef, x, 1);
    x = this.x0 + this.score.clefColumn(this.first) / this.k;
    this.drawKey(s, sb0.key, null, sb0.clef, x);
    x += this.score.keyColumn(this.first) / this.k;
    if (this.score.showsTime(this.first)) this.drawTime(s, this.score.timeInForce(this.first), x + 4);
    for (const b of this.bars) {
      const sb = staff.bars[b.bi];
      if (b.bi !== this.first) {
        let hx = b.headX + (b.bar.repeatStart ? 0 : 8);
        if (sb.keyChange) this.drawKey(s, sb.keyChange.to, sb.keyChange.from, sb.clef, hx);
        if (b.size.keyW) hx += (b.size.keyW + 8) / this.k;
        if (b.size.timeW) this.drawTime(s, b.bar, hx);
      }
      // The clef for the next bar prints before this bar's closing barline.
      const next = staff.bars[b.bi + 1];
      if (next && next.clefBefore) this.drawClef(s, next.clefBefore, b.x1 - clefWidth(next.clefBefore) * 0.7 - 7 - (b.bar.repeatEnd ? 20 : 0), 0.7);
      for (const c of sb.clefChanges) if (c.owner !== undefined) this.drawClef(s, c.clef, this.xAt(b.bar.start + c.owner / 4096) + c.dx, 0.7);
      this.drawBarContent(s, sb, b);
    }
    // After every bar: a beam may cross a barline.
    for (const beam of s.beams) this.drawBeam(s, beam);
    // These rests give way to stems and beams, so they come last.
    for (const args of s.lateRests) this.drawRest(s, ...args);
    // Courtesy key and time for a change that opens the next line.
    const next = this.model.bars[this.last + 1];
    if (next) {
      let cx = this.x1 + 9;
      const size = this.score.sizes[this.last + 1];
      const sb = staff.bars[this.last + 1];
      if (sb.keyChange) this.drawKey(s, sb.keyChange.to, sb.keyChange.from, sb.clef, cx);
      if (size.keyW) cx += (size.keyW + 6) / this.k;
      if (size.timeW) this.drawTime(s, next, cx);
    }
  }

  drawClef(s, clef, x, scale) {
    const { base, suffix } = clefParts(clef);
    const [name, y] = CLEFS[base];
    s.out.push(this.glyph(name, x - box(name).x0 * scale, y, scale, ' class="clef"'));
    const b = box(name);
    s.sky.add(x, x + width(name) * scale, y + b.y0 * scale, y + b.y1 * scale);
    if (suffix) {
      const up = suffix.endsWith('a');
      const ty = up ? y + b.y0 * scale - 2 : y + b.y1 * scale + 16;
      s.out.push(`<text x="${r1(x + width(name) * scale / 2)}" y="${r1(ty)}" font-size="20" font-style="italic" text-anchor="middle">${suffix.replace(/\D/g, '')}</text>`);
      s.sky.add(x, x + 30, ty - 16, ty);
    }
  }

  drawKey(s, key, from, clef, x) {
    const { base } = clefParts(clef);
    if (base === 'percussion') return;
    const k = getKeySignature(key);
    const old = from ? getKeySignature(from) : null;
    const type = k.count ? k.type : old && old.count ? 'natural' : null;
    if (!type) return;
    const source = k.count ? k : old;
    const table = source.type === 'sharp' ? SHARP_POS : FLAT_POS;
    const order = source.type === 'sharp' ? SHARP_ORDER : FLAT_ORDER;
    const unit = type === 'flat' ? 17.5 : 20;
    for (let i = 0; i < source.count; i += 1) {
      let pos = table[order.indexOf(source.accidentals[i])] + KEY_SHIFT[base];
      // Tenor sharps climb from the lower F so the signature stays on the staff.
      if (base === 'tenor' && source.type === 'sharp') pos = [-2, 2, -1, 3, 0, 4, 1][i];
      if (pos > 5) pos -= 7;
      if (pos < -4) pos += 7;
      const y = yOf(pos);
      s.out.push(this.glyph(type, x + i * unit, y, 1, ' class="key-accidental"'));
      const b = box(type);
      s.sky.add(x + i * unit, x + i * unit + b.x1, y + b.y0, y + b.y1);
    }
  }

  drawTime(s, bar, x) {
    if (!bar.time || bar.timeHidden) return;
    if (bar.timeScale) {
      // One large signature to each family, drawn once the staves are placed.
      if (s === this.staves[0]) this.bigTimes.push({ bar, x: x * this.k });
      return;
    }
    if (bar.timeSymbol) { s.out.push(this.glyph(bar.timeSymbol === 'cut' ? 'timeSigCutCommon' : 'timeSigCommon', x, 40)); return; }
    const w = timeWidth(bar);
    const row = (digits, y) => {
      const wd = digits.map((d) => width(`time-${d === '+' ? 'plus' : d}`) + 2);
      let cx = x + (w - wd.reduce((a, b) => a + b, 0)) / 2;
      digits.forEach((d, i) => {
        const name = `time-${d === '+' ? 'plus' : d}`;
        s.out.push(this.glyph(name, cx - box(name).x0, y, 1, ' class="time-digit"'));
        cx += wd[i];
      });
    };
    row(timeText(bar), 20);
    row(String(bar.time[1]).split(''), 60);
  }

  linesAt(staff, at) {
    let n = staff.lines;
    for (const c of staff.lineChanges || []) if (c.at <= at + EPS) n = c.lines;
    return n;
  }

  voiceOut(s, voice) {
    if (!s.voices.has(voice.id)) s.voices.set(voice.id, []);
    return s.voices.get(voice.id);
  }

  drawBarContent(s, sb, b) {
    if (b.bar.rests) {
      const xa = b.x0 + b.size.lead + 14;
      const xb = b.x1 - 22;
      s.out.push(rect(xa + 26, 32, Math.max(0, xb - xa - 52), 16), this.glyph('restHBarLeft', xa, 40), this.glyph('restHBarRight', xb - width('restHBarRight'), 40));
      const digits = String(b.bar.rests).split('');
      let x = (xa + xb) / 2 - digits.reduce((a, d) => a + width(`time-${d}`) + 2, 0) / 2;
      digits.forEach((d) => { s.out.push(this.glyph(`time-${d}`, x, -26)); x += width(`time-${d}`) + 2; });
      s.sky.add(xa, xb, -48, 60);
      return;
    }
    for (const e of sb.entries) {
      if (e.hidden) continue; // eslint-disable-line no-continue
      const out = this.voiceOut(s, e.voice);
      if (e.rest) {
        const late = !e.fullMeasure && ((e.beam && e.alone) || (sb.polyphonic && e.restPos !== undefined));
        if (late) s.lateRests.push([out, sb, e, b, true]); else this.drawRest(s, out, sb, e, b);
        continue; // eslint-disable-line no-continue
      }
      const x = this.entryX(e);
      e.x = x;
      e.sys = this;
      const parts = [];
      this.drawHeads(s, parts, e, x);
      e.stemX = e.stemDown ? x + STEM / 2 : x + HEAD_W * e.scale - STEM / 2 - 0.6;
      if (e.value.head === 'half' && !e.stemDown) e.stemX -= 0.6;
      if (!e.beam) this.drawStem(s, parts, e);
      this.drawGraces(s, parts, e, x);
      if (e.el.arpeggio) this.drawArpeggio(s, parts, e, x);
      out.push(`<g class="note" data-beat="${r1(e.at)}" data-dur="${r1(e.dur)}">${parts.join('')}</g>`);
      if (e.beam) s.beams.add(e.beam);
    }
  }

  drawRest(s, out, sb, e, b, late = false) {
    if (e.fullMeasure) {
      if (sb.polyphonic && e.rank > 0) return;
      const mid = (b.x0 + (b.bi === this.first ? 0 : b.size.head / this.k) + b.x1 - b.size.tail / this.k) / 2;
      const y = 20 + (sb.polyphonic ? -SP : 0);
      const g = e.dur > 6 && b.bar.time && b.bar.time[0] / b.bar.time[1] >= 2 ? 'rest-whole' : 'rest-whole';
      out.push(this.glyph(g, mid - width(g) / 2, y, 1, ` class="rest" data-beat="${r1(e.at)}"`));
      s.sky.add(mid - 12, mid + 12, y, y + 12);
      e.x = mid - width(g) / 2;
      return;
    }
    let x = this.entryX(e);
    const g = restGlyph(e.value);
    let y = { 'rest-whole': 20 }[g] || 40;
    // Voices that rest together share one rest, in the middle.
    const alike = sb.entries.filter((o) => o.rest && !o.hidden && !o.fullMeasure && Math.abs(o.at - e.at) < EPS && o.restPos === undefined && Math.abs(o.dur - e.dur) < EPS);
    const shared = e.restPos === undefined && alike.length > 1 && !sb.entries.some((o) => !o.rest && !o.hidden && o.at < e.at + e.dur - EPS && o.at + o.dur > e.at + EPS);
    if (shared && alike[0] !== e) return;
    if (shared) { /* stays centred */ } else if (e.restPos !== undefined) y = yOf(Math.round(e.restPos / 2) * 2) - (g === 'rest-whole' ? 20 : 0);
    else if (sb.polyphonic) {
      y += (e.rank % 2 === 0 ? -1 : 1) * SP;
      // Step clear of the other voice's notes at this beat.
      const bx = box(g);
      for (const o of sb.entries) {
        if (o === e || o.rest || o.hidden || o.at > e.at + e.dur - EPS || o.at + o.dur < e.at + EPS) continue; // eslint-disable-line no-continue
        const ys = o.notes.map((n) => yOf(n.pos));
        if (e.rank % 2 === 0) while (y + bx.y1 > Math.min(...ys) - 12) y -= SP;
        else while (y + bx.y0 < Math.max(...ys) + 12) y += SP;
      }
    }
    if (late) [x, y] = this.clearRest(sb, e, x, y, box(g));
    e.x = x;
    out.push(this.glyph(g, x, y, 1, ` class="rest" data-beat="${r1(e.at)}"`));
    if ((g === 'rest-whole' || g === 'rest-half') && (y < 0 || y > 80)) out.push(line(x - 6, y, x + width(g) + 6, y, THIN));
    const bx = box(g);
    s.sky.add(x, x + bx.x1, y + bx.y0, y + bx.y1);
    for (let i = 0; i < e.dots; i += 1) out.push(this.glyph('dot', x + bx.x1 + 7 + i * 11, y + (g === 'rest-whole' ? 10 : -10)));
    e.top = y + bx.y0;
    e.bottom = y + bx.y1;
  }

  /**
   * Step a rest, by whole spaces, clear of the other voices' notes and of the
   * beam that runs over it. Beside a stem alone it moves right instead.
   */
  clearRest(sb, e, x0, y0, bx) {
    let x = x0;
    let y = y0;
    const meets = (top, bottom) => y + bx.y0 < bottom + 2 && y + bx.y1 > top - 2;
    for (const o of sb.entries) {
      if (o.voice === e.voice || o.rest || o.hidden || o.sys !== this) continue; // eslint-disable-line no-continue
      const heads = o.heads.filter((h) => h.note.staff === e.staff);
      const stem = o.stemTip !== undefined && !o.crossStaff && !(o.beam && o.beam.cross);
      const inHeads = () => heads.some((h) => o.x + h.dx < x + bx.x1 && o.x + h.dx + h.w > x) && meets(o.top, o.bottom);
      const inStem = () => stem && o.stemX > x - 3 && o.stemX < x + bx.x1 + 3 && meets(Math.min(o.stemTip, o.top), Math.max(o.stemTip, o.bottom));
      if (o.stemDown && (o.beam || !o.value.flags) && inStem() && !inHeads()) x = Math.max(x, o.stemX + 0.35 * SP);
      const middle = y + (bx.y0 + bx.y1) / 2;
      const up = middle < o.top || (middle <= o.bottom && e.rank % 2 === 0);
      while (inHeads() || inStem()) y += up ? -SP : SP;
    }
    for (const { dir, xa, xb, edge } of (e.beam && e.beam.strokes) || []) {
      if (xa > x + bx.x1 + 3 || xb < x - 3) continue; // eslint-disable-line no-continue
      const [l, r] = [edge(x), edge(x + bx.x1)];
      if (dir < 0) while (y + bx.y0 < Math.max(l, r) + REST_CLEAR) y += SP;
      else while (y + bx.y1 > Math.min(l, r) - REST_CLEAR) y -= SP;
    }
    return [x, y];
  }

  drawHeads(s, parts, e, x) {
    const sc = e.scale;
    const ledger = new Map();
    for (const h of e.heads) {
      const target = h.note.staff === e.staff ? null : h.note.staff;
      const piece = [];
      const hx = x + h.dx;
      if (!h.invisible) {
        if (h.accidental) {
          const a = h.accidental;
          piece.push(this.glyph(a.glyph, x + a.dx, a.y, sc, ' class="accidental"'));
          const ab = box(a.glyph);
          if (!target) s.sky.add(x + a.dx, x + a.dx + ab.x1 * sc, a.y + ab.y0 * sc, a.y + ab.y1 * sc, { accidentalOf: e });
          if (a.parens) {
            const p = box('accidentalParensLeft');
            piece.push(this.glyph('accidentalParensLeft', x + a.dx - p.x1 * sc, a.y, sc), this.glyph('accidentalParensRight', x + a.dx + ab.x1 * sc, a.y, sc));
            if (!target) s.sky.add(x + a.dx - (p.x1 - p.x0) * sc, x + a.dx + (ab.x1 + box('accidentalParensRight').x1) * sc, a.y + p.y0 * sc, a.y + p.y1 * sc, { accidentalOf: e });
          }
        }
        const g = box(h.glyph);
        piece.push(this.glyph(h.glyph, hx - g.x0 * sc, h.y, sc, ' class="note-head"'));
        const { pos } = h.note;
        const edge = e.staff.lines === 5 || e.staff.lines === 0 ? 6 : 99;
        for (let p = edge; p <= pos; p += 2) this.ledger(ledger, target, p, hx, h.w);
        for (let p = -edge; p >= pos; p -= 2) this.ledger(ledger, target, p, hx, h.w);
      }
      if (target) this.onStaff(target.index, piece.join(''), hx - 4, hx + h.w + 4, h.y - 10, h.y + 10);
      else { parts.push(...piece); s.sky.add(hx, hx + h.w, h.y - 10, h.y + 10); }
    }
    for (const [key, [a, b]] of ledger) {
      const [si, p] = key.split('|');
      if (si === '-') s.ledgers.push({ x0: a - 7 * sc, x1: b + 7 * sc, y: yOf(Number(p)) });
      const mark = line(a - 7 * sc, yOf(Number(p)), b + 7 * sc, yOf(Number(p)), THIN);
      if (si === '-') parts.push(mark); else this.onStaff(Number(si), mark, a, b, yOf(Number(p)), yOf(Number(p)));
    }
    if (e.dots) {
      e.dotYs.forEach((y) => {
        for (let i = 0; i < e.dots; i += 1) {
          const dot = this.glyph('dot', x + e.dotX + i * 11 * sc, y, sc, ' class="augmentation-dot"');
          if (e.crossStaff) this.onStaff(e.notes[0].staff.index, dot, x, x, y, y); else parts.push(dot);
        }
      });
    }
    const own = e.heads.filter((h) => h.note.staff === e.staff);
    const ys = (own.length ? own : e.heads).map((h) => h.y);
    e.top = Math.min(...ys) - 10;
    e.bottom = Math.max(...ys) + 10;
  }

  ledger(map, target, p, x, w) {
    const k = `${target ? target.index : '-'}|${p}`;
    const m = map.get(k);
    if (m) { m[0] = Math.min(m[0], x); m[1] = Math.max(m[1], x + w); } else map.set(k, [x, x + w]);
  }

  /** Ink that belongs to another staff of this system. */
  onStaff(index, svg, x0, x1, y0, y1) {
    const t = this.staves[index];
    t.sky.add(x0, x1, y0, y1);
    t.late.push(svg);
  }

  /** Where a stem would end on its own, in staff coordinates. */
  stemEnd(e) {
    const ys = e.heads.map((h) => h.y);
    const extra = Math.min(1, Math.max(0, e.value.flags - 2)) * 14; // longer flags carry their own stem
    const len = (3.5 * SP + extra) * (e.cue ? 0.8 : 1);
    if (e.stemDown) {
      const y = Math.max(...ys);
      let end = y + (y > 40 ? Math.max(2.5 * SP + extra, len - (y - 40) * 0.25) : len);
      if (e.alone && end < 40) end = 40;
      return end;
    }
    const y = Math.min(...ys);
    let end = y - (y < 40 ? Math.max(2.5 * SP + extra, len - (40 - y) * 0.25) : len);
    if (e.alone && end > 40) end = 40;
    return end;
  }

  drawStem(s, parts, e) {
    if (!e.value.stem || e.el.stem === 'none' || !e.heads.length) return;
    const ys = e.heads.map((h) => h.y);
    const y0 = e.stemDown ? Math.min(...ys) + 2 : Math.max(...ys) - 2;
    let y1 = this.stemEnd(e);
    const strokes = typeof e.el.tremolo === 'number' ? e.el.tremolo : 0;
    if (strokes) y1 += (e.stemDown ? 1 : -1) * Math.max(0, strokes - 1) * 6;
    const svg = line(e.stemX, y0, e.stemX, y1, STEM, ' class="note-stem"');
    e.stemTip = y1;
    let flag = '';
    if (e.value.flags) {
      flag = this.glyph(`flag${FLAG_NAMES[Math.min(8, e.value.flags) - 1]}${e.stemDown ? 'Down' : 'Up'}`, e.stemX - STEM / 2, y1, e.scale, ' class="flag"');
    }
    const trem = strokes ? this.tremolo(e, strokes, y1) : '';
    if (e.crossStaff && e.heads.every((h) => h.note.staff !== e.staff)) {
      this.onStaff(e.notes[0].staff.index, svg + flag + trem, e.stemX - 1, e.stemX + (flag ? 22 : 1), Math.min(y0, y1), Math.max(y0, y1));
      return;
    }
    if (e.crossStaff) { // a chord spread over two staves
      this.later.push(() => {
        const abs = e.heads.map((h) => this.staves[h.note.staff.index].y + h.y);
        const own = this.staves[e.staff.index].y;
        const far = e.stemDown ? Math.max(...abs) + 3.5 * SP : Math.min(...abs) - 3.5 * SP;
        this.overlay.push(line(e.stemX, e.stemDown ? Math.min(...abs) : Math.max(...abs), e.stemX, far, STEM));
        e.stemTip = far - own;
      });
      return;
    }
    parts.push(svg, flag, trem);
    if (trem) s.sky.add(...e.tremoloInk);
    s.sky.add(e.stemX - 1, e.stemX + (flag ? 20 : 1), Math.min(y0, y1), Math.max(y0, y1));
  }

  tremolo(e, strokes, tip) {
    const n = Math.min(5, strokes);
    const near = e.stemDown ? Math.max(...e.heads.map((h) => h.y)) : Math.min(...e.heads.map((h) => h.y));
    const mid = e.value.flags || e.beam ? tip + (e.stemDown ? -1 : 1) * (e.value.flags * 15 + n * 7) : (near + tip) / 2 + (e.stemDown ? 4 : -4);
    return this.strokes(e, n, mid);
  }

  /** Tremolo strokes on a stem, and the room they take. */
  strokes(e, n, y) {
    const b = box(`tremolo${n}`);
    e.tremoloInk = [e.stemX + b.x0, e.stemX + b.x1, y + b.y0, y + b.y1];
    return this.glyph(`tremolo${n}`, e.stemX, y, 1, ' class="tremolo"');
  }

  drawGraces(s, parts, e, x) {
    if (!e.graces.length) return;
    for (const list of [e.graces.filter((g) => !g.after), e.graces.filter((g) => g.after)]) {
      if (!list.length) continue; // eslint-disable-line no-continue
      const beamed = list.length > 1 && list.every((g) => g.value.flags > 0);
      const dir = list[0].stemDown ? 1 : -1;
      const tips = list.map((g) => {
        const ys = g.heads.map((h) => h.y);
        return dir > 0 ? Math.max(...ys) + 46 : Math.min(...ys) - 46;
      });
      let a = tips[0];
      let z = tips[tips.length - 1];
      if (beamed) {
        const slope = Math.max(-10, Math.min(10, z - a));
        const at = (i) => slope * (i / (list.length - 1));
        a = (dir > 0 ? Math.max : Math.min)(...tips.map((t, i) => t - at(i)));
        z = a + slope;
      }
      list.forEach((g, i) => {
        const gx = x + g.x;
        g.absX = gx;
        const led = new Map();
        for (const h of g.heads) {
          if (h.accidental) parts.push(this.glyph(h.accidental.glyph, gx + h.accidental.dx, h.y, GRACE));
          parts.push(this.glyph(h.glyph, gx + h.dx, h.y, GRACE, ' class="note-head grace"'));
          for (let p = 6; p <= h.note.pos; p += 2) this.ledger(led, null, p, gx + h.dx, h.w);
          for (let p = -6; p >= h.note.pos; p -= 2) this.ledger(led, null, p, gx + h.dx, h.w);
          s.sky.add(gx + h.dx, gx + h.dx + h.w, h.y - 7, h.y + 7);
        }
        for (const [k, [l, r]] of led) parts.push(line(l - 4, yOf(Number(k.split('|')[1])), r + 4, yOf(Number(k.split('|')[1])), 2.4));
        g.top = Math.min(...g.heads.map((h) => h.y)) - 7;
        g.bottom = Math.max(...g.heads.map((h) => h.y)) + 7;
        if (!g.value.stem) return;
        const sx = dir > 0 ? gx + 0.8 : gx + HEAD_W * GRACE - 1.2;
        const tip = beamed ? a + (z - a) * (i / (list.length - 1)) : tips[i];
        g.stemX = sx;
        g.tip = tip;
        parts.push(line(sx, dir > 0 ? Math.min(...g.heads.map((h) => h.y)) : Math.max(...g.heads.map((h) => h.y)), sx, tip, 1.7));
        s.sky.add(sx - 1, sx + 1, Math.min(tip, g.top), Math.max(tip, g.bottom));
        if (!beamed && g.value.flags) {
          parts.push(this.glyph(`flag${['', '8th', '16th', '32nd'][Math.min(3, g.value.flags)]}${dir > 0 ? 'Down' : 'Up'}`, sx - 0.8, tip, GRACE));
          if (g.type === 'acciaccatura') parts.push(line(sx - 9, tip - dir * 12, sx + 14, tip - dir * 30, 1.8));
        }
      });
      if (beamed) {
        const n = Math.min(...list.map((g) => g.value.flags));
        for (let k = 0; k < n; k += 1) {
          const o = -dir * k * 9;
          const xa = list[0].stemX - 0.8;
          const xz = list[list.length - 1].stemX + 0.8;
          parts.push(`<path class="beam" d="M${r1(xa)} ${r1(a + o)}L${r1(xz)} ${r1(z + o)}v${-dir * 6}L${r1(xa)} ${r1(a + o - dir * 6)}Z"/>`);
        }
        if (list[0].type === 'acciaccatura') parts.push(line(list[0].stemX - 9, a - dir * 16, list[0].stemX + 14, a + dir * 5, 1.8));
      }
    }
  }

  drawArpeggio(s, parts, e, x) {
    const top = Math.min(...e.heads.map((h) => h.y)) - 10;
    const bottom = Math.max(...e.heads.map((h) => h.y)) + 10;
    parts.push(`<g class="arpeggio" transform="translate(${r1(x + e.arpX)} ${r1(bottom)}) rotate(-90)">${this.wavy(0, bottom - top, 0, 'wiggleArpeggiatoUp')}</g>`);
  }

  // ---- beams -----------------------------------------------------------

  drawBeam(s, beam) {
    const notes = beam.entries.filter((e) => !e.rest && !e.hidden && e.sys === this && e.heads.length);
    beam.strokes = null;
    if (notes.length < 2) { notes.forEach((e) => { const p = []; this.drawStem(s, p, e); this.voiceOut(s, e.voice).push(...p); }); return; }
    if (beam.cross) {
      const top = Math.min(...notes.map((e) => e.notes[0].staff.index));
      const inUpper = notes.filter((e) => e.notes[0].staff.index === top);
      const inLower = notes.filter((e) => e.notes[0].staff.index !== top);
      if (inUpper.length && inLower.length) {
        const levels = Math.max(...notes.map((e) => e.value.flags));
        this.crossBeams.push({
          upper: top, lower: Math.max(...inLower.map((e) => e.notes[0].staff.index)),
          reach: Math.max(...inUpper.flatMap((e) => e.heads.map((h) => h.y))) - Math.min(...inLower.flatMap((e) => e.heads.map((h) => h.y))) + 5.2 * SP + (levels - 1) * 15,
        });
        const c = this.crossBeams[this.crossBeams.length - 1];
        Object.assign(c, { beam, notes, hang: inUpper, levels });
        if (beam.split) return;
        inUpper.forEach((e) => this.staves[top].sky.add(e.stemX - 2, e.stemX + 2, e.top, e.bottom + 1.6 * SP));
        this.later.push(() => this.drawCrossBeam(c));
        return;
      }
    }
    const home = notes[0].notes[0].staff;
    const t = this.staves[home.index];
    const dir = beam.stemDown ? 1 : -1;
    // A rest with another voice beyond it has nowhere to go: the beam clears it.
    const rests = home === s.staff ? beam.entries.filter((e) => e.rest && !e.hidden && !e.alone && e.restPos === undefined && e.top !== undefined && e.bar >= this.first && e.bar <= this.last) : [];
    const out = this.beamInk(notes, dir, (e, y) => y, rests);
    if (home === s.staff) beam.strokes = out.strokes;
    const target = home === s.staff ? this.voiceOut(s, beam.voice) : t.late;
    target.push(out.svg);
    notes.forEach((e) => t.sky.add(e.stemX - 2, e.stemX + 2, Math.min(e.stemTip, e.top), Math.max(e.stemTip, e.bottom)));
    notes.forEach((e) => { if (e.tremoloInk) t.sky.add(...e.tremoloInk); });
    for (let i = 1; i < notes.length; i += 1) {
      const [p, q] = [notes[i - 1], notes[i]];
      t.sky.add(p.stemX, q.stemX, Math.min(p.stemTip, q.stemTip), Math.max(p.stemTip, q.stemTip));
    }
  }

  /** The beam's slope and height, then its stems and strokes. */
  beamInk(notes, dir, toY, rests = []) {
    const near = notes.map((e) => {
      const ys = e.heads.map((h) => toY(e, h.y, h));
      return dir > 0 ? Math.max(...ys) : Math.min(...ys);
    });
    const far = notes.map((e) => {
      const ys = e.heads.map((h) => toY(e, h.y, h));
      return dir > 0 ? Math.min(...ys) : Math.max(...ys);
    });
    const n = notes.length;
    const xs = notes.map((e) => e.stemX);
    const span = xs[n - 1] - xs[0] || 1;
    const maxFlags = Math.max(...notes.map((e) => e.value.flags));
    const small = notes.every((e) => e.cue) ? 0.75 : 1;
    let rise = near[n - 1] - near[0];
    // A middle note beyond the line between the ends keeps the beam level.
    const inner = near.slice(1, -1);
    const outer = dir > 0 ? Math.max(near[0], near[n - 1]) : Math.min(near[0], near[n - 1]);
    if (inner.some((y) => (dir > 0 ? y >= outer : y <= outer)) && n > 2) rise = 0;
    const cap = Math.min(SP * 1.25, span * 0.18, Math.abs(rise) * 0.5);
    rise = Math.sign(rise) * cap;
    const at = (x) => rise * ((x - xs[0]) / span);
    const stack = (maxFlags - 1) * (BEAM + BEAM_GAP) * small;
    const min = (maxFlags >= 3 ? 2.6 : 3) * SP * small + stack * (maxFlags >= 3 ? 1 : 0.55);
    let y0 = (dir > 0 ? Math.max : Math.min)(...notes.map((e, i) => near[i] + dir * min - at(xs[i])));
    // Beams reach at least the middle line when the notes sit on ledgers.
    if (notes[0].alone && toY(notes[0], 0) === 0) {
      if (dir > 0 && y0 < 40 - Math.min(0, rise)) y0 = 40 - Math.min(0, rise);
      if (dir < 0 && y0 > 40 - Math.max(0, rise)) y0 = 40 - Math.max(0, rise);
    }
    for (const e of rests) {
      const gap = REST_CLEAR + stack + BEAM * small - dir * at(e.x);
      y0 = dir > 0 ? Math.max(y0, e.bottom + gap) : Math.min(y0, e.top - gap);
    }
    const yAt = (x) => y0 + at(x);
    const svg = [];
    notes.forEach((e, i) => {
      const tip = yAt(xs[i]);
      svg.push(line(xs[i], far[i] + (dir > 0 ? 2 : -2), xs[i], tip, STEM, ' class="note-stem"'));
      e.stemTip = tip;
      if (typeof e.el.tremolo === 'number') svg.push(this.tremoloAt(e, tip, dir));
    });
    const strokes = [];
    svg.push(this.beamStrokes(notes, xs, yAt, dir, small, strokes));
    return { svg: `<g class="beam-group">${svg.join('')}</g>`, strokes };
  }

  tremoloAt(e, tip, dir) {
    return this.strokes(e, Math.min(5, e.el.tremolo), tip - dir * (e.value.flags * 15 + e.el.tremolo * 6 + 2));
  }

  beamStrokes(notes, xs, yAt, dir, small = 1, strokes = []) {
    const n = notes.length;
    const th = BEAM * small;
    const pitch = (BEAM + BEAM_GAP) * small;
    const stroke = (xa, xb, level) => {
      const o = -dir * level * pitch;
      strokes.push({ dir, xa, xb, edge: (x) => yAt(x) + o - dir * th }); // the side toward the notes
      return `<path class="beam" d="M${r1(xa)} ${r1(yAt(xa) + o)}L${r1(xb)} ${r1(yAt(xb) + o)}v${r1(-dir * th)}L${r1(xa)} ${r1(yAt(xa) + o - dir * th)}Z"/>`;
    };
    let svg = '';
    const levels = Math.max(...notes.map((e) => e.value.flags));
    for (let level = 0; level < levels; level += 1) {
      let i = 0;
      while (i < n) {
        if (notes[i].value.flags <= level) { i += 1; continue; } // eslint-disable-line no-continue
        let j = i;
        while (j + 1 < n && notes[j + 1].value.flags > level && !(level >= 1 && this.beamSplits(notes[j], notes[j + 1], level))) j += 1;
        if (j > i) svg += stroke(xs[i] - STEM / 2, xs[j] + STEM / 2, level);
        else {
          // A lone short note: a stub toward the note it shares a beat with.
          const back = i === n - 1 || (i > 0 && notes[i - 1].dots > 0) || (i > 0 && notes[i].at - notes[i - 1].at > notes[i].dur + EPS && Math.floor(notes[i - 1].beat + EPS) === Math.floor(notes[i].beat + EPS));
          const room = back ? xs[i] - xs[i - 1] : xs[i + 1] - xs[i];
          const len = Math.min(22 * small, room * 0.5);
          svg += back ? stroke(xs[i] - len, xs[i] + STEM / 2, level) : stroke(xs[i] - STEM / 2, xs[i] + len, level);
        }
        i = j + 1;
      }
    }
    return svg;
  }

  beamSplits(a, b, level) {
    // Only the main beam runs on over a rest.
    if (b.at > a.at + a.dur + EPS) return true;
    return b.el.beamBreak !== undefined && b.el.beamBreak <= level + 1 && a.dur > 0;
  }

  /**
   * Place a beam between two staves before the marks, so that they can keep
   * clear of it. That takes the distance between the staves: a guess at first,
   * and `crossBeamsMoved` draws the system again if the marks widened it.
   */
  shapeCrossBeam(c) {
    if (!this.apart) this.apart = new Map();
    if (!this.crossRoom) this.crossRoom = new Map();
    const key = `${c.upper}|${c.lower}`;
    const [up, low] = [this.staves[c.upper], this.staves[c.lower]];
    const { room, stem } = this.crossRoom.get(c.beam) || {}; // the beam stays above `room`, in the lower staff's units
    const wanted = Math.min(80 + 9 * SP, c.beam.split ? 0 : c.reach);
    const held = room === undefined ? 0 : this.crossLowest(c, 0) + stem + c.levels * 15 - room;
    c.apart = Math.max(this.floorBetween(up, low), wanted, held, this.apart.get(key) || 0);
    this.apart.set(key, c.apart);
    c.ink = [];
    if (c.beam.split) { this.drawSplitBeam(c); return; }
    const { yAt, stems, xs } = this.crossBeamShape(c, 0, c.apart);
    stems.forEach(([x, y0, y1], i) => c.ink.push({ x0: x - 2, x1: x + 2, y0: Math.min(y0, y1), y1: Math.max(y0, y1), stands: !c.hang.includes(c.notes[i]) }));
    for (let i = 1; i < xs.length; i += 1) c.ink.push({ x0: xs[i - 1], x1: xs[i], y0: Math.min(yAt(xs[i - 1]), yAt(xs[i])) - c.levels * 15 + 5, y1: Math.max(yAt(xs[i - 1]), yAt(xs[i])) });
  }

  /** The lowest head whose stem hangs down to the beam. */
  crossLowest({ hang }, y) { return y + Math.max(...hang.flatMap((e) => e.heads.map((h) => h.y))); }

  /** Whether the staves ended up farther apart than the beams between them assumed. */
  crossBeamsMoved() {
    this.passes = (this.passes || 0) + 1;
    let moved = false;
    for (const c of this.crossBeams) {
      const apart = this.staves[c.lower].y - this.staves[c.upper].y;
      if (apart > c.apart + 0.5 || c.retry) { this.apart.set(`${c.upper}|${c.lower}`, apart); moved = true; }
    }
    return moved && this.passes < 6;
  }

  /** Slope, height and stems of a beam between staves whose top lines lie at `top` and `bottom`. */
  crossBeamShape(c, top, bottom) {
    const { notes, hang, levels } = c;
    const yOfHead = (h) => (h.note.staff.index === c.upper ? top : h.note.staff.index === c.lower ? bottom : this.staves[h.note.staff.index].y) + h.y;
    const highest = Math.min(...notes.filter((e) => !hang.includes(e)).flatMap((e) => e.heads.map(yOfHead)));
    const xs = notes.map((e) => e.stemX);
    const a = notes[0].heads[0].y;
    const slope = notes[0].heads[0].note.staff === notes[notes.length - 1].heads[0].note.staff
      ? Math.max(-10, Math.min(10, (notes[notes.length - 1].heads[0].y - a) * 0.3)) : 0;
    let mid = (this.crossLowest(c, top) + highest) / 2 + ((levels - 1) * 15) / 2;
    if (this.crossRoom.has(c.beam)) mid = Math.min(mid, bottom + this.crossRoom.get(c.beam).room - Math.abs(slope) / 2);
    const yAt = (x) => mid + slope * ((x - xs[0]) / (xs[xs.length - 1] - xs[0] || 1) - 0.5);
    const stems = notes.map((e, i) => {
      const abs = e.heads.map(yOfHead);
      // The main beam is the lower edge, so stems from above run through to it.
      return [xs[i], hang.includes(e) ? Math.min(...abs) : Math.max(...abs), yAt(xs[i]) - (hang.includes(e) ? 0 : (e.value.flags - 1) * 15)];
    });
    return { xs, yAt, stems };
  }

  /** A beam whose notes sit on two staves, drawn once the staves are placed. */
  drawCrossBeam(c) {
    const { xs, yAt, stems } = this.crossBeamShape(c, this.staves[c.upper].y, this.staves[c.lower].y);
    stems.forEach(([x, y0, y1]) => this.overlay.push(line(x, y0, x, y1, STEM)));
    this.overlay.push(this.beamStrokes(c.notes, xs, yAt, 1));
  }

  /** The beam of a chord on both staves lies outside them, like that of one staff. */
  drawSplitBeam(c) {
    const down = c.notes[0].stemDown;
    const index = down ? c.lower : c.upper;
    const t = this.staves[index];
    const shift = (staff) => (staff.index === index ? 0 : down ? -c.apart : c.apart);
    t.late.push(this.beamInk(c.notes, down ? 1 : -1, (e, y, h) => (h ? y + shift(h.note.staff) : NaN)).svg);
    c.notes.forEach((e, i) => {
      const ys = e.heads.map((h) => h.y + shift(h.note.staff));
      if (i) t.sky.add(c.notes[i - 1].stemX, e.stemX, Math.min(c.notes[i - 1].stemTip, e.stemTip), Math.max(c.notes[i - 1].stemTip, e.stemTip));
      const toUpper = down ? c.apart : 0;
      c.ink.push({ x0: e.stemX - 2, x1: e.stemX + 2, y0: Math.min(e.stemTip, ...ys) + toUpper, y1: Math.max(e.stemTip, ...ys) + toUpper, stands: true });
    });
    c.notes.forEach((e) => { e.stemTip -= shift(e.notes[0].staff); });
  }

  /**
   * Room between the staves for a dynamic beside or under a beam that joins
   * them: it moves up to 2.5 spaces left, or a little right, to clear stems and
   * barlines. Under a beam it sits close, and the beam gives way upward.
   * False if there is none.
   */
  fitBetween(s, it, others) {
    const beams = this.crossBeams.filter((c) => c.upper === s.staff.index);
    const meets = (x0, x1, pad) => (o) => o.x1 > x0 - pad && o.x0 < x1 + pad;
    const inks = beams.flatMap((c) => c.ink.map((k) => ({ ...k, c })));
    const lean = /f$/.test(it.el.dynamic) ? F_LEAN : 0;
    if (!inks.some(meets(it.x0, it.x1 + lean, 4))) return true;
    const [top, bottom] = this.dynamicInk(it.size);
    const walls = [...others, ...[this.x0, ...this.bars.map((b) => b.x1)].map((x) => ({ x0: x - 2, x1: x + 2 }))];
    for (const by of [0, -4, 4, -8, 8, -12, -16, -20, -24, -28, -32, -36, -40, -44, -50]) {
      const [x0, x1] = [it.x0 + by, it.x1 + by + lean];
      const over = inks.filter(meets(x0, x1, 4));
      if (walls.some(meets(x0, x1, 4)) || over.some((k) => k.stands)) continue; // eslint-disable-line no-continue
      const low = this.staves[beams[0].lower];
      const floor = Math.min(0, low.sky.topIn(x0, x1)) - CROSS_FLOOR - (bottom - top); // the highest the mark's top may lie, from the lower staff
      const under = s.sky.bottomIn(x0, x1);
      const need = (stem) => (over.length ? Math.max(...over.map((k) => this.crossLowest(k.c, 0) + stem + k.c.levels * 15)) + CROSS_CLEAR : Math.max(80, under) + 7);
      const stem = CROSS_STEMS.find((v) => need(v) - floor <= 80 + CROSS_GAP);
      if (!stem) continue; // eslint-disable-line no-continue
      it.x0 = x0;
      it.x1 = x1 - lean;
      if (over.length) {
        const beamLow = Math.max(...over.map((k) => k.y1));
        const room = floor - CROSS_CLEAR;
        for (const { c } of over) {
          if (beamLow <= c.apart + room + 0.5) continue; // eslint-disable-line no-continue
          const old = this.crossRoom.get(c.beam) || { room, stem };
          this.crossRoom.set(c.beam, { room: Math.min(room, old.room), stem: Math.min(stem, old.stem) });
          c.retry = true;
        }
        it.mid = Math.max(beamLow, under) + CROSS_CLEAR - top - 8;
      } else {
        // Beside the beam: toward the middle of the space, up to 1.75 spaces lower than it has to be.
        const high = Math.max(80, under) + 7;
        it.mid = high + Math.max(0, Math.min(1.75 * SP, (beams[0].apart + floor - high) / 2)) - top - 8;
      }
      return true;
    }
    return false;
  }

  // ---- marks attached to notes ------------------------------------------

  staffEntries(s) {
    const list = [];
    for (const b of this.bars) for (const e of s.staff.bars[b.bi].entries) if (!e.hidden && e.x !== undefined && e.sys === this) list.push(e);
    return list;
  }

  /**
   * Harmonic diamonds and the letters of strings come as text at a beat, but
   * belong to the note there: the highest one, or the lowest if they are
   * written below. The rest of the text is left to drawTexts.
   */
  attachMarks(s) {
    const outer = (e, below) => e.heads.reduce((a, b) => ((below ? b.y > a.y : b.y < a.y) ? b : a));
    s.attached = new Set();
    s.stringNames = new Map();
    const entries = this.staffEntries(s).filter((e) => !e.rest && e.heads.length);
    entries.forEach((e) => { e.harmonic = null; });
    for (const m of this.markers(s, (el) => el.text !== undefined && !el.system)) {
      const runs = this.runsOf(m.el);
      const harmonic = runs.length === 1 && /^noteheadDiamond/.test(runs[0].glyph || '');
      if (!harmonic && !(runs.length === 1 && /^\s*[A-EG]\s*$/.test(runs[0].text || ''))) continue; // eslint-disable-line no-continue
      const below = m.el.placement === 'below';
      const height = (e) => outer(e, below).y * (below ? -1 : 1);
      const [e] = entries.filter((o) => Math.abs(o.at - m.at) < EPS).sort((a, b) => height(a) - height(b));
      if (!e) continue; // eslint-disable-line no-continue
      s.attached.add(m);
      const head = outer(e, below);
      const cx = e.x + head.dx + head.w / 2;
      if (harmonic) e.harmonic = { above: !below, cx, w: head.w }; else s.stringNames.set(m, { e, cx });
    }
  }

  /**
   * String letters, before the dynamics so that these stay outside: centred
   * on their note, below the staff in one row, above it each close to its
   * note. Two letters of one note stand in a column.
   */
  drawStringNames(s) {
    const columns = new Map();
    for (const [m, { e, cx }] of s.stringNames) {
      const above = m.el.placement !== 'below';
      const key = `${above}${e.at}`;
      if (!columns.has(key)) columns.set(key, { above, cx, items: [] });
      const [run] = this.runsOf(m.el);
      const item = this.textItem([{ ...run, text: run.text.trim() }]);
      columns.get(key).items.push({ ...item, h: item.h - 7 });
    }
    const all = [...columns.values()];
    for (const c of all) {
      const w = Math.max(...c.items.map((i) => i.w)) / 2;
      c.y = c.above ? Math.min(0, s.sky.topIn(c.cx - w, c.cx + w)) - NAME_GAP : Math.max(80, s.sky.bottomIn(c.cx - w, c.cx + w)) + NAME_GAP;
    }
    const low = all.filter((c) => !c.above).sort((a, b) => a.y - b.y);
    if (low.length) {
      const usual = low[Math.floor((low.length - 1) / 2)].y;
      const row = Math.max(...low.filter((c) => c.y <= usual + NAME_DROP).map((c) => c.y));
      low.forEach((c) => { c.y = Math.max(c.y, row); });
    }
    for (const { cx, items, above, y } of all) {
      let at = y;
      for (const { w, h, svg } of items) {
        const base = above ? at : at + h;
        s.out.push(`<g class="string-name" transform="translate(${r1(cx - w / 2)} ${r1(base)})">${svg}</g>`);
        s.sky.add(cx - w / 2, cx + w / 2, base - h, base);
        at = above ? base - h - NAME_GAP : base + NAME_GAP;
      }
    }
  }

  drawTies(s) {
    for (const t of this.spanners.ties.get(s.staff) || []) {
      const a = t.from.at >= this.start - EPS && t.from.at < this.end - EPS;
      const z = t.to && t.to.at >= this.start - EPS && t.to.at < this.end - EPS;
      if (!a && !z) continue; // eslint-disable-line no-continue
      const src = a ? t.from : t.to;
      const note = a ? t.note : t.toNote;
      if (src.sys !== this || !src.heads) continue; // eslint-disable-line no-continue
      const target = note.staff === s.staff ? s : this.staves[note.staff.index];
      const y = yOf(note.pos);
      const chord = src.heads.filter((h) => h.note.staff === note.staff).map((h) => h.note.pos);
      let up;
      if (src.forced && !src.alone) up = src.forced === 'up';
      else if (chord.length > 1) {
        const mid = (Math.max(...chord) + Math.min(...chord)) / 2;
        up = note.pos > mid || (note.pos === mid && src.stemDown);
      } else up = src.stemDown;
      const headAt = (e, n) => { const h = e.heads.find((q) => q.note === n); return h ? e.x + h.dx : e.x; };
      // Beside a harmonic's diamond a tie starts and ends at the side of the head.
      const single = chord.length === 1 && ![t.from, t.to].some((e) => e && e.harmonic);
      const inset = single ? HEAD_W * 0.55 : (t.from.harmonic ? t.from.harmonic.w : HEAD_W) + 3;
      let xa = a ? headAt(t.from, t.note) + inset : this.x0 + this.preludeW - 14;
      let xz = z ? headAt(t.to, t.toNote) + (single ? HEAD_W * 0.45 : -3) : this.x1 - 4;
      if (!t.to) {
        const next = Math.min(this.x1 - 6, t.from.at + t.from.dur < this.end - EPS ? this.xAt(t.from.at + t.from.dur) - 8 : Infinity);
        xz = Math.max(xa + 24, Math.min(xa + 90, next));
      }
      if (t.from.dots && a && !single) xa += 8 + 10 * t.from.dots;
      if (xz - xa < 14) { const c = (xa + xz) / 2; xa = c - 8; xz = c + 8; }
      const ya = y + (up ? -1 : 1) * (single ? 13 : 5);
      target.late.push(this.arc(xa, ya, xz, ya, up, Math.min(18, 8 + (xz - xa) * 0.05), 'tie', 4));
      const h = Math.min(18, 8 + (xz - xa) * 0.05) * 0.75;
      target.sky.add(xa + 4, xz - 4, up ? ya - h : ya, up ? ya : ya + h);
    }
  }

  arc(xa, ya, xz, yz, up, h, cls, thick = 5, dashed = false) {
    const d = up ? -1 : 1;
    const c = Math.min((xz - xa) * 0.3, 60);
    const outer = `M${r1(xa)} ${r1(ya)}C${r1(xa + c)} ${r1(ya + d * h)} ${r1(xz - c)} ${r1(yz + d * h)} ${r1(xz)} ${r1(yz)}`;
    if (dashed) return `<path class="${cls}" d="${outer}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-dasharray="9 7"/>`;
    const i = h - thick * 1.33;
    return `<path class="${cls}" d="${outer}C${r1(xz - c)} ${r1(yz + d * i)} ${r1(xa + c)} ${r1(ya + d * i)} ${r1(xa)} ${r1(ya)}Z" stroke="currentColor" stroke-width="0.8" stroke-linejoin="round"/>`;
  }

  /**
   * All marks of a note in one stack: dot or line nearest, then the accent.
   * Dots and lines alone may sit in a space of the staff; a stack with an
   * accent or a harmonic's diamond stands wholly outside it. The diamond goes
   * over dots and lines, under an accent, and a slur meets it at its side.
   * `afterSlurs` picks the stacks that go outside a slur ending on their note.
   */
  drawArticulations(s, afterSlurs) {
    const NAMES = {
      staccato: 'staccato', accent: 'accent', tenuto: 'tenuto', marcato: 'marcato', portato: ['tenuto', 'staccato'], staccatissimo: 'staccatissimo',
    };
    const order = ['staccato', 'staccatissimo', 'tenuto', 'harmonic', 'accent', 'marcato'];
    for (const e of this.staffEntries(s)) {
      const list = e.articulations.flatMap((a) => NAMES[a] || []);
      const { harmonic } = e;
      if (harmonic) list.push('harmonic');
      if (!list.length || e.rest) continue; // eslint-disable-line no-continue
      list.sort((a, b) => order.indexOf(a) - order.indexOf(b));
      // A beam between two staves leaves only the notehead side free.
      const poly = e.forced && !e.alone && !(e.beam && e.beam.cross);
      const marcato = list.includes('marcato');
      const lifted = marcato && !poly && !e.stemDown && !(e.beam && e.beam.cross); // marcato prefers above, even past a stem
      const above = harmonic && !(e.beam && e.beam.cross) ? harmonic.above : lifted || (poly ? e.forced === 'up' : e.stemDown);
      const stemSide = e.stemDown !== above && e.value.stem && e.stemTip !== undefined && !(e.beam && e.beam.cross);
      const dotted = marcato && !harmonic && list.includes('staccato');
      const strong = list.some((a) => a === 'harmonic' || a === 'accent' || a === 'marcato' || a === 'staccatissimo') && !(dotted && above && !stemSide);
      // With two spaces free inside the staff a slur starts at the note, under the stack; else outside it.
      const room = stemSide || (above ? e.top >= 2 * SP : e.bottom <= 2 * SP);
      if (afterSlurs !== (strong && !harmonic && room && this.slurEnds(e, above))) continue; // eslint-disable-line no-continue
      // A chord on two staves carries its marks on the staff at that end.
      const t = e.crossStaff ? this.staves[e.notes[above ? e.notes.length - 1 : 0].staff.index] : s;
      const near = e.heads.filter((h) => h.note.staff === t.staff).map((h) => h.y);
      const split = near.length && near.length < e.heads.length;
      const cx = harmonic ? harmonic.cx : e.x + (HEAD_W * e.scale) / 2;
      const dir = above ? -1 : 1;
      const mx = stemSide && !lifted && !harmonic ? e.stemX : cx;
      let y = above ? e.top : e.bottom;
      if (split) y = above ? Math.min(...near) - 10 : Math.max(...near) + 10;
      if (stemSide) y = above ? Math.min(e.stemTip, e.top) : Math.max(e.stemTip, e.bottom);
      if (strong) {
        // Clear of the staff and of what stands right over the note, not of what is beside it.
        const half = Math.max(...list.map((a) => { const b = box(a === 'harmonic' ? HARMONIC : `${a}Above`); return (b.x1 - b.x0) / 2; })) + 1;
        const ink = t.sky.reach(mx - half, mx + half, above, e);
        y = above ? Math.min(y, 0, ink) : Math.max(y, 80, ink);
      }
      let gap = strong || dotted ? 0.4 * SP : 5;
      e.diamond = null;
      list.forEach((a, i) => {
        if (a === 'harmonic') {
          const b = box(HARMONIC);
          const w = (b.x1 - b.x0) / 2;
          const mid = y + dir * (0.4 * SP + b.y1);
          t.late.push(this.glyph(HARMONIC, mx - w, mid, 1, ' class="harmonic"'));
          y = mid + dir * b.y1;
          // A little narrower than it is: ties and slurs start right beside it.
          t.sky.add(mx - w + 4, mx + w - 4, mid + b.y0, mid + b.y1, { markOf: e });
          if (i === list.length - 1) e.diamond = { above, y: mid, x: mx, w };
          gap = 0.4 * SP;
          return;
        }
        const name = `${a}${above ? 'Above' : 'Below'}`;
        const b = box(name);
        const h = b.y1 - b.y0;
        let at = y + dir * gap;
        let x = mx - (b.x0 + b.x1) / 2;
        if (dotted && a === 'staccato') { at -= dir * (h / 2); x += dir * NEST; } // the dot sits in the marcato's open end
        else if (dotted && a === 'marcato') at = y - dir * (box('staccatoAbove').y1 - box('staccatoAbove').y0) / 2;
        // Small marks inside the staff sit in a space, never on a line.
        else if (!strong && at > -4 && at < 84) {
          let c = at + dir * (h / 2);
          c = dir < 0 ? Math.floor((c - 10) / SP) * SP + 10 : Math.ceil((c - 10) / SP) * SP + 10;
          at = c - dir * (h / 2);
        }
        t.late.push(this.glyph(name, x, at, 1, ' class="articulation"'));
        y = at + dir * h;
        t.sky.add(mx - (b.x1 - b.x0) / 2, mx + (b.x1 - b.x0) / 2, Math.min(at, y), Math.max(at, y), { markOf: e });
        if (strong) gap = 0.15 * SP;
      });
      if (afterSlurs) continue; // eslint-disable-line no-continue
      if (above) e.top = Math.min(e.top, y); else e.bottom = Math.max(e.bottom, y);
    }
  }

  /** Whether a slur starts or ends on this note, on the given side. */
  slurEnds(e, up) {
    return this.spanners.slurs.some((q) => q.up === up && ((q.from.e === e && !q.from.g) || (q.to.e === e && !q.to.g)));
  }

  /** Where a slur meets a note, on the given side. */
  slurAnchor(end, up, isStart) {
    const { e, g } = end;
    if (g) return { x: g.absX + (HEAD_W * GRACE) / 2, y: up ? g.top - 6 : g.bottom + 6 };
    if (e.rest || !e.heads) return { x: e.x + 10, y: up ? (e.top || 0) - 6 : (e.bottom || 80) + 6 };
    if (e.diamond && e.diamond.above === up) return { x: e.diamond.x + (isStart ? 1 : -1) * (e.diamond.w + 4), y: e.diamond.y };
    const stemThere = e.value.stem && e.stemTip !== undefined && (up ? !e.stemDown : e.stemDown);
    if (stemThere) {
      if (e.beam || e.value.flags) return { x: e.stemX + (isStart ? 2 : -2), y: e.stemTip + (up ? -7 : 7) };
      return { x: e.stemX + (isStart ? 5 : -5), y: e.stemTip + (up ? -3 : 3) };
    }
    return { x: e.x + (HEAD_W * e.scale) / 2, y: up ? e.top - 6 : e.bottom + 6 };
  }

  drawSlurs() {
    const inside = (at) => at >= this.start - EPS && at < this.end - EPS;
    const list = [...this.spanners.slurs].sort((a, b) => (a.to.e.at - a.from.e.at) - (b.to.e.at - b.from.e.at));
    for (const q of list) {
      const a = inside(q.from.e.at);
      const z = inside(q.to.e.at);
      const s = this.staves[q.from.e.staff.index];
      const cross = q.from.e.crossStaff || q.to.e.crossStaff || q.from.e.staff !== q.to.e.staff;
      const placed = ({ e, g }) => (g ? g.absX !== undefined : e.x !== undefined);
      if ((a && !placed(q.from)) || (z && !placed(q.to))) continue; // eslint-disable-line no-continue
      const run = () => {
        const { up } = q;
        // A grace note's slur to its own note is a small hook between the heads.
        if (q.from.g && !q.from.g.after && q.from.e === q.to.e && !cross) {
          const { g, e } = q.from;
          const xa = g.absX + 4;
          const xz = Math.max(xa + 14, e.x + 2);
          const [ya, yz] = up ? [g.top - 4, e.top - 4] : [g.bottom + 4, Math.max(...e.heads.map((h) => h.y)) + 13];
          s.late.push(this.arc(xa, ya, xz, yz, up, 9, 'slur', 3.4));
          s.sky.add(xa, xz, Math.min(ya, yz), Math.max(ya, yz) + (up ? 0 : 6));
          return;
        }
        const A = a ? this.slurAnchor(q.from, up, true) : null;
        const Z = z ? this.slurAnchor(q.to, up, false) : null;
        const off = (end) => (cross ? this.staves[(end.g || !end.e.heads ? end.e.staff : end.e.notes[0].staff).index].y : 0);
        if (A) A.y += off(q.from);
        if (Z) Z.y += off(q.to);
        if (A) q.from.e.slurred = true;
        if (Z) q.to.e.slurred = true;
        const xa = A ? A.x : this.x0 + this.preludeW - 16;
        const xz = Z ? Z.x : this.x1 - 3;
        const sky = (x0, x1) => (up ? s.sky.topIn(x0, x1) : s.sky.bottomIn(x0, x1));
        let ya = A ? A.y : Z ? Z.y : (up ? Math.min(-14, sky(xa, xz) - 6) : Math.max(94, sky(xa, xz) + 6));
        let yz = Z ? Z.y : A && !(up ? A.y < -10 : A.y > 90) ? (up ? Math.min(-12, A.y) : Math.max(92, A.y)) : ya;
        if (!A && Z) ya = up ? Math.min(Z.y, -12) : Math.max(Z.y, 92);
        const d = up ? -1 : 1;
        const span = xz - xa;
        let h = Math.min(56, 12 + span * 0.085);
        if (!cross) {
          // Lift the arc until it clears everything between its ends.
          for (let k = 0; k < 40; k += 1) {
            let hit = 0;
            const c = Math.min(span * 0.3, 60) / Math.max(1, span);
            for (let i = 1; i < 16; i += 1) {
              const t = i / 16;
              const m = 1 - t;
              const x = xa + span * (3 * m * m * t * c + 3 * m * t * t * (1 - c) + t * t * t);
              if (x - xa < 9 || xz - x < 9) continue; // eslint-disable-line no-continue
              const y = ya * m * m * m + 3 * m * m * t * (ya + d * h) + 3 * m * t * t * (yz + d * h) + yz * t * t * t;
              const ink = sky(x - 5, x + 5);
              if (Number.isFinite(ink)) hit = Math.max(hit, d * (ink - y) + 6);
            }
            // The staff's own lines are not an obstacle for an inside slur.
            if (hit <= 0 || (up ? Math.min(ya, yz) > 0 : Math.max(ya, yz) < 80)) break;
            if (h < Math.min(110, 24 + span * 0.28)) h += Math.min(8, hit + 1);
            else { ya += d * Math.min(6, hit); yz += d * Math.min(6, hit); }
          }
        }
        const svg = this.arc(xa, ya, xz, yz, up, h, 'slur', 5, q.dashed);
        if (cross) { this.overlay.push(svg); return; }
        s.late.push(svg);
        const n = Math.max(3, Math.ceil(span / 24));
        for (let i = 0; i < n; i += 1) {
          const t = (i + 0.5) / n;
          const y = ya + (yz - ya) * t + d * h * 3 * t * (1 - t);
          s.sky.add(xa + (span * i) / n, xa + (span * (i + 1)) / n, y - 3, y + 3);
        }
      };
      if (cross) this.later.push(run); else run();
    }
  }

  drawTuplets(s) {
    const groups = [];
    for (const voice of s.staff.voices) {
      for (const t of voice.tuplets) {
        if (!t.entries.length || t.el.show === false || t.el.number === 'none') continue; // eslint-disable-line no-continue
        const vis = t.entries.map((ev) => ev.entry).filter((e) => !e.hidden && e.x !== undefined && (e.sys === this || (e.rest && e.at >= this.start - EPS && e.at < this.end - EPS)));
        if (vis.length) groups.push({ t, vis });
      }
    }
    groups.sort((a, b) => b.t.depth - a.t.depth);
    for (const { t, vis } of groups) {
      const notes = vis.filter((e) => !e.rest);
      const beam = notes.length ? notes[0].beam : null;
      const wholeBeam = beam && vis.every((e) => e.beam === beam) && beam.entries.length === vis.length;
      const lead = notes[0] || vis[0];
      let above = lead.forced && !lead.alone ? lead.forced === 'up' : notes.length ? notes.filter((e) => !e.stemDown).length * 2 >= notes.length : true;
      if (beam && beam.cross) above = true;
      const bracket = !wholeBeam && t.el.bracket !== false;
      const x0 = vis[0].x - 2;
      const end = vis[vis.length - 1];
      const x1 = end.x + (end.rest ? 18 : HEAD_W) + 2;
      const cx = wholeBeam && notes.length ? (notes[0].stemX + notes[notes.length - 1].stemX) / 2 : (x0 + x1) / 2;
      const text = String(t.el.tuplet[0]) + (t.el.number === 'both' ? `:${t.el.tuplet[1]}` : '');
      const dw = [...text].map((c) => (c === ':' ? 10 : width(`tuplet-${c}`) - 1));
      const w = dw.reduce((a, b) => a + b, 0);
      const probe = bracket ? [x0, x1] : [cx - w / 2 - 2, cx + w / 2 + 2];
      const y = above ? Math.min(-8, s.sky.topIn(...probe) - 6) : Math.max(88, s.sky.bottomIn(...probe) + 6);
      const mid = above ? y - 14 : y + 14;
      let nx = cx - w / 2;
      const parts = [...text].map((c, i) => {
        const at = nx;
        nx += dw[i];
        return c === ':' ? `<text x="${r1(at + 1)}" y="${r1(mid + 8)}" font-size="28" font-weight="bold">:</text>` : this.glyph(`tuplet-${c}`, at - box(`tuplet-${c}`).x0, mid + 14.6);
      });
      if (bracket && x1 - x0 > w + 16) {
        const by = mid;
        const hook = above ? 11 : -11;
        parts.push(`<path d="M${r1(x0)} ${r1(by + hook)}V${r1(by)}H${r1(cx - w / 2 - 6)}M${r1(cx + w / 2 + 6)} ${r1(by)}H${r1(x1)}V${r1(by + hook)}" fill="none" stroke="currentColor" stroke-width="2.4"/>`);
        s.sky.add(x0, x1, by - 2, by + 2);
      }
      s.sky.add(cx - w / 2, cx + w / 2, mid - 15, mid + 15);
      s.out.push(`<g class="tuplet">${parts.join('')}</g>`);
    }
  }

  /** Put a mark just outside everything drawn so far. */
  outside(s, x0, x1, above, h, pad = 7, floor = 6) {
    const y = above ? Math.min(-floor, s.sky.topIn(x0, x1) - pad) : Math.max(80 + floor, s.sky.bottomIn(x0, x1) + pad);
    const box_ = above ? [y - h, y] : [y, y + h];
    s.sky.add(x0, x1, box_[0], box_[1]);
    return box_;
  }

  drawOrnaments(s) {
    const entries = this.staffEntries(s);
    const all = [...entries];
    for (const b of this.bars) for (const e of s.staff.bars[b.bi].entries) if (e.rest && !e.hidden && e.articulations.length && e.x !== undefined) all.push(e);
    for (const e of all) {
      const cx = e.harmonic ? e.harmonic.cx : e.x + (e.rest ? 12 : (HEAD_W * e.scale) / 2);
      const below = e.forced === 'down' && !e.alone;
      const put = (name, above = !below, scale = 1) => {
        const b = box(name);
        const w = (b.x1 - b.x0) * scale;
        const [y0] = this.outside(s, cx - w / 2, cx + w / 2, above, (b.y1 - b.y0) * scale);
        s.out.push(this.glyph(name, cx - w / 2 - b.x0 * scale, y0 - b.y0 * scale, scale, ' class="ornament"'));
        return { y: y0 - b.y0 * scale, x1: cx + w / 2 };
      };
      for (const [a, name] of STRING_MARKS) if (e.articulations.includes(a)) put(name, true);
      for (const o of e.ornaments) {
        const at = put({ trill: 'ornamentTrill', turn: 'ornamentTurn', mordent: 'ornamentMordent', invertedMordent: 'ornamentShortTrill', invertedTurn: 'ornamentTurnInverted' }[o], true);
        if (o === 'trill') e.trillAt = at;
      }
      const alter = e.el.ornamentAccidental;
      if (alter && box_has(alter)) {
        const name = alter;
        const b = box(name);
        const w = (b.x1 - b.x0) * 0.7;
        const [y0] = this.outside(s, cx - w / 2, cx + w / 2, true, (b.y1 - b.y0) * 0.7, 4);
        s.out.push(this.glyph(name, cx - w / 2, y0 - b.y0 * 0.7, 0.7));
      }
      if (e.articulations.includes('fermata')) put(`fermata${FERMATAS[e.el.fermata] || ''}${below ? 'Below' : 'Above'}`, !below);
      const right = e.x + (e.dots ? 40 : 30);
      if (e.articulations.includes('breath')) { const x = this.gapAfter(s, e, right); s.out.push(this.glyph('breathMarkComma', x, -4)); s.sky.add(x, x + 13, -26, 0); }
      if (e.articulations.includes('caesura')) { const x = this.gapAfter(s, e, right); s.out.push(this.glyph('caesura', x - 12, 20)); s.sky.add(x - 12, x + 20, -24, 20); }
    }
    for (const t of this.spanners.trills.get(s.staff) || []) {
      const z = t.to ? t.to.at + t.to.dur : t.from.at + t.from.dur;
      if (t.from.at >= this.end - EPS || z <= this.start + EPS) continue; // eslint-disable-line no-continue
      const here = t.from.at >= this.start - EPS && t.from.x !== undefined;
      const x0 = here ? (t.from.trillAt ? t.from.trillAt.x1 + 4 : t.from.x) : this.x0 + this.preludeW - 8;
      const x1 = Math.max(x0 + 12, z >= this.end - EPS ? this.x1 - 10 : this.xAt(z) - 14);
      let y = here && t.from.trillAt ? t.from.trillAt.y - 10 : null;
      if (y === null || s.sky.topIn(x0 + 6, x1) < y + 8) y = this.outside(s, x0, x1, true, 14)[0] + 7;
      s.sky.add(x0, x1, y - 7, y + 7);
      s.out.push(this.wavy(x0, x1, y));
    }
    for (const g of this.spanners.glisses.get(s.staff) || []) this.drawGliss(s, g);
    this.drawPairTremolos(s, entries);
  }

  gapAfter(s, e, from) {
    const { events } = e.voice;
    const next = events[events.indexOf(e.ev) + 1];
    const graces = next && next.entry.sys === this ? next.entry.graces.filter((g) => !g.after && g.absX !== undefined) : [];
    const end = graces.length ? graces[0].absX : this.xAt(Math.min(e.at + e.dur, this.end), false);
    const limit = e.at + e.dur >= this.end - EPS ? this.x1 : end;
    return Math.max(from, limit - 26);
  }

  /** A run of wiggles, centred on y; the last one ends at or before x1. */
  wavy(x0, x1, y, name = 'wiggleTrill') {
    const b = box(name);
    const step = GLYPHS[name].advance * FU;
    const n = Math.max(1, Math.round((x1 - x0) / step));
    const out = [];
    for (let i = 0; i < n; i += 1) out.push(this.glyph(name, x0 + i * step, y - (b.y0 + b.y1) / 2));
    return `<g class="wavy">${out.join('')}</g>`;
  }

  drawGliss(s, g) {
    const a = g.from.at >= this.start - EPS && g.from.at < this.end - EPS;
    const z = g.to.at >= this.start - EPS && g.to.at < this.end - EPS;
    if (!a && !z) return;
    const x0 = a ? g.from.x + HEAD_W + 6 + (g.from.dots ? 18 : 0) : this.x0 + this.preludeW - 10;
    const accidental = z && g.to.heads ? Math.min(0, ...g.to.heads.map((h) => (h.accidental ? h.accidental.dx : 0))) : 0;
    const x1 = z ? g.to.x + accidental - 6 : this.x1 - 6;
    const ya = yOf(g.fromNote.pos);
    const yz = yOf(g.toNote.pos);
    const y0 = a ? ya : (ya + yz) / 2;
    const y1 = z ? yz : (ya + yz) / 2;
    if (x1 - x0 < 8) return;
    if (g.line !== 'wavy') { s.out.push(line(x0, y0, x1, y1, 2.4, ' class="glissando"')); return; }
    const len = Math.hypot(x1 - x0, y1 - y0);
    s.out.push(`<g class="glissando" transform="translate(${r1(x0)} ${r1(y0)}) rotate(${r1((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI)})">${this.wavy(0, len, 0, 'wiggleGlissando')}</g>`);
  }

  drawPairTremolos(s, entries) {
    entries.forEach((e, i) => {
      if (!e.el.tremolo || e.el.tremolo.type !== 'start') return;
      const f = entries.slice(i + 1).find((o) => o.voice === e.voice && o.el.tremolo && o.el.tremolo.type === 'stop');
      if (!f) return;
      const y0 = e.stemTip !== undefined ? e.stemTip : 40;
      const y1 = f.stemTip !== undefined ? f.stemTip : 40;
      const dir = e.stemDown ? -1 : 1;
      for (let k = 0; k < e.el.tremolo.strokes; k += 1) {
        const o = dir * k * 15;
        const [xa, xb] = [e.stemX + 6, f.stemX - 6];
        s.out.push(`<path class="tremolo" d="M${r1(xa)} ${r1(y0 + o)}L${r1(xb)} ${r1(y1 + o)}v${dir * 10}L${r1(xa)} ${r1(y0 + o + dir * 10)}Z"/>`);
        s.sky.add(xa, xb, Math.min(y0, y1) + Math.min(o, o + dir * 10), Math.max(y0, y1) + Math.max(o, o + dir * 10));
      }
    });
  }

  drawOttavas(s, above) {
    const items = [];
    for (const o of s.staff.ottavas) {
      if (o.type.endsWith('a') !== above || o.start >= this.end - EPS || o.end <= this.start + EPS) continue; // eslint-disable-line no-continue
      const x0 = o.start >= this.start - EPS ? this.xAt(o.start) - 4 : this.x0 + this.preludeW - 12;
      // The line reaches the last note under it, not the note after.
      const ends = o.end <= this.end + EPS;
      let lastX = x0 + 60;
      for (const e of this.staffEntries(s)) if (e.at < Math.min(o.end, this.end) - EPS && e.at >= o.start - EPS) lastX = Math.max(lastX, e.x + HEAD_W + 4);
      const x1 = ends ? lastX : this.x1 - 6;
      items.push({ o, x0, x1, ends });
    }
    // Lines below the staff share one height: 26 is that of the figure, the line lies 4 above its foot.
    const under = (x0, x1) => Math.max(80, s.sky.bottomIn(x0, x1)) + ROW_GAP;
    const foot = above ? 0 : Math.max(...items.map(({ x0, x1, ends }) => Math.max(under(x0, x0 + 62) + 28, under(x0, x1) + 4, ends ? under(x1 - 4, x1 + 4) + 18 : 0)));
    for (const { o, x0, x1, ends } of items) {
      const [y0, y1] = above ? this.outside(s, x0, x1, true, 30, 8, 14) : [foot - 28, foot];
      if (!above) { s.sky.add(x0, x0 + 62, y0, y1); s.sky.add(x0, x1, y1 - 7, y1 - 1); if (ends) s.sky.add(x1 - 2, x1 + 2, y1 - 18, y1); }
      const name = above ? 'ottavaAlta' : 'ottavaBassaVb';
      const label = o.type.startsWith('8') ? this.glyph(name, x0, y1 - 1, 0.8) : `<text x="${r1(x0)}" y="${r1(y1)}" font-size="30" font-style="italic">${o.type}</text>`;
      const ly = above ? y0 + 6 : y1 - 4;
      s.out.push(`<g class="ottava">${label}<path d="M${r1(x0 + 62)} ${r1(ly)}H${r1(Math.max(x0 + 64, x1))}" stroke="currentColor" stroke-width="2.4" stroke-dasharray="10 7" fill="none"/>${ends ? line(x1, ly, x1, ly + (above ? 14 : -14), 2.4) : ''}</g>`);
    }
  }

  // ---- marks between and around staves -----------------------------------

  markers(s, pick) {
    const list = [];
    for (const b of this.bars) for (const m of s.staff.bars[b.bi].markers) if (pick(m.el)) list.push(m);
    return list;
  }

  /** An f leans over its neighbour, so its advance is less than its ink. */
  dynAdvance(c) { return box(`dyn-${c}`).x1 - (c === 'f' ? F_LEAN : 0); }

  dynamicSize(text) {
    const letters = [...text];
    if (!letters.every((c) => GLYPHS[`dyn-${c}`])) return { w: textWidth(text, 32, { bold: true }), text: true };
    return { w: letters.reduce((a, c) => a + this.dynAdvance(c), 0) - box(`dyn-${letters[0]}`).x0, letters };
  }

  /** How far a dynamic reaches above and below its baseline. */
  dynamicInk({ letters }) {
    const boxes = (letters || []).map((c) => box(`dyn-${c}`));
    return letters ? [Math.min(...boxes.map((b) => b.y0)), Math.max(...boxes.map((b) => b.y1))] : [-24, 10];
  }

  /**
   * Dynamics close together sit side by side, never on top of each other, and
   * each stays between the barlines of its bar.
   */
  spreadDynamics(items) {
    const bars = this.bars.map((b, i) => [i ? b.x0 + 4 : -Infinity, b.x1 - 4]);
    const by = (it, d) => { it.x0 += d; it.x1 += d; };
    for (const side of [true, false]) {
      const row = items.filter((o) => o.above === side).sort((a, b) => a.x0 - b.x0);
      const ink = (it) => it.x1 + (/f$/.test(it.el.dynamic) ? F_LEAN : 0);
      const push = () => row.forEach((it, i) => { if (i && it.x0 < row[i - 1].x1 + 5) by(it, row[i - 1].x1 + 5 - it.x0); });
      for (const it of row) {
        const [lo, hi] = bars[it.bar];
        by(it, Math.min(0, hi - ink(it)));
        by(it, Math.max(0, lo - it.x0));
      }
      push();
      for (let i = row.length - 1; i >= 0; i -= 1) {
        const it = row[i];
        const next = row[i + 1];
        const [lo, hi] = bars[it.bar];
        by(it, Math.max(Math.min(0, lo - it.x0), Math.min(0, hi - ink(it), next ? next.x0 - 5 - it.x1 : 0)));
      }
      push();
    }
  }

  /** How far a mark on the dynamics line reaches above and below its middle. */
  levelInk(it) {
    if (it.hairpin) return [-12, 12];
    if (it.rule) return [5 - RULE_RISE, 11 - RULE_RISE];
    return it.word ? [15 - it.word.h, 15] : this.dynamicInk(it.size).map((v) => v + 8);
  }

  /** "cresc." and its like, side by side with the dynamics, or outside them where they have no room. */
  levelWords(s, points) {
    s.level = new Map();
    for (const m of this.markers(s, (el) => el.text !== undefined || el.expression !== undefined)) {
      if (!levelWord(m.el) || s.attached.has(m)) continue; // eslint-disable-line no-continue
      const word = this.textItem(this.wordRuns(m.el));
      const above = wordsAbove(m.el);
      const at = Math.max(this.x0, Math.min(this.xAt(m.at), this.endX - word.w));
      let x0 = at;
      const row = points.filter((p) => p.above === above).sort((a, b) => a.x0 - b.x0);
      for (const p of row) if (p.x0 < x0 + word.w + 8 && p.x1 > x0 - 8) x0 = p.x1 + (p.word ? RULE_GAP : 12);
      const apart = x0 > at + 5 * SP || x0 + word.w > this.endX;
      if (apart) x0 = at;
      const it = { x0, x1: x0 + word.w, word, above, apart };
      points.push(it);
      s.level.set(m, it);
    }
  }

  /** The dashes after such a word: on its line, up to the next mark there. */
  levelRules(s, points) {
    const out = [];
    for (const l of (this.spanners.lines.get(s.staff) || []).filter((q) => q.level)) {
      const r = this.ruleSpan(l);
      const own = s.level.get(l.word);
      if (own) r.x = own.x1 + RULE_GAP;
      const row = points.filter((p) => p.above === l.above && p !== own && Boolean(p.apart) === Boolean(own && own.apart) && p.x1 > r.x - 8).sort((a, b) => a.x0 - b.x0);
      let { x } = r;
      const piece = (x1) => { if (x1 - x >= SP) out.push({ x0: x, x1, rule: l, above: l.above, apart: own && own.apart, own }); };
      for (const p of row) if (p.x0 < r.x1 + 8) { piece(p.x0 - 8); x = Math.max(x, p.x1 + 8); }
      piece(r.x1);
    }
    return out;
  }

  /** The height, for its middle, at which a dynamic or hairpin clears the ink on its side by `gap`. */
  dynamicLevel(s, it, gap) {
    const [top, bottom] = this.levelInk(it);
    const x1 = it.x1 + (it.size ? F_LEAN : 0);
    return it.above ? Math.min(0, s.sky.topIn(it.x0, x1)) - gap - bottom : Math.max(80, s.sky.bottomIn(it.x0, x1)) + gap - top;
  }

  /**
   * One line for all marks on one side of the staff, clear of the lowest ink
   * under any of them. A few marks that would drag it down by more than
   * DYN_DROP go lower alone, with the marks next to them.
   */
  dynamicLine(s, items) {
    const { above } = items[0];
    const d = above ? -1 : 1;
    const chains = [];
    for (const it of items) {
      const last = chains[chains.length - 1];
      if (last && it.x0 - last.x1 < 2 * SP) { last.items.push(it); last.x1 = Math.max(last.x1, it.x1); } else chains.push({ x1: it.x1, items: [it] });
    }
    const deepest = (c, gap) => Math.max(...c.items.map((it) => d * this.dynamicLevel(s, it, gap)));
    chains.forEach((c) => { c.want = deepest(c, DYN_CLEAR); c.need = deepest(c, DYN_TIGHT); });
    chains.sort((p, q) => p.want - q.want);
    const rest = above ? -Infinity : 80 + DYN_LINE;
    let level;
    for (let n = 1; n <= chains.length; n += 1) {
      level = Math.max(rest, chains[n - 1].want);
      const out = chains.slice(n);
      const few = out.length < 2 || out.reduce((sum, c) => sum + c.items.length, 0) * 3 <= items.length;
      if (few && out.every((c) => c.need > level + DYN_DROP)) break; // eslint-disable-line no-loop-func
    }
    for (const c of chains) for (const it of c.items) it.mid = d * (c.need > level + DYN_DROP ? c.want : level);
  }

  /** Dynamics and the hairpins between them share one line. */
  drawDynamics(s) {
    const items = [];
    const add = (at, cx, el, above) => {
      const size = this.dynamicSize(String(el.dynamic));
      items.push({ x0: cx - size.w / 2, x1: cx + size.w / 2, size, el, above, bar: Math.max(0, this.bars.findIndex((b) => at < b.bar.start + b.bar.beats - EPS)) });
    };
    for (const m of this.markers(s, (el) => el.dynamic !== undefined)) add(m.at, this.xAt(m.at) + HEAD_W / 2, m.el, m.el.placement === 'above');
    for (const e of this.staffEntries(s)) for (const dynamic of [].concat(e.el.dynamics || [])) add(e.at, e.x + HEAD_W / 2, { dynamic }, false);
    items.push(...(s.guests || []));
    this.spreadDynamics(items);
    for (const it of [...items]) {
      if (it.above || this.fitBetween(s, it, items.filter((o) => o !== it && !o.above))) continue; // eslint-disable-line no-continue
      // No room under a beam between two staves: the mark goes below the lower one.
      items.splice(items.indexOf(it), 1);
      const low = this.staves[this.crossBeams.find((c) => c.upper === s.staff.index).lower];
      (low.guests = low.guests || []).push(it);
    }
    this.levelWords(s, items);
    const points = items.filter((it) => !it.apart);
    for (const h of this.spanners.hairpins.get(s.staff) || []) {
      if (h.from >= this.end - EPS || h.to <= this.start + EPS) continue; // eslint-disable-line no-continue
      // A hairpin that ends a hair past the barline ends at the barline.
      if (h.from < this.start - EPS && h.to < this.start + 0.25) continue; // eslint-disable-line no-continue
      const opens = h.from >= this.start - EPS;
      const closes = h.to < this.end + 0.25;
      let x0 = opens ? this.xAt(h.from) + 2 : this.x0 + this.preludeW - 10;
      let x1 = closes ? this.xAt(Math.min(h.to, this.end), true) + (h.to > this.end - EPS ? -8 : 0) : this.x1 - 6;
      for (const p of points) {
        if (p.above !== h.above) continue; // eslint-disable-line no-continue
        if (p.x1 > x0 - 6 && p.x0 < x0 + 14) x0 = Math.max(x0, p.x1 + 7);
        if (p.x0 < x1 + 8 && p.x1 > x1 - 24 && p.x0 > x0 + 10) x1 = Math.min(x1, p.x0 - 7);
      }
      if (x1 - x0 < 16) x1 = x0 + 16;
      items.push({ x0, x1, hairpin: h, opens, closes, above: h.above });
    }
    // A word inside a hairpin goes outside it, and its dashes with it.
    for (const it of items) if (it.word) it.apart = it.apart || items.some((h) => h.hairpin && h.above === it.above && h.x0 < it.x0 && h.x1 - 14 >= it.x0);
    items.push(...this.levelRules(s, items));
    // Marks that lie over each other cannot share a line: the later one goes outside.
    items.sort((a, b) => a.x0 - b.x0);
    const rows = [true, false].map((above) => {
      const row = { line: [], over: [] };
      let end = -Infinity;
      for (const it of items) {
        if (it.above !== above || it.mid !== undefined) continue; // eslint-disable-line no-continue
        if (!it.apart && it.x0 > end - 14) { row.line.push(it); end = Math.max(end, it.x1); } else row.over.push(it);
      }
      return row;
    });
    for (const { line: row } of rows) if (row.length) this.dynamicLine(s, row);
    s.dynamicBase = Math.max(0, ...rows[1].line.map((it) => it.mid + 8));
    items.filter((it) => it.mid !== undefined).forEach((it) => this.drawDynamic(s, it));
    for (const it of rows.flatMap((r) => r.over)) {
      if (it.done) continue; // eslint-disable-line no-continue
      // A word outside the line keeps its dashes.
      const group = it.word ? [it, ...rows.flatMap((r) => r.over).filter((o) => o.rule && o.own === it)] : [it];
      const levels = group.map((o) => this.dynamicLevel(s, o, o.rule ? RULE_CLEAR : 7));
      const mid = it.above ? Math.min(...levels) : Math.max(...levels);
      group.forEach((o) => { o.mid = mid; o.done = true; this.drawDynamic(s, o); });
    }
  }

  drawDynamic(s, it) {
    const { mid } = it;
    if (it.hairpin) {
      const [a, z] = hairpinEnds(it);
      s.out.push(`<path class="hairpin" d="M${r1(it.x0)} ${r1(mid - a)}L${r1(it.x1)} ${r1(mid - z)}M${r1(it.x0)} ${r1(mid + a)}L${r1(it.x1)} ${r1(mid + z)}" fill="none" stroke="currentColor" stroke-width="2.6"/>`);
      s.sky.add(it.x0, it.x1, mid - 12, mid + 12);
      return;
    }
    const y = mid + 8;
    if (it.rule) { this.drawRule(s, { ...this.ruleSpan(it.rule), x: it.x0, x1: it.x1 }, y); return; }
    if (it.word) {
      s.out.push(`<g class="text" transform="translate(${r1(it.x0)} ${r1(y)})">${it.word.svg}</g>`);
      s.sky.add(it.x0, it.x1, y + 7 - it.word.h, y + 7);
      return;
    }
    if (it.size.text) s.out.push(`<text class="dynamic" x="${r1(it.x0)}" y="${r1(y)}" font-size="32" font-weight="bold" font-style="italic">${esc(it.el.dynamic)}</text>`);
    else {
      let x = it.x0 - box(`dyn-${it.size.letters[0]}`).x0;
      s.out.push(`<g class="dynamic" data-dynamic="${esc(it.el.dynamic)}">${it.size.letters.map((c) => { const g = this.glyph(`dyn-${c}`, x, y); x += this.dynAdvance(c); return g; }).join('')}</g>`);
    }
    const [top, bottom] = this.dynamicInk(it.size);
    s.sky.add(it.x0, it.x1, y + top, y + bottom);
  }

  runsOf(el) {
    if (Array.isArray(el.text)) return el.text;
    return [{ text: String(el.text), italic: el.style !== 'normal' && el.style !== 'bold', bold: el.style === 'bold' }];
  }

  wordRuns(el) {
    return el.text !== undefined ? this.runsOf(el) : [{ text: String(el.expression ?? el.tempoChange), italic: true }];
  }

  /** Text as the song breaks it: the last line stands on the baseline. */
  textItem(runs) {
    const lines = [[]];
    for (const r of runs) {
      if (r.glyph) { lines[lines.length - 1].push(r); continue; } // eslint-disable-line no-continue
      r.text.split(/\r?\n/).forEach((text, i) => { if (i) lines.push([]); lines[lines.length - 1].push({ ...r, text }); });
    }
    const full = lines.filter((l) => l.some((r) => r.glyph || r.text.trim()));
    if (full.length < 2) return this.textLine(full[0] || runs);
    const enclosure = runs.some((r) => r.enclosure);
    const rows = full.map((l) => this.textLine(l.map((r) => ({ ...r, enclosure: undefined }))));
    const w = Math.max(...rows.map((r) => r.w));
    let up = 0;
    const svg = [];
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      svg.unshift(up ? `<g transform="translate(0 ${r1(-up)})">${rows[i].svg}</g>` : rows[i].svg);
      if (i) up += rows[i].h - 7 + 0.55 * SP;
    }
    const top = up + rows[0].h - 7;
    return { w, ...this.boxed(svg, w, top, enclosure) };
  }

  /** A rectangle round a text, if it has one. `side` is how far it stands out. */
  boxed(parts, w, top, enclosure) {
    if (!enclosure) return { h: top + 7, side: 0, svg: parts.join('') };
    return { h: top + 15, side: 8, svg: `${parts.join('')}<rect x="-7" y="${r1(-top - 6)}" width="${r1(w + 14)}" height="${r1(top + 14)}" fill="none" stroke="currentColor" stroke-width="2.4"/>` };
  }

  textLine(runs) {
    let x = 0;
    const parts = [];
    let top = 0;
    let enclosure = false;
    for (const r of runs) {
      const size = Math.max(22, Math.min(52, (r.size || 1.75) * SP));
      top = Math.max(top, size * 0.72);
      if (r.glyph) {
        const name = TEXT_GLYPHS[r.glyph] || r.glyph.replace(/^note(?=(Whole|Half|Quarter|8th|16th))/, 'metNote');
        if (GLYPHS[name]) {
          const k = size / 40 * (/^met|segno|coda/.test(name) ? 0.7 : 1);
          const b = box(name);
          const y = /^(accidental|flat|sharp|natural|notehead)/.test(name) ? -size * 0.3 : name === 'metAugmentationDot' ? -4 : /segno|coda/.test(name) ? -b.y1 * k : 0;
          parts.push(this.glyph(name, x - b.x0 * k, y, k));
          x += (b.x1 - b.x0) * k + 4;
          top = Math.max(top, -(b.y0 * k + y));
        }
        continue; // eslint-disable-line no-continue
      }
      const text = r.text.replace(/\s+/g, ' ');
      if (r.enclosure) enclosure = true;
      parts.push(`<text x="${r1(x)}" y="0" font-size="${r1(size)}"${r.italic ? ' font-style="italic"' : ''}${r.bold ? ' font-weight="bold"' : ''} xml:space="preserve">${esc(text)}</text>`);
      x += textWidth(text, size, r);
    }
    return { w: x, ...this.boxed(parts, x, top, enclosure) };
  }

  tempoItem(t) {
    const runs = [];
    if (t.text) runs.push({ text: `${t.text}  `, bold: true, size: 1.9 });
    const NOTE = {
      '1/1': 'Whole', '1/2': 'Half', '1/4': 'Quarter', '1/8': '8th', '1/16': '16th', '3/8': 'Quarter', '3/4': 'Half', '3/16': '8th',
    };
    const note = (beat, dotted) => { runs.push({ glyph: `metNote${NOTE[beat] || 'Quarter'}Up` }); if (dotted || /^3\//.test(beat)) runs.push({ glyph: 'metAugmentationDot' }); };
    if (t.bpm !== undefined || t.equals) {
      note(t.beat || '1/4', t.dotted);
      if (t.equals) { runs.push({ text: ' = ', size: 1.7 }); note(t.equals); } else runs.push({ text: ` = ${t.bpm}`, size: 1.7 });
    }
    return this.textItem(runs);
  }

  /** Where a line of dashes or a bracket runs in this system. */
  ruleSpan(l) {
    const opens = l.from >= this.start - EPS;
    const closes = l.to <= this.end + EPS;
    return {
      l, above: l.above, opens, closes, x: opens ? this.xAt(l.from) : this.x0 + this.preludeW - 8, x1: closes ? this.xAt(l.to, true) : this.x1 - 6,
    };
  }

  /** "accel. - - - a tempo" is one line of text: word, rule and next word level. */
  textRows(marks, rules) {
    const rows = marks.map((t) => [t]);
    for (const r of rules) {
      const word = marks.find((t) => t.m === r.l.word);
      let next = marks.find((t) => t.m === r.l.next);
      if (word) r.x = word.x1 + RULE_GAP;
      if (next) {
        // The next word gives way a little; if that is not enough it takes a line of its own.
        const by = Math.max(0, (word ? word.x1 + SP / 2 : r.x) - next.x);
        if (by > 2 * SP || next.x1 + by > this.endX) next = undefined;
        else { next.x += by; next.x1 += by; r.x1 = Math.min(r.x1, next.x - RULE_GAP); }
      }
      const joined = rows.filter((row) => row.includes(word) || row.includes(next));
      joined.forEach((row) => rows.splice(rows.indexOf(row), 1));
      rows.push([...joined.flat(), ...(r.x1 - r.x >= SP || r.l.begin || r.l.end ? [r] : [])]);
      r.x1 = Math.max(r.x1, r.x + 12);
    }
    // Words that a line passes over stand inside it.
    const ruled = (row) => row.some((t) => !t.item);
    return rows.filter((row) => row.length).sort((p, q) => ruled(p) - ruled(q) || Math.min(...p.map((t) => t.x)) - Math.min(...q.map((t) => t.x)));
  }

  /** The hooks of a rule, as [x, down]. */
  hooks({ l, x, x1, opens, closes }) {
    return [opens && [x, l.begin], closes && [x1, l.end]].filter((h) => h && (h[1] === 'up' || h[1] === 'down')).map((h) => [h[0], h[1] === 'down']);
  }

  /** One baseline for a row, clear of all ink above or below the staff. */
  placeRow(s, row, floor = -15, pad = 7) {
    const { above } = row[0];
    const wants = [];
    const ink = (x0, x1) => {
      const ys = s.ledgers.filter((q) => q.x1 > x0 && q.x0 < x1).map((q) => q.y);
      return above ? Math.min(s.sky.topIn(x0, x1), ...ys.map((y) => y - 2)) : Math.max(s.sky.bottomIn(x0, x1), ...ys.map((y) => y + 2));
    };
    for (const t of row) {
      if (t.item) wants.push(above ? ink(t.x - t.item.side, t.x1 + t.item.side) - pad - 7 : Math.max(88, ink(t.x - t.item.side, t.x1 + t.item.side) + pad) + t.item.h - 7);
      else {
        const far = (x0, x1, reach) => (above ? Math.min(0, ink(x0, x1)) - reach : Math.max(80, ink(x0, x1)) + reach) + RULE_RISE;
        wants.push(far(t.x, t.x1, RULE_CLEAR), ...this.hooks(t).filter((h) => h[1] === above).map((h) => far(h[0] - 4, h[0] + 4, RULE_CLEAR + HOOK)));
      }
    }
    if (above) wants.push(floor);
    return above ? Math.min(...wants) : Math.max(...wants);
  }

  drawRule(s, t, base) {
    const y = base - RULE_RISE;
    const hooks = this.hooks(t).map(([x, down]) => line(x, y, x, y + (down ? HOOK : -HOOK), 2.4) + (s.sky.add(x - 2, x + 2, y - (down ? 0 : HOOK), y + (down ? HOOK : 0)) || ''));
    s.out.push(line(t.x, y, t.x1, y, 2.4, t.l.dash === 'solid' ? '' : ' stroke-dasharray="10 7"') + hooks.join(''));
    s.sky.add(t.x, t.x1, y - 3, y + 3);
  }

  drawRow(s, row, name, floor, pad, base = this.placeRow(s, row, floor, pad)) {
    for (const t of row) {
      if (t.item) {
        s.out.push(`<g class="${name}" transform="translate(${r1(t.x)} ${r1(base)})">${t.item.svg}</g>`);
        s.sky.add(t.x - t.item.side, t.x1 + t.item.side, base + 7 - t.item.h, base + 7 + (t.item.side ? 2 : 0));
      } else this.drawRule(s, t, base);
    }
  }

  drawTexts(s) {
    const items = [];
    for (const m of this.markers(s, (el) => (el.text !== undefined || el.expression !== undefined || el.tempoChange !== undefined) && !el.system)) {
      if (s.attached.has(m) || s.level.has(m)) continue; // eslint-disable-line no-continue
      items.push({ m, item: this.textItem(this.wordRuns(m.el)), above: wordsAbove(m.el) });
    }
    // The part's own copy of a mark already printed for the whole system.
    if (s === this.staves[0]) {
      const flat = (el) => this.wordRuns(el).map((r) => r.text || r.glyph).join('').trim();
      const shared = new Set(this.staves.flatMap((t) => this.markers(t, (el) => el.text !== undefined && el.system)).map((m) => `${flat(m.el)}@${m.at.toFixed(2)}`));
      for (let i = items.length - 1; i >= 0; i -= 1) if (items[i].m.el.text !== undefined && shared.has(`${flat(items[i].m.el)}@${items[i].m.at.toFixed(2)}`)) items.splice(i, 1);
    }
    const marks = items.map(({ m, item, above }) => {
      let x = this.xAt(m.at);
      if (x + item.w > this.endX) x = Math.max(this.x0, this.endX - item.w);
      return { x, x1: x + item.w, item, above, m };
    });
    // A text that would run into a beam between two staves goes below the lower one.
    const beams = this.crossBeams.filter((c) => c.upper === s.staff.index);
    const meets = (t) => !t.above && beams.find((c) => c.ink.some((k) => k.x1 > t.x - 4 && k.x0 < t.x1 + 4));
    for (const t of marks.filter(meets)) {
      marks.splice(marks.indexOf(t), 1);
      const low = this.staves[meets(t).lower];
      (low.guestTexts = low.guestTexts || []).push(t);
    }
    marks.push(...(s.guestTexts || []));
    marks.sort((p, q) => p.x - q.x);
    const rules = (this.spanners.lines.get(s.staff) || []).filter((l) => !l.system && !l.level && !this.isPedal(s, l) && l.from < this.end - EPS && l.to > this.start + EPS).map((l) => this.ruleSpan(l));
    // Words about the pedal, with their dashes, wait for its row.
    const staves = this.instrument(s);
    const lowest = staves.length > 1 && staves[staves.length - 1] === s;
    const pedalled = (t) => {
      const m = t.item ? t.m : t.l.word;
      return lowest && m && !t.above && /\bped(\b|al)/i.test(wordsOf(m.el));
    };
    s.pedalWords = [];
    for (const row of this.textRows(marks, rules)) if (row.some(pedalled)) s.pedalWords.push(row); else this.drawRow(s, row, 'text');
  }

  /** The staves of the instrument that a staff belongs to. A brace may also join players, who then have a name each. */
  instrument(s) {
    const brace = this.model.groups.find((g) => g.type === 'brace' && s.staff.voices.some((v) => g.voiceIds.includes(v.id)));
    const staves = brace ? this.staves.filter((t) => t.staff.voices.some((v) => brace.voiceIds.includes(v.id))) : [s];
    return staves.filter((t) => t.staff.name).length > 1 ? [s] : staves;
  }

  /** A bracket with both hooks up, under a keyboard instrument, is a line of pedalling. */
  isPedal(s, l) {
    return !l.above && !l.system && l.dash === 'solid' && l.begin === 'up' && l.end === 'up' && this.instrument(s).length > 1;
  }

  /**
   * One row of pedalling, signs, brackets and words, under the lowest staff of
   * the instrument. It lies outside all other marks there, and never nearer the
   * staff than the dynamics, which it stands beside where it finds room.
   */
  drawPedals(s) {
    const mine = this.instrument(s);
    if (mine[mine.length - 1] !== s) return;
    const signs = mine.flatMap((t) => this.markers(t, (el) => el.pedal === 'start' || el.pedal === 'stop'))
      .map(({ at, el }) => ({ at, x: this.xAt(at), stop: el.pedal === 'stop', name: el.pedal === 'stop' ? 'keyboardPedalUp' : 'keyboardPedalPed' }))
      .sort((a, b) => (Math.abs(a.at - b.at) < EPS ? b.stop - a.stop : a.at - b.at));
    signs.forEach((g) => { g.w = width(g.name) * PEDAL; });
    // Signs side by side: a release gives way to the left, then the next sign to the right.
    signs.forEach((g, i) => { const next = signs[i + 1]; if (g.stop && next) g.x = Math.max(g.x - 1.5 * SP, Math.min(g.x, next.x - g.w - PEDAL_GAP)); });
    let end = -Infinity;
    for (const g of signs) { g.x = Math.max(g.x, end); end = g.x + g.w + PEDAL_GAP; }
    end = this.endX + PEDAL_GAP;
    for (const g of [...signs].reverse()) { g.x = Math.min(g.x, end - PEDAL_GAP - g.w); end = g.x; }
    const spans = mine.flatMap((t) => (this.spanners.lines.get(t.staff) || []).filter((l) => this.isPedal(t, l) && l.from < this.end - EPS && l.to > this.start + EPS))
      .sort((a, b) => a.from - b.from).map((l) => this.ruleSpan(l));
    const taken = [...spans];
    const words = s.pedalWords.filter((row) => this.fitPedalWords(row, signs, taken) || this.drawRow(s, row, 'text'));
    // Brackets stop short of each other and of the signs.
    const rules = [];
    spans.forEach((r, i) => {
      let { x } = r;
      const piece = (x1, last) => { if (x1 - x >= SP) rules.push({ ...r, x, x1, opens: r.opens && !rules.some((q) => q.l === r.l), closes: r.closes && last }); };
      const x1 = Math.max(x + SP, Math.min(r.x1, spans[i + 1] ? spans[i + 1].x - PEDAL_GAP : Infinity));
      for (const g of signs.filter((q) => q.x < x1 + PEDAL_GAP && q.x + q.w > x - PEDAL_GAP)) {
        piece(g.x - PEDAL_GAP, g.x + g.w + PEDAL_GAP + SP > x1);
        x = Math.max(x, g.x + g.w + PEDAL_GAP);
      }
      piece(x1, true);
    });
    const items = [
      ...signs.map((g) => ({ x0: g.x - PEDAL_GAP, x1: g.x + g.w + PEDAL_GAP, h: -box(g.name).y0 * PEDAL })),
      ...rules.flatMap((r) => [{ x0: r.x, x1: r.x1, h: 2 }, ...this.hooks(r).map(([x]) => ({ x0: x - PEDAL_GAP, x1: x + PEDAL_GAP, h: HOOK }))]),
    ];
    if (!items.length && !words.length) return;
    const y = Math.max(s.dynamicBase || 0, 88 + DYN_LINE, ...words.map((row) => this.placeRow(s, row, 0, ROW_GAP)), ...items.map((t) => s.sky.bottomIn(t.x0, t.x1) + ROW_GAP + t.h));
    for (const g of signs) {
      s.out.push(this.glyph(g.name, g.x, y, PEDAL, ' class="pedal"'));
      s.sky.add(g.x, g.x + g.w, y + box(g.name).y0 * PEDAL, y);
    }
    for (const r of rules) this.drawRule(s, r, y + RULE_RISE);
    for (const row of words) this.drawRow(s, row, 'text', 0, 0, y);
  }

  /** Words stand behind the sign they would touch. False if the row of pedalling has no room for them. */
  fitPedalWords(row, signs, taken) {
    const [word, ...more] = row.filter((t) => t.item);
    const dashes = row.find((t) => !t.item);
    let by = 0;
    if (word) for (const g of signs) if (g.x < word.x1 + by + PEDAL_GAP && g.x + g.w + PEDAL_GAP > word.x + by) by = g.x + g.w + PEDAL_GAP - word.x;
    const x = word ? word.x + by : dashes.x;
    const x1 = Math.max(...row.map((t) => t.x1 + (t.item ? by : 0)));
    if (by > 5 * SP || (word && word.x1 + by > this.endX) || (by && more.length) || taken.some((t) => t.x < x1 + PEDAL_GAP && t.x1 > x - PEDAL_GAP)) return false;
    if (word) { word.x += by; word.x1 += by; }
    if (dashes) {
      if (word) dashes.x = Math.max(dashes.x, word.x1 + RULE_GAP);
      for (const g of signs) if (g.x + g.w > dashes.x) dashes.x1 = Math.min(dashes.x1, g.x - PEDAL_GAP);
      if (dashes.x1 - dashes.x < SP) row.splice(row.indexOf(dashes), 1);
    }
    taken.push({ x, x1 });
    return row.length > 0;
  }

  drawLyrics(s) {
    const sung = this.staffEntries(s).filter((e) => e.el.lyric !== undefined);
    if (!sung.length) return;
    const verses = Math.max(...sung.map((e) => [].concat(e.el.lyric).length));
    const base = Math.max(88, s.sky.bottomIn(this.x0, this.endX)) + LYRIC * 0.8;
    for (let v = 0; v < verses; v += 1) {
      const y = base + v * LYRIC * 1.1;
      const line_ = sung.filter((e) => [].concat(e.el.lyric)[v]);
      line_.forEach((e, i) => {
        const raw = [].concat(e.el.lyric)[v];
        const hyphen = raw.endsWith('-');
        const text = hyphen ? raw.slice(0, -1) : raw;
        const w = textWidth(text, LYRIC);
        const cx = e.x + HEAD_W / 2;
        s.out.push(`<text class="lyric" x="${r1(cx)}" y="${r1(y)}" font-size="${LYRIC}" text-anchor="middle">${esc(text)}</text>`);
        const next = line_[i + 1];
        const end = next ? next.x + HEAD_W / 2 - textWidth([].concat(next.el.lyric)[v].replace(/-$/, ''), LYRIC) / 2 : this.x1 - 8;
        const from = cx + w / 2;
        if (hyphen) {
          const n = Math.max(1, Math.floor((end - from) / 130));
          for (let k = 0; k < n; k += 1) { const hx = from + ((end - from) * (k + 0.5)) / n; if (end - from > 8) s.out.push(line(hx - 4, y - 10, hx + 4, y - 10, 2.6)); }
        } else {
          // A held syllable: rule to the last note before the next one.
          const held = this.staffEntries(s).filter((o) => o.voice === e.voice && o.at > e.at + EPS && (!next || o.at < next.at - EPS));
          const until = held.findIndex((o) => o.rest);
          const lastHeld = held[(until === -1 ? held.length : until) - 1];
          if (lastHeld && lastHeld.x + HEAD_W > from + 14) s.out.push(line(from + 4, y, lastHeld.x + HEAD_W, y, 1.8));
        }
      });
      s.sky.add(this.x0, this.x1, y - LYRIC * 0.7, y + 9);
    }
  }

  drawEndings(s) {
    let open = null;
    const close = (x1, hook) => {
      const x0 = open.x;
      const [y0, y1] = this.outside(s, x0, x1, true, 40, 6, 20);
      s.out.push(`<path class="ending" d="M${r1(x0 + 1)} ${open.start ? r1(y1) : r1(y0)}${open.start ? `V${r1(y0)}` : ''}H${r1(x1)}${hook ? `V${r1(y1)}` : ''}" fill="none" stroke="currentColor" stroke-width="2.6"/>${open.start ? `<text x="${r1(x0 + 9)}" y="${r1(y0 + 28)}" font-size="28">${esc(open.label)}</text>` : ''}`);
      open = null;
    };
    const before = this.model.bars.slice(0, this.first).flatMap((b) => b.endings || []).pop();
    if (before && before.type === 'start') open = { x: this.x0 + this.preludeW - 6, start: false };
    for (const b of this.bars) {
      for (const e of b.bar.endings || []) {
        if (e.type === 'start') open = { x: b.x0 + 2, start: true, label: e.text || `${e.number}.` };
        else if (open) close(b.x1 - 3, e.type === 'stop');
      }
    }
    if (open) close(this.x1 - 3, false);
  }

  /** Tempo, rehearsal letters and bar numbers: once, above the top staff. */
  drawSystemMarks(top) {
    if (this.options.measureNumbers && !this.isFirst) {
      const n = this.bars[0].bar.number || String(this.first + 1);
      const [, y1] = this.outside(top, this.x0, this.x0 + 30, true, 22, 6, 12);
      top.out.push(`<text class="measure-number" x="${r1(this.x0)}" y="${r1(y1 - 2)}" font-size="26" font-style="italic">${esc(n)}</text>`);
    }
    const marks = [];
    for (const s of this.staves) for (const m of this.markers(s, (el) => el.tempo !== undefined || el.rehearsal !== undefined || el.navigation !== undefined || (el.text !== undefined && el.system))) marks.push(m);
    // From the staff outward: instructions, then tempo, then rehearsal marks.
    const rank = ({ el }) => (el.rehearsal !== undefined ? 2 : el.tempo !== undefined || (el.text !== undefined && this.runsOf(el).some((r) => r.bold)) ? 1 : 0);
    marks.sort((a, b) => rank(a) - rank(b) || a.at - b.at);
    const seen = new Set();
    const items = [];
    for (const m of marks) {
      const { el } = m;
      let item;
      if (el.tempo !== undefined) item = this.tempoItem(typeof el.tempo === 'object' ? el.tempo : { text: String(el.tempo) });
      else if (el.rehearsal !== undefined) item = this.textItem([{ text: String(el.rehearsal), bold: true, size: 2.2, enclosure: 'rectangle' }]);
      else if (el.navigation !== undefined) item = this.textItem([['segno', 'coda'].includes(el.navigation) ? { glyph: el.navigation, size: 2.4 } : { text: NAVIGATION[el.navigation] || el.navigation, bold: true, size: 1.8 }]);
      else item = this.textItem(this.runsOf(el));
      const key = item.svg + m.at.toFixed(3);
      if (seen.has(key)) continue; // eslint-disable-line no-continue
      seen.add(key);
      const bar = this.model.bars[m.bar];
      let x = Math.abs(m.at - bar.start) < EPS && m.bar !== this.first ? this.bars[m.bar - this.first].x0 + 4 : this.xAt(m.at);
      if (x + item.w > this.endX && item.w < this.endX - this.x0) x = this.endX - item.w;
      items.push({ x, x1: x + item.w, item, above: true, m });
    }
    const rules = this.model.staves.flatMap((st) => this.spanners.lines.get(st) || []).filter((l) => l.system && l.from < this.end - EPS && l.to > this.start + EPS).map((l) => this.ruleSpan(l));
    const rows = this.textRows(items, rules).filter((row) => row.length > 1 || !row[0].item);
    rows.filter((row) => !row.some((t) => t.item)).forEach((row) => this.drawRow(top, row, 'system-text', -23, 9));
    const done = new Set();
    for (const t of items) {
      if (done.has(t)) continue; // eslint-disable-line no-continue
      const row = rows.find((q) => q.includes(t)) || [t];
      row.forEach((q) => done.add(q));
      this.drawRow(top, row, 'system-text', -23, 9);
    }
  }

  // ---- vertical ----------------------------------------------------------

  /** The least distance from one staff to the next. */
  floorBetween(up, s) {
    return 80 * up.k + (this.instrument(up).includes(s) ? this.options.braceGap : this.options.staffGap);
  }

  placeStaves() {
    this.overlay = [];
    let y = 0;
    const shown = this.shown();
    shown.forEach((s, i) => {
      if (i) {
        const up = shown[i - 1];
        let need = 0;
        const crossed = this.crossBeams.filter((c) => c.lower === s.staff.index && c.upper === up.staff.index);
        const [clear, side] = crossed.length ? [CROSS_FLOOR, 0] : [STAFF_CLEAR, STAFF_CLEAR];
        const n = Math.max(up.sky.bottom.length, s.sky.top.length);
        for (let k = 0; k < n; k += 1) {
          // Skylines are in each staff's own units. Ink a little to the side counts as well.
          const x = k * 10 * Math.min(up.k, s.k);
          const b = up.sky.bottomIn((x - side) / up.k, (x + side) / up.k) * up.k;
          const t = s.sky.topIn(x / s.k, x / s.k) * s.k;
          if (b > -Infinity && t < Infinity) need = Math.max(need, b - t + clear);
        }
        for (const c of crossed) need = Math.max(need, c.apart);
        y += Math.max(this.floorBetween(up, s), need);
      }
      s.y = y;
    });
    let top = Infinity;
    let bottom = -Infinity;
    for (const s of shown) {
      for (const v of s.sky.top) if (v < Infinity) top = Math.min(top, s.y + v * s.k);
      for (const v of s.sky.bottom) if (v > -Infinity) bottom = Math.max(bottom, s.y + v * s.k);
    }
    this.top = top;
    this.bottom = bottom;
  }

  barline(x, kind, y0, y1) {
    const v = (dx, w, extra = '') => line(x + dx, y0, x + dx, y1, w, extra);
    switch (kind) {
      case 'none': return '';
      case 'double': return v(-THIN / 2 - 8, THIN) + v(-THIN / 2, THIN);
      case 'final': return v(-THICK - 9.6, THIN) + v(-THICK / 2, THICK);
      case 'heavyLight': return v(-THICK / 2 - 11, THICK) + v(-THIN / 2, THIN);
      case 'heavyHeavy': return v(-THICK / 2 - 15, THICK) + v(-THICK / 2, THICK);
      case 'heavy': return v(-THICK / 2, THICK);
      case 'dashed': return v(-THIN / 2, THIN, ' stroke-dasharray="10 6"');
      case 'dotted': return v(-THIN / 2, THIN, ' stroke-dasharray="3 6"');
      case 'short': return line(x, y0 + SP, x, y1 - SP, THIN);
      case 'tick': return line(x, y0 - 10, x, y0 + 10, THIN);
      default: return v(-THIN / 2, THIN);
    }
  }

  drawBarlines() {
    const out = [];
    const staves = this.shown();
    const n = staves.length;
    const span = (s) => (s.staff.lines === 1 ? [s.y + 20 * s.k, s.y + 60 * s.k] : [s.y, s.y + 80 * s.k]);
    // Runs of staves whose barlines are drawn through.
    const joined = new Array(n).fill(false);
    for (const g of this.model.groups) {
      const idx = staves.map((s, i) => (s.staff.voices.some((v) => g.voiceIds.includes(v.id)) ? i : -1)).filter((i) => i >= 0);
      if (g.barlines === false || (g.type === 'square' && g.barlines !== true)) continue; // eslint-disable-line no-continue
      for (let i = Math.min(...idx); i < Math.max(...idx); i += 1) joined[i] = true;
    }
    const runs = [];
    for (let i = 0; i < n; i += 1) { const a = i; while (joined[i]) i += 1; runs.push([a, i]); }
    if (n > 1) out.push(line(this.x0 + THIN / 2, span(staves[0])[0], this.x0 + THIN / 2, span(staves[n - 1])[1], THIN, ' class="system-barline"'));
    for (const b of this.bars) {
      const next = this.model.bars[b.bi + 1];
      let kind = b.bar.barline || (b.bi === this.model.bars.length - 1 ? 'final' : 'single');
      if (kind === 'single' && next && next.barlineLeft) kind = next.barlineLeft;
      if (b.bar.repeatEnd) kind = 'final';
      for (const [a, z] of runs) {
        const y0 = span(staves[a])[0];
        const y1 = span(staves[z])[1];
        out.push(this.barline(b.x1, kind, y0, y1));
        if (b.bar.repeatStart) {
          const x = b.bi === this.first ? b.x0 - 34 : b.x0;
          out.push(line(x + THICK / 2 - THIN, y0, x + THICK / 2 - THIN, y1, THICK), line(x + 16, y0, x + 16, y1, THIN));
        }
      }
      for (const s of staves) {
        if (b.bar.repeatEnd) for (const y of [30, 50]) out.push(this.glyph('dot', b.x1 - 34, s.y + y * s.k));
        if (b.bar.repeatStart) { const x = b.bi === this.first ? b.x0 - 34 : b.x0; for (const y of [30, 50]) out.push(this.glyph('dot', x + 23, s.y + y * s.k)); }
      }
    }
    return `<g class="barlines">${out.join('')}</g>`;
  }

  drawBrackets() {
    const out = [];
    const staves = this.shown();
    const spans = [];
    for (const g of this.model.groups) {
      const idx = staves.map((s, i) => (s.staff.voices.some((v) => g.voiceIds.includes(v.id)) ? i : -1)).filter((i) => i >= 0);
      if (!idx.length || g.type === 'none') continue; // eslint-disable-line no-continue
      spans.push({ g, a: Math.min(...idx), z: Math.max(...idx) });
    }
    spans.sort((p, q) => (p.z - p.a) - (q.z - q.a));
    const depth = new Array(staves.length).fill(0);
    for (const { g, a, z } of spans) {
      if (a === z && g.type !== 'bracket') continue; // eslint-disable-line no-continue
      const y0 = staves[a].y;
      const y1 = staves[z].y + 80 * staves[z].k;
      const d = Math.max(...depth.slice(a, z + 1));
      const x = this.x0 - d * 15;
      if (g.type === 'brace') {
        this.used.add('brace');
        const h = y1 - y0;
        const b = GLYPHS.brace.bbox;
        out.push(`<use href="#rs-brace" transform="translate(${r1(x - 24)} ${r1(y1)}) scale(${r1(20 / ((b.xMax - b.xMin) * FU))} ${r1(h / ((b.yMax - b.yMin) * FU))})"/>`);
      } else if (g.type === 'square' || g.type === 'line') {
        out.push(`<path d="M${r1(x - 4)} ${r1(y0)}H${r1(x - 13)}V${r1(y1)}H${r1(x - 4)}" fill="none" stroke="currentColor" stroke-width="2.6"/>`);
      } else {
        out.push(rect(x - 16, y0 - 6, 9, y1 - y0 + 12), this.glyph('bracketTop', x - 16, y0 - 6), this.glyph('bracketBottom', x - 16, y1 + 6));
        this.top = Math.min(this.top, y0 - 32);
        this.bottom = Math.max(this.bottom, y1 + 32);
      }
      for (let i = a; i <= z; i += 1) depth[i] = d + (g.type === 'brace' ? 1.7 : 1);
    }
    // Names, centred on their staff or group.
    const right = this.x0 - this.score.bracketWidth - 8;
    const label = (text, y) => {
      if (!text) return;
      const rows = text.split('\n');
      rows.forEach((row, i) => out.push(`<text class="instrument-name" x="${r1(right)}" y="${r1(y + 10 + (i - (rows.length - 1) / 2) * 34)}" font-size="32" text-anchor="end">${esc(row)}</text>`));
    };
    for (const s of staves) label(this.isFirst ? s.staff.name : s.staff.abbreviation, s.y + 40 * s.k);
    for (const { g, a, z } of spans) label(this.isFirst ? g.name : g.abbreviation, (staves[a].y + staves[z].y + 80 * staves[z].k) / 2);
    return out.join('');
  }

  drawBigTimes() {
    if (!this.bigTimes.length) return '';
    const shown = this.shown();
    const families = this.model.groups.filter((g) => g.type === 'bracket')
      .map((g) => shown.filter((s) => s.staff.voices.some((v) => g.voiceIds.includes(v.id)))).filter((f) => f.length)
      .filter((f, i, all) => !all.some((o) => o.length > f.length && f.every((s) => o.includes(s))));
    const out = [];
    for (const f of families.length ? families : [shown]) {
      const last = f[Math.min(1, f.length - 1)];
      const mid = (f[0].y + last.y + 80 * last.k) / 2;
      for (const { bar, x } of this.bigTimes) {
        const pen = { out: [] };
        const bare = { ...bar, timeScale: 0 };
        this.drawTime(pen, bare, 0);
        out.push(`<g class="time-large" transform="translate(${r1(x)} ${r1(mid - 40 * bar.timeScale)}) scale(${bar.timeScale})">${pen.out.join('')}</g>`);
      }
    }
    return out.join('');
  }

  /** The staves this system prints; silent ones may be left out. */
  shown() { return this.staves.filter((s) => !s.hidden); }

  hideSilent() {
    if (!this.options.hideEmptyStaves || this.isFirst) return;
    const plays = (s) => this.bars.some((b) => !s.staff.bars[b.bi].empty || s.staff.bars[b.bi].markers.some((m) => m.el.text !== undefined));
    const braces = this.model.groups.filter((g) => g.type === 'brace');
    const keep = this.staves.map(plays);
    for (const g of braces) {
      const idx = this.staves.map((s, i) => (s.staff.voices.some((v) => g.voiceIds.includes(v.id)) ? i : -1)).filter((i) => i >= 0);
      if (idx.some((i) => keep[i])) idx.forEach((i) => { keep[i] = true; });
    }
    if (keep.some(Boolean)) this.staves.forEach((s, i) => { s.hidden = !keep[i]; });
  }

  assemble() {
    const barlines = this.drawBarlines();
    const brackets = this.drawBrackets();
    const staves = this.shown().map((s) => `<g class="staff" data-staff-id="${esc(s.staff.key)}" transform="translate(0 ${r1(s.y)})${s.k === 1 ? '' : ` scale(${s.k})`}">${s.out.join('')}${[...s.voices].map(([id, out]) => `<g class="voice" data-voice-id="${esc(id)}">${out.join('')}</g>`).join('')}${s.late.join('')}</g>`);
    return {
      svg: brackets + staves.join('') + barlines + this.drawBigTimes() + this.overlay.join(''), top: this.top, bottom: this.bottom, right: this.endX, firstBar: this.first, lastBar: this.last,
    };
  }
}

const NAVIGATION = {
  fine: 'Fine', dc: 'D.C.', ds: 'D.S.', 'dc-al-fine': 'D.C. al Fine', 'dc-al-coda': 'D.C. al Coda', 'ds-al-fine': 'D.S. al Fine', 'ds-al-coda': 'D.S. al Coda', 'to-coda': 'To Coda',
};

const STRING_MARKS = [
  ['snapPizzicato', 'snapPizzicato'], ['upBow', 'upBow'], ['downBow', 'downBow'], ['harmonic', 'harmonic'], ['open', 'harmonic'], ['stopped', 'stopped'],
];
// Fermata shapes by their MusicXML names.
const FERMATAS = {
  angled: 'Short', square: 'Long', 'double-angled': 'VeryShort', 'double-square': 'VeryLong',
};
// Symbols that turn up inside text, by SMuFL name.
const TEXT_GLYPHS = {
  accidentalFlat: 'flat', accidentalSharp: 'sharp', accidentalNatural: 'natural', noteheadDiamondHalfWide: 'noteheadDiamondWhite', noteheadParenthesisLeft: 'accidentalParensLeft', noteheadParenthesisRight: 'accidentalParensRight', articStaccatoAbove: 'staccatoAbove', articTenutoAbove: 'tenutoAbove',
};
const box_has = (name) => Boolean(GLYPHS[name]); // eslint-disable-line camelcase
