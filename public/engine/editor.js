/**
 * Writing a tab. Changes the song model and knows nothing about the page, so
 * it is tested in Node; js/editor-ui.js puts buttons and keys on it.
 *
 * A bar is always full. A shorter note leaves rests behind it, a longer one
 * covers what follows, so a half-written tab still plays in time and there is
 * no such thing as a broken bar.
 *
 * The caret stands on a beat of the shown part and, in tablature, on one of
 * its strings. The pen is the note length the next new note gets.
 */

import { createSong, createMasterBar, createTrack, createMeasure, createBeat, createNote, finishSong, beatTicks, masterBarTicks, STANDARD_TUNING } from './model.js';

const HISTORY = 200;
const TYPING = 900; // ms in which a second digit joins the first
export const LAST_FRET = 24;

export const PARTS = {
  guitar: { name: 'Guitar', strings: STANDARD_TUNING, program: 25 },
  bass: { name: 'Bass', strings: [43, 38, 33, 28], program: 33 },
  drums: { name: 'Drums', strings: [], program: 0, isPercussion: true },
};

/** Sounds a guitar part can have: label → General MIDI program. */
export const GUITARS = { 'Acoustic, steel strings': 25, 'Acoustic, nylon strings': 24, 'Electric, clean': 27, 'Electric, crunch': 29, 'Electric, distorted': 30 };

export const TUNINGS = {
  6: [[64, 59, 55, 50, 45, 40], [64, 59, 55, 50, 45, 38], [63, 58, 54, 49, 44, 39], [63, 58, 54, 49, 44, 37], [62, 57, 53, 48, 43, 38], [62, 57, 53, 48, 43, 36], [60, 55, 51, 46, 41, 36], [62, 59, 55, 50, 43, 38], [62, 57, 54, 50, 45, 38], [62, 57, 55, 50, 45, 38]],
  7: [[64, 59, 55, 50, 45, 40, 35], [64, 59, 55, 50, 45, 40, 33]],
  4: [[43, 38, 33, 28], [43, 38, 33, 26], [42, 37, 32, 27], [41, 36, 31, 26]],
  5: [[43, 38, 33, 28, 23]],
};

/** A new song with one empty part. */
export function blankSong(kind = 'guitar', { bars = 8, tempo = 120 } = {}) {
  const song = createSong({ tempo });
  for (let i = 0; i < bars; i++) song.masterBars.push(createMasterBar());
  song.tracks.push(emptyPart(kind, song));
  return finishSong(song);
}

function emptyPart(kind, song) {
  const { name, strings, ...rest } = PARTS[kind];
  const same = song.tracks.filter((t) => t.name.startsWith(name)).length;
  return createTrack({ ...rest, name: same ? `${name} ${same + 1}` : name, strings: strings.slice(), measures: song.masterBars.map(() => createMeasure([])) });
}

/* ------------------------------------------------------------------ *
 * Filling bars
 * ------------------------------------------------------------------ */

const UNITS = [1, 2, 4, 8, 16, 32, 64]
  .flatMap((duration) => [{ duration, tuplet: null }, { duration, tuplet: { n: 3, d: 2 } }])
  .map((unit) => ({ ...unit, ticks: beatTicks({ ...unit, dots: 0 }) }))
  .filter((unit) => unit.ticks >= 40 && !(unit.tuplet && unit.duration < 4))
  .sort((a, b) => b.ticks - a.ticks);

/** Rests from one tick of a bar to another, split where the beats fall. */
export function restsBetween(from, to) {
  const out = [];
  while (to - from >= 40) {
    const fits = UNITS.filter((u) => u.ticks <= to - from + 1);
    const unit = fits.find((u) => from % u.ticks === 0) || fits[0];
    out.push(createBeat({ duration: unit.duration, tuplet: unit.tuplet && { ...unit.tuplet } }));
    from += unit.ticks;
  }
  return out;
}

/** Makes beats last exactly one bar: cuts the overhang, pads with rests. */
export function fitBar(beats, total) {
  const out = [];
  let at = 0;
  for (const beat of beats) {
    const ticks = beatTicks(beat);
    if (at + ticks > total + 1) break;
    out.push(beat);
    at += ticks;
  }
  return out.concat(restsBetween(at, total));
}

/* ------------------------------------------------------------------ *
 * The editor
 * ------------------------------------------------------------------ */

export class Editor {
  /**
   * @param {object} song changed in place
   * @param {{ trackIndex?: number, onChange?: () => void, onMove?: () => void, onRefuse?: () => void, onNote?: (note: object) => void }} [options]
   */
  constructor(song, { trackIndex = 0, onChange = () => {}, onMove = () => {}, onRefuse = () => {}, onNote = () => {} } = {}) {
    Object.assign(this, { song, trackIndex, onChange, onMove, onRefuse, onNote });
    this.caret = { mi: 0, bi: 0, row: 1 };
    this.pen = { duration: 8, dots: 0, tuplet: null };
    this.past = [];
    this.future = [];
    this.clipboard = null;
    this.typed = null;
  }

  get track() {
    return this.song.tracks[this.trackIndex];
  }

  /** Whether the shown part can be written: drums and everything with strings. */
  get writable() {
    return Boolean(this.track.isPercussion || this.track.strings.length);
  }

  get bar() {
    return this.song.masterBars[this.caret.mi];
  }

  /** The beat under the caret; an untouched bar has none. */
  get beat() {
    return this.track.measures[this.caret.mi].voices[0][this.caret.bi] || null;
  }

  /** The note under the caret in tablature. */
  get note() {
    return (this.beat && this.beat.notes.find((n) => n.string === this.caret.row)) || null;
  }

  /** Length shown in the toolbar: that of the note, else the pen's. */
  get length() {
    return this.beat && this.beat.notes.length ? this.beat : this.pen;
  }

  /* ---------------- History ---------------- */

  /** Bars are replaced, never changed, so a step back is a list of references. */
  _state() {
    const { tempo, masterBars, tracks } = this.song;
    return {
      tempo,
      masterBars: masterBars.map((bar) => ({ ...bar })),
      tracks: tracks.map((track) => ({ ...track, measures: track.measures.slice() })),
      trackIndex: this.trackIndex,
      caret: { ...this.caret },
      pen: this.pen,
    };
  }

  _restore({ trackIndex, caret, pen, ...song }) {
    Object.assign(this.song, song);
    Object.assign(this, { trackIndex, caret, pen });
    this._done();
  }

  _done() {
    finishSong(this.song, { keepDangling: true });
    const { caret } = this;
    caret.mi = Math.max(0, Math.min(caret.mi, this.song.masterBars.length - 1));
    caret.bi = Math.max(0, Math.min(caret.bi, this.track.measures[caret.mi].voices[0].length - 1));
    caret.row = Math.max(1, Math.min(caret.row, this.track.strings.length || 1));
    this.onChange();
  }

  /** Runs a change; one that returns false did nothing. */
  _edit(change) {
    const before = this._state();
    if (change() === false) {
      this.onRefuse();
      return false;
    }
    this.past.push(before);
    if (this.past.length > HISTORY) this.past.shift();
    this.future = [];
    this._done();
    return true;
  }

  undo() {
    if (!this.past.length) return;
    this.future.push(this._state());
    this._restore(this.past.pop());
  }

  redo() {
    if (!this.future.length) return;
    this.past.push(this._state());
    this._restore(this.future.pop());
  }

  /** This part's own copy of a bar, filled up, ready to be changed. */
  _own(mi = this.caret.mi) {
    const measure = structuredClone(this.track.measures[mi]);
    measure.voices[0] = fitBar(measure.voices[0] || [], masterBarTicks(this.song.masterBars[mi]));
    this.track.measures[mi] = measure;
    return measure.voices[0];
  }

  /* ---------------- Caret ---------------- */

  moveTo(mi, bi = 0, row = this.caret.row) {
    this.typed = null;
    this.caret = { mi, bi, row: Math.max(1, Math.min(row, this.track.strings.length || 1)) };
    this.onMove();
  }

  /** To the next or previous beat; past the last bar a new one is added. */
  step(delta) {
    const { mi, bi } = this.caret;
    const beats = (index) => Math.max(1, this.track.measures[index].voices[0].length);
    if (delta > 0) {
      if (bi + 1 < beats(mi)) this.moveTo(mi, bi + 1);
      else if (mi + 1 < this.song.masterBars.length) this.moveTo(mi + 1, 0);
      else this.addBar();
    } else if (bi > 0) this.moveTo(mi, bi - 1);
    else if (mi > 0) this.moveTo(mi - 1, beats(mi - 1) - 1);
  }

  stepBar(delta) {
    const mi = this.caret.mi + delta;
    if (mi >= 0 && mi < this.song.masterBars.length) this.moveTo(mi, 0);
  }

  stepRow(delta) {
    this.moveTo(this.caret.mi, this.caret.bi, this.caret.row + delta);
  }

  showPart(index) {
    this.trackIndex = index;
    this.moveTo(this.caret.mi, 0, 1);
  }

  /* ---------------- Notes ---------------- */

  /**
   * Gives a beat another length. What it no longer covers becomes rests, what
   * it now covers is gone.
   */
  _reshape(voice, bi, { duration, dots = 0, tuplet = null }) {
    const total = masterBarTicks(this.bar);
    const start = voice.slice(0, bi).reduce((sum, b) => sum + beatTicks(b), 0);
    const beat = { ...voice[bi], duration, dots, tuplet: tuplet && { ...tuplet } };
    const end = start + beatTicks(beat);
    if (end > total + 1) return false;
    let covered = start;
    let last = bi;
    while (last < voice.length && covered < end - 1) covered += beatTicks(voice[last++]);
    voice.splice(bi, last - bi, beat, ...restsBetween(end, covered));
    return true;
  }

  /** The beat for a new note: a rest takes the pen's length if there is room. */
  _place(voice) {
    const { bi } = this.caret;
    if (!voice[bi].notes.length) {
      let room = 0;
      for (let i = bi; i < voice.length && !voice[i].notes.length; i++) room += beatTicks(voice[i]);
      if (room >= beatTicks(this.pen) - 1) this._reshape(voice, bi, this.pen);
    }
    return voice[bi];
  }

  /** Types a digit of a fret number; quick pairs make 10 to 24. */
  type(digit, now = Date.now()) {
    const place = `${this.trackIndex}:${this.caret.mi}:${this.caret.bi}:${this.caret.row}`;
    const { typed } = this;
    const joined = typed && typed.place === place && now - typed.at < TYPING ? typed.value * 10 + digit : null;
    const fret = joined !== null && joined <= LAST_FRET ? joined : digit;
    this.setFret(fret);
    this.typed = { place, value: fret === digit ? digit : 99, at: now };
  }

  setFret(fret) {
    if (!this.track.strings.length) return this.onRefuse();
    return this._edit(() => {
      const beat = this._place(this._own());
      const { row } = this.caret;
      const old = beat.notes.find((n) => n.string === row);
      if (old) {
        old.fret = fret;
        for (const key of ['dead', 'tie', 'harmonicFret']) delete old[key];
      } else beat.notes.push(createNote(row, fret));
      this.onNote({ string: row, fret });
    });
  }

  /** Adds a drum to the beat or takes it away. */
  toggleDrum(drum) {
    if (!this.track.isPercussion) return this.onRefuse();
    return this._edit(() => {
      const beat = this._place(this._own());
      const has = beat.notes.some((n) => n.drum === drum);
      beat.notes = has ? beat.notes.filter((n) => n.drum !== drum) : [...beat.notes, { drum }];
      if (!has) this.onNote({ drum });
    });
  }

  /** Deletes the note under the caret, or every note of the beat. */
  clear({ all = this.track.isPercussion } = {}) {
    this.typed = null;
    if (!this.beat || !(all ? this.beat.notes.length : this.note)) return false;
    return this._edit(() => {
      const beat = this._own()[this.caret.bi];
      beat.notes = all ? [] : beat.notes.filter((n) => n.string !== this.caret.row);
      if (!beat.notes.length) for (const key of ['text', 'vibrato', 'tremolo', 'stroke']) delete beat[key];
    });
  }

  setLength(change) {
    const { duration, dots, tuplet } = this.length;
    const next = { duration, dots, tuplet, ...change };
    if (!this.beat || !this.beat.notes.length) {
      this.pen = next;
      return this.onMove();
    }
    return this._edit(() => {
      if (!this._reshape(this._own(), this.caret.bi, next)) return false;
      this.pen = next;
      return true;
    });
  }

  setDuration(duration) {
    return this.setLength({ duration, dots: 0 });
  }

  toggleDot() {
    return this.setLength({ dots: this.length.dots ? 0 : 1, tuplet: null });
  }

  toggleTriplet() {
    return this.setLength({ tuplet: this.length.tuplet ? null : { n: 3, d: 2 }, dots: 0 });
  }

  /**
   * Switches a technique on the note under the caret, or on the whole chord
   * when the caret is on a free string.
   */
  toggle(name) {
    if (!this.track.strings.length && !['accent', 'ghost'].includes(name)) return this.onRefuse();
    if (!this.note && name === 'dead') {
      return this._edit(() => {
        this._place(this._own()).notes.push(createNote(this.caret.row, 0, { dead: true }));
        this.onNote({ string: this.caret.row, fret: 0, dead: true });
      });
    }
    return this._edit(() => {
      if (!this.beat || !this.beat.notes.length) return false;
      const one = Boolean(this.note);
      const beat = this._own()[this.caret.bi];
      const notes = one ? beat.notes.filter((n) => n.string === this.caret.row) : beat.notes;
      const next = cycle(name, notes[0]);
      for (const note of notes) {
        if (next === null) delete note[name];
        else note[name] = structuredClone(next);
      }
      return true;
    });
  }

  /* ---------------- Bars ---------------- */

  addBar() {
    this._edit(() => {
      const at = this.caret.mi + 1;
      this.song.masterBars.splice(at, 0, createMasterBar({ timeSignature: this.bar.timeSignature.slice() }));
      for (const track of this.song.tracks) track.measures.splice(at, 0, createMeasure([]));
      this.caret = { ...this.caret, mi: at, bi: 0 };
    });
  }

  deleteBar() {
    this._edit(() => {
      if (this.song.masterBars.length === 1) return false;
      this.song.masterBars.splice(this.caret.mi, 1);
      for (const track of this.song.tracks) track.measures.splice(this.caret.mi, 1);
      this.caret.bi = 0;
      return true;
    });
  }

  /** Remembers bars of this part. */
  copy({ from, to } = { from: this.caret.mi, to: this.caret.mi }) {
    this.clipboard = { measures: this.track.measures.slice(from, to + 1).map((m) => structuredClone(m)), strings: this.track.strings.length, drums: this.track.isPercussion };
    return this.clipboard.measures.length;
  }

  /** Writes the remembered bars over this part from the caret on. */
  paste() {
    const { clipboard } = this;
    return this._edit(() => {
      if (!clipboard || clipboard.drums !== this.track.isPercussion || clipboard.strings !== this.track.strings.length) return false;
      const { mi } = this.caret;
      while (this.song.masterBars.length < mi + clipboard.measures.length) {
        this.song.masterBars.push(createMasterBar({ timeSignature: this.song.masterBars[this.song.masterBars.length - 1].timeSignature.slice() }));
        for (const track of this.song.tracks) track.measures.push(createMeasure([]));
      }
      clipboard.measures.forEach((measure, i) => {
        const copy = structuredClone(measure);
        copy.voices = copy.voices.map((voice) => (voice.length ? fitBar(voice, masterBarTicks(this.song.masterBars[mi + i])) : voice));
        this.track.measures[mi + i] = copy;
      });
      this.caret = { ...this.caret, mi: Math.min(mi + clipboard.measures.length, this.song.masterBars.length - 1), bi: 0 };
      return true;
    });
  }

  /** From this bar to the next written change. */
  setTimeSignature(count, unit) {
    this._edit(() => {
      const { masterBars } = this.song;
      const old = this.bar.timeSignature.join('/');
      for (let i = this.caret.mi; i < masterBars.length && masterBars[i].timeSignature.join('/') === old; i++) {
        masterBars[i].timeSignature = [count, unit];
        for (const track of this.song.tracks) {
          const measure = structuredClone(track.measures[i]);
          measure.voices = measure.voices.map((voice) => (voice.length ? fitBar(voice, masterBarTicks(masterBars[i])) : voice));
          track.measures[i] = measure;
        }
      }
    });
  }

  /** Tempo from this bar on; in the first bar, the tempo of the song. */
  setTempo(bpm) {
    this._edit(() => {
      const value = Math.max(20, Math.min(400, Math.round(bpm)));
      if (this.caret.mi === 0) this.song.tempo = value;
      const later = (this.bar.tempoChanges || []).filter((t) => t.position > 0);
      this.bar.tempoChanges = this.caret.mi === 0 ? later : [{ position: 0, bpm: value }, ...later];
    });
  }

  /** Tempo in force in the caret's bar. */
  get tempo() {
    for (let i = this.caret.mi; i >= 0; i--) {
      const changes = this.song.masterBars[i].tempoChanges || [];
      const change = i === this.caret.mi ? changes.find((t) => t.position === 0) : changes[changes.length - 1];
      if (change) return Math.round(change.bpm);
    }
    return Math.round(this.song.tempo);
  }

  setSection(name) {
    this._edit(() => {
      this.bar.section = String(name).trim().slice(0, 40);
    });
  }

  toggleRepeatStart() {
    this._edit(() => {
      this.bar.repeatStart = !this.bar.repeatStart;
    });
  }

  /** Plays the repeated bars `count` times; 0 takes the sign away. */
  setRepeatEnd(count) {
    this._edit(() => {
      this.bar.repeatCount = count > 1 ? count : 0;
    });
  }

  /* ---------------- Parts ---------------- */

  addPart(kind) {
    this._edit(() => {
      if (this.song.tracks.length >= 24) return false;
      this.song.tracks.push(emptyPart(kind, this.song));
      this.trackIndex = this.song.tracks.length - 1;
      this.caret = { mi: 0, bi: 0, row: 1 };
      return true;
    });
  }

  deletePart() {
    this._edit(() => {
      if (this.song.tracks.length === 1) return false;
      this.song.tracks.splice(this.trackIndex, 1);
      this.trackIndex = Math.max(0, this.trackIndex - 1);
      this.caret.bi = 0;
      return true;
    });
  }

  renamePart(name) {
    this._edit(() => {
      this.track.name = String(name).trim().slice(0, 60) || this.track.name;
    });
  }

  setSound(program) {
    this._edit(() => {
      this.track.program = program;
    });
  }

  /** Keeps the frets; notes on strings that no longer exist are dropped. */
  setTuning(strings) {
    this._edit(() => {
      if (strings.length < this.track.strings.length) {
        this.track.measures = this.track.measures.map((measure) => {
          const copy = structuredClone(measure);
          for (const voice of copy.voices) for (const beat of voice) beat.notes = beat.notes.filter((n) => n.string <= strings.length);
          return copy;
        });
      }
      this.track.strings = strings.slice();
    });
  }
}

const BENDS = [
  [{ position: 0, value: 0 }, { position: 0.45, value: 2 }, { position: 1, value: 2 }],
  [{ position: 0, value: 0 }, { position: 0.45, value: 1 }, { position: 1, value: 1 }],
  [{ position: 0, value: 0 }, { position: 0.35, value: 2 }, { position: 0.6, value: 2 }, { position: 0.9, value: 0 }],
];

/** Next value of a technique: a bend goes full, half, bend and release, none. */
function cycle(name, note) {
  if (name === 'bend') {
    const now = note.bend ? BENDS.findIndex((points) => points.length === note.bend.points.length && points[1].value === note.bend.points[1].value) : -1;
    return note.bend && (now < 0 || now === BENDS.length - 1) ? null : { points: BENDS[now + 1] };
  }
  if (note[name]) return null;
  if (name === 'slide') return 'shift';
  if (name === 'harmonic') return 'natural';
  return true;
}
