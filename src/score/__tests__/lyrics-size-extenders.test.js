/** @jest-environment jsdom */
/** Size of the lyrics, the lines after held syllables, and both over a system break, read back from the drawn SVG. */
import { ScoreRenderer } from '../ScoreRenderer.js';
import { importMusicXml } from '../../musicxml/importMusicXml.js';
import {
  CAPITAL, SP, box, textWidth, width,
} from '../metrics.js';

const HEAD = width('noteheadBlack') / SP;
const n = (pitch, length = '1/4', lyric = undefined) => ({ pitch, length, ...(lyric === undefined ? {} : { lyric }) });
const r = (length) => ({ length });
const song = (notes, extra = {}) => ({ timeSignature: [4, 4], voices: [{ clef: 'treble', keySignature: 'C', notes }], ...extra });

/** Every system: its words, extenders and heads from left to right, x in staff spaces. */
const read = (source, { width: w = 900, ...options } = {}) => {
  const { body } = new ScoreRenderer(options).setSong(source).layout(w);
  return body.split('<g class="system"').slice(1).map((svg) => {
    const words = [...svg.matchAll(/<text class="lyric" x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)" text-anchor="(\w+)">([^<]*)/g)].map(([, x, y, size, anchor, text]) => {
      const long = textWidth(text, Number(size)) / SP;
      const x0 = x / SP - (anchor === 'middle' ? long / 2 : 0);
      return { text, x0, x1: x0 + long, y: y / SP, size: size / SP };
    });
    const lines = [...svg.matchAll(/<line x1="([\d.-]+)" y1="([\d.-]+)" x2="([\d.-]+)"[^>]*stroke-width="([\d.]+)" class="extender"/g)]
      .map((m) => ({ x0: m[1] / SP, y: m[2] / SP, x1: m[3] / SP, weight: m[4] / SP }));
    // The left edge of each notehead.
    const heads = [...svg.matchAll(/<use href="#rs-(\w+)" x="([\d.]+)"[^>]*class="note-head"/g)].map(([, name, x]) => (Number(x) + box(name).x0) / SP);
    const barlines = [...svg.split('<g class="barlines">')[1].matchAll(/<line x1="([\d.]+)"/g)].map((m) => m[1] / SP);
    return { words, lines, heads, barlines };
  });
};

const XML = (defaults) => `<score-partwise><defaults><scaling><millimeters>7</millimeters><tenths>40</tenths></scaling>${defaults}</defaults>
<part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1">
<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><lyric><syllabic>single</syllabic><text>peace</text></lyric></note>
</measure></part></score-partwise>`;

describe('size of the lyrics', () => {
  test('two staff spaces, or what the song says', () => {
    const notes = [n('G4', '1/1', 'peace')];
    expect(read(song(notes))[0].words[0].size).toBeCloseTo(2);
    expect(read(song(notes, { lyricSize: 1.5 }))[0].words[0].size).toBeCloseTo(1.5);
  });

  test('a file gives it in points', () => {
    const points = 2.5 * (70 / 40) * (72 / 25.4);
    expect(importMusicXml(XML(`<lyric-font font-family="Times" font-size="${points}"/>`)).song.lyricSize).toBeCloseTo(2.5);
    expect(importMusicXml(XML('')).song.lyricSize).toBeUndefined();
  });

  test('wide syllables push their notes apart, by the size they are printed in', () => {
    const notes = Array.from({ length: 16 }, () => n('G4', '1/8', 'strength'));
    for (const lyricSize of [1.5, 2, 3]) for (const system of read(song(notes, { lyricSize }), { width: 500 })) {
      system.words.slice(1).forEach((w, i) => expect(w.x0 - system.words[i].x1).toBeGreaterThan(0.45 * lyricSize));
    }
  });
});

describe('extenders', () => {
  test('from the word to the right edge of the last head, on the baseline', () => {
    const [{ words, lines, heads }] = read(song([n('G4', '1/4', 'peace'), n('A4'), n('B4'), n('C5', '1/4', 'now')]));
    expect(lines).toHaveLength(1);
    expect(lines[0].weight).toBeCloseTo(0.15);
    expect(lines[0].x0 - words[0].x1).toBeCloseTo(0.3);
    expect(words[0].y - lines[0].y).toBeCloseTo(0.06);
    expect(lines[0].x1).toBeCloseTo(heads[2] + HEAD);
  });

  test('a held syllable begins with its note, any other is centred', () => {
    const [{ words: [held, alone], heads }] = read(song([n('G4', '1/4', 'peace'), n('A4'), n('G4', '1/2', 'now')]));
    expect(held.x0).toBeCloseTo(heads[0]);
    expect((alone.x0 + alone.x1) / 2).toBeCloseTo(heads[2] + HEAD / 2);
  });

  test('stay half a space before the next syllable, however narrow the page', () => {
    const notes = Array.from({ length: 24 }, (_, i) => n('G4', '1/8', i % 3 === 1 ? undefined : 'strength'));
    let count = 0;
    for (const w of [260, 320, 375, 480, 640, 1000]) for (const { words, lines } of read(song(notes), { width: w })) {
      for (const l of lines) {
        count += 1;
        for (const word of words) expect(word.x1 < l.x0 - 0.25 || word.x0 > l.x1 + 0.45).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(20);
  });

  test('a rest ends them', () => {
    const [{ lines, words }] = read(song([n('G4', '1/4', 'peace'), r('1/4'), n('A4', '1/2'), n('A4', '1/1', 'now')]));
    expect(words).toHaveLength(2);
    expect(lines).toHaveLength(0);
  });
});

describe('extenders over a system break', () => {
  const held = [n('G4', '1/2', 'so'), n('G4', '1/2', 'peace'), n('A4', '1/1'), n('B4', '1/4'), r('1/4'), n('G4', '1/2', 'now')];

  test('run to the end of the system and go on before the first note of the next', () => {
    const [a, b, c] = read(song(held), { lineBreaks: [0, 1, 2], width: 500 });
    expect([a, b, c].map((s) => s.lines.length)).toEqual([1, 1, 1]);
    for (const s of [a, b]) {
      const end = Math.max(...s.barlines) - s.lines[0].x1;
      expect(end).toBeGreaterThan(0.4);
      expect(end).toBeLessThan(0.8);
    }
    expect(b.words).toHaveLength(0);
    // Held on one note only, it still shows.
    expect(c.lines[0].x1 - c.lines[0].x0).toBeGreaterThan(1);
    expect(c.lines[0].x1).toBeLessThan(c.words[0].x0 - 0.45);
  });

  test('show at both ends even where a wide word ends its line', () => {
    const notes = [...Array.from({ length: 8 }, () => n('G4', '1/8', 'strength')), n('G4', '1/1')];
    for (const w of [300, 700]) {
      const [a, b] = read(song(notes), { lineBreaks: [0, 1], width: w });
      expect(a.lines[0].x1 - a.lines[0].x0).toBeGreaterThan(0.7);
      expect(b.lines).toHaveLength(1);
    }
  });

  test('not after a hyphen, nor through what the other verses go on to sing', () => {
    const notes = [n('G4', '1/1', ['a-', 'song']), n('A4', '1/1', 'men'), n('G4', '1/1', 'and'), n('G4', '1/1', 'now')];
    for (const s of read(song(notes), { lineBreaks: [0, 1, 2, 3], width: 400 })) expect(s.lines).toHaveLength(0);
  });
});

test('a word keeps clear of the accent over it, and the whole row with it', () => {
  const div = document.createElement('div');
  div.innerHTML = new ScoreRenderer().toSvg(song([{ ...n('G4', '1/4', 'Great'), articulation: 'accent' }, n('C5', '1/4', 'is'), n('E5', '1/2', 'thy')]), 600);
  const mark = div.querySelector('.articulation');
  const foot = Number(mark.getAttribute('y')) + box(mark.getAttribute('href').replace('#rs-', '')).y1;
  const rows = [...div.querySelectorAll('.lyric')].map((el) => Number(el.getAttribute('y')) - CAPITAL * Number(el.getAttribute('font-size')));
  expect(new Set(rows).size).toBe(1);
  expect(rows[0] - foot).toBeGreaterThan(0.7 * SP);
  expect(rows[0] - foot).toBeLessThan(1.5 * SP);
});
