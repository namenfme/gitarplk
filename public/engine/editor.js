/**
 * A small tab editor on top of the renderer.
 *
 * Caret = (measure, beat, string). Tap the tab to move it; type a fret
 * (two quick digits give 10–24), x for a dead note, Delete to clear. Arrows
 * move between beats/strings; moving right past the last beat adds a beat
 * while the measure still has room, then continues in the next measure
 * (creating one at the end). Toolbar buttons set the duration of the beat
 * under the caret and toggle techniques on the note under it.
 *
 * One part is edited at a time; the song keeps all its other tracks
 * (an imported Guitar Pro file keeps its bass, drums and keys), and parts
 * with strings - guitars and basses - can be switched to or added.
 *
 * The result is a normal model song, saved with serializeSong() as the
 * 'gplk' format.
 */

import {
  createSong, createMasterBar, createTrack, createMeasure, createBeat, createNote,
  finishSong, masterBarTicks, beatTicks, STANDARD_TUNING,
} from './model.js';
import { TabRenderer } from './renderer.js';

const TECHNIQUES = ['legato', 'slide', 'bend', 'vibrato', 'palmMute', 'dead', 'harmonic', 'tie'];
const DIGIT_WINDOW_MS = 900;

export class TabEditor {
  /**
   * @param {object} els
   * @param {HTMLElement} els.viewport
   * @param {HTMLElement} els.toolbar
   * @param {HTMLElement} [els.keypad]
   * @param {HTMLElement} [els.position]
   * @param {HTMLElement} [els.fill]
   * @param {HTMLSelectElement} [els.trackSelect] picks the part being edited
   * @param {() => void} [onChange]
   */
  constructor(els, onChange = () => {}) {
    this.els = els;
    this.onChange = onChange;
    this.duration = 8;
    this.dots = 0;
    this.caret = { mi: 0, bi: 0, string: 1 };
    this.pendingDigit = null;
    this.renderer = new TabRenderer(els.viewport, {
      onTap: (hit) => {
        this.caret = { mi: hit.mi, bi: Math.max(0, hit.bi), string: hit.string };
        this.pendingDigit = null;
        this._showCaret();
        els.viewport.focus({ preventScroll: true });
      },
    });
    this.song = null;
    this.trackIndex = 0;
    this._bind();
  }

  /** Starts a fresh song: four empty 4/4 bars. */
  newSong({ title = '', artist = '', tempo = 120, strings = STANDARD_TUNING } = {}) {
    const song = createSong({ title, artist, tempo });
    const track = createTrack({ name: 'Guitar', strings: strings.slice() });
    song.tracks.push(track);
    for (let i = 0; i < 4; i++) {
      song.masterBars.push(createMasterBar());
      track.measures.push(createMeasure(restBeats(3840, 4)));
    }
    this.load(song);
  }

  /**
   * Edits a copy of an existing song (e.g. an imported Guitar Pro file),
   * starting on `trackIndex`, or on its first part with strings.
   */
  load(song, trackIndex = 0) {
    const copy = createSong({ title: song.title, artist: song.artist, album: song.album, tempo: song.tempo });
    copy.masterBars = song.masterBars.map((mb) => createMasterBar({ ...mb, tempoChanges: (mb.tempoChanges || []).map((t) => ({ ...t })) }));
    copy.tracks = song.tracks.map((track) =>
      createTrack({
        ...track,
        strings: (track.strings || []).slice(),
        measures: track.measures.map((m) => ({ voices: JSON.parse(JSON.stringify(m.voices.length ? m.voices : [[]])) })),
      })
    );
    for (const track of copy.tracks) for (const m of track.measures) if (!m.voices[0].length) m.voices[0] = restBeats(3840, 1);
    this.song = finishSong(copy, { keepDangling: true });
    const editable = this.editableTracks;
    this.trackIndex = editable.includes(trackIndex) ? trackIndex : editable[0] ?? 0;
    if (!editable.length) this.addTrack('guitar', { commit: false });
    this.caret = { mi: 0, bi: 0, string: 1 };
    this.renderer.setSong(this.song, this.trackIndex);
    this._showCaret();
    this.onChange();
  }

  /** Indexes of the tracks this editor can write: the ones with strings. */
  get editableTracks() {
    if (!this.song) return [];
    return this.song.tracks.map((t, i) => (!t.isPercussion && t.strings && t.strings.length ? i : -1)).filter((i) => i >= 0);
  }

  selectTrack(index) {
    if (!this.editableTracks.includes(index)) return;
    this.trackIndex = index;
    this.caret = { mi: Math.min(this.caret.mi, this.song.masterBars.length - 1), bi: 0, string: 1 };
    this._commit();
  }

  /** Adds an empty guitar (standard tuning) or 4-string bass part and selects it. */
  addTrack(kind = 'guitar', { commit = true } = {}) {
    const bass = kind === 'bass';
    const count = this.song.tracks.filter((t) => (bass ? t.strings.length === 4 : t.strings.length >= 6)).length;
    const track = createTrack({
      name: `${bass ? 'Bass' : 'Guitar'}${count ? ` ${count + 1}` : ''}`,
      strings: bass ? [43, 38, 33, 28] : STANDARD_TUNING.slice(),
      program: bass ? 33 : 25,
      measures: this.song.masterBars.map((mb) => createMeasure(restBeats(masterBarTicks(mb), 1))),
    });
    this.song.tracks.push(track);
    this.trackIndex = this.song.tracks.length - 1;
    this.caret = { mi: 0, bi: 0, string: 1 };
    if (commit) this._commit();
    else finishSong(this.song, { keepDangling: true });
  }

  /** Applies tuning/tempo from the form without losing the notes (guitar parts only). */
  setTuning(strings) {
    if (!this.song || !strings || !strings.length) return;
    const track = this.track;
    if (!track || track.strings.length < 6) return;
    if (strings.length !== track.strings.length) {
      // Different string count: drop notes that no longer have a string.
      for (const m of track.measures) for (const b of m.voices[0]) b.notes = b.notes.filter((n) => n.string <= strings.length);
    }
    track.strings = strings.slice();
    this._commit();
  }

  setTempo(bpm) {
    if (this.song && bpm > 0) this.song.tempo = bpm;
  }

  get track() {
    return this.song.tracks[this.trackIndex];
  }

  get beat() {
    const voice = this.track.measures[this.caret.mi].voices[0];
    return voice[this.caret.bi];
  }

  get noteCount() {
    let n = 0;
    for (const m of this.track.measures) for (const b of m.voices[0]) n += b.notes.length;
    return n;
  }

  /* ---------------------------------------------------------------- *
   * Input
   * ---------------------------------------------------------------- */

  _bind() {
    const { viewport, toolbar, keypad } = this.els;
    viewport.addEventListener('keydown', (e) => {
      if (this.handleKey(e.key, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey })) e.preventDefault();
    });
    if (keypad) {
      keypad.addEventListener('click', (e) => {
        const button = e.target.closest('[data-key]');
        if (button) this.handleKey(button.dataset.key, {});
      });
    }
    toolbar.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button || !this.song) return;
      if (button.dataset.duration) this.setDuration(Number(button.dataset.duration));
      else if ('dot' in button.dataset) this.toggleDot();
      else if (button.dataset.tech) this.toggleTechnique(button.dataset.tech);
      else if (button.id === 'ed-add-beat') this.insertBeat();
      else if (button.id === 'ed-del-beat') this.deleteBeat();
      else if (button.id === 'ed-add-bar') this.insertMeasure();
      else if (button.id === 'ed-del-bar') this.deleteMeasure();
      else if (button.id === 'ed-add-guitar') this.addTrack('guitar');
      else if (button.id === 'ed-add-bass') this.addTrack('bass');
    });
    if (this.els.trackSelect) {
      this.els.trackSelect.addEventListener('change', () => this.selectTrack(Number(this.els.trackSelect.value)));
    }
  }

  /** @returns {boolean} whether the key was used */
  handleKey(key, { shift = false, ctrl = false } = {}) {
    if (!this.song) return false;
    if (/^[0-9]$/.test(key)) {
      this.typeDigit(Number(key));
      return true;
    }
    switch (key) {
      case 'x':
      case 'X':
        this.toggleTechnique('dead');
        return true;
      case 'Backspace':
      case 'Delete':
        if (shift) this.deleteBeat();
        else this.clearNote();
        return true;
      case 'ArrowLeft':
        this.move(-1);
        return true;
      case 'ArrowRight':
        this.move(1);
        return true;
      case 'ArrowUp':
        this.moveString(-1);
        return true;
      case 'ArrowDown':
        this.moveString(1);
        return true;
      case 'Insert':
        this.insertBeat();
        return true;
      case 'Enter':
        if (ctrl) this.insertMeasure();
        else this.move(1);
        return true;
      case '.':
        this.toggleDot();
        return true;
      case 'h': case 'H': this.toggleTechnique('legato'); return true;
      case 's': case 'S': this.toggleTechnique('slide'); return true;
      case 'b': case 'B': this.toggleTechnique('bend'); return true;
      case 'v': case 'V': this.toggleTechnique('vibrato'); return true;
      case 'p': case 'P': this.toggleTechnique('palmMute'); return true;
      case 'n': case 'N': this.toggleTechnique('harmonic'); return true;
      case 't': case 'T': this.toggleTechnique('tie'); return true;
      case '+': this.setDuration(Math.max(1, this.beat.duration / 2)); return true;
      case '-': this.setDuration(Math.min(64, this.beat.duration * 2)); return true;
      default:
        return false;
    }
  }

  typeDigit(d) {
    const now = performance.now();
    let fret = d;
    const p = this.pendingDigit;
    if (p && now - p.at < DIGIT_WINDOW_MS && p.mi === this.caret.mi && p.bi === this.caret.bi && p.string === this.caret.string) {
      const combined = p.value * 10 + d;
      if (combined <= 24) fret = combined;
    }
    this.pendingDigit = fret < 3 && fret === d ? { value: d, at: now, ...this.caret } : null;
    this.setFret(fret);
  }

  setFret(fret) {
    const beat = this.beat;
    let note = beat.notes.find((n) => n.string === this.caret.string);
    if (!note) {
      note = createNote(this.caret.string, fret);
      beat.notes.push(note);
    } else {
      note.fret = fret;
      delete note.dead;
      delete note.tie;
    }
    this._commit();
  }

  clearNote() {
    const beat = this.beat;
    beat.notes = beat.notes.filter((n) => n.string !== this.caret.string);
    this.pendingDigit = null;
    this._commit();
  }

  toggleTechnique(name) {
    if (!TECHNIQUES.includes(name)) return;
    const beat = this.beat;
    let note = beat.notes.find((n) => n.string === this.caret.string);
    if (!note) {
      if (name !== 'dead' && name !== 'tie') return this._flash();
      note = createNote(this.caret.string, 0);
      beat.notes.push(note);
      note[name] = true;
      return this._commit();
    }
    if (name === 'slide') {
      if (note.slide) delete note.slide;
      else note.slide = 'shift';
    } else if (name === 'bend') {
      if (note.bend) delete note.bend;
      else note.bend = { points: [{ position: 0, value: 0 }, { position: 0.5, value: 2 }, { position: 1, value: 2 }] };
    } else if (name === 'harmonic') {
      if (note.harmonic) delete note.harmonic;
      else note.harmonic = 'natural';
    } else if (note[name]) {
      delete note[name];
    } else {
      note[name] = true;
    }
    this._commit();
  }

  setDuration(duration) {
    this.duration = duration;
    this.beat.duration = duration;
    this.beat.dots = Math.min(this.beat.dots, duration >= 64 ? 0 : this.beat.dots);
    this._commit();
  }

  toggleDot() {
    this.beat.dots = this.beat.dots ? 0 : 1;
    this.dots = this.beat.dots;
    this._commit();
  }

  /* ---------------------------------------------------------------- *
   * Navigation and structure
   * ---------------------------------------------------------------- */

  move(delta) {
    this.pendingDigit = null;
    const measures = this.track.measures;
    let { mi, bi } = this.caret;
    if (delta > 0) {
      const voice = measures[mi].voices[0];
      if (bi + 1 < voice.length) bi++;
      else if (this._remaining(mi) >= beatTicks({ duration: this.duration, dots: 0 })) {
        voice.push(createBeat({ duration: this.duration }));
        bi++;
        this.caret = { ...this.caret, mi, bi };
        return this._commit();
      } else if (mi + 1 < measures.length) {
        mi++;
        bi = 0;
      } else {
        this.insertMeasure();
        return;
      }
    } else if (bi > 0) {
      bi--;
    } else if (mi > 0) {
      mi--;
      bi = measures[mi].voices[0].length - 1;
    }
    this.caret = { ...this.caret, mi, bi };
    this._showCaret(true);
  }

  moveString(delta) {
    this.pendingDigit = null;
    const count = this.track.strings.length;
    this.caret.string = Math.min(count, Math.max(1, this.caret.string + delta));
    this._showCaret();
  }

  insertBeat() {
    const voice = this.track.measures[this.caret.mi].voices[0];
    voice.splice(this.caret.bi + 1, 0, createBeat({ duration: this.duration }));
    this.caret.bi++;
    this._commit();
  }

  deleteBeat() {
    const voice = this.track.measures[this.caret.mi].voices[0];
    if (voice.length <= 1) {
      voice[0] = restBeats(masterBarTicks(this.song.masterBars[this.caret.mi]), 1)[0];
    } else {
      voice.splice(this.caret.bi, 1);
      this.caret.bi = Math.min(this.caret.bi, voice.length - 1);
    }
    this._commit();
  }

  insertMeasure() {
    const mi = this.caret.mi;
    const mb = this.song.masterBars[mi];
    this.song.masterBars.splice(mi + 1, 0, createMasterBar({ timeSignature: mb.timeSignature.slice() }));
    // Every part gets the new bar: the master bars are shared.
    for (const track of this.song.tracks) {
      track.measures.splice(mi + 1, 0, createMeasure(restBeats(masterBarTicks(mb), track === this.track ? 4 : 1)));
    }
    this.caret = { ...this.caret, mi: mi + 1, bi: 0 };
    this._commit();
  }

  deleteMeasure() {
    if (this.song.masterBars.length <= 1) {
      this.track.measures[0] = createMeasure(restBeats(3840, 4));
    } else {
      this.song.masterBars.splice(this.caret.mi, 1);
      for (const track of this.song.tracks) track.measures.splice(this.caret.mi, 1);
      this.caret.mi = Math.min(this.caret.mi, this.song.masterBars.length - 1);
      this.caret.bi = 0;
    }
    this._commit();
  }

  _remaining(mi) {
    const used = this.track.measures[mi].voices[0].reduce((sum, b) => sum + beatTicks(b), 0);
    return masterBarTicks(this.song.masterBars[mi]) - used;
  }

  /* ---------------------------------------------------------------- *
   * Output
   * ---------------------------------------------------------------- */

  _commit() {
    finishSong(this.song, { keepDangling: true });
    const top = this.els.viewport.scrollTop;
    this.renderer.setSong(this.song, this.trackIndex);
    this.els.viewport.scrollTop = top;
    this._showCaret(true);
    this.onChange();
  }

  _showCaret(scroll = false) {
    if (!this.song) return;
    const { mi, bi, string } = this.caret;
    this.renderer.setCaret(mi, bi, string);
    this.renderer.setCursor(mi, bi, 0);
    if (scroll) this.renderer.scrollToMeasure(mi, { smooth: false });
    this._updateStatus();
  }

  _updateStatus() {
    const { position, fill, toolbar, trackSelect } = this.els;
    const beat = this.beat;
    if (trackSelect) {
      const options = this.editableTracks.map((i) => [String(i), this.song.tracks[i].name || `Track ${i + 1}`]);
      const current = [...trackSelect.options].map((o) => [o.value, o.textContent]);
      if (JSON.stringify(options) !== JSON.stringify(current)) {
        trackSelect.innerHTML = '';
        for (const [value, label] of options) trackSelect.add(new Option(label, value));
      }
      trackSelect.value = String(this.trackIndex);
    }
    if (position) position.textContent = `Bar ${this.caret.mi + 1}, beat ${this.caret.bi + 1}, string ${this.caret.string}`;
    if (fill) {
      const remaining = this._remaining(this.caret.mi);
      fill.textContent = remaining === 0 ? 'Bar full' : remaining > 0 ? `${formatTicks(remaining)} left in bar` : `Bar overfull by ${formatTicks(-remaining)}`;
      fill.dataset.state = remaining === 0 ? 'full' : remaining > 0 ? 'open' : 'over';
    }
    if (toolbar && beat) {
      toolbar.querySelectorAll('[data-duration]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.duration) === beat.duration)));
      const dot = toolbar.querySelector('[data-dot]');
      if (dot) dot.setAttribute('aria-pressed', String(Boolean(beat.dots)));
      const note = beat.notes.find((n) => n.string === this.caret.string);
      toolbar.querySelectorAll('[data-tech]').forEach((b) => {
        const t = b.dataset.tech;
        b.setAttribute('aria-pressed', String(Boolean(note && note[t])));
      });
    }
  }

  _flash() {
    this.renderer.caret.classList.remove('flash');
    void this.renderer.caret.offsetWidth;
    this.renderer.caret.classList.add('flash');
  }
}

/** Rests filling `ticks` with `count` equal beats (falls back to fewer). */
function restBeats(ticks, count) {
  const each = ticks / count;
  const duration = 3840 / each;
  if ([1, 2, 4, 8, 16, 32].includes(duration)) return Array.from({ length: count }, () => createBeat({ duration }));
  return [createBeat({ duration: 1 })];
}

function formatTicks(ticks) {
  const names = [[3840, 'whole'], [1920, 'half'], [960, 'quarter'], [480, 'eighth'], [240, '16th'], [120, '32nd']];
  for (const [t, name] of names) if (ticks % t === 0) return `${ticks / t} ${name}${ticks / t > 1 ? 's' : ''}`;
  return `${ticks} ticks`;
}
