/**
 * Player: ties the model, the renderer, the scheduler and the synth together.
 *
 *   load(song)          builds the timeline and events, renders the tab
 *   play/pause/stop     transport; play() must run inside a user gesture
 *   seek / measures     click a note to play from it, ←/→ by measure
 *   speed 25–150 %      applied on the fly, pitch unchanged
 *   selection + loop    measures A–B, repeated seamlessly
 *   metronome, count-in clicks from the same scheduler as the notes
 *
 * UI code listens with on('state' | 'position' | 'selection' | 'options').
 * The cursor follows the audio clock (minus output latency), so what is
 * highlighted is what is heard.
 */

import { buildTimeline } from './model.js';
import { buildNoteEvents, buildClickEvents, locate, timeOfMasterBar, loopSpan } from './playback.js';
import { Scheduler, createTicker } from './scheduler.js';
import { instrumentOf } from './instruments.js';

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 1.5;

/** The part shown when a song opens: the first guitar, else the first part with notes. */
export function defaultTrack(song, indexes = song.tracks.map((_, i) => i)) {
  const hasNotes = (i) => song.tracks[i].measures.some((m) => m.voices.some((v) => v.some((b) => b.notes.length)));
  const guitars = indexes.filter((i) => ['electric', 'acoustic'].includes(instrumentOf(song.tracks[i]).kind));
  return guitars.find(hasNotes) ?? guitars[0] ?? indexes.find(hasNotes) ?? indexes[0] ?? 0;
}

export class Player {
  /**
   * @param {object} deps
   * @param {import('./renderer.js').TabRenderer} deps.renderer
   * @param {import('./audio.js').BandAudio} deps.audio
   */
  constructor({ renderer, audio }) {
    this.renderer = renderer;
    this.audio = audio;
    this.song = null;
    this.timeline = null;
    this.trackIndex = 0;
    this.audibleTracks = [];
    this.muted = new Set();
    this.soloed = new Set();
    this.state = 'empty'; // empty | ready | loading | playing | paused
    this.position = 0; // song seconds (at 100 % speed)
    this.speed = 1;
    this.metronome = false;
    this.countIn = false;
    this.loopEnabled = false;
    this.selection = null; // { from, to } master bar indices
    this.autoScroll = true;
    this._listeners = new Map();
    this._lastMeasure = -1;
    this._userScrollUntil = 0;
    this._wakeLock = null;

    this.scheduler = new Scheduler({
      clock: () => this.audio.currentTime,
      onEvent: (event, when, speed) => {
        if (event.type === 'click') this.audio.click(when, event.accent);
        else this.audio.play(event, when, speed);
      },
      onLoop: () => this.audio && this._emit('loop'),
    });
    this.ticker = createTicker(() => this.scheduler.pump());
    this._frame = this._frame.bind(this);

    const markUserScroll = () => {
      this._userScrollUntil = performance.now() + 2500;
    };
    for (const type of ['wheel', 'touchmove']) renderer.viewport.addEventListener(type, markUserScroll, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.state === 'playing') this._requestWakeLock();
    });
  }

  /* ---------------------------------------------------------------- *
   * Events
   * ---------------------------------------------------------------- */

  on(name, handler) {
    if (!this._listeners.has(name)) this._listeners.set(name, new Set());
    this._listeners.get(name).add(handler);
    return () => this._listeners.get(name).delete(handler);
  }

  _emit(name, payload) {
    const set = this._listeners.get(name);
    if (set) for (const handler of set) handler(payload);
  }

  _setState(state) {
    if (this.state === state) return;
    this.state = state;
    this._emit('state', state);
  }

  /* ---------------------------------------------------------------- *
   * Loading
   * ---------------------------------------------------------------- */

  /**
   * @param {object} song finished song
   * @param {object} [options]
   * @param {number[]} [options.tracks] indexes of tracks to play (default: all)
   * @param {number} [options.show] track shown first (default: the first guitar)
   * @param {Object<number,string>} [options.tones] amp tone per electric guitar track
   */
  load(song, { tracks, show, tones } = {}) {
    this.stop({ silent: true });
    this.song = song;
    this.timeline = buildTimeline(song);
    this.audibleTracks = tracks && tracks.length ? tracks : song.tracks.map((_, i) => i);
    this.audio.prepare(song, { tones });
    this.trackIndex = show ?? defaultTrack(song, this.audibleTracks);
    this.muted.clear();
    this.soloed.clear();
    this.selection = null;
    this.loopEnabled = false;
    this.position = 0;
    this._lastMeasure = -1;
    this._rebuildEvents();
    this.renderer.setSong(song, this.trackIndex);
    this.renderer.viewport.scrollTop = 0;
    this._applyTrackGains();
    this._setState('ready');
    this._showPosition(0);
    this._emit('selection', this.selection);
    this._emit('options', this.options);
  }

  unload() {
    this.stop({ silent: true });
    this.song = null;
    this.timeline = null;
    this.renderer.setSong(null);
    this._setState('empty');
  }

  get duration() {
    return this.timeline ? this.timeline.duration : 0;
  }

  get options() {
    return {
      speed: this.speed,
      metronome: this.metronome,
      countIn: this.countIn,
      loop: this.loopEnabled,
      zoom: this.renderer.zoom,
      tone: this.song ? this.audio.trackTone(this.trackIndex) : 'clean',
    };
  }

  _rebuildEvents() {
    if (!this.song) return;
    const notes = buildNoteEvents(this.song, this.timeline, this.audibleTracks);
    const events = this.metronome ? notes.concat(buildClickEvents(this.song, this.timeline)) : notes;
    events.sort((a, b) => a.time - b.time);
    this.scheduler.setEvents(events, this.timeline.duration);
    this.noteEventCount = notes.length;
  }

  /* ---------------------------------------------------------------- *
   * Tracks (mixer)
   * ---------------------------------------------------------------- */

  showTrack(index) {
    if (!this.song || !this.song.tracks[index]) return;
    this.trackIndex = index;
    this.renderer.setTrack(index);
    this._showPosition(this.currentTime);
    this._emit('tracks');
  }

  setMuted(index, muted) {
    if (muted) this.muted.add(index);
    else this.muted.delete(index);
    this._applyTrackGains();
    this._emit('tracks');
  }

  setSolo(index, solo) {
    if (solo) this.soloed.add(index);
    else this.soloed.delete(index);
    this._applyTrackGains();
    this._emit('tracks');
  }

  _applyTrackGains() {
    for (const index of this.audibleTracks) this.audio.setTrackGain(index, this.isAudible(index) ? 1 : 0);
  }

  /** Amp tone of one electric guitar part. */
  setTrackTone(index, tone) {
    this.audio.setTrackTone(index, tone);
    this._emit('tracks');
    this._emit('options', this.options);
  }

  /** Amp tone of the shown part (or of every electric part if a non-guitar is shown). */
  setTone(tone) {
    if (!this.song) return;
    const electric = this.audibleTracks.filter((i) => instrumentOf(this.song.tracks[i]).sound === 'electric');
    const targets = electric.includes(this.trackIndex) ? [this.trackIndex] : electric;
    for (const index of targets) this.audio.setTrackTone(index, tone);
    this._emit('tracks');
    this._emit('options', this.options);
  }

  /** Track fader, 0..1.5 (1 = the file's own mix). */
  setTrackVolume(index, volume) {
    this.audio.setTrackVolume(index, volume);
    this._emit('tracks');
  }

  trackVolume(index) {
    return this.audio.trackVolume(index);
  }

  trackTone(index) {
    return this.audio.trackTone(index);
  }

  /** Whether a track is heard with the current mute / solo settings. */
  isAudible(index) {
    return this.soloed.size ? this.soloed.has(index) : !this.muted.has(index);
  }

  /* ---------------------------------------------------------------- *
   * Transport
   * ---------------------------------------------------------------- */

  get playing() {
    return this.state === 'playing';
  }

  /** Current song time: live while playing, else the stored position. */
  get currentTime() {
    if (this.state !== 'playing') return this.position;
    const t = this.scheduler.songTimeAt(this.audio.currentTime - this.audio.outputLatency);
    return Math.max(0, Math.min(this.duration, t));
  }

  /** Starts playback. Call from a click/tap/key handler (iOS needs it). */
  async play() {
    if (!this.song || this.state === 'playing' || this.state === 'loading') return;
    this.audio.unlock();
    if (!this.audio.ready) {
      this._setState('loading');
      try {
        await this.audio.load();
      } catch (error) {
        this._setState('paused');
        this._emit('error', error);
        return;
      }
    }
    if (!this.song) return;
    await this.audio.context.resume().catch(() => {});

    let start = this.position >= this.duration - 0.01 ? 0 : this.position;
    if (this.loopEnabled && this.selection) {
      const span = this._loopSpan();
      if (start < span.start - 1e-6 || start >= span.end - 1e-6) start = span.start;
    }

    let delay = 0.06;
    if (this.countIn) delay += this._scheduleCountIn(start, this.audio.currentTime + 0.06);

    this.scheduler.setLoop(this.loopEnabled && this.selection ? this._loopSpan() : null);
    this.scheduler.start(start, { speed: this.speed, delay });
    this.ticker.start();
    this._setState('playing');
    this._requestWakeLock();
    cancelAnimationFrame(this._raf);
    this._raf = requestAnimationFrame(this._frame);
  }

  /** One bar of clicks before the music; returns its length in seconds. */
  _scheduleCountIn(songTime, at) {
    const loc = locate(this.song, this.timeline, this.trackIndex, songTime);
    const mb = this.song.masterBars[loc ? loc.masterIndex : 0];
    const [num, den] = mb.timeSignature;
    const bar = this.timeline.bars[loc ? loc.barIndex : 0];
    const beatSeconds = (bar.duration / num) / this.speed;
    const beats = den === 8 && num % 3 === 0 && num > 3 ? num / 3 : num;
    const step = (bar.duration / beats) / this.speed;
    for (let i = 0; i < beats; i++) this.audio.click(at + i * step, i === 0);
    return beats * step || beatSeconds * num;
  }

  pause() {
    if (this.state !== 'playing') return;
    this.position = this.currentTime;
    this._halt();
    this._setState('paused');
    this._showPosition(this.position);
  }

  toggle() {
    if (this.state === 'playing') this.pause();
    else this.play();
  }

  /** Stops and rewinds to the loop start (if looping) or the beginning. */
  stop({ silent = false } = {}) {
    this._halt();
    this.position = this.loopEnabled && this.selection && this.timeline ? this._loopSpan().start : 0;
    if (!silent && this.song) {
      this._setState('ready');
      this._showPosition(this.position);
      this.renderer.scrollToMeasure(this._measureAt(this.position), { force: true });
    }
  }

  _halt() {
    this.scheduler.stop();
    this.ticker.stop();
    this.audio.silence();
    cancelAnimationFrame(this._raf);
    this._releaseWakeLock();
  }

  /** Jumps to a song time; keeps playing if playing. */
  seek(time) {
    if (!this.song) return;
    const t = Math.max(0, Math.min(this.duration - 1e-3, time));
    if (this.state === 'playing') {
      this.audio.silence();
      if (this.loopEnabled && this.selection) {
        const span = this._loopSpan();
        if (t < span.start || t >= span.end) {
          this.loopEnabled = false;
          this.scheduler.setLoop(null);
          this._emit('options', this.options);
        }
      }
      this.scheduler.start(t, { speed: this.speed, delay: 0.04 });
    } else {
      this.position = t;
      if (this.state === 'ready' && t > 0) this._setState('paused');
    }
    this._showPosition(t);
    this.renderer.scrollToMeasure(this._measureAt(t));
  }

  /** Plays from a beat (a click on a note). */
  playFrom(masterIndex, beatIndex = 0) {
    const time = this._timeOfBeat(masterIndex, beatIndex);
    if (this.state === 'playing') this.seek(time);
    else {
      this.position = time;
      this._showPosition(time);
      this.play();
    }
  }

  seekToBeat(masterIndex, beatIndex = 0) {
    this.seek(this._timeOfBeat(masterIndex, beatIndex));
  }

  _timeOfBeat(masterIndex, beatIndex) {
    const barTime = timeOfMasterBar(this.timeline, masterIndex, this.currentTime - 0.5);
    const bar = this.timeline.bars.find((b) => Math.abs(b.time - barTime) < 1e-6) || this.timeline.bars[0];
    const voice = this.song.tracks[this.trackIndex].measures[masterIndex].voices[0] || [];
    const beat = voice[beatIndex];
    if (!beat || !bar.ticks) return barTime;
    return barTime + (bar.duration * beat.start) / bar.ticks;
  }

  /** Moves by whole measures (←/→, swipes). */
  stepMeasure(delta) {
    if (!this.timeline) return;
    const loc = locate(this.song, this.timeline, this.trackIndex, this.currentTime + 1e-4);
    const bars = this.timeline.bars;
    let index = loc ? loc.barIndex : 0;
    // Going back from the middle of a bar lands on its start first.
    if (delta < 0 && loc && this.currentTime - bars[index].time > 0.35 * bars[index].duration) delta += 1;
    index = Math.max(0, Math.min(bars.length - 1, index + delta));
    this.seek(bars[index].time);
  }

  setSpeed(speed) {
    const s = Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed)) * 100) / 100;
    this.speed = s;
    if (this.state === 'playing') this.scheduler.setSpeed(s);
    this._emit('options', this.options);
    return s;
  }

  setMetronome(on) {
    this.metronome = Boolean(on);
    this._rebuildEvents();
    this._emit('options', this.options);
  }

  setCountIn(on) {
    this.countIn = Boolean(on);
    this._emit('options', this.options);
  }

  setZoom(zoom) {
    const z = this.renderer.setZoom(zoom);
    this._showPosition(this.currentTime);
    this._emit('options', this.options);
    return z;
  }

  /* ---------------------------------------------------------------- *
   * Selection and loop
   * ---------------------------------------------------------------- */

  /** Selects master bars a..b (any order) and turns the loop on. */
  select(a, b = a) {
    if (!this.song) return;
    const last = this.song.masterBars.length - 1;
    const from = Math.max(0, Math.min(a, b, last));
    const to = Math.min(last, Math.max(a, b));
    this.selection = { from, to };
    this.renderer.setSelection(this.selection);
    this.setLoop(true);
    this._emit('selection', this.selection);
  }

  /** Extends the selection (or starts one at the current bar) to `mi`. */
  extendSelection(mi) {
    const anchor = this.selection ? this.selection.from : this._measureAt(this.currentTime);
    this.select(anchor, mi);
  }

  clearSelection() {
    this.selection = null;
    this.renderer.setSelection(null);
    this.setLoop(false);
    this._emit('selection', null);
  }

  /** Loop on/off. Turning it on with nothing selected loops the current bar. */
  setLoop(on) {
    this.loopEnabled = Boolean(on);
    if (this.loopEnabled && !this.selection && this.song) {
      const mi = this._measureAt(this.currentTime);
      this.selection = { from: mi, to: mi };
      this.renderer.setSelection(this.selection);
      this._emit('selection', this.selection);
    }
    if (this.state === 'playing') {
      this.scheduler.setLoop(this.loopEnabled && this.selection ? this._loopSpan() : null);
    }
    this._emit('options', this.options);
  }

  toggleLoop() {
    this.setLoop(!this.loopEnabled);
  }

  _loopSpan() {
    return loopSpan(this.timeline, this.selection.from, this.selection.to, this.currentTime);
  }

  /* ---------------------------------------------------------------- *
   * Cursor
   * ---------------------------------------------------------------- */

  _measureAt(time) {
    const loc = this.timeline && locate(this.song, this.timeline, this.trackIndex, time);
    return loc ? loc.masterIndex : 0;
  }

  _frame() {
    if (this.state !== 'playing') return;
    if (this.scheduler.finished) {
      this.stop();
      this._emit('ended');
      return;
    }
    this._showPosition(this.currentTime, true);
    this._raf = requestAnimationFrame(this._frame);
  }

  _showPosition(time, follow = false) {
    if (!this.timeline) return;
    const loc = locate(this.song, this.timeline, this.trackIndex, time);
    if (!loc) return;
    this.renderer.setCursor(loc.masterIndex, loc.beatIndex, loc.fraction);
    if (follow && this.autoScroll && loc.masterIndex !== this._lastMeasure && performance.now() > this._userScrollUntil) {
      this.renderer.scrollToMeasure(loc.masterIndex);
    }
    this._lastMeasure = loc.masterIndex;
    this._emit('position', { time, duration: this.duration, ...loc });
  }

  /* ---------------------------------------------------------------- *
   * Screen wake lock (keep the phone awake while playing)
   * ---------------------------------------------------------------- */

  async _requestWakeLock() {
    try {
      if (!('wakeLock' in navigator) || this._wakeLock) return;
      this._wakeLock = await navigator.wakeLock.request('screen');
      this._wakeLock.addEventListener('release', () => {
        this._wakeLock = null;
      });
    } catch {
      this._wakeLock = null;
    }
  }

  _releaseWakeLock() {
    if (this._wakeLock) this._wakeLock.release().catch(() => {});
    this._wakeLock = null;
  }

  get wakeLockActive() {
    return Boolean(this._wakeLock);
  }

  /* ---------------------------------------------------------------- *
   * Input: keyboard, taps, gestures
   * ---------------------------------------------------------------- */

  /**
   * Space play/pause · L loop · ←/→ measure · ↑/↓ speed · Home start ·
   * M metronome · +/- zoom · Esc clear selection.
   */
  bindKeys(target = document, { enabled = () => true } = {}) {
    target.addEventListener('keydown', (event) => {
      if (!this.song || !enabled()) return;
      const el = event.target;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) {
        if (!(el.type === 'range' && event.key === ' ')) return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      let handled = true;
      switch (event.key) {
        case ' ':
          this.toggle();
          break;
        case 'l':
        case 'L':
          this.toggleLoop();
          break;
        case 'ArrowRight':
          if (event.shiftKey) this.extendSelection(Math.min(this.song.masterBars.length - 1, (this.selection ? this.selection.to : this._measureAt(this.currentTime)) + 1));
          else this.stepMeasure(1);
          break;
        case 'ArrowLeft':
          if (event.shiftKey && this.selection) this.select(this.selection.from, Math.max(this.selection.from, this.selection.to - 1));
          else this.stepMeasure(-1);
          break;
        case 'ArrowUp':
          this.setSpeed(this.speed + 0.05);
          break;
        case 'ArrowDown':
          this.setSpeed(this.speed - 0.05);
          break;
        case 'Home':
          this.seek(0);
          break;
        case 'm':
        case 'M':
          this.setMetronome(!this.metronome);
          break;
        case '+':
        case '=':
          this.setZoom(this.renderer.zoom + 0.1);
          break;
        case '-':
        case '_':
          this.setZoom(this.renderer.zoom - 0.1);
          break;
        case 'Escape':
          if (this.selection) this.clearSelection();
          else handled = false;
          break;
        default:
          handled = false;
      }
      if (handled) event.preventDefault();
    });
  }

  /**
   * Tap/click: play from the beat (or shift+click: extend selection).
   * Long press: select / extend selection. Pinch: zoom. Horizontal swipe:
   * move by measures. Vertical drags stay native scrolling.
   */
  bindGestures() {
    const vp = this.renderer.viewport;
    const pointers = new Map();
    let pinch = null;
    let swipe = null;
    let press = null;
    let suppressClick = false;

    const hitMeasure = (e) => this.renderer.hitTest(e.clientX, e.clientY);

    vp.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      suppressClick = false;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.renderer.zoom };
        swipe = null;
        clearTimeout(press);
        return;
      }
      if (e.pointerType !== 'mouse') {
        swipe = { x: e.clientX, y: e.clientY, t: performance.now() };
        const hit = hitMeasure(e);
        clearTimeout(press);
        press = setTimeout(() => {
          if (!hit || !swipe) return;
          suppressClick = true;
          if (this.selection) this.extendSelection(hit.mi);
          else this.select(hit.mi);
          if (navigator.vibrate) navigator.vibrate(12);
        }, 520);
      }
    });

    vp.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const target = pinch.zoom * (dist / pinch.dist);
        if (!this._pinchRaf) {
          this._pinchRaf = requestAnimationFrame(() => {
            this._pinchRaf = 0;
            this.setZoom(target);
          });
        }
        suppressClick = true;
        return;
      }
      if (swipe && Math.hypot(e.clientX - swipe.x, e.clientY - swipe.y) > 10) clearTimeout(press);
    });

    const end = (e) => {
      clearTimeout(press);
      if (swipe && pointers.size === 1 && !pinch) {
        const dx = e.clientX - swipe.x;
        const dy = e.clientY - swipe.y;
        const fast = performance.now() - swipe.t < 600;
        if (Math.abs(dx) > 56 && Math.abs(dy) < Math.abs(dx) * 0.6 && fast) {
          const measures = Math.max(1, Math.round(Math.abs(dx) / 140));
          this.stepMeasure(dx < 0 ? measures : -measures);
          suppressClick = true;
        }
      }
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (!pointers.size) swipe = null;
    };
    vp.addEventListener('pointerup', end);
    vp.addEventListener('pointercancel', (e) => {
      clearTimeout(press);
      pointers.delete(e.pointerId);
      pinch = null;
      swipe = null;
    });

    this.renderer.options.onTap = (hit, event) => {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      if (event.shiftKey) {
        this.extendSelection(hit.mi);
        return;
      }
      this.playFrom(hit.mi, Math.max(0, hit.bi));
    };

    // Trackpad pinch arrives as ctrl+wheel in Chromium and Safari.
    vp.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        this.setZoom(this.renderer.zoom * Math.exp(-e.deltaY / 300));
      },
      { passive: false }
    );
  }
}
