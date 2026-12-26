/**
 * The player: keeps the sheet and the sound engine on the same moment of the
 * song and holds everything the listener can set.
 *
 *   load(song)            lays the sheet out and hands the music to the engine
 *   play / pause / stop   play() must run inside a tap, click or key press
 *   seek, stepBar         move; the music goes on if it was playing
 *   speed, shift          25–200 %, ±12 semitones, while playing
 *   setLoop({ from, to }) repeats bars without a gap
 *   mute, solo, volume    per track
 *
 * Listen with on('state' | 'position' | 'options' | 'loop' | 'tracks' |
 * 'count' | 'ended' | 'error' | 'song').
 */

import { buildTape, buildTimeline, fileGain, locate, loopSpan, pulse, timeOfMasterBar } from './tape.js';
import { defaultTrack, soundOf, toneOf } from './instruments.js';
import { packsFor } from './sound/engine.js';

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 2;
export const MAX_SHIFT = 12;

export class Player {
  /**
   * @param {{ sheet: import('./sheet/sheet.js').Sheet, engine: import('./sound/engine.js').SoundEngine, follow?: boolean }} parts
   *   follow: scroll the page with the music (default) or leave it alone
   */
  constructor({ sheet, engine, follow = true }) {
    this.sheet = sheet;
    this.engine = engine;
    this.follow = follow;
    this.song = null;
    this.timeline = null;
    this.trackIndex = 0;
    this.state = 'empty'; // empty | ready | loading | playing | paused
    this.position = 0; // song seconds at 100 % speed
    this.speed = 1;
    this.shift = 0;
    this.metronome = false;
    this.countIn = false;
    this.loop = null; // { from, to } bars as written, inclusive
    this.muted = new Set();
    this.soloed = new Set();
    this.volumes = new Map();
    this.tones = new Map();
    this._listeners = new Map();
    this._ticket = 0;
    this._followFrom = 0;
    this._line = -1;
    this._frame = this._frame.bind(this);

    engine.on('count', (message) => this._emit('count', message));
    engine.on('ended', () => this._ended());
    engine.on('error', (error) => {
      this.pause();
      this._emit('error', error);
    });
    // Another app took the sound (a call, an alarm): show it as paused.
    engine.on('device', (state) => {
      if (state === 'interrupted' && this.state === 'playing') this.pause();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.state === 'playing') this._stayAwake();
    });
  }

  on(name, handler) {
    if (!this._listeners.has(name)) this._listeners.set(name, new Set());
    this._listeners.get(name).add(handler);
    return () => this._listeners.get(name).delete(handler);
  }

  _emit(name, payload) {
    for (const handler of this._listeners.get(name) || []) handler(payload);
  }

  _setState(state) {
    if (this.state === state) return;
    this.state = state;
    this._emit('state', state);
  }

  /* ---------------------------------------------------------------- *
   * The song
   * ---------------------------------------------------------------- */

  /**
   * @param {object} song finished song (see model.js)
   * @param {{ show?: number, tones?: Object<number, string> }} [options]
   *   show: the part on the sheet first; tones: amp sound per electric guitar
   */
  load(song, { show, tones = {} } = {}) {
    this._halt();
    this.song = song;
    this.trackIndex = show ?? defaultTrack(song);
    this.muted.clear();
    this.soloed.clear();
    this.volumes.clear();
    this.tones = new Map(Object.entries(tones).map(([index, tone]) => [Number(index), tone]));
    this.loop = null;
    this.position = 0;
    this.speed = 1;
    this.shift = 0;
    this._line = -1;
    this.sheet.setSong(song, this.trackIndex);
    this._compose();
    this._setState('ready');
    this._show(0);
    this._emit('song', song);
    this._emit('loop', null);
    this._emit('options', this.options);
  }

  /**
   * The open song was edited: same place, same mix. The engine gets the new
   * music when it is played next, so notes tried out by hand ring on.
   */
  update() {
    if (!this.song) return;
    if (this.playing) this.pause();
    this.timeline = buildTimeline(this.song);
    this._stale = true;
    if (this._sounds !== this._listSounds()) this._compose();
    this.sheet.relayout();
    this.position = Math.min(this.position, this.duration);
    if (this.loop) this.setLoop(this.loop);
    this._emit('song', this.song);
    this._show(this.position);
  }

  _listSounds() {
    return this.song.tracks.map((track, i) => soundOf(track) + this.trackTone(i)).join();
  }

  _compose() {
    this._stale = false;
    this._sounds = this._listSounds();
    this.timeline = buildTimeline(this.song);
    const tape = buildTape(this.song, this.timeline, { tones: Object.fromEntries(this.tones) });
    this.packs = packsFor(tape.tracks.map((t) => t.sound));
    this.engine.setSong(tape);
    this.engine.setSpeed(this.speed);
    this.engine.setShift(this.shift);
    this._mix();
    this.engine.load(this.packs).catch(() => {}); // play() reports it if it matters
  }

  unload() {
    this._halt();
    this.song = null;
    this.timeline = null;
    this.loop = null;
    this.sheet.setSong(null);
    this._setState('empty');
  }

  get duration() {
    return this.timeline ? this.timeline.duration : 0;
  }

  get options() {
    return { speed: this.speed, shift: this.shift, metronome: this.metronome, countIn: this.countIn, zoom: this.sheet.zoom };
  }

  /* ---------------------------------------------------------------- *
   * Tracks
   * ---------------------------------------------------------------- */

  /** Puts another part on the sheet. The sound does not change. */
  showTrack(index) {
    if (!this.song || !this.song.tracks[index] || index === this.trackIndex) return;
    this.trackIndex = index;
    this.sheet.setTrack(index);
    this._show(this.currentTime);
    this._emit('tracks');
  }

  setMuted(index, muted) {
    this.muted[muted ? 'add' : 'delete'](index);
    this._mix();
    this._emit('tracks');
  }

  setSolo(index, solo) {
    this.soloed[solo ? 'add' : 'delete'](index);
    this._mix();
    this._emit('tracks');
  }

  /** Whether a track is heard with the current mute and solo buttons. */
  isAudible(index) {
    return this.soloed.size ? this.soloed.has(index) : !this.muted.has(index);
  }

  /** Track fader: 1 is the level written in the file, 0..1.5. */
  setTrackVolume(index, value) {
    this.volumes.set(index, value);
    this._mix();
    this._emit('tracks');
  }

  trackVolume(index) {
    return this.volumes.get(index) ?? 1;
  }

  /** Amp sound of an electric guitar: clean, crunch or drive. */
  setTrackTone(index, tone) {
    this.tones.set(index, tone);
    this.engine.setTrack(index, { tone });
    this._emit('tracks');
  }

  trackTone(index) {
    return this.tones.get(index) ?? toneOf(this.song.tracks[index]);
  }

  _mix() {
    this.song.tracks.forEach((track, index) => {
      this.engine.setTrack(index, { gain: fileGain(track) * this.trackVolume(index), on: this.isAudible(index) });
    });
  }

  /* ---------------------------------------------------------------- *
   * Transport
   * ---------------------------------------------------------------- */

  get playing() {
    return this.state === 'playing';
  }

  /** Song time: what is heard now while playing, else where play starts. */
  get currentTime() {
    if (this.state !== 'playing') return this.position;
    const heard = this.engine.position;
    return heard === null ? this.position : Math.max(0, Math.min(this.duration, heard));
  }

  async play() {
    if (!this.song || this.state === 'playing' || this.state === 'loading') return;
    const ticket = ++this._ticket;
    const opened = this.engine.open(); // synchronously, inside the gesture
    if (this._stale) this._compose();
    // Say "loading" only when it takes long enough to notice.
    const before = this.state;
    const slow = setTimeout(() => ticket === this._ticket && this._setState('loading'), 120);
    try {
      await opened;
      await this.engine.supply(this.packs);
      await this.engine.context.resume();
    } catch (error) {
      clearTimeout(slow);
      if (ticket !== this._ticket) return;
      this._setState(before);
      this._emit('error', error);
      return;
    }
    clearTimeout(slow);
    if (ticket !== this._ticket || !this.song) return;

    let start = this.position >= this.duration - 0.02 ? 0 : this.position;
    const span = this._span();
    if (span && (start < span.start - 1e-3 || start >= span.end - 1e-3)) start = span.start;
    this.position = start;
    this.engine.setLoop(span);
    this.engine.play(start, this.countIn ? this._countIn(start) : null);
    this._setState('playing');
    this._followFrom = 0;
    this._line = -1;
    this._stayAwake();
    cancelAnimationFrame(this._raf);
    this._raf = requestAnimationFrame(this._frame);
  }

  /** One bar of clicks at the tempo of the bar the music starts in. */
  _countIn(at) {
    const place = locate(this.song, this.timeline, this.trackIndex, at);
    const bar = this.timeline.bars[place.barIndex];
    const [beats, ticks] = pulse(this.song.masterBars[place.masterIndex].timeSignature);
    return { beats, seconds: (bar.duration * ticks) / bar.ticks / this.speed };
  }

  pause() {
    if (this.state === 'loading') {
      this._ticket++;
      this._setState(this.position > 0 ? 'paused' : 'ready');
      return;
    }
    if (this.state !== 'playing') return;
    this.position = this.currentTime;
    this._halt();
    this._setState('paused');
    this._show(this.position);
  }

  toggle() {
    if (this.state === 'playing' || this.state === 'loading') this.pause();
    else this.play();
  }

  /** Stops and goes back to the start of the loop or of the song. */
  stop() {
    if (!this.song) return;
    this._halt();
    const span = this._span();
    this.position = span ? span.start : 0;
    this._setState('ready');
    this._show(this.position);
    if (this.follow) this.sheet.scrollToBar(this.barAt(this.position), { force: true });
  }

  _halt() {
    this._ticket++;
    if (this.state === 'playing') this.engine.stop();
    cancelAnimationFrame(this._raf);
    this._rest();
  }

  /** The last note was played; it rings out while the cursor goes home. */
  _ended() {
    if (this.state !== 'playing') return;
    cancelAnimationFrame(this._raf);
    this._rest();
    this.position = 0;
    this._setState('ready');
    this._show(0);
    this._emit('ended');
  }

  /** Jumps to a song time. Outside the loop, the loop is given up. */
  seek(time) {
    if (!this.song) return;
    const at = Math.max(0, Math.min(this.duration - 1e-3, time));
    const span = this._span();
    if (span && (at < span.start - 1e-3 || at >= span.end)) this.setLoop(null);
    this.position = at;
    if (this.state === 'playing') this.engine.seek(at);
    else if (this.state === 'ready' && at > 0) this._setState('paused');
    this._followFrom = 0;
    this._show(at);
    if (this.follow) this.sheet.scrollToBar(this.barAt(at));
  }

  /** Jumps to a place on the sheet: `tick` ticks into bar `mi`. */
  seekTo(mi, tick = 0) {
    if (this.song) this.seek(this._timeAt(mi, tick));
  }

  /** Moves the cursor of a silent player, without scrolling. */
  placeAt(mi, tick = 0) {
    if (!this.song || this.playing) return;
    this.position = this._timeAt(mi, tick);
    this._show(this.position);
  }

  /** Song time of a place on the sheet, in the pass nearest to now. */
  _timeAt(mi, tick) {
    const start = timeOfMasterBar(this.timeline, mi, this.currentTime - 0.5);
    const bar = this.timeline.bars.find((b) => Math.abs(b.time - start) < 1e-6) || this.timeline.bars[0];
    return start + (bar.ticks ? (bar.duration * tick) / bar.ticks : 0);
  }

  /** Moves by whole bars in playing order. */
  stepBar(delta) {
    if (!this.timeline) return;
    const now = this.currentTime;
    const { bars } = this.timeline;
    const { barIndex } = locate(this.song, this.timeline, this.trackIndex, now + 1e-3);
    // Going back from the middle of a bar lands on its start first.
    const inside = delta < 0 && now - bars[barIndex].time > 0.35 * bars[barIndex].duration;
    this.seek(bars[Math.max(0, Math.min(bars.length - 1, barIndex + delta + (inside ? 1 : 0)))].time);
  }

  /** Bar as written that is playing at a song time. */
  barAt(time = this.currentTime) {
    const place = this.timeline && locate(this.song, this.timeline, this.trackIndex, time);
    return place ? place.masterIndex : 0;
  }

  /* ---------------------------------------------------------------- *
   * Settings
   * ---------------------------------------------------------------- */

  setSpeed(speed) {
    const next = Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed)) * 100) / 100;
    if (next !== this.speed) {
      this.speed = next;
      this.engine.setSpeed(next);
      this._emit('options', this.options);
    }
    return next;
  }

  /** Transposes everything but the drums by semitones. */
  setShift(semitones) {
    this.shift = Math.round(Math.min(MAX_SHIFT, Math.max(-MAX_SHIFT, semitones)));
    this.engine.setShift(this.shift);
    this._emit('options', this.options);
  }

  setMetronome(on) {
    this.metronome = Boolean(on);
    this.engine.setMetronome(this.metronome);
    this._emit('options', this.options);
  }

  setCountIn(on) {
    this.countIn = Boolean(on);
    this._emit('options', this.options);
  }

  setZoom(zoom) {
    this.sheet.setZoom(zoom);
    this._emit('options', this.options);
  }

  /* ---------------------------------------------------------------- *
   * Loop
   * ---------------------------------------------------------------- */

  /** Repeats bars a..b (in any order); null ends the loop. */
  setLoop(range) {
    if (!this.song) return;
    const last = this.song.masterBars.length - 1;
    const clamp = (mi) => Math.max(0, Math.min(last, mi));
    this.loop = range ? { from: clamp(Math.min(range.from, range.to)), to: clamp(Math.max(range.from, range.to)) } : null;
    this.sheet.setSelection(this.loop);
    const span = this._span();
    if (this.state === 'playing') {
      const now = this.currentTime;
      this.engine.setLoop(span);
      if (span && (now < span.start - 1e-3 || now >= span.end)) {
        this.position = span.start;
        this.engine.seek(span.start);
      }
    } else if (span && (this.position < span.start - 1e-3 || this.position >= span.end - 1e-3)) {
      this.position = span.start;
      if (this.state === 'ready' && span.start > 0) this._setState('paused');
      this._show(this.position);
    }
    this._emit('loop', this.loop);
  }

  toggleLoop() {
    const mi = this.barAt();
    this.setLoop(this.loop ? null : { from: mi, to: mi });
  }

  /** Loop in song seconds, or null. */
  _span() {
    return this.loop && this.timeline ? loopSpan(this.timeline, this.loop.from, this.loop.to, this.currentTime) : null;
  }

  get loopTimes() {
    return this._span();
  }

  /* ---------------------------------------------------------------- *
   * Following the music
   * ---------------------------------------------------------------- */

  /** The reader scrolls by hand: leave the page alone for a while. */
  letRead(ms = 3500) {
    this.sheet.stopScroll();
    this._followFrom = performance.now() + ms;
  }

  _frame() {
    if (this.state !== 'playing') return;
    this._show(this.currentTime, true);
    this._raf = requestAnimationFrame(this._frame);
  }

  _show(time, follow = false) {
    if (!this.timeline) return;
    const place = locate(this.song, this.timeline, this.trackIndex, time);
    if (!place) return;
    this.sheet.setCursor(place.masterIndex, place.local);
    if (follow && this.follow && performance.now() > this._followFrom) {
      const bar = this.sheet.page && this.sheet.page.bars[place.masterIndex];
      if (bar && bar.system !== this._line) {
        this._line = bar.system;
        this.sheet.scrollToBar(place.masterIndex);
      }
    }
    this._emit('position', { time, duration: this.duration, ...place });
  }

  /* ---------------------------------------------------------------- *
   * Keep the screen on while playing
   * ---------------------------------------------------------------- */

  async _stayAwake() {
    if (!('wakeLock' in navigator) || this._lock) return;
    try {
      this._lock = await navigator.wakeLock.request('screen');
      this._lock.addEventListener('release', () => {
        this._lock = null;
      });
      if (this.state !== 'playing') this._rest();
    } catch {
      this._lock = null; // refused, for example on low battery
    }
  }

  _rest() {
    if (this._lock) this._lock.release().catch(() => {});
    this._lock = null;
  }
}

