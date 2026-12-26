/**
 * What a track is, and how drums are drawn and played.
 *
 *   instrumentOf(track)  → { kind, sound, label, short }
 *       kind   what the part is, for the UI (name first, then MIDI program)
 *       sound  which synth voice plays it (MIDI program first: that is what
 *              the author chose to hear)
 *   DRUMS[id]            a drum articulation: staff position, notehead, sample
 *
 * Drum notes store a Guitar Pro articulation id. For the General MIDI kit
 * (35-81) the id is the GM key; Guitar Pro 6/7 add variations above 90
 * (rim shot 91, half-open hi-hat 92, cymbal chokes 94-98 …).
 */

/* ------------------------------------------------------------------ *
 * Tracks
 * ------------------------------------------------------------------ */

const KINDS = {
  electric: { label: 'Electric guitar', short: 'Guitar' },
  acoustic: { label: 'Acoustic guitar', short: 'Guitar' },
  bass: { label: 'Bass', short: 'Bass' },
  drums: { label: 'Drums', short: 'Drums' },
  keys: { label: 'Keys', short: 'Keys' },
  strings: { label: 'Strings', short: 'Strings' },
  winds: { label: 'Winds', short: 'Winds' },
  synth: { label: 'Synth', short: 'Synth' },
  voice: { label: 'Vocals', short: 'Vocals' },
};

const NAME_RULES = [
  ['drums', /\b(drum(s|kit| kit|set)?|perc(ussion)?|kit)\b/i],
  ['bass', /\bbass(e|es|line| guitar| gtr)?\b(?!oon)/i],
  ['voice', /\b(vocals?|voice|vox|choir|sing(er|ing)?|lyrics?|melody line)\b/i],
  ['keys', /\b(piano|keys|keyboards?|rhodes|organ|e-?piano|clav|harpsichord|wurli)/i],
  ['strings', /\b(strings?|violins?|viola|cello|orchestra|ensemble)\b/i],
  ['winds', /\b(horns?|brass|trumpets?|trombone|sax(ophone)?|flute|clarinet|oboe|tuba)\b/i],
  ['synth', /\b(synth|pad|lead synth|arp)\b/i],
  ['acoustic', /\b(acoustic|nylon|classical|steel[- ]string|12[- ]string)\b/i],
  ['electric', /\b(electric|dist(ortion)?|overdrive|crunch)\b/i],
  ['guitar', /\b(guitar|gtr|gitar|lead|rhythm|riff|solo|clean)\b/i],
];

/** General MIDI program → [kind, sound]. The sounds are defined in sound/. */
function fromProgram(program) {
  const p = Number.isFinite(program) ? program : 25;
  if (p <= 3) return ['keys', 'piano'];
  if (p <= 5) return ['keys', 'epiano'];
  if (p <= 7) return ['keys', 'harp'];
  if (p === 12 || p === 13 || p === 15) return ['keys', 'mallet'];
  if (p <= 15) return ['keys', 'bells'];
  if (p <= 23) return ['keys', 'organ'];
  if (p <= 25) return ['acoustic', p === 24 ? 'nylon' : 'steel'];
  if (p <= 31) return ['electric', 'electric'];
  if (p <= 39) return ['bass', p >= 38 ? 'synthbass' : 'bass'];
  if (p === 45 || p === 46) return ['strings', 'harp'];
  if (p <= 51) return ['strings', 'strings'];
  if (p <= 53) return ['voice', 'voice'];
  if (p === 54) return ['voice', 'choir'];
  if (p === 55) return ['synth', 'lead'];
  if (p <= 63) return ['winds', 'brass'];
  if (p <= 71) return ['winds', 'reed'];
  if (p <= 79) return ['winds', 'flute'];
  if (p <= 87) return ['synth', 'lead'];
  if (p <= 103) return ['synth', 'pad'];
  if (p <= 107) return ['acoustic', 'banjo'];
  if (p === 108) return ['keys', 'mallet'];
  if (p <= 111) return ['strings', 'strings'];
  if (p <= 119) return ['keys', 'mallet'];
  return ['synth', 'pad'];
}

/**
 * @param {object} track model track
 * @returns {{ kind: string, sound: string, label: string, short: string }}
 */
export function instrumentOf(track) {
  if (!track) return { kind: 'electric', sound: 'electric', ...KINDS.electric };
  if (track.isPercussion) return { kind: 'drums', sound: 'drums', ...KINDS.drums };
  const strings = Array.isArray(track.strings) ? track.strings : [];
  const lowest = strings.length ? Math.min(...strings) : 128;
  let [kind, sound] = fromProgram(track.program);

  const name = String(track.name || '');
  const named = NAME_RULES.find(([, re]) => re.test(name));
  if (named && named[0] !== 'drums') {
    // "Guitar 1" is as acoustic or as electric as the sound picked for it.
    if (named[0] === 'guitar') kind = kind === 'acoustic' ? 'acoustic' : 'electric';
    else kind = named[0];
    // A part called "Bass" on a guitar program, or a 4/5-string staff tuned
    // low, is played by the bass whatever the file says.
    if (kind === 'bass' && sound !== 'synthbass') sound = 'bass';
    if ((kind === 'electric' || kind === 'acoustic') && !['electric', 'nylon', 'steel', 'banjo'].includes(sound)) sound = kind === 'acoustic' ? 'steel' : 'electric';
    if (kind === 'acoustic' && sound === 'electric') sound = /nylon|classical/i.test(name) ? 'nylon' : 'steel';
  }
  if (kind !== 'bass' && strings.length && strings.length <= 5 && lowest <= 36) {
    kind = 'bass';
    sound = 'bass';
  }
  return { kind, sound, ...KINDS[kind] };
}

/** Which of the band's sounds plays a track. */
export const soundOf = (track) => instrumentOf(track).sound;

/** "Electric guitar, 6 strings, capo 2", "Drums", "Keys, notation". */
export function describeTrack(track, info = instrumentOf(track)) {
  if (track.isPercussion) return info.label;
  const parts = [info.label];
  if (track.strings && track.strings.length) parts.push(`${track.strings.length} strings`);
  else parts.push('notation');
  if (track.capo) parts.push(`capo ${track.capo}`);
  return parts.join(', ');
}

export function kindInfo(kind) {
  return KINDS[kind] || KINDS.electric;
}

/** Amp tone for an electric guitar part: program first, then its name. */
export function toneOf(track) {
  const program = track && track.program;
  const name = String((track && track.name) || '');
  if (program === 30) return 'drive';
  if (program === 29) return /clean/i.test(name) ? 'clean' : 'crunch';
  if (/\b(dist|distortion|drive|heavy|metal|lead|solo|high gain)\b/i.test(name)) return 'drive';
  if (/\bcrunch\b/i.test(name)) return 'crunch';
  return 'clean';
}

/** The part shown when a song opens: the first guitar, else the first part with notes. */
export function defaultTrack(song) {
  const indexes = song.tracks.map((_, i) => i);
  const hasNotes = (i) => song.tracks[i].measures.some((m) => m.voices.some((v) => v.some((b) => b.notes.length)));
  const guitars = indexes.filter((i) => ['electric', 'acoustic'].includes(instrumentOf(song.tracks[i]).kind));
  return guitars.find(hasNotes) ?? indexes.find(hasNotes) ?? guitars[0] ?? 0;
}

/* ------------------------------------------------------------------ *
 * Drums
 * ------------------------------------------------------------------ */

/**
 * Staff positions are half-steps from the top line of a five-line staff:
 * 0 top line (F5), 3 third space (snare, C5), 7 bottom space (kick, F4),
 * 9 below the staff (hi-hat pedal), negatives above it (cymbals).
 *
 * Noteheads: o filled · x cross · X heavy cross (crash) · ox circled cross
 * (open hi-hat) · half (half-open) · d diamond (bell, rim shot) · t triangle.
 */
const D = (name, short, line, head, sound, extra = {}) => ({ name, short, line, head, sound, gain: 1, rate: 1, pan: 0, ...extra });

export const DRUMS = {
  35: D('Kick', 'BD', 7, 'o', 'kick'),
  36: D('Kick', 'BD', 7, 'o', 'kick'),
  37: D('Side stick', 'SS', 3, 'x', 'stick'),
  38: D('Snare', 'SD', 3, 'o', 'snare'),
  39: D('Hand clap', 'HC', 3, 'x', 'snareSoft', { gain: 0.7 }),
  40: D('Snare', 'SD', 3, 'o', 'snare'),
  41: D('Floor tom', 'FT', 6, 'o', 'tomFloor', { rate: 0.94, pan: 0.32 }),
  42: D('Hi-hat', 'HH', -1, 'x', 'hat', { group: 'hat', pan: -0.32, gain: 0.8 }),
  43: D('Floor tom', 'FT', 6, 'o', 'tomFloor', { pan: 0.3 }),
  44: D('Hi-hat pedal', 'HF', 9, 'x', 'hatFoot', { group: 'hat', pan: -0.32, gain: 0.75 }),
  45: D('Low tom', 'T3', 5, 'o', 'tomLow', { pan: 0.18 }),
  46: D('Open hi-hat', 'OH', -1, 'ox', 'hatOpen', { group: 'hat', pan: -0.32, gain: 0.8 }),
  47: D('Mid tom', 'T2', 4, 'o', 'tomMid', { rate: 0.95, pan: 0 }),
  48: D('High-mid tom', 'T2', 2, 'o', 'tomMid', { pan: -0.08 }),
  49: D('Crash', 'CC', -2, 'X', 'crash', { pan: -0.36, gain: 0.75 }),
  50: D('High tom', 'T1', 1, 'o', 'tomHigh', { pan: -0.2 }),
  51: D('Ride', 'RD', 0, 'x', 'ride', { pan: 0.4, gain: 0.6 }),
  52: D('China', 'CH', -3, 'X', 'china', { pan: 0.45, gain: 0.7 }),
  53: D('Ride bell', 'RB', 0, 'd', 'rideBell', { pan: 0.4, gain: 0.65 }),
  54: D('Tambourine', 'TB', 1, 't', 'tambourine', { pan: 0.25, gain: 0.7 }),
  55: D('Splash', 'SP', -2, 'x', 'splash', { pan: -0.15, gain: 0.7 }),
  56: D('Cowbell', 'CB', 0, 't', 'cowbell', { pan: 0.2, gain: 0.7 }),
  57: D('Crash 2', 'CC', -1, 'X', 'crash', { rate: 1.08, pan: 0.36, gain: 0.75 }),
  58: D('Vibraslap', 'VS', 1, 't', 'agogoLow', { rate: 0.6, gain: 0.5 }),
  59: D('Ride 2', 'RD', 2, 'x', 'ride', { rate: 0.94, pan: 0.42, gain: 0.6 }),
  60: D('High bongo', 'BG', 1, 'o', 'bongoHigh', { pan: -0.2 }),
  61: D('Low bongo', 'BG', 2, 'o', 'bongoLow', { pan: -0.1 }),
  62: D('Muted conga', 'CG', 3, 'x', 'congaHigh', { choke: 0.12, pan: 0.1 }),
  63: D('High conga', 'CG', 4, 'o', 'congaHigh', { pan: 0.1 }),
  64: D('Low conga', 'CG', 5, 'o', 'congaLow', { pan: 0.2 }),
  65: D('High timbale', 'TI', 1, 'o', 'tomHigh', { rate: 1.35, choke: 0.35, pan: -0.25 }),
  66: D('Low timbale', 'TI', 2, 'o', 'tomMid', { rate: 1.25, choke: 0.35, pan: -0.1 }),
  67: D('High agogo', 'AG', -1, 't', 'agogoHigh', { pan: 0.2, gain: 0.6 }),
  68: D('Low agogo', 'AG', 0, 't', 'agogoLow', { pan: 0.2, gain: 0.6 }),
  69: D('Cabasa', 'CA', 1, 't', 'shaker', { gain: 0.6, pan: 0.3 }),
  70: D('Maracas', 'MA', 1, 't', 'shaker', { gain: 0.6, rate: 1.1, pan: -0.3 }),
  71: D('Whistle', 'WH', -2, 't', 'agogoHigh', { rate: 2, gain: 0.3 }),
  72: D('Whistle', 'WH', -2, 't', 'agogoHigh', { rate: 1.8, gain: 0.3 }),
  73: D('Guiro', 'GU', 2, 't', 'shaker', { rate: 0.8, gain: 0.6 }),
  74: D('Guiro', 'GU', 2, 't', 'shaker', { rate: 0.7, gain: 0.6 }),
  75: D('Claves', 'CL', 3, 't', 'claves', { gain: 0.6, pan: 0.2 }),
  76: D('Woodblock', 'WB', 1, 't', 'claves', { rate: 1.25, gain: 0.6 }),
  77: D('Woodblock', 'WB', 2, 't', 'claves', { rate: 0.85, gain: 0.6 }),
  78: D('Cuica', 'CU', 3, 'x', 'congaHigh', { rate: 1.6, choke: 0.15, gain: 0.5 }),
  79: D('Cuica', 'CU', 3, 'o', 'congaHigh', { rate: 1.7, gain: 0.5 }),
  80: D('Muted triangle', 'TR', -2, 'x', 'triangle', { choke: 0.15, gain: 0.5, pan: 0.3 }),
  81: D('Triangle', 'TR', -2, 't', 'triangle', { gain: 0.5, pan: 0.3 }),
  82: D('Shaker', 'SH', 1, 't', 'shaker', { gain: 0.6 }),
  83: D('Jingle bell', 'JB', 1, 't', 'tambourine', { rate: 1.3, gain: 0.5 }),
  84: D('Bell tree', 'BT', -2, 't', 'triangle', { rate: 1.2, gain: 0.4 }),
  85: D('Castanets', 'CS', 3, 't', 'claves', { rate: 1.5, gain: 0.5 }),
  86: D('Surdo', 'SU', 6, 'o', 'tomFloor', { rate: 0.8 }),
  87: D('Muted surdo', 'SU', 6, 'x', 'tomFloor', { rate: 0.8, choke: 0.18 }),
  // Guitar Pro 6/7 articulations beyond the GM kit
  29: D('Ride 2 choke', 'RD', 2, 'x', 'ride', { choke: 0.12, pan: 0.42, gain: 0.6 }),
  30: D('Reverse cymbal', 'RC', -3, 'X', 'crash', { gain: 0.6 }),
  31: D('Sticks', 'ST', 3, 'x', 'stick', { gain: 0.8 }),
  33: D('Metronome', 'MT', 3, 'x', 'claves', { rate: 1.4, gain: 0.5 }),
  34: D('Metronome bell', 'MT', 3, 'o', 'cowbell', { rate: 1.4, gain: 0.5 }),
  91: D('Rim shot', 'RS', 3, 'd', 'rimshot'),
  92: D('Half-open hi-hat', 'HH', -1, 'half', 'hatHalf', { group: 'hat', pan: -0.32, gain: 0.8 }),
  93: D('Ride edge', 'RD', 0, 'x', 'ride', { pan: 0.4, gain: 0.6 }),
  94: D('Ride choke', 'RD', 0, 'x', 'ride', { choke: 0.12, pan: 0.4, gain: 0.6 }),
  95: D('Splash choke', 'SP', -2, 'x', 'splash', { choke: 0.12, pan: -0.15, gain: 0.7 }),
  96: D('China choke', 'CH', -3, 'X', 'china', { choke: 0.12, pan: 0.45, gain: 0.7 }),
  97: D('Crash choke', 'CC', -2, 'X', 'crash', { choke: 0.12, pan: -0.36, gain: 0.75 }),
  98: D('Crash 2 choke', 'CC', -1, 'X', 'crash', { rate: 1.08, choke: 0.12, pan: 0.36, gain: 0.75 }),
  99: D('Low cowbell', 'CB', 1, 't', 'cowbell', { rate: 0.82, gain: 0.7 }),
  100: D('Low cowbell tip', 'CB', 1, 'x', 'cowbell', { rate: 0.82, gain: 0.45 }),
  101: D('Cowbell tip', 'CB', 0, 'x', 'cowbell', { gain: 0.45 }),
  102: D('High cowbell', 'CB', -1, 't', 'cowbell', { rate: 1.2, gain: 0.7 }),
  103: D('High cowbell tip', 'CB', -1, 'x', 'cowbell', { rate: 1.2, gain: 0.45 }),
  104: D('Muted high bongo', 'BG', 1, 'x', 'bongoHigh', { choke: 0.1 }),
  105: D('High bongo slap', 'BG', 1, 'x', 'bongoHigh', { rate: 1.1 }),
  106: D('Muted low bongo', 'BG', 2, 'x', 'bongoLow', { choke: 0.1 }),
  107: D('Low bongo slap', 'BG', 2, 'x', 'bongoLow', { rate: 1.1 }),
  108: D('Low conga slap', 'CG', 5, 'x', 'congaLow', { rate: 1.1 }),
  109: D('Muted low conga', 'CG', 5, 'x', 'congaLow', { choke: 0.12 }),
  110: D('High conga slap', 'CG', 4, 'x', 'congaHigh', { rate: 1.1 }),
  111: D('Tambourine', 'TB', 1, 't', 'tambourine', { gain: 0.6 }),
  112: D('Tambourine roll', 'TB', 1, 't', 'tambourine', { gain: 0.6 }),
  113: D('Tambourine hand', 'TB', 1, 'x', 'tambourine', { gain: 0.5 }),
  114: D('Bass drum', 'GC', 7, 'o', 'tomFloor', { rate: 0.6 }),
  115: D('Cymbals', 'PI', -2, 'X', 'crash', { gain: 0.7 }),
  116: D('Cymbals', 'PI', -2, 'x', 'crash', { choke: 0.2, gain: 0.6 }),
  117: D('Cabasa', 'CA', 1, 't', 'shaker', { gain: 0.5 }),
  118: D('Maracas', 'MA', 1, 't', 'shaker', { gain: 0.5 }),
  119: D('Maracas', 'MA', 1, 't', 'shaker', { gain: 0.5 }),
  120: D('Maracas', 'MA', 1, 't', 'shaker', { gain: 0.5 }),
  122: D('Shaker', 'SH', 1, 't', 'shaker', { gain: 0.5 }),
  123: D('Bell tree', 'BT', -2, 't', 'triangle', { rate: 1.2, gain: 0.4 }),
  124: D('Golpe', 'GO', 3, 'x', 'stick', { gain: 0.5 }),
  125: D('Golpe', 'GO', 3, 'x', 'stick', { gain: 0.5 }),
  126: D('Ride 2', 'RD', 2, 'x', 'ride', { rate: 0.94, pan: 0.42, gain: 0.6 }),
  127: D('Ride 2 bell', 'RB', 2, 'd', 'rideBell', { rate: 0.94, pan: 0.42, gain: 0.65 }),
};

const UNKNOWN_DRUM = D('Percussion', '?', 3, 'x', 'stick', { gain: 0.6 });

export function drumInfo(id) {
  return DRUMS[id] || UNKNOWN_DRUM;
}
