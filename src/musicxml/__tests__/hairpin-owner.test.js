/** @jest-environment jsdom */
import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const note = (step, voice = 1) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>${voice}</voice><type>quarter</type></note>`;
const four = 'CDEF'.split('').map((s) => note(s)).join('');
const rest = '<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>';
const second = `<backup><duration>4</duration></backup>${'ABAB'.split('').map((s) => note(s, 2)).join('')}`;
const wedge = (placement, number, music = four) => {
  const sign = (type) => `<direction placement="${placement}"><direction-type><wedge type="${type}" number="${number}"/></direction-type></direction>`;
  return sign('diminuendo') + music + sign('stop');
};
const both = wedge('above', 2, wedge('below', 1));
const noLines = '<staff-details><staff-lines>0</staff-lines></staff-details>';
const score = (parts) => `<score-partwise><part-list>${parts.map((_, i) => `<score-part id="P${i + 1}"><part-name/></score-part>`).join('')}</part-list>${parts.map(([bar, details = '', next = four], i) => `<part id="P${i + 1}"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef>${details}</attributes>${bar}</measure><measure number="2">${next}</measure></part>`).join('')}</score-partwise>`;
/** Per part, the sides of its hairpins. */
const sides = (...parts) => {
  const { song } = importMusicXml(score(parts));
  return Object.fromEntries(song.voices.map((v) => [v.id, v.notes.filter((n) => n.start && n.hairpin).map((n) => n.placement)]).filter(([id]) => /^P\d-1$/.test(id)));
};

describe('two hairpins at once on the staff of one player', () => {
  test('the one above belongs to the player over it', () => {
    expect(sides([four], [both])).toEqual({ 'P1-1': ['below'], 'P2-1': ['below'] });
  });

  test('also across an empty spacer staff', () => {
    expect(sides([four], [rest, noLines, rest], [both])).toEqual({ 'P1-1': ['below'], 'P3-1': ['below'] });
  });

  test('it stays where the player over it has one of his own, rests, or does not exist', () => {
    expect(sides([wedge('below', 1)], [both])).toEqual({ 'P1-1': ['below'], 'P2-1': ['above', 'below'] });
    expect(sides([rest], [both])).toEqual({ 'P1-1': [], 'P2-1': ['above', 'below'] });
    expect(sides([both])).toEqual({ 'P1-1': ['above', 'below'] });
  });

  test('one after the other: each belongs to the player over it, unless the first has nowhere to go', () => {
    const [f, stray] = ['<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type></direction>', wedge('above', 1)];
    expect(sides([f + four], [f + stray], [both])).toEqual({ 'P1-1': ['below'], 'P2-1': ['below'], 'P3-1': ['below'] });
    expect(sides([rest], [f + stray], [both])).toEqual({ 'P1-1': [], 'P2-1': ['above'], 'P3-1': ['above', 'below'] });
  });

  test('two voices have one each, and a single hairpin above stays above', () => {
    expect(sides([four], [both + second])['P2-1']).toEqual(['above', 'below']);
    expect(sides([four], [wedge('above', 1)])).toEqual({ 'P1-1': [], 'P2-1': ['above'] });
  });

  test('one that leads from a dynamic of the player over it to his next is his, unless its own staff has one there', () => {
    const f = '<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type></direction>';
    const alone = wedge('above', 1);
    expect(sides([f + four, '', f + four], [alone])).toEqual({ 'P1-1': ['below'], 'P2-1': [] });
    expect(sides([f + four], [alone])).toEqual({ 'P1-1': [], 'P2-1': ['above'] });
    expect(sides([f + four, '', f + four], [f + alone])).toEqual({ 'P1-1': [], 'P2-1': ['above'] });
  });

  test('it does not mix with the hairpins of the upper player that follow, and is drawn on his staff', () => {
    const xml = score([[four], [both]]).replace(`</measure><measure number="2">${four}`, `</measure><measure number="2">${wedge('below', 2)}`);
    const box = document.createElement('div');
    box.innerHTML = new ScoreRenderer({ lineBreaks: [0] }).setSong(importMusicXml(xml).song).toSvg(null, 1000);
    const drawn = (id) => box.querySelectorAll(`[data-staff-id="${id}"] .hairpin`).length;
    expect([drawn('P1-1'), drawn('P2-1')]).toEqual([2, 1]);
  });
});
