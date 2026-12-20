/**
 * Look-ahead scheduler ("a tale of two clocks").
 *
 * Notes are never started by timers. A cheap wake-up (a Worker tick, falling
 * back to setTimeout) calls pump() every ~25 ms; pump() hands every event
 * whose start falls before `clock() + lookahead` to the synth together with
 * its exact AudioContext time. Timer jitter therefore only affects how early
 * a note is queued, never when it sounds.
 *
 * Song time vs. audio time: playback is a chain of segments
 * { audio, song, speed }; song = seg.song + (audio - seg.audio) * speed.
 * Speed changes and loop wrap-arounds append a segment at the current
 * scheduling horizon, so everything already queued stays valid and the
 * cursor can map any audio time back to song time.
 *
 * The clock is injected, so the whole thing is tested in Node with a fake.
 */

export class Scheduler {
  /**
   * @param {object} options
   * @param {() => number} options.clock - current audio time in seconds
   * @param {(event: object, when: number, speed: number) => void} options.onEvent
   * @param {(atAudioTime: number) => void} [options.onLoop]
   * @param {number} [options.lookahead=0.15] seconds scheduled ahead
   */
  constructor({ clock, onEvent, onLoop = () => {}, lookahead = 0.15 }) {
    this.clock = clock;
    this.onEvent = onEvent;
    this.onLoop = onLoop;
    this.lookahead = lookahead;
    this.events = [];
    this.segments = [];
    this.index = 0;
    this.loop = null;
    this.running = false;
    this.horizon = 0; // audio time up to which events have been handed out
    this.endTime = Infinity; // song time where playback ends
  }

  /** @param {Array<{time: number}>} events sorted by time (song seconds) */
  setEvents(events, endTime = Infinity) {
    this.events = events;
    this.endTime = endTime;
    if (this.running) this.index = this._firstIndexAt(this.songTimeAt(this.horizon));
  }

  /**
   * Starts playback of song time `songTime` at audio time clock() + delay.
   * Events exactly at `songTime` are included.
   */
  start(songTime, { speed = 1, delay = 0.05 } = {}) {
    const at = this.clock() + delay;
    this.segments = [{ audio: at, song: songTime, speed }];
    this.index = this._firstIndexAt(songTime);
    this.horizon = at;
    this.running = true;
    this.pump();
  }

  stop() {
    this.running = false;
  }

  get speed() {
    const seg = this.segments[this.segments.length - 1];
    return seg ? seg.speed : 1;
  }

  /** Changes tempo from the scheduling horizon on (already queued notes keep theirs). */
  setSpeed(speed) {
    if (!this.running) return;
    const at = Math.max(this.horizon, this.clock());
    this._addSegment({ audio: at, song: this.songTimeAt(at), speed });
  }

  /** @param {{start: number, end: number}|null} loop song seconds */
  setLoop(loop) {
    this.loop = loop && loop.end > loop.start ? loop : null;
    // If the horizon is already past the new loop end, wrap right there.
    if (this.loop && this.running) {
      const songAtHorizon = this.songTimeAt(this.horizon);
      if (songAtHorizon > this.loop.end || songAtHorizon < this.loop.start - 1e-6) {
        const at = this.horizon;
        this._addSegment({ audio: at, song: this.loop.start, speed: this.speed });
        this.index = this._firstIndexAt(this.loop.start);
      }
    }
  }

  /** Song time playing at audio time `t` (defaults to now). */
  songTimeAt(t = this.clock()) {
    const segs = this.segments;
    if (!segs.length) return 0;
    let seg = segs[0];
    for (let i = segs.length - 1; i >= 0; i--) {
      if (segs[i].audio <= t + 1e-9) {
        seg = segs[i];
        break;
      }
    }
    return seg.song + (t - seg.audio) * seg.speed;
  }

  /** Audio time at which the current segment reaches song time `s`. */
  audioTimeOf(songTime) {
    const seg = this.segments[this.segments.length - 1];
    return seg.audio + (songTime - seg.song) / seg.speed;
  }

  get finished() {
    return this.running && this.loop === null && this.songTimeAt() >= this.endTime;
  }

  /** Hands out every event due before clock() + lookahead. */
  pump() {
    if (!this.running) return;
    const target = this.clock() + this.lookahead;
    let guard = 0;
    while (this.horizon < target && guard++ < 64) {
      const seg = this.segments[this.segments.length - 1];
      const songTarget = seg.song + (target - seg.audio) * seg.speed;
      const loopEnd = this.loop ? this.loop.end : Infinity;

      if (songTarget >= loopEnd) {
        // Queue up to the loop end, then continue from the loop start.
        this._emitUntil(loopEnd);
        const wrapAt = this.audioTimeOf(loopEnd);
        this._addSegment({ audio: wrapAt, song: this.loop.start, speed: seg.speed });
        this.index = this._firstIndexAt(this.loop.start);
        this.horizon = wrapAt;
        this.onLoop(wrapAt);
        continue;
      }
      this._emitUntil(songTarget);
      this.horizon = target;
    }
  }

  _emitUntil(songEnd) {
    const seg = this.segments[this.segments.length - 1];
    while (this.index < this.events.length && this.events[this.index].time < songEnd - 1e-9) {
      const event = this.events[this.index++];
      if (event.time < seg.song - 1e-9) continue; // before this segment (after a seek)
      const when = seg.audio + (event.time - seg.song) / seg.speed;
      this.onEvent(event, when, seg.speed);
    }
  }

  _addSegment(seg) {
    this.segments.push(seg);
    if (this.segments.length > 32) this.segments.splice(0, this.segments.length - 32);
  }

  _firstIndexAt(songTime) {
    let lo = 0;
    let hi = this.events.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.events[mid].time < songTime - 1e-9) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}

/**
 * Calls `tick` every `interval` ms. A dedicated Worker keeps ticking in
 * background tabs, where main-thread timers are throttled to 1 s; without
 * Worker support it falls back to setTimeout. Only wakes the scheduler up -
 * it never decides when a note sounds.
 */
export function createTicker(tick, interval = 25) {
  let worker = null;
  let timer = null;
  let running = false;

  try {
    const source = `let id=null;onmessage=(e)=>{if(e.data==='start'){clearTimeout(id);const loop=()=>{postMessage(0);id=setTimeout(loop,${interval})};loop()}else{clearTimeout(id)}}`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = () => running && tick();
  } catch {
    worker = null;
  }

  const loop = () => {
    if (!running) return;
    tick();
    timer = setTimeout(loop, interval);
  };

  return {
    start() {
      if (running) return;
      running = true;
      if (worker) worker.postMessage('start');
      else loop();
    },
    stop() {
      running = false;
      if (worker) worker.postMessage('stop');
      clearTimeout(timer);
    },
  };
}
