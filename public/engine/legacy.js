/**
 * Readers for the score formats GITARPLK stored before it had its own
 * engine, so old records keep working:
 *
 *   'alphatex'  text notation (the subset the app and its users wrote)
 *   'ascii'     plain ASCII tab, converted to alphaTex first by the existing
 *               rhythm-guessing converter in js/ascii-to-alphatex.js
 *
 * Supported alphaTex: \title \artist \album \tempo \track \tuning \capo
 * \instrument \section \ts, notes `fret.string[.duration]`, chords
 * `(f.s f.s).duration`, rests `r`, `:duration`, `* n` repeats, bars `|`,
 * dead notes `x`, tied notes `-`, note effects {h sl ss t b v pm x g ac lr
 * nh ah ph th st} and beat effects {d dd tu n v}.
 */

import { songToAlphaTex } from '../js/ascii-to-alphatex.js';
import {
  createSong, createMasterBar, createTrack, createMeasure, createBeat, createNote,
  finishSong, nameToMidi, STANDARD_TUNING, DURATIONS,
} from './model.js';

export function parseAsciiSong(record) {
  // The ASCII converter marks the note a hammer-on or slide ARRIVES at
  // (`5h7` flags the 7); the model flags the note it leaves from.
  return parseAlphaTex(songToAlphaTex(record), { techniquesOnDestination: true });
}

function moveTechniquesToOrigin(track) {
  const last = new Map();
  for (const measure of track.measures) {
    for (const beat of measure.voices[0]) {
      for (const note of beat.notes) {
        const prev = last.get(note.string);
        if (note.legato) {
          delete note.legato;
          if (prev) prev.legato = true;
        }
        if (note.slide === 'legato' || note.slide === 'shift') {
          const kind = note.slide;
          delete note.slide;
          if (prev) prev.slide = kind;
        }
        last.set(note.string, note);
      }
    }
  }
}

function tokenize(source) {
  const tokens = [];
  const re = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(\\[A-Za-z]+)|(\{[^}]*\})|([()|.:*])|([^\s()|{}"':*]+)/g;
  let m;
  while ((m = re.exec(source))) {
    if (m[1] !== undefined || m[2] !== undefined) tokens.push({ type: 'string', value: m[1] ?? m[2] });
    else if (m[3]) tokens.push({ type: 'command', value: m[3].slice(1).toLowerCase() });
    else if (m[4]) tokens.push({ type: 'effects', value: m[4].slice(1, -1).trim().split(/\s+/).filter(Boolean) });
    else if (m[5]) tokens.push({ type: m[5] });
    else if (m[6]) tokens.push({ type: 'word', value: m[6] });
  }
  return tokens;
}

/**
 * @param {string} source alphaTex text
 * @returns {object} a finished song
 */
export function parseAlphaTex(source, options = {}) {
  const tokens = tokenize(String(source || ''));
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];

  const song = createSong();
  const track = createTrack({ name: 'Guitar', strings: STANDARD_TUNING.slice() });
  song.tracks.push(track);

  let duration = 4;
  let beats = [];
  let pendingBar = createMasterBar();
  let timeSignature = [4, 4];
  let sawNotation = false;

  const flushBar = (force) => {
    if (!beats.length && !force) return;
    pendingBar.timeSignature = timeSignature.slice();
    song.masterBars.push(pendingBar);
    track.measures.push(createMeasure(beats));
    beats = [];
    pendingBar = createMasterBar();
  };

  // How many arguments each command takes; 'tuning' takes note names.
  const ARITY = { title: 1, subtitle: 1, artist: 1, album: 1, words: 1, music: 1, copyright: 1, tempo: 1, track: 2, capo: 1, instrument: 1, section: 2, ts: 2, ro: 0, rc: 1, ae: 1, staff: 0 };
  const readArgs = (command) => {
    const values = [];
    const isArg = (t) => t && (t.type === 'word' || t.type === 'string');
    if (command === 'tuning') {
      while (isArg(peek()) && nameToMidi(peek().value) !== null) values.push(next().value);
      return values;
    }
    const max = ARITY[command] ?? 1;
    while (values.length < max && isArg(peek())) {
      // A second argument is only taken when it is a string (\track "a" "b").
      if (values.length && peek().type !== 'string' && !['ts'].includes(command)) break;
      values.push(next().value);
    }
    return values;
  };

  while (i < tokens.length) {
    const tok = next();
    if (tok.type === 'command') {
      const args = readArgs(tok.value);
      switch (tok.value) {
        case 'title': song.title = args[0] || ''; break;
        case 'artist': song.artist = args[0] || ''; break;
        case 'album': song.album = args[0] || ''; break;
        case 'tempo': if (Number(args[0]) > 0) {
          if (!sawNotation) song.tempo = Number(args[0]);
          else pendingBar.tempoChanges.push({ position: 0, bpm: Number(args[0]) });
        } break;
        case 'track': if (args[0]) track.name = args[0]; break;
        case 'capo': track.capo = Number(args[0]) || 0; break;
        case 'instrument': if (Number.isFinite(Number(args[0]))) track.program = Number(args[0]); break;
        case 'tuning': {
          const pitches = args.map(nameToMidi).filter((p) => p !== null);
          if (pitches.length >= 4) track.strings = pitches;
          break;
        }
        case 'section': pendingBar.section = args[args.length - 1] || ''; break;
        case 'ts': if (Number(args[0]) > 0 && Number(args[1]) > 0) timeSignature = [Number(args[0]), Number(args[1])]; break;
        case 'ro': pendingBar.repeatStart = true; break;
        case 'rc': pendingBar.repeatCount = Number(args[0]) || 2; break;
        default: break;
      }
      continue;
    }
    if (tok.type === '.') continue;
    if (tok.type === '|') {
      sawNotation = true;
      flushBar(false);
      continue;
    }
    if (tok.type === ':') {
      const d = Number(next()?.value);
      if (DURATIONS.includes(d)) duration = d;
      continue;
    }
    if (tok.type === '(' || tok.type === 'word') {
      sawNotation = true;
      const notes = [];
      let isRest = false;
      if (tok.type === '(') {
        while (peek() && peek().type !== ')') {
          const t = next();
          if (t.type === 'word') {
            const note = parseNoteWord(t.value, track);
            if (note) {
              if (peek() && peek().type === 'effects') applyNoteEffects(note, next().value);
              notes.push(note);
            }
          }
        }
        next(); // ')'
        // `(...).4`: the duration follows as `.` + number
        if (peek() && peek().type === '.' && tokens[i + 1] && /^\d+$/.test(tokens[i + 1].value || '')) {
          next();
          const d = Number(next().value);
          if (DURATIONS.includes(d)) duration = d;
        }
      } else {
        const parts = tok.value.split('.');
        if (parts[0] === 'r') {
          isRest = true;
          if (parts[1] && DURATIONS.includes(Number(parts[1]))) duration = Number(parts[1]);
        } else {
          const note = parseNoteWord(`${parts[0]}.${parts[1]}`, track);
          if (parts[2] && DURATIONS.includes(Number(parts[2]))) duration = Number(parts[2]);
          if (note) {
            // `3.5{h}.8`: note effects written before the duration
            if (!parts[2] && peek() && peek().type === 'effects') applyNoteEffects(note, next().value);
            notes.push(note);
          }
        }
        if (!parts[2] && peek() && peek().type === '.' && /^\d+$/.test((tokens[i + 1] && tokens[i + 1].value) || '')) {
          next();
          const d = Number(next().value);
          if (DURATIONS.includes(d)) duration = d;
        }
      }
      const beat = createBeat({ duration, notes: isRest ? [] : notes });
      if (peek() && peek().type === 'effects') {
        const effects = next().value;
        applyBeatEffects(beat, effects);
        if (notes.length === 1) applyNoteEffects(notes[0], effects);
      }
      let repeat = 1;
      if (peek() && peek().type === '*') {
        next();
        repeat = Math.max(1, Math.min(64, Number(next()?.value) || 1));
      }
      for (let r = 0; r < repeat; r++) beats.push(r === 0 ? beat : JSON.parse(JSON.stringify(beat)));
      continue;
    }
  }
  flushBar(false);
  if (!song.masterBars.length) flushBar(true);
  if (options.techniquesOnDestination) moveTechniquesToOrigin(track);
  return finishSong(song);
}

function parseNoteWord(word, track) {
  // `3.5`, `x.5`, `-.5`, and the effect braces handled by the tokenizer
  const m = /^(x|X|-|\d+)\.(\d+)$/.exec(word);
  if (!m) return null;
  const string = Number(m[2]);
  if (string < 1 || string > track.strings.length) return null;
  if (m[1] === 'x' || m[1] === 'X') return createNote(string, 0, { dead: true });
  if (m[1] === '-') return createNote(string, 0, { tie: true });
  return createNote(string, Number(m[1]));
}

function applyNoteEffects(note, effects) {
  for (let k = 0; k < effects.length; k++) {
    const e = effects[k].toLowerCase();
    if (e === 'h' || e === 'p') note.legato = true;
    else if (e === 'sl') note.slide = 'legato';
    else if (e === 'ss') note.slide = 'shift';
    else if (e === 'sib') note.slide = 'in-below';
    else if (e === 'sia') note.slide = 'in-above';
    else if (e === 'sou') note.slide = 'out-up';
    else if (e === 'sod') note.slide = 'out-down';
    else if (e === 't' || e === '-') note.tie = true;
    else if (e === 'v' || e === 'vw') note.vibrato = true;
    else if (e === 'pm') note.palmMute = true;
    else if (e === 'x') note.dead = true;
    else if (e === 'g') note.ghost = true;
    else if (e === 'ac' || e === 'hac') note.accent = true;
    else if (e === 'lr') note.letRing = true;
    else if (e === 'st') note.staccato = true;
    else if (e === 'nh') note.harmonic = 'natural';
    else if (e === 'ah') note.harmonic = 'artificial';
    else if (e === 'ph') note.harmonic = 'pinch';
    else if (e === 'th') note.harmonic = 'tap';
    else if (e === 'b' && effects[k + 1] && effects[k + 1].startsWith('(')) {
      // b (0 4) → values in quarter tones, evenly spread
      const values = [];
      for (k++; k < effects.length; k++) {
        values.push(Number(effects[k].replace(/[()]/g, '')));
        if (effects[k].endsWith(')')) break;
      }
      const clean = values.filter(Number.isFinite);
      if (clean.length >= 2) {
        note.bend = { points: clean.map((v, idx) => ({ position: idx / (clean.length - 1), value: v / 2 })) };
      }
    }
  }
}

function applyBeatEffects(beat, effects) {
  for (let k = 0; k < effects.length; k++) {
    const e = effects[k].toLowerCase();
    if (e === 'd') beat.dots = 1;
    else if (e === 'dd') beat.dots = 2;
    else if (e === 'tu') {
      const n = Number(effects[k + 1]);
      if (n > 1) {
        beat.tuplet = { n, d: n === 3 ? 2 : n === 5 || n === 6 || n === 7 ? 4 : n - 1 };
        k++;
      }
    }
  }
}
