// Mid-piece time-signature changes (SPEC-time-signature-changes.md):
// 5/4 -> 6/4 -> 7/4 -> 4/4 -> 5/4 across two voices, with eighths, ties
// across barlines, accidentals that must reset after a change, and (at the
// default 800 width) a change that lands at the start of a system.
const n = (pitch, length, extra = {}) => ({ pitch, length, ...extra });
const r = (length) => ({ length });
const ts = (b, t) => ({ timeSignature: [b, t] });

const violin = [
  // m0-1 5/4
  n('E5', '1/8'), n('F#5', '1/8'), n('G5', '1/8'), n('A5', '1/8'), n('B5', '1/4'), n('A5', '1/2', { tie: 'start' }),
  n('A5', '1/4', { tie: 'stop' }), n('G5', '1/8'), n('F#5', '1/8'), n('E5', '1/8'), n('D5', '1/8'), n('E5', '1/4'), n('B4', '1/4'),
  // m2-3 6/4
  ts(6, 4),
  n('C#5', '1/2', { dotted: true }), n('D5', '1/8'), n('E5', '1/8'), n('F#5', '1/8'), n('G5', '1/8'), n('A5', '1/8'), n('B5', '1/8'),
  n('C6', '1/2'), n('B5', '1/2', { tie: 'start' }), n('B5', '1/4', { tie: 'stop' }), r('1/4'),
  // m4-5 7/4
  ts(7, 4),
  n('A5', '1/8'), n('G5', '1/8'), n('F5', '1/8'), n('E5', '1/8'), n('D5', '1/4'), n('E5', '1/4'), n('F5', '1/4'), n('G5', '1/2', { tie: 'start' }),
  n('G5', '1/4', { tie: 'stop' }), n('F#5', '1/4'), n('E5', '1/8'), n('D5', '1/8'), n('C5', '1/8'), n('B4', '1/8'), n('A4', '1/2'), n('B4', '1/4'),
  // m6-7 4/4
  ts(4, 4),
  n('C5', '1/8'), n('D5', '1/8'), n('E5', '1/8'), n('F#5', '1/8'), n('G5', '1/8'), n('F#5', '1/8'), n('E5', '1/8'), n('D5', '1/8'),
  n('E5', '1/1', { tie: 'start' }),
  // m8-9 5/4
  ts(5, 4),
  n('E5', '1/4', { tie: 'stop' }), n('F5', '1/4'), n('G5', '1/8'), n('A5', '1/8'), n('B5', '1/2'),
  n('E5', '1/2', { dotted: true }), n('E5', '1/2'),
];

const sax = [
  // m0-1 5/4
  n('A4', '1/2'), n('B4', '1/4'), n('C#5', '1/2', { tie: 'start' }),
  n('C#5', '1/4', { tie: 'stop' }), n('B4', '1/4'), n('A4', '1/8'), n('G4', '1/8'), n('F#4', '1/4'), n('G4', '1/4'),
  // m2-3 6/4
  ts(6, 4),
  n('A4', '1/4'), n('E4', '1/4'), n('A4', '1/4'), n('B4', '1/2', { dotted: true }),
  n('G4', '1/8'), n('A4', '1/8'), n('B4', '1/8'), n('C5', '1/8'), n('D5', '1/1'),
  // m4-5 7/4
  ts(7, 4),
  n('C5', '1/2', { dotted: true }), n('B4', '1/2'), n('A4', '1/2', { tie: 'start' }),
  n('A4', '1/2', { tie: 'stop' }), n('G#4', '1/4'), n('A4', '1/8'), n('B4', '1/8'), n('C5', '1/2'), n('D5', '1/4'),
  // m6-7 4/4
  ts(4, 4),
  n('E5', '1/2'), n('D5', '1/8'), n('C5', '1/8'), n('B4', '1/8'), n('A4', '1/8'),
  n('G#4', '1/2'), n('B4', '1/2'),
  // m8-9 5/4
  ts(5, 4),
  n('A4', '1/2', { dotted: true }), n('G4', '1/8'), n('F4', '1/8'), n('E4', '1/4'),
  n('A4', '1/1', { dotted: false }), n('A4', '1/4'),
];

export default {
  name: 'time-signature-changes',
  group: 'api',
  description: 'Violin + alto sax changing meter 5/4 -> 6/4 -> 7/4 -> 4/4 -> 5/4 (inline { timeSignature } markers), with eighths, ties across barlines and accidental resets.',
  song: {
    keySignature: 'G',
    voices: [
      { id: 'violin', clef: 'treble', timeSignature: [5, 4], notes: violin },
      { id: 'sax', clef: 'treble', timeSignature: [5, 4], notes: sax },
    ],
    staffGroups: [{ type: 'bracket', voiceIds: ['violin', 'sax'] }],
  },
};
