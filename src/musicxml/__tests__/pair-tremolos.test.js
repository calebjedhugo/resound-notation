import { importMusicXml } from '../importMusicXml.js';
import { ScoreRenderer } from '../../score/ScoreRenderer.js';

const mark = (sign, offset = 0) => `<direction placement="below"><direction-type><dynamics><${sign}/></dynamics></direction-type>${offset ? `<offset>${offset}</offset>` : ''}</direction>`;
const short = (step, place, { filled = 'no', levels = 3 } = {}) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>32nd</type><notehead filled="${filled}">normal</notehead>${
  Array.from({ length: levels }, (_, i) => `<beam number="${i + 1}">${place}</beam>`).join('')}</note>`;
const pair = (look) => short('B', 'begin', look) + short('G', 'end', look);
const whole = '<note><pitch><step>E</step><octave>4</octave></pitch><duration>32</duration><voice>1</voice><type>whole</type></note>';
const read = (...bars) => importMusicXml(`<score-partwise><part-list>${bars.map((_, i) => `<score-part id="P${i + 1}"><part-name/></score-part>`).join('')}</part-list>${
  bars.map((bar, i) => `<part id="P${i + 1}"><measure number="1"><attributes><divisions>8</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${bar}</measure></part>`).join('')}</score-partwise>`).song;

/** The first staff: its notes as [length, tremolo], and the beat of each dynamic. */
const music = (song) => {
  const flat = (list) => list.flatMap((n) => (n.tuplet ? flat(n.notes) : [n]));
  return flat(song.voices[0].notes);
};
const notes = (song) => music(song).filter((n) => n.pitch).map((n) => [n.length, n.tremolo && `${n.tremolo.type} ${n.tremolo.strokes}`]);

describe('short beamed pairs with hollow heads in an otherwise empty bar', () => {
  test('are fingered tremolos that share the bar', () => {
    expect(notes(read(pair() + pair(), whole))).toEqual([['1/2', 'start 3'], ['1/2', 'stop 3'], ['1/2', 'start 3'], ['1/2', 'stop 3']]);
    expect(notes(read(pair({ levels: 2 }), whole))).toEqual([['1/1', 'start 2'], ['1/1', 'stop 2']]);
  });

  test('stand over the beats of the other staves, with the dynamics at their notes', () => {
    const song = read(mark('p') + pair() + mark('mf') + pair(), 'CDEF'.split('').map((s) => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type></note>`).join(''));
    const svg = new ScoreRenderer().toSvg(song, 700);
    const [upper, lower] = svg.split('<g class="staff" ').slice(1);
    const xs = (s, cls) => [...s.matchAll(new RegExp(`<use [^>]*class="${cls}[^>]*>`, 'g'))].map(([u]) => Number(u.match(/ x="([\d.-]+)"/)[1]));
    const [high, low] = [xs(upper, 'note-head'), xs(lower, 'note-head')];
    expect(high).toHaveLength(4);
    high.forEach((x, i) => expect(Math.abs(x - low[i])).toBeLessThan(3));
    const order = music(song).flatMap((n) => (n.pitch ? [n.pitch] : n.dynamic ? [n.dynamic] : []));
    expect(order).toEqual(['p', 'B4', 'G4', 'mf', 'B4', 'G4']);
  });

  test('black heads, a full bar and single notes stay as written', () => {
    expect(notes(read(pair({ filled: 'yes' }), whole))[0]).toEqual(['1/32', undefined]);
    expect(notes(read(Array(16).fill(pair()).join(''), whole))[0]).toEqual(['1/32', undefined]);
    expect(notes(read(pair() + short('A', 'begin'), whole))[0]).toEqual(['1/32', undefined]);
  });
});
