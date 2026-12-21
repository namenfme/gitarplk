/**
 * Builds the starter songs in public/starter/: public-domain melodies in
 * GITARPLK's own arrangements (lead, rhythm, bass, drums, keys), saved as
 * gplk scores plus index.json, the song records the server lists.
 *
 * Run with: node scripts/build-starter-songs.mjs
 *
 * Melodies are written bar by bar as `pitch:duration` tokens: `E5:4` is a
 * quarter-note E5, `F#4:8.` a dotted eighth, `A2+A4:16` two notes at once,
 * `r:2` a half rest. Chords are one or two names per bar (two split it in
 * halves). Fingerings are worked out by a shortest-path search over the
 * fretboard, so the tab reads like a guitarist wrote it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createSong, createMasterBar, createTrack, createMeasure, createBeat, createNote,
  finishSong, serializeSong, deserializeSong, nameToMidi, WHOLE, STANDARD_TUNING,
} from '../public/engine/model.js';
import { partKinds } from '../public/js/song-page.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'public', 'starter');

const BASS_TUNING = [43, 38, 33, 28];
const DRUM = { kick: 36, snare: 38, hat: 42, openHat: 46, crash: 49, ride: 51, tambourine: 54, tom1: 50, tom2: 47, floor: 43 };

/* ------------------------------------------------------------------ *
 * Notation
 * ------------------------------------------------------------------ */

function parseBars(text) {
  return text
    .split('|')
    .map((bar) => bar.trim())
    .filter(Boolean)
    .map((bar) =>
      bar.split(/\s+/).map((token) => {
        const m = /^(r|[A-G][#b]?\d(?:\+[A-G][#b]?\d)*):(\d+)(\.?)$/.exec(token);
        if (!m) throw new Error(`Bad token "${token}"`);
        const pitches = m[1] === 'r' ? [] : m[1].split('+').map((n) => nameToMidi(n));
        return { pitches, duration: Number(m[2]), dots: m[3] ? 1 : 0 };
      })
    );
}

const ticksOf = (beat) => (WHOLE / beat.duration) * (beat.dots ? 1.5 : 1);

function checkBars(bars, timeSignature, label) {
  const want = (timeSignature[0] * WHOLE) / timeSignature[1];
  bars.forEach((bar, i) => {
    const got = bar.reduce((sum, beat) => sum + ticksOf(beat), 0);
    if (got !== want) throw new Error(`${label}: bar ${i + 1} has ${got} ticks, wants ${want}`);
  });
}

const PITCH_CLASSES = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const QUALITIES = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], dim: [0, 3, 6], 5: [0, 7] };

function chordInfo(name) {
  const m = /^([A-G][#b]?)(m7|m|7|dim|5)?$/.exec(name);
  if (!m) throw new Error(`Unknown chord ${name}`);
  const rootPc = PITCH_CLASSES[m[1]];
  return { name, root: rootPc, tones: QUALITIES[m[2] || ''].map((i) => (rootPc + i) % 12) };
}

/** Open-position shapes, low E string first; x = not played. */
const SHAPES = {
  C: 'x32010', D: 'xx0232', Dm: 'xx0231', D7: 'xx0212', E: '022100', E7: '020100', Em: '022000',
  F: '133211', G: '320003', G7: '320001', A: 'x02220', A7: 'x02020', Am: 'x02210', B7: 'x21202',
};

function shapeNotes(name) {
  const shape = SHAPES[name];
  if (!shape) throw new Error(`No shape for ${name}`);
  const notes = [];
  [...shape].forEach((c, i) => {
    if (c !== 'x') notes.push({ string: 6 - i, fret: Number(c) });
  });
  return notes; // lowest string first
}

function parseChords(text, bars) {
  const list = text.split('|').map((bar) => bar.trim().split(/\s+/).filter(Boolean));
  if (list.length !== bars) throw new Error(`Chord chart has ${list.length} bars, melody has ${bars}`);
  return list;
}

/* ------------------------------------------------------------------ *
 * Fingering: cheapest path over every way to play each beat
 * ------------------------------------------------------------------ */

function placements(pitches, tuning, maxFret) {
  const out = [];
  const walk = (i, used, acc) => {
    if (i === pitches.length) {
      out.push(acc.slice());
      return;
    }
    tuning.forEach((open, s) => {
      const fret = pitches[i] - open;
      if (fret < 0 || fret > maxFret || used.has(s)) return;
      used.add(s);
      acc.push({ string: s + 1, fret });
      walk(i + 1, used, acc);
      acc.pop();
      used.delete(s);
    });
  };
  walk(0, new Set(), []);
  return out;
}

function handOf(option) {
  const fretted = option.filter((n) => n.fret > 0).map((n) => n.fret);
  return fretted.length ? { lo: Math.min(...fretted), hi: Math.max(...fretted) } : null;
}

function fingerings(beats, tuning, { prefer = 3, maxFret = 17 } = {}) {
  const layers = beats.map((beat) => {
    if (!beat.pitches.length) return [{ option: [], hand: null, cost: 0 }];
    const options = placements(beat.pitches, tuning, maxFret);
    if (!options.length) throw new Error(`Cannot fret ${beat.pitches.join('+')}`);
    return options.map((option) => {
      const hand = handOf(option);
      let cost = 0;
      if (hand) {
        cost += Math.abs(hand.lo - prefer) * 0.25;
        if (hand.hi - hand.lo > 4) cost += 12;
      }
      cost += option.reduce((sum, n) => sum + n.string * 0.05, 0);
      return { option, hand, cost };
    });
  });

  const move = (a, b) => {
    if (!a || !b) return 0.4;
    const d = Math.abs(a.lo - b.lo);
    return d * 0.6 + (d > 3 ? 2 : 0);
  };

  // Viterbi, carrying the last real hand position across rests and open strings.
  let prev = layers[0].map((s) => ({ total: s.cost, hand: s.hand, path: [s.option] }));
  for (let i = 1; i < layers.length; i++) {
    prev = layers[i].map((s) => {
      let best = null;
      for (const p of prev) {
        const total = p.total + s.cost + move(p.hand, s.hand);
        if (!best || total < best.total) best = { total, hand: s.hand || p.hand, path: p.path };
      }
      return { total: best.total, hand: best.hand, path: [...best.path, s.option] };
    });
  }
  return prev.reduce((a, b) => (b.total < a.total ? b : a)).path;
}

/* ------------------------------------------------------------------ *
 * Parts
 * ------------------------------------------------------------------ */

/**
 * The lead part's own notes: the melody moved by `octave` semitones, plus,
 * for a solo arrangement, the chord's root in the bass wherever a chord
 * starts on a melody note.
 */
function leadBars(melody, chords, timeSignature, spec) {
  const shift = spec.octave || 0;
  return melody.map((bar, barIndex) => {
    const out = bar.map((beat) => ({ ...beat, pitches: beat.pitches.map((p) => p + shift) }));
    if (!spec.bassNotes || !chords[barIndex]) return out;
    let at = 0;
    const starts = new Map(out.map((beat) => [(at += ticksOf(beat)) - ticksOf(beat), beat]));
    let offset = 0;
    for (const { name, ticks } of halves(timeSignature, chords[barIndex])) {
      const beat = starts.get(offset);
      offset += ticks;
      if (!beat) continue;
      const { root } = chordInfo(name);
      const bass = 40 + ((root - 40) % 12 + 12) % 12; // E2..D#3
      if (!beat.pitches.length || bass < Math.min(...beat.pitches)) beat.pitches = [bass, ...beat.pitches];
    }
    return out;
  });
}

function leadTrack(bars, spec, tuning = STANDARD_TUNING) {
  const flat = bars.flat();
  const frets = fingerings(flat, tuning, spec);
  let k = 0;
  const measures = bars.map((bar) =>
    createMeasure(
      bar.map((beat) => {
        const option = frets[k++];
        const notes = option.map((n) => createNote(n.string, n.fret, spec.letRing ? { letRing: true } : {}));
        return createBeat({ duration: beat.duration, dots: beat.dots, notes });
      })
    )
  );
  return createTrack({ name: spec.name, program: spec.program, strings: tuning.slice(), volume: spec.volume ?? 0.85, pan: spec.pan || 0, measures });
}

/** Splits a bar into `parts` equal chunks of a given note value. */
function halves(timeSignature, chords) {
  const barTicks = (timeSignature[0] * WHOLE) / timeSignature[1];
  return chords.map((name) => ({ name, ticks: barTicks / chords.length }));
}

function beatsFor(ticks, unit) {
  const count = Math.round(ticks / (WHOLE / unit));
  return Array.from({ length: count }, (_, i) => i);
}

function rhythmTrack(chordBars, timeSignature, spec) {
  const measures = chordBars.map((chords, barIndex) => {
    const beats = [];
    for (const { name, ticks } of halves(timeSignature, chords)) {
      const shape = shapeNotes(name);
      const rootNote = shape[0];
      const alt = altBass(name, rootNote);
      const treble = shape.filter((n) => n.string <= 4);
      const play = (notes, duration, props = {}) =>
        beats.push(createBeat({ duration, notes: notes.map((n) => createNote(n.string, n.fret, props.note || {})), ...(props.stroke ? { stroke: props.stroke } : {}) }));

      if (spec.pattern === 'boom-chick') {
        // Bass note, strum, other bass note, strum: quarter notes.
        beatsFor(ticks, 4).forEach((i) => {
          if (i % 2 === 0) play([i % 4 === 0 ? rootNote : alt], 4);
          else play(treble, 4, { stroke: 'down' });
        });
      } else if (spec.pattern === 'waltz') {
        beatsFor(ticks, 4).forEach((i) => (i === 0 ? play([rootNote], 4) : play(treble, 4, { stroke: 'down' })));
      } else if (spec.pattern === 'arpeggio') {
        // Bass, 3rd, 2nd, 1st, 2nd, 3rd string in eighths.
        const order = [rootNote.string, 3, 2, 1, 2, 3];
        beatsFor(ticks, 8).forEach((i) => {
          const s = order[i % order.length];
          const note = shape.find((n) => n.string === s) || rootNote;
          play([note], 8, { note: { letRing: true } });
        });
      } else if (spec.pattern === 'power-eighths') {
        const power = powerChord(name);
        beatsFor(ticks, 8).forEach((i) => play(power, 8, { stroke: 'down', note: i % 4 === 3 ? {} : { palmMute: true } }));
      } else throw new Error(`Unknown pattern ${spec.pattern}`);
    }
    // Last bar: one ringing chord.
    if (barIndex === chordBars.length - 1 && spec.endChord !== false) {
      const shape = shapeNotes(chords[chords.length - 1]);
      return createMeasure([createBeat({ duration: timeSignature[0] === 3 ? 2 : 1, dots: timeSignature[0] === 3 ? 1 : 0, stroke: 'down', notes: shape.map((n) => createNote(n.string, n.fret, { letRing: true })) })]);
    }
    return createMeasure(beats);
  });
  return createTrack({ name: spec.name, program: spec.program, volume: spec.volume ?? 0.7, pan: spec.pan || 0, measures });
}

/** The chord's fifth on a low string next to the root, for boom-chick bass. */
function altBass(name, rootNote) {
  const fifth = (chordInfo(name).root + 7) % 12;
  const options = [];
  for (const string of [6, 5, 4]) {
    if (string === rootNote.string) continue;
    const fret = (fifth - STANDARD_TUNING[string - 1] + 120) % 12;
    if (fret <= 3) options.push({ string, fret });
  }
  options.sort((a, b) => Math.abs(a.string - rootNote.string) - Math.abs(b.string - rootNote.string));
  return options[0] || rootNote;
}

function powerChord(name) {
  const { root } = chordInfo(name);
  const onLowE = (root - 4 + 12) % 12;
  const onA = (root - 9 + 12) % 12;
  if (onLowE <= 3) return [{ string: 6, fret: onLowE }, { string: 5, fret: onLowE + 2 }];
  return [{ string: 5, fret: onA }, { string: 4, fret: onA + 2 }];
}

/** A note on the 4-string bass between `lo` and `lo + 11`, as low on the neck as it goes. */
function bassNote(pc, lo = 28) {
  const midi = lo + ((pc - lo) % 12 + 12) % 12;
  let best = null;
  BASS_TUNING.forEach((open, s) => {
    const fret = midi - open;
    if (fret < 0 || fret > 9) return;
    if (!best || fret < best.fret) best = { string: s + 1, fret };
  });
  return best;
}

function bassTrack(chordBars, timeSignature, spec) {
  const measures = chordBars.map((chords, barIndex) => {
    const beats = [];
    const last = barIndex === chordBars.length - 1;
    for (const { name, ticks } of halves(timeSignature, chords)) {
      const { root } = chordInfo(name);
      const r = bassNote(root);
      const fifth = bassNote((root + 7) % 12, 33);
      const add = (n, duration, dots = 0) => beats.push(createBeat({ duration, dots, notes: [createNote(n.string, n.fret)] }));
      if (last) {
        add(r, timeSignature[0] === 3 && chords.length === 1 ? 2 : (ticks === WHOLE ? 1 : 2), timeSignature[0] === 3 && chords.length === 1 ? 1 : 0);
        continue;
      }
      if (spec.pattern === 'root-fifth') {
        if (ticks === WHOLE) {
          add(r, 2);
          add(fifth, 2);
        } else add(r, 2);
      } else if (spec.pattern === 'eighths') {
        beatsFor(ticks, 8).forEach(() => add(r, 8));
      } else if (spec.pattern === 'waltz') {
        add(r, 2, 1);
      } else if (spec.pattern === 'waltz-walk') {
        add(r, 2);
        add(fifth, 4);
      } else throw new Error(`Unknown bass pattern ${spec.pattern}`);
    }
    return createMeasure(beats);
  });
  return createTrack({ name: spec.name || 'Bass', program: 33, strings: BASS_TUNING.slice(), volume: spec.volume ?? 0.8, measures });
}

function drumTrack(barCount, spec) {
  const hat = DRUM[spec.hat || 'hat'];
  const measures = [];
  for (let i = 0; i < barCount; i++) {
    const beats = [];
    const hit = (drums, duration = 8) => beats.push(createBeat({ duration, notes: drums.map((d) => ({ drum: d })) }));
    if (i === barCount - 1) {
      hit([DRUM.crash, DRUM.kick], 1);
    } else if (spec.fills.includes(i)) {
      hit([hat, DRUM.kick]);
      hit([hat]);
      hit([hat, DRUM.snare]);
      hit([hat]);
      for (const d of [DRUM.snare, DRUM.snare, DRUM.tom1, DRUM.tom1, DRUM.tom2, DRUM.tom2, DRUM.floor, DRUM.floor]) hit([d], 16);
    } else {
      const first = spec.crashes.includes(i) ? DRUM.crash : hat;
      hit([first, DRUM.kick]);
      hit([hat]);
      hit([hat, DRUM.snare]);
      hit([hat]);
      hit([hat, DRUM.kick]);
      hit([hat, DRUM.kick]);
      hit([hat, DRUM.snare]);
      hit([hat]);
    }
    measures.push(createMeasure(beats));
  }
  return createTrack({ name: 'Drums', program: 0, strings: [], isPercussion: true, volume: spec.volume ?? 0.75, measures });
}

/** Held triads (strings) or waltz chords (piano) as pitched notation. */
function padTrack(chordBars, timeSignature, spec) {
  const voiced = (name, lo, hi) => {
    const { tones } = chordInfo(name);
    const out = tones.slice(0, 3).map((pc) => lo + ((pc - lo) % 12 + 12) % 12);
    return out.filter((p) => p <= hi).sort((a, b) => a - b);
  };
  const measures = chordBars.map((chords) => {
    const beats = [];
    for (const { name, ticks } of halves(timeSignature, chords)) {
      if (spec.pattern === 'hold') {
        const full = ticks === (WHOLE * 3) / 4;
        beats.push(createBeat({ duration: full ? 2 : ticks === WHOLE ? 1 : 2, dots: full ? 1 : 0, notes: voiced(name, spec.lo ?? 52, spec.hi ?? 72).map((pitch) => ({ pitch })) }));
      } else if (spec.pattern === 'waltz') {
        const { root } = chordInfo(name);
        beats.push(createBeat({ duration: 4, notes: [{ pitch: 36 + ((root - 36) % 12 + 12) % 12 }, { pitch: 48 + ((root - 48) % 12 + 12) % 12 }] }));
        const triad = voiced(name, spec.lo ?? 48, spec.hi ?? 64).map((pitch) => ({ pitch }));
        beats.push(createBeat({ duration: 4, notes: triad.map((n) => ({ ...n })) }));
        beats.push(createBeat({ duration: 4, notes: triad.map((n) => ({ ...n })) }));
      } else throw new Error(`Unknown pad pattern ${spec.pattern}`);
    }
    return createMeasure(beats);
  });
  return createTrack({ name: spec.name, program: spec.program, strings: [], volume: spec.volume ?? 0.5, pan: spec.pan || 0, measures });
}

/** The melody itself as pitched notation, for a piano or other keys part. */
function pitchedTrack(bars, spec) {
  const measures = bars.map((bar) =>
    createMeasure(bar.map((beat) => createBeat({ duration: beat.duration, dots: beat.dots, notes: beat.pitches.map((pitch) => ({ pitch, ...(spec.letRing ? { letRing: true } : {}) })) })))
  );
  return createTrack({ name: spec.name, program: spec.program, strings: [], volume: spec.volume ?? 0.6, pan: spec.pan || 0, measures });
}

/* ------------------------------------------------------------------ *
 * Songs
 * ------------------------------------------------------------------ */

const STANDARD = { tuning: 'E Standard (E A D G B E)', tuningPitches: ['E4', 'B3', 'G3', 'D3', 'A2', 'E2'] };

const ODE_A = 'F#4:4 F#4:4 G4:4 A4:4 | A4:4 G4:4 F#4:4 E4:4 | D4:4 D4:4 E4:4 F#4:4 | F#4:4. E4:8 E4:2';
const ODE_A2 = 'F#4:4 F#4:4 G4:4 A4:4 | A4:4 G4:4 F#4:4 E4:4 | D4:4 D4:4 E4:4 F#4:4 | E4:4. D4:8 D4:2';
const ODE_B = 'E4:4 E4:4 F#4:4 D4:4 | E4:4 F#4:8 G4:8 F#4:4 D4:4 | E4:4 F#4:8 G4:8 F#4:4 E4:4 | D4:4 E4:4 A3:2';

const KORO = `E5:4 B4:8 C5:8 D5:4 C5:8 B4:8 | A4:4 A4:8 C5:8 E5:4 D5:8 C5:8 | B4:4. C5:8 D5:4 E5:4 | C5:4 A4:4 A4:2 |
  r:8 D5:4 F5:8 A5:4 G5:8 F5:8 | E5:4. C5:8 E5:4 D5:8 C5:8 | B4:4 B4:8 C5:8 D5:4 E5:4 | C5:4 A4:4 A4:2`;

const GREEN_VERSE = `C5:2 D5:4 | E5:4. F5:8 E5:4 | D5:2 B4:4 | G4:4. A4:8 B4:4 | C5:2 A4:4 | A4:4. G#4:8 A4:4 | B4:2 G#4:4 | E4:2 A4:4 |
  C5:2 D5:4 | E5:4. F5:8 E5:4 | D5:2 B4:4 | G4:4. A4:8 B4:4 | C5:4. B4:8 A4:4 | G#4:4. F#4:8 G#4:4 | A4:2. | r:2 A4:4`;
const GREEN_CHORUS = `G5:2. | G5:4. F#5:8 E5:4 | D5:2 B4:4 | G4:4. A4:8 B4:4 | C5:2 A4:4 | A4:4. G#4:8 A4:4 | B4:2 G#4:4 | E4:2. |
  G5:2. | G5:4. F#5:8 E5:4 | D5:2 B4:4 | G4:4. A4:8 B4:4 | C5:4. B4:8 A4:4 | G#4:4. F#4:8 G#4:4 | A4:2. | A4:2.`;

const JINGLE_VERSE = `D4:4 B4:4 A4:4 G4:4 | D4:2. D4:8 D4:8 | D4:4 B4:4 A4:4 G4:4 | E4:1 | E4:4 C5:4 B4:4 A4:4 | F#4:1 | D5:4 D5:4 C5:4 A4:4 | B4:1 |
  D4:4 B4:4 A4:4 G4:4 | D4:1 | D4:4 B4:4 A4:4 G4:4 | E4:2. E4:4 | E4:4 C5:4 B4:4 A4:4 | D5:4 D5:4 D5:4 D5:4 | E5:4 D5:4 C5:4 A4:4 | G4:2 D5:2`;
const JINGLE_CHORUS = `B4:4 B4:4 B4:2 | B4:4 B4:4 B4:2 | B4:4 D5:4 G4:4. A4:8 | B4:1 | C5:4 C5:4 C5:4. C5:8 | C5:4 B4:4 B4:4 B4:8 B4:8 | B4:4 A4:4 A4:4 B4:4 | A4:2 D5:2 |
  B4:4 B4:4 B4:2 | B4:4 B4:4 B4:2 | B4:4 D5:4 G4:4. A4:8 | B4:1 | C5:4 C5:4 C5:4. C5:8 | C5:4 B4:4 B4:4 B4:8 B4:8 | D5:4 D5:4 C5:4 A4:4 | G4:1`;

const GRACE = `r:2 D4:4 | G4:2 B4:8 G4:8 | B4:2 A4:4 | G4:2 E4:4 | D4:2 D4:4 | G4:2 B4:8 G4:8 | B4:2 A4:4 | D5:2. | D5:2 B4:4 |
  D5:2 B4:8 G4:8 | B4:2 A4:4 | G4:2 E4:4 | D4:2 D4:4 | G4:2 B4:8 G4:8 | B4:2 A4:4 | G4:2. | G4:2.`;

const ELISE_THEME = `E5:16 D#5:16 E5:16 B4:16 D5:16 C5:16 | A2+A4:16 E3:16 A3:16 C4:16 E4:16 A4:16 | E2+B4:16 E3:16 G#3:16 E4:16 G#4:16 B4:16 |
  A2+C5:16 E3:16 A3:16 E4:16 E5:16 D#5:16 | E5:16 D#5:16 E5:16 B4:16 D5:16 C5:16 | A2+A4:16 E3:16 A3:16 C4:16 E4:16 A4:16 |
  E2+B4:16 E3:16 G#3:16 E4:16 C5:16 B4:16`;
const ELISE = `r:4 E5:16 D#5:16 | ${ELISE_THEME} | A2+A4:16 E3:16 A3:16 r:16 E5:16 D#5:16 | ${ELISE_THEME} | A2+A4:16 E3:16 A3:16 r:16 E5:16 D#5:16 |
  ${ELISE_THEME} | A2+A4:4.`;

const SONGS = [
  {
    id: 100001,
    file: 'ode-to-joy',
    title: 'Ode to Joy',
    artist: 'Ludwig van Beethoven',
    album: 'Symphony No. 9',
    year: 1824,
    bpm: 120,
    difficulty: 'Beginner',
    timeSignature: [4, 4],
    sections: [['Intro', 'r:1 | r:1', 'D | D'], ['Theme', `${ODE_A} | ${ODE_A2}`, 'D | A | D | A | D | A | D | A D'], ['Bridge', ODE_B, 'A | A D | A | D A'], ['Theme', ODE_A2, 'D | A | D | A D'], ['Bridge', ODE_B, 'A | A D | A | D A'], ['Theme', ODE_A2, 'D | A | D | A D'], ['Ending', 'D4:1', 'D']],
    lead: { name: 'Lead guitar', program: 27, prefer: 2, volume: 1 },
    rhythm: { name: 'Acoustic guitar', program: 25, pattern: 'boom-chick', pan: -0.35, volume: 0.36 },
    bass: { pattern: 'root-fifth', volume: 0.5 },
    drums: { hat: 'hat', volume: 0.45 },
    rig: {
      preset: 'Clean and simple',
      guitar: 'Any electric with single-coil pickups, neck pickup',
      amp: { model: 'Clean combo amp', settings: { Gain: 2, Bass: 5, Mid: 5, Treble: 6, Reverb: 3, Volume: 5 } },
      cab: '1x12 open-back combo',
      pedals: [{ model: 'Spring reverb', type: 'Reverb', settings: { Mix: '25%' } }],
      notes: 'The whole melody sits on the top two strings in open position, so it is a good first tune. Let each note ring for its full length and keep the strokes even.',
    },
  },
  {
    id: 100002,
    file: 'korobeiniki',
    title: 'Korobeiniki',
    artist: 'Traditional',
    album: 'Russian folk song',
    year: 1861,
    bpm: 144,
    difficulty: 'Intermediate',
    timeSignature: [4, 4],
    sections: [['Intro', 'r:1 | r:1', 'Am | E'], ['Theme', KORO, 'E | Am | E | Am | Dm | C | E | Am'], ['Theme', KORO, 'E | Am | E | Am | Dm | C | E | Am'], ['Ending', 'A4:1', 'Am']],
    lead: { name: 'Lead guitar', program: 29, prefer: 12, volume: 0.85 },
    rhythm: { name: 'Rhythm guitar', program: 29, pattern: 'power-eighths', pan: -0.4, volume: 0.6 },
    bass: { pattern: 'eighths' },
    drums: { hat: 'hat' },
    rig: {
      preset: 'Crunchy lead',
      guitar: 'Electric with humbuckers, bridge pickup',
      amp: { model: 'British-style crunch amp', settings: { Gain: 6, Bass: 5, Mid: 7, Treble: 6, Presence: 5, Master: 5 } },
      cab: '2x12 closed-back',
      pedals: [{ model: 'Overdrive', type: 'Overdrive', settings: { Drive: '3', Tone: '6', Level: '6' } }, { model: 'Digital delay', type: 'Delay', settings: { Time: '300 ms', Mix: '15%' } }],
      notes: 'The lead stays around the 12th fret, so the shape repeats an octave above the open strings. Palm-mute the rhythm part and open up on the last eighth of each beat pair.',
    },
  },
  {
    id: 100003,
    file: 'greensleeves',
    title: 'Greensleeves',
    artist: 'Traditional',
    album: 'English folk song',
    year: null,
    bpm: 100,
    difficulty: 'Intermediate',
    timeSignature: [3, 4],
    sections: [['Pickup', 'r:2 A4:4', 'Am'], ['Verse', GREEN_VERSE, 'Am | C | G | Em | Am | F | E | E | Am | C | G | Em | Am | E | Am | Am'], ['Chorus', GREEN_CHORUS, 'C | C | G | Em | Am | F | E | E | C | C | G | Em | Am | E | Am | Am']],
    lead: { name: 'Classical guitar', program: 24, prefer: 1, octave: -12, bassNotes: true, volume: 0.95, letRing: true },
    bass: { pattern: 'waltz', volume: 0.55 },
    pad: { name: 'Strings', program: 48, pattern: 'hold', lo: 64, hi: 79, volume: 0.6, pan: 0.3 },
    rig: {
      preset: 'Classical guitar, no amp',
      guitar: 'Nylon-string classical guitar',
      amp: { model: 'Acoustic, no amp', settings: {} },
      cab: 'A microphone about 20 cm from the 12th fret',
      pedals: [],
      notes: 'A solo arrangement in open position: the thumb plays the bass note at each chord change, the fingers play the tune. Let the notes overlap.',
    },
  },
  {
    id: 100004,
    file: 'jingle-bells',
    title: 'Jingle Bells',
    artist: 'James Lord Pierpont',
    album: 'One Horse Open Sleigh',
    year: 1857,
    bpm: 150,
    difficulty: 'Beginner',
    timeSignature: [4, 4],
    sections: [['Verse', JINGLE_VERSE, 'G | G | G | C | Am | D | D7 | G | G | G | G | C | Am | D | D7 | G'], ['Chorus', JINGLE_CHORUS, 'G | G | G | G | C | G | A7 | D7 | G | G | G | G | C | G | D7 | G']],
    lead: { name: 'Lead guitar', program: 27, prefer: 0, octave: -12, volume: 1 },
    rhythm: { name: 'Acoustic guitar', program: 25, pattern: 'boom-chick', pan: -0.4, volume: 0.37 },
    bass: { pattern: 'root-fifth', volume: 0.56 },
    drums: { hat: 'tambourine', volume: 0.41 },
    rig: {
      preset: 'Bright clean',
      guitar: 'Any electric, middle or neck pickup',
      amp: { model: 'Clean combo amp', settings: { Gain: 2, Bass: 4, Mid: 5, Treble: 7, Reverb: 2, Volume: 5 } },
      cab: '1x12 open-back combo',
      pedals: [{ model: 'Compressor', type: 'Compressor', settings: { Sustain: '4', Level: '6' } }],
      notes: 'Open position all the way: the chorus is mostly the open B string. Count the long notes out loud at first; at 150 BPM they go by fast.',
    },
  },
  {
    id: 100005,
    file: 'amazing-grace',
    title: 'Amazing Grace',
    artist: 'Traditional',
    album: 'Hymn tune "New Britain"',
    year: 1835,
    bpm: 84,
    difficulty: 'Beginner',
    timeSignature: [3, 4],
    sections: [['Verse', GRACE, 'G | G | G7 | C | G | G | Em | D | D7 | G | G7 | C | G | G | D | G | G']],
    lead: { name: 'Acoustic guitar', program: 25, prefer: 7, volume: 0.95, letRing: true },
    pad: { name: 'Piano', program: 0, pattern: 'waltz', volume: 0.4, pan: 0.25 },
    bass: { pattern: 'waltz-walk', volume: 0.6 },
    rig: {
      preset: 'Acoustic guitar',
      guitar: 'Steel-string acoustic',
      amp: { model: 'Acoustic, no amp', settings: {} },
      cab: 'A microphone about 20 cm from the 12th fret',
      pedals: [],
      notes: 'The tune sits in seventh position, above the piano. A slow 3/4: one strong beat and two light ones. Let every note ring into the next.',
    },
  },
  {
    id: 100006,
    file: 'fur-elise',
    title: 'Für Elise',
    artist: 'Ludwig van Beethoven',
    album: 'Bagatelle No. 25 in A minor',
    year: 1810,
    bpm: 72,
    difficulty: 'Intermediate',
    timeSignature: [3, 8],
    sections: [['Theme', ELISE, null]],
    lead: { name: 'Classical guitar', program: 24, prefer: 5, volume: 0.9, letRing: true },
    keys: { name: 'Piano', program: 0, volume: 0.45, pan: 0.2, letRing: true },
    rig: {
      preset: 'Classical guitar, no amp',
      guitar: 'Nylon-string classical guitar',
      amp: { model: 'Acoustic, no amp', settings: {} },
      cab: 'A microphone about 20 cm from the 12th fret',
      pedals: [],
      notes: 'The famous E–D# turn sits at the 12th fret of the high E string; the open A and E strings carry the bass. Let the arpeggios ring as if the piano pedal were down.',
    },
  },
];

/* ------------------------------------------------------------------ *
 * Build
 * ------------------------------------------------------------------ */

function build(spec) {
  const ts = spec.timeSignature;
  const masterBars = [];
  const melody = [];
  const chords = [];
  for (const [section, notes, chart] of spec.sections) {
    const bars = parseBars(notes);
    checkBars(bars, ts, `${spec.title} ${section}`);
    bars.forEach((bar, i) => {
      masterBars.push(createMasterBar({ timeSignature: ts.slice(), section: i === 0 ? section : '' }));
      melody.push(bar);
    });
    if (chart) chords.push(...parseChords(chart, bars.length));
  }

  const tracks = [leadTrack(leadBars(melody, chords, ts, spec.lead), spec.lead)];
  if (spec.rhythm) tracks.push(rhythmTrack(chords, ts, spec.rhythm));
  if (spec.pad) tracks.push(padTrack(chords, ts, spec.pad));
  if (spec.keys) tracks.push(pitchedTrack(melody, spec.keys));
  if (spec.bass) tracks.push(bassTrack(chords, ts, spec.bass));
  if (spec.drums) {
    const starts = [];
    let bar = 0;
    for (const [, notes] of spec.sections) {
      starts.push(bar);
      bar += parseBars(notes).length;
    }
    const fills = starts.slice(1).map((s) => s - 1);
    tracks.push(drumTrack(masterBars.length, { ...spec.drums, crashes: starts, fills }));
  }

  const song = finishSong(createSong({ title: spec.title, artist: spec.artist, album: spec.album, tempo: spec.bpm, masterBars, tracks }));
  const data = serializeSong(song);
  const check = deserializeSong(JSON.parse(JSON.stringify(data)));
  if (check.tracks.length !== tracks.length) throw new Error(`${spec.title}: tracks lost on reload`);
  return { data, model: check };
}

fs.mkdirSync(outDir, { recursive: true });
const records = [];
for (const spec of SONGS) {
  const { data, model } = build(spec);
  const file = `${spec.file}.json`;
  fs.writeFileSync(path.join(outDir, file), JSON.stringify(data));
  records.push({
    id: spec.id,
    title: spec.title,
    artist: spec.artist,
    album: spec.album,
    year: spec.year,
    bpm: spec.bpm,
    status: 'approved',
    difficulty: spec.difficulty,
    ...STANDARD,
    capo: 0,
    rig: spec.rig,
    source: { format: 'gplk', url: `/starter/${file}` },
    kinds: partKinds(model),
    starter: true,
  });
  console.log(`${spec.title}: ${model.masterBars.length} bars, ${model.tracks.map((t) => t.name).join(', ')}`);
}
fs.writeFileSync(path.join(outDir, 'index.json'), `${JSON.stringify(records, null, 2)}\n`);
console.log(`Wrote ${records.length} songs to public/starter/`);
