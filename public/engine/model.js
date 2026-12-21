/**
 * GITARPLK song model.
 *
 *   Song ─┬─ masterBars[]   time signature, repeats, tempo changes, sections
 *         └─ tracks[] ── measures[] (one per master bar) ── voices[][] ── Beat ── notes[] ── Note
 *
 * Conventions
 *  - Time is measured in ticks, QUARTER = 960 ticks.
 *  - String 1 is the HIGHEST string, as written in tablature. `track.strings`
 *    holds MIDI pitches of the open strings in the same order (high → low).
 *  - Durations are note values: 1 whole, 2 half, 4 quarter … 64.
 *  - Three kinds of note share one shape:
 *      fretted   { string, fret }    guitars, basses (track.strings set)
 *      drum      { drum }            percussion tracks: a Guitar Pro
 *                                    articulation id (GM key 35-81, see
 *                                    instruments.js)
 *      pitched   { pitch }           tracks without strings (keys, voice):
 *                                    a MIDI note number
 *  - Everything here is plain data (JSON-safe); helpers are free functions so
 *    the model can be stored as-is in GITARPLK's own JSON score format.
 */

export const QUARTER = 960;
export const WHOLE = QUARTER * 4;
export const DURATIONS = [1, 2, 4, 8, 16, 32, 64];
export const FORMAT_VERSION = 2;

/** Standard tuning, high → low: E4 B3 G3 D3 A2 E2. */
export const STANDARD_TUNING = [64, 59, 55, 50, 45, 40];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_TO_SHARP = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#', Cb: 'B', Fb: 'E' };

/* ------------------------------------------------------------------ *
 * Factories
 * ------------------------------------------------------------------ */

export function createSong(props = {}) {
  return {
    version: FORMAT_VERSION,
    title: props.title || '',
    artist: props.artist || '',
    album: props.album || '',
    tempo: props.tempo || 120,
    masterBars: props.masterBars || [],
    tracks: props.tracks || [],
  };
}

export function createMasterBar(props = {}) {
  return {
    timeSignature: props.timeSignature || [4, 4],
    repeatStart: Boolean(props.repeatStart),
    repeatCount: props.repeatCount || 0, // >0 closes a repeat: total number of plays
    alternateEndings: props.alternateEndings || 0, // bitmask: bit 0 = 1st ending
    tempoChanges: props.tempoChanges || [], // [{ position: 0..1, bpm }]
    section: props.section || '',
  };
}

export function createTrack(props = {}) {
  return {
    name: props.name || 'Guitar',
    strings: props.strings || STANDARD_TUNING.slice(),
    capo: props.capo || 0,
    program: props.program ?? 29,
    channel: props.channel ?? 0,
    isPercussion: Boolean(props.isPercussion),
    volume: props.volume ?? 0.8, // 0..1, the file's mixer setting
    pan: props.pan ?? 0, // -1 left .. 1 right
    measures: props.measures || [],
  };
}

export function createMeasure(beats = []) {
  return { voices: [beats] };
}

export function createBeat(props = {}) {
  return {
    duration: props.duration || 4,
    dots: props.dots || 0,
    tuplet: props.tuplet || null, // { n: 3, d: 2 } → 3 in the time of 2
    rest: props.rest ?? !(props.notes && props.notes.length),
    notes: props.notes || [],
    ...(props.text ? { text: props.text } : {}),
    ...(props.vibrato ? { vibrato: true } : {}),
    ...(props.tremolo ? { tremolo: props.tremolo } : {}), // 8 | 16 | 32: tremolo picking
    ...(props.stroke ? { stroke: props.stroke } : {}), // 'up' | 'down': strummed chord
    ...(props.tempo ? { tempo: props.tempo } : {}),
  };
}

/**
 * Note techniques (all optional, omitted when off):
 *   tie        continues the previous note on this string (not re-picked)
 *   legato     hammer-on / pull-off TO the next note on this string
 *   slide      'shift' | 'legato' | 'in-below' | 'in-above' | 'out-down' | 'out-up'
 *   bend       { points: [{ position: 0..1, value: semitones }] }
 *   vibrato, palmMute, dead, ghost, accent, letRing, staccato: booleans
 *   harmonic   'natural' | 'artificial' | 'pinch' | 'tap' | 'semi' | 'feedback'
 *   harmonicFret  fret of the harmonic node when it differs from `fret`
 *   grace      { fret, legato?, slide? } a grace note played just before
 *   dynamic    1 ppp … 5 mf, 6 f (the default, omitted), 7 ff, 8 fff
 */
export function createNote(string, fret, props = {}) {
  return { string, fret, ...props };
}

/* ------------------------------------------------------------------ *
 * Durations and ticks
 * ------------------------------------------------------------------ */

export function beatTicks(beat) {
  let ticks = WHOLE / beat.duration;
  if (beat.dots === 1) ticks *= 1.5;
  else if (beat.dots === 2) ticks *= 1.75;
  if (beat.tuplet && beat.tuplet.n > 0 && beat.tuplet.d > 0) ticks = (ticks * beat.tuplet.d) / beat.tuplet.n;
  return Math.round(ticks);
}

export function masterBarTicks(masterBar) {
  const [num, den] = masterBar.timeSignature;
  return Math.round((num * WHOLE) / den);
}

/**
 * Fills in derived fields: beat.start / beat.ticks inside each measure,
 * masterBar.start in score ticks, tie frets, legato targets. Call after
 * parsing or editing; it is idempotent.
 */
/**
 * @param {object} [options]
 * @param {boolean} [options.keepDangling] keep hammer-ons / slides that have
 *   no note to go to yet (the editor sets the technique before the next note
 *   is typed); they are simply not drawn or played as links.
 */
export function finishSong(song, options = {}) {
  let tick = 0;
  song.masterBars.forEach((mb, i) => {
    mb.index = i;
    mb.start = tick;
    mb.ticks = masterBarTicks(mb);
    tick += mb.ticks;
  });
  song.totalTicks = tick;

  for (const track of song.tracks) {
    // Every track gets one measure per master bar, even if the file was short.
    while (track.measures.length < song.masterBars.length) track.measures.push(createMeasure([]));
    track.measures.length = song.masterBars.length;

    track.measures.forEach((measure) => {
      if (!measure.voices || !measure.voices.length) measure.voices = [[]];
      for (const voice of measure.voices) {
        let t = 0;
        for (const beat of voice) {
          beat.start = t;
          beat.ticks = beatTicks(beat);
          beat.rest = !beat.notes.length;
          beat.notes.sort(compareNotes);
          t += beat.ticks;
        }
      }
    });
    linkTechniques(track, options);
  }
  return song;
}

/** Top to bottom as drawn: string 1 first, then drums by staff line, then high pitches. */
function compareNotes(a, b) {
  return noteOrder(a) - noteOrder(b);
}

function noteOrder(note) {
  if (note.string !== undefined) return note.string;
  if (note.pitch !== undefined) return 200 - note.pitch;
  return note.drum ?? 0;
}

/** The "lane" a note sounds in: its string, its pitch or its drum. */
export function laneOf(note) {
  if (note.string !== undefined) return note.string;
  if (note.pitch !== undefined) return 100 + note.pitch;
  return 1000 + (note.drum ?? 0);
}

/**
 * Walks each string of a track in time order to resolve the techniques that
 * span two notes: tied notes inherit the fret of their origin, and every
 * legato / slide origin learns the fret it travels to (`note.target`) and,
 * for hammer-ons vs pull-offs, its direction.
 */
export function linkTechniques(track, { keepDangling = false } = {}) {
  if (track.isPercussion) return;
  // Ties connect to the directly preceding beat only. Hammer-ons, pull-offs
  // and slides connect to the next note on the same string, unless a rest
  // comes first. A technique with nothing to connect to is dropped rather
  // than drawn dangling.
  let previous = []; // notes of the preceding beat
  let last = new Map(); // string → last note since the most recent rest
  const unlink = (note) => {
    if (note.target !== undefined || keepDangling) return;
    delete note.legato;
    if (note.slide === 'shift' || note.slide === 'legato') delete note.slide;
  };

  for (const measure of track.measures) {
    for (const beat of measure.voices[0] || []) {
      if (!beat.notes.length) {
        last.forEach(unlink);
        last = new Map();
        previous = [];
        continue;
      }
      for (const note of beat.notes) {
        delete note.target;
        delete note.legatoKind;
      }
      for (const note of beat.notes) {
        const lane = laneOf(note);
        if (note.tie) {
          const origin = previous.find((p) => laneOf(p) === lane);
          if (origin && note.string !== undefined) note.fret = origin.fret;
          else if (!origin) delete note.tie;
        }
        if (note.string === undefined) {
          last.set(lane, note);
          continue;
        }
        const prev = last.get(note.string);
        if (prev && (prev.legato || prev.slide === 'shift' || prev.slide === 'legato')) {
          prev.target = note.fret;
          if (prev.legato) prev.legatoKind = note.fret >= prev.fret ? 'H' : 'P';
        } else if (prev) {
          unlink(prev);
        }
        last.set(note.string, note);
      }
      previous = beat.notes;
    }
  }
  last.forEach(unlink);
}

/* ------------------------------------------------------------------ *
 * Pitch helpers
 * ------------------------------------------------------------------ */

export function midiToName(midi) {
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/** 'E4' / 'F#2' / 'Bb1' → MIDI number, or null. */
export function nameToMidi(name) {
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(String(name).trim());
  if (!m) return null;
  let pc = m[1].toUpperCase() + m[2];
  if (FLAT_TO_SHARP[pc]) pc = FLAT_TO_SHARP[pc];
  const idx = NOTE_NAMES.indexOf(pc);
  if (idx < 0) return null;
  return (Number(m[3]) + 1) * 12 + idx;
}

/** The pitch a note sounds at (before bends), capo included. */
export function notePitch(track, note) {
  if (note.pitch !== undefined) return note.pitch;
  if (note.drum !== undefined) return null;
  const open = track.strings[note.string - 1] ?? 40;
  if (note.harmonic === 'natural') return open + harmonicInterval(note.harmonicFret ?? note.fret);
  const fretted = open + track.capo + note.fret;
  if (note.harmonic && note.harmonic !== 'feedback') return fretted + 12;
  return fretted;
}

/** Natural harmonic at a fret position → interval above the open string. */
export function harmonicInterval(fret) {
  const table = { 12: 12, 7: 19, 19: 19, 5: 24, 24: 24, 4: 28, 9: 28, 16: 28, 3: 31, 2.4: 31, 2.7: 34, 3.2: 31, 5.8: 34 };
  return table[fret] ?? 12;
}

/* ------------------------------------------------------------------ *
 * Playback timeline: repeats, alternate endings and tempo changes
 * ------------------------------------------------------------------ */

/**
 * Expands repeats into the order bars are actually played and maps ticks to
 * seconds through every tempo change.
 *
 * @returns {{ bars: Array<{masterIndex, tick, time, ticks, duration}>,
 *             tempo: Array<{tick, time, bpm}>, duration: number }}
 * Ticks and times are playback positions (a repeated bar appears twice).
 */
export function buildTimeline(song) {
  const order = playbackOrder(song.masterBars);
  const bars = [];
  const tempoPoints = [{ tick: 0, bpm: song.tempo || 120 }];

  let tick = 0;
  for (const masterIndex of order) {
    const mb = song.masterBars[masterIndex];
    const ticks = mb.ticks ?? masterBarTicks(mb);
    for (const change of mb.tempoChanges || []) {
      tempoPoints.push({ tick: tick + Math.round(change.position * ticks), bpm: change.bpm });
    }
    bars.push({ masterIndex, tick, ticks });
    tick += ticks;
  }

  tempoPoints.sort((a, b) => a.tick - b.tick);
  const tempo = [];
  for (const p of tempoPoints) {
    if (!(p.bpm > 0)) continue;
    const prev = tempo[tempo.length - 1];
    if (prev && prev.tick === p.tick) prev.bpm = p.bpm;
    else tempo.push({ tick: p.tick, bpm: p.bpm, time: 0 });
  }
  for (let i = 1; i < tempo.length; i++) {
    const a = tempo[i - 1];
    tempo[i].time = a.time + ticksToSeconds(tempo[i].tick - a.tick, a.bpm);
  }

  const timeline = { bars, tempo, totalTicks: tick, duration: 0 };
  for (const bar of bars) {
    bar.time = tickToTime(timeline, bar.tick);
    bar.duration = tickToTime(timeline, bar.tick + bar.ticks) - bar.time;
  }
  timeline.duration = tickToTime(timeline, tick);
  return timeline;
}

export function ticksToSeconds(ticks, bpm) {
  return (ticks / QUARTER) * (60 / bpm);
}

function tempoSegment(timeline, predicate) {
  const { tempo } = timeline;
  let lo = 0;
  let hi = tempo.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (predicate(tempo[mid])) lo = mid;
    else hi = mid - 1;
  }
  return tempo[lo];
}

export function tickToTime(timeline, tick) {
  const seg = tempoSegment(timeline, (p) => p.tick <= tick);
  return seg.time + ticksToSeconds(tick - seg.tick, seg.bpm);
}

export function timeToTick(timeline, time) {
  const seg = tempoSegment(timeline, (p) => p.time <= time);
  return seg.tick + ((time - seg.time) * seg.bpm * QUARTER) / 60;
}

/** Index into timeline.bars of the bar playing at `tick`. */
export function barAtTick(timeline, tick) {
  const { bars } = timeline;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid].tick <= tick) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Order in which master bars are played. Handles nested-free repeats with a
 * play count and alternate endings (bitmask per bar). Guarded against
 * malformed files by a hard cap on the number of emitted bars.
 */
export function playbackOrder(masterBars) {
  const order = [];
  const limit = masterBars.length * 16 + 64;
  let i = 0;
  let repeatStart = 0;
  let pass = 1;

  while (i < masterBars.length && order.length < limit) {
    const mb = masterBars[i];
    if (mb.repeatStart && repeatStart !== i) {
      repeatStart = i;
      pass = 1;
    }
    // An alternate ending that does not belong to this pass is skipped.
    if (mb.alternateEndings && !(mb.alternateEndings & (1 << (pass - 1)))) {
      i++;
      continue;
    }
    order.push(i);
    if (mb.repeatCount > 1) {
      if (pass < mb.repeatCount) {
        pass++;
        i = repeatStart;
        continue;
      }
      // Repeat finished: whatever follows is a fresh region.
      pass = 1;
      repeatStart = i + 1;
    }
    i++;
  }
  return order;
}

/* ------------------------------------------------------------------ *
 * Iteration helpers
 * ------------------------------------------------------------------ */

/** Every beat of voice 0 of a track as { measureIndex, beatIndex, beat }. */
export function* beatsOf(track) {
  for (let m = 0; m < track.measures.length; m++) {
    const voice = track.measures[m].voices[0] || [];
    for (let b = 0; b < voice.length; b++) yield { measureIndex: m, beatIndex: b, beat: voice[b] };
  }
}

/** Velocity 0..1.1 of a note: its dynamic, then ghost / accent. */
export function noteVelocity(note) {
  const dynamic = note.dynamic || 6;
  let v = (0.8 * (15 + (dynamic - 1) * 16)) / 95;
  if (note.ghost) v *= 0.55;
  if (note.accent) v = Math.min(1.1, v * 1.25);
  return v;
}

export function countNotes(song) {
  let notes = 0;
  for (const track of song.tracks) {
    for (const measure of track.measures) {
      for (const voice of measure.voices) for (const beat of voice) notes += beat.notes.length;
    }
  }
  return notes;
}

/* ------------------------------------------------------------------ *
 * GITARPLK JSON score format ('gplk')
 * ------------------------------------------------------------------ */

const NOTE_KEYS = [
  'tie', 'legato', 'slide', 'bend', 'vibrato', 'palmMute', 'dead', 'ghost', 'accent',
  'letRing', 'staccato', 'harmonic', 'harmonicFret', 'grace', 'dynamic',
];
const SLIDES = new Set(['shift', 'legato', 'in-below', 'in-above', 'out-down', 'out-up']);
const HARMONICS = new Set(['natural', 'artificial', 'pinch', 'tap', 'semi', 'feedback']);

/** Strips derived fields and defaults: what gets stored on the server. */
export function serializeSong(song) {
  return {
    version: FORMAT_VERSION,
    title: song.title || '',
    artist: song.artist || '',
    album: song.album || '',
    tempo: song.tempo || 120,
    masterBars: song.masterBars.map((mb) => {
      const out = { timeSignature: mb.timeSignature.slice() };
      if (mb.repeatStart) out.repeatStart = true;
      if (mb.repeatCount) out.repeatCount = mb.repeatCount;
      if (mb.alternateEndings) out.alternateEndings = mb.alternateEndings;
      if (mb.tempoChanges && mb.tempoChanges.length) out.tempoChanges = mb.tempoChanges.map((t) => ({ ...t }));
      if (mb.section) out.section = mb.section;
      return out;
    }),
    tracks: song.tracks.map((track) => ({
      name: track.name,
      strings: track.strings.slice(),
      capo: track.capo || 0,
      program: track.program,
      ...(track.isPercussion ? { isPercussion: true } : {}),
      ...(track.volume !== undefined && track.volume !== 0.8 ? { volume: round3(track.volume) } : {}),
      ...(track.pan ? { pan: round3(track.pan) } : {}),
      measures: track.measures.map((measure) => ({
        voices: measure.voices.map((voice) =>
          voice.map((beat) => {
            const out = { duration: beat.duration };
            if (beat.dots) out.dots = beat.dots;
            if (beat.tuplet) out.tuplet = { n: beat.tuplet.n, d: beat.tuplet.d };
            if (beat.notes.length) {
              out.notes = beat.notes.map((note) => {
                let n;
                if (note.drum !== undefined) n = { drum: note.drum };
                else if (note.pitch !== undefined) n = { pitch: note.pitch };
                else n = { string: note.string, fret: note.fret };
                for (const key of NOTE_KEYS) if (note[key]) n[key] = structuredCloneSafe(note[key]);
                return n;
              });
            }
            if (beat.text) out.text = beat.text;
            if (beat.vibrato) out.vibrato = true;
            if (beat.tremolo) out.tremolo = beat.tremolo;
            if (beat.stroke) out.stroke = beat.stroke;
            return out;
          })
        ),
      })),
    })),
  };
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function structuredCloneSafe(value) {
  return typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
}

/**
 * Validates untrusted JSON (from the server or a file) and turns it into a
 * finished song. Throws with a readable message when the data is unusable.
 */
export function deserializeSong(data) {
  if (typeof data === 'string') data = JSON.parse(data);
  if (!data || typeof data !== 'object') throw new Error('Score data is not an object');
  if (!Array.isArray(data.masterBars) || !Array.isArray(data.tracks)) {
    throw new Error('Score data needs masterBars[] and tracks[]');
  }
  if (!data.tracks.length) throw new Error('Score has no tracks');

  const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

  const song = createSong({
    title: String(data.title || ''),
    artist: String(data.artist || ''),
    album: String(data.album || ''),
    tempo: num(data.tempo, 20, 400, 120),
  });

  song.masterBars = data.masterBars.slice(0, 4000).map((mb) =>
    createMasterBar({
      timeSignature: Array.isArray(mb.timeSignature)
        ? [num(mb.timeSignature[0], 1, 32, 4), [1, 2, 4, 8, 16, 32].includes(Number(mb.timeSignature[1])) ? Number(mb.timeSignature[1]) : 4]
        : [4, 4],
      repeatStart: Boolean(mb.repeatStart),
      repeatCount: num(mb.repeatCount, 0, 32, 0),
      alternateEndings: num(mb.alternateEndings, 0, 255, 0),
      tempoChanges: Array.isArray(mb.tempoChanges)
        ? mb.tempoChanges.map((t) => ({ position: num(t.position, 0, 1, 0), bpm: num(t.bpm, 20, 400, 120) }))
        : [],
      section: String(mb.section || '').slice(0, 80),
    })
  );

  song.tracks = data.tracks.slice(0, 24).map((t) => {
    const isPercussion = Boolean(t.isPercussion);
    const strings = Array.isArray(t.strings) ? t.strings.map((s) => num(s, 0, 127, 40)).slice(0, 8) : null;
    const track = createTrack({
      name: String(t.name || (isPercussion ? 'Drums' : 'Guitar')).slice(0, 60),
      // No strings: drums, or a pitched part (keys, voice) written as notes.
      strings: isPercussion ? [] : strings || STANDARD_TUNING.slice(),
      capo: num(t.capo, 0, 24, 0),
      program: num(t.program, 0, 127, isPercussion ? 0 : 29),
      isPercussion,
      volume: num(t.volume, 0, 1, 0.8),
      pan: num(t.pan, -1, 1, 0),
    });
    track.measures = (Array.isArray(t.measures) ? t.measures : []).slice(0, song.masterBars.length).map((m) => ({
      voices: (Array.isArray(m.voices) ? m.voices : [[]]).slice(0, 4).map((voice) =>
        (Array.isArray(voice) ? voice : []).slice(0, 256).map((b) => {
          const notes = (Array.isArray(b.notes) ? b.notes : [])
            .slice(0, 16)
            .map((n) => cleanNote(n, track))
            .filter(Boolean);
          return createBeat({
            duration: DURATIONS.includes(Number(b.duration)) ? Number(b.duration) : 4,
            dots: num(b.dots, 0, 2, 0),
            tuplet: b.tuplet && Number(b.tuplet.n) > 0 && Number(b.tuplet.d) > 0
              ? { n: num(b.tuplet.n, 1, 16, 1), d: num(b.tuplet.d, 1, 16, 1) }
              : null,
            notes,
            text: b.text ? String(b.text).slice(0, 80) : undefined,
            vibrato: Boolean(b.vibrato),
            tremolo: [8, 16, 32].includes(Number(b.tremolo)) ? Number(b.tremolo) : undefined,
            stroke: b.stroke === 'up' || b.stroke === 'down' ? b.stroke : undefined,
          });
        })
      ),
    }));
    return track;
  });

  return finishSong(song);
}

function cleanNote(n, track) {
  if (!n || typeof n !== 'object') return null;
  let note;
  if (track.isPercussion) {
    const drum = Number(n.drum);
    if (!Number.isInteger(drum) || drum < 0 || drum > 127) return null;
    note = { drum };
  } else if (!track.strings.length) {
    const pitch = Number(n.pitch);
    if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) return null;
    note = { pitch };
  } else {
    const string = Number(n.string);
    const fret = Number(n.fret);
    if (!Number.isInteger(string) || string < 1 || string > track.strings.length) return null;
    if (!Number.isFinite(fret) || fret < 0 || fret > 36) return null;
    note = createNote(string, Math.round(fret));
  }
  for (const key of ['tie', 'legato', 'vibrato', 'palmMute', 'dead', 'ghost', 'accent', 'letRing', 'staccato']) {
    if (n[key]) note[key] = true;
  }
  const dynamic = Number(n.dynamic);
  if (Number.isInteger(dynamic) && dynamic >= 1 && dynamic <= 8 && dynamic !== 6) note.dynamic = dynamic;
  if (note.drum !== undefined) {
    for (const key of ['tie', 'legato', 'vibrato', 'palmMute', 'dead', 'letRing', 'staccato']) delete note[key];
    return note;
  }
  if (SLIDES.has(n.slide)) note.slide = n.slide;
  if (HARMONICS.has(n.harmonic)) note.harmonic = n.harmonic;
  if (Number.isFinite(Number(n.harmonicFret))) note.harmonicFret = Number(n.harmonicFret);
  if (n.bend && Array.isArray(n.bend.points) && n.bend.points.length) {
    note.bend = {
      points: n.bend.points.slice(0, 16).map((p) => ({
        position: Math.min(1, Math.max(0, Number(p.position) || 0)),
        value: Math.min(6, Math.max(-6, Number(p.value) || 0)),
      })),
    };
  }
  if (n.grace && Number.isFinite(Number(n.grace.fret))) {
    note.grace = { fret: Math.min(36, Math.max(0, Number(n.grace.fret))) };
    if (n.grace.legato) note.grace.legato = true;
    if (n.grace.slide) note.grace.slide = true;
  }
  return note;
}

/** Human label for a bend amount in semitones: ½, full, 1½ … */
export function bendLabel(semitones) {
  const tones = Math.round((Math.abs(semitones) / 2) * 4) / 4;
  if (tones === 0) return '';
  if (tones === 1) return 'full';
  const whole = Math.floor(tones);
  const frac = tones - whole;
  const fracLabel = frac === 0.25 ? '¼' : frac === 0.5 ? '½' : frac === 0.75 ? '¾' : '';
  return `${whole || ''}${fracLabel}`;
}
