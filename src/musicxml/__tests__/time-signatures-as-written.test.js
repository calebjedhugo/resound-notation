import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const time = (beats, type, attrs = '') => `<time ${attrs}><beats>${beats}</beats><beat-type>${type}</beat-type></time>`;
const lines = (n) => `<staff-details><staff-lines>${n}</staff-lines></staff-details>`;
const YES = 'print-object="yes"';
const NO = 'print-object="no"';
const note = (step, dur, type) => `<note><pitch><step>${step}</step><octave>5</octave></pitch><duration>${dur}</duration><type>${type}</type></note>`;
const half = '<note><pitch><step>C</step><octave>5</octave></pitch><duration>6</duration><type>half</type><dot/></note>';

/** Bars of three quarters; each part is a list of attributes, one string a bar. */
const score = (parts, music = half) => {
  const names = parts.map((_, i) => `<score-part id="P${i + 1}"><part-name>p</part-name></score-part>`).join('');
  const body = parts.map((bars, i) => `<part id="P${i + 1}">${bars.map((a, k) => `<measure number="${k + 1}"><attributes>${k ? '' : '<divisions>2</divisions>'}${a}</attributes>${music}</measure>`).join('')}</part>`).join('');
  return `<score-partwise><part-list>${names}</part-list>${body}</score-partwise>`;
};
const draw = (xml, options = {}) => new ScoreRenderer(options).setSong(importMusicXml(xml).song).layout(900);

/** The signatures printed on each staff, from left to right: '3/4', 'C'. */
const printed = (layout) => layout.body.split('<g class="staff"').slice(1).map((staff) => {
  const glyphs = [...staff.split('<g class="voice"')[0].matchAll(/href="#[^"]*?(?:time-(\d)|timeSig(C)ommon)"/g)].map((m) => m[1] || m[2]);
  return (glyphs.join('').match(/C|\d\d/g) || []).map((t) => t.split('').join('/'));
});

describe('time signatures as written', () => {
  it('prints nothing for a meter the file only repeats, and gives it no room', () => {
    const repeated = draw(score([[time(3, 4), '', time(3, 4), ''], [time(3, 4), '', '', '']]));
    expect(printed(repeated)).toEqual([['3/4'], ['3/4']]);
    expect(repeated.body).toBe(draw(score([[time(3, 4), '', '', ''], [time(3, 4), '', '', '']])).body);
  });

  it('prints a repeat that the file asks for', () => {
    expect(printed(draw(score([[time(3, 4), time(3, 4, YES)]])))).toEqual([['3/4', '3/4']]);
    expect(printed(draw(score([[time(3, 4, NO), time(3, 4, YES)]])))).toEqual([['3/4']]);
  });

  it('prints the same meter written in another way', () => {
    expect(printed(draw(score([[time(4, 4, 'symbol="common"'), time(4, 4)]])))).toEqual([['C', '4/4']]);
  });

  it('gives parts in different meters their own signatures', () => {
    const { song } = importMusicXml(score([[time(6, 8), time(3, 4)], [time(6, 8), time(6, 8, YES)]]));
    expect(song.measures[1].staffTimes).toEqual({ 'P2-1': { time: [6, 8] } });
    expect(printed(draw(score([[time(6, 8), time(3, 4)], [time(6, 8), time(6, 8, YES)]])))).toEqual([['6/8', '3/4'], ['6/8', '6/8']]);
  });

  it('leaves a part alone whose meter does not change', () => {
    expect(printed(draw(score([[time(6, 8), time(3, 4), time(6, 8)], [time(6, 8), '', time(6, 8)]])))).toEqual([['6/8', '3/4', '6/8'], ['6/8']]);
  });

  it('keeps a change hidden only if no part prints it', () => {
    expect(printed(draw(score([[time(3, 4), time(6, 8, NO)], [time(3, 4), time(6, 8)]])))).toEqual([['3/4', '6/8'], ['3/4', '6/8']]);
    expect(printed(draw(score([[time(3, 4), time(6, 8, NO)], [time(3, 4), time(6, 8, NO)]])))).toEqual([['3/4'], ['3/4']]);
  });

  it('beams each part by its own meter', () => {
    const eighths = 'CDEFGA'.split('').map((s) => note(s, 1, 'eighth')).join('');
    const staves = draw(score([[time(3, 4)], [time(6, 8)]], eighths)).body.split('<g class="staff"').slice(1);
    const [three, six] = staves.map((s) => (s.match(/class="beam"/g) || []).length);
    expect([three, six]).toEqual([3, 2]);
  });

  it('prints none on a staff without lines, and no room is kept if no staff shows it', () => {
    const bare = [time(3, 4), lines(0) + time(6, 8), time(3, 4), lines(5) + time(6, 8)];
    const full = [time(3, 4), time(6, 8), time(3, 4), time(6, 8)];
    expect(printed(draw(score([bare, full])))).toEqual([['3/4', '6/8'], ['3/4', '6/8', '3/4', '6/8']]);
    expect(draw(score([[time(3, 4), lines(0) + time(6, 8)]])).body).toBe(draw(score([[time(3, 4), lines(0)]])).body);
  });

  it('prints no courtesy signature where the staff has no lines at the line end', () => {
    const at = { lineBreaks: [0, 1] };
    const full = [time(3, 4), time(6, 8)];
    const each = (own) => printed(draw(score([own, full]), at));
    expect(each([lines(0) + time(3, 4), lines(5) + time(6, 8)])).toEqual([[], ['3/4', '6/8'], ['6/8'], ['6/8']]);
    expect(each([time(3, 4), lines(0) + time(6, 8)])).toEqual([['3/4'], ['3/4', '6/8'], [], ['6/8']]);
  });
});
