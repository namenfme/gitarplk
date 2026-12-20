/**
 * Guitar synth on the Web Audio API, built on real sampled notes.
 *
 * Samples: 24 single plucked notes of an electric guitar (E2–D6, every two
 * semitones; CC0, see /samples/README.md). A note picks the nearest sample
 * and repitches it via playbackRate by at most a semitone.
 *
 * Signal chain
 *
 *   voice: BufferSource → Biquad (tone / palm mute) → Gain (envelope) ─┐
 *                                                                       ▼
 *   track bus (mute/solo) → amp input ─┬─ clean: shelf EQ ───────────── clean gain ─┐
 *                                       └─ drive: HP → mid boost → pre-gain →         │
 *                                          WaveShaper (4x) → LP ──────── drive gain ─┤
 *                                                                                     ▼
 *                       cabinet: ConvolverNode with a generated 4x12 impulse + dry blend
 *                                                                                     ▼
 *                             master → compressor/limiter → analyser → speakers
 *
 * Articulations: a new note on a string mutes the previous one on that
 * string; hammer-ons / pull-offs skip the pick transient; bends and slides
 * automate playbackRate; vibrato is an LFO on detune; palm mute is a
 * low-pass filter plus a short exponential decay; dead notes are a choked,
 * filtered click; harmonics are filtered, bell-like and an octave (or more) up.
 */

const SAMPLE_NOTES = Array.from({ length: 24 }, (_, i) => 40 + i * 2);

const TONES = {
  clean: { clean: 0.9, drive: 0, preGain: 1, wet: 0.45 },
  crunch: { clean: 0.12, drive: 0.42, preGain: 9, wet: 0.85 },
  drive: { clean: 0, drive: 0.3, preGain: 32, wet: 1 },
};

export class GuitarAudio {
  constructor({ sampleBase = '/samples/guitar/' } = {}) {
    this.sampleBase = sampleBase;
    this.ctx = null;
    this.samples = new Map();
    this.loaded = null;
    this.trackBuses = new Map();
    this.trackGains = new Map();
    this.lastVoice = new Map(); // `${track}:${string}` → voice
    this.live = new Set();
    this.tone = 'clean';
    this.stats = { notes: 0, clicks: 0 };
  }

  /**
   * Creates/resumes the AudioContext. Must be called synchronously inside a
   * user gesture (tap, click, key) so iOS Safari lets audio start.
   */
  unlock() {
    if (!this.ctx) this._createContext();
    const ctx = this.ctx;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    // A one-sample silent buffer started inside the gesture unlocks iOS.
    if (!this._unlocked) {
      const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      src.start(0);
      this._unlocked = true;
    }
    return ctx;
  }

  get context() {
    return this.ctx;
  }

  get currentTime() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  _createContext() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx({ latencyHint: 'interactive' });
    // Play through the ringer switch on iOS 16.4+ (media, not a UI sound).
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch {
      /* not supported */
    }
    this._buildGraph();
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.input = ctx.createGain();

    // Clean channel: a touch of high shelf sparkle and low-end tightening.
    const cleanShelf = ctx.createBiquadFilter();
    cleanShelf.type = 'highshelf';
    cleanShelf.frequency.value = 3200;
    cleanShelf.gain.value = 2;
    const cleanLow = ctx.createBiquadFilter();
    cleanLow.type = 'highpass';
    cleanLow.frequency.value = 70;
    this.cleanGain = ctx.createGain();
    this.input.connect(cleanLow).connect(cleanShelf).connect(this.cleanGain);

    // Drive channel.
    const tight = ctx.createBiquadFilter();
    tight.type = 'highpass';
    tight.frequency.value = 110;
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 850;
    mid.Q.value = 0.8;
    mid.gain.value = 5;
    this.preGain = ctx.createGain();
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = makeDriveCurve();
    this.shaper.oversample = '4x';
    const fizz = ctx.createBiquadFilter();
    fizz.type = 'lowpass';
    fizz.frequency.value = 5200;
    fizz.Q.value = 0.5;
    this.driveGain = ctx.createGain();
    this.input.connect(tight).connect(mid).connect(this.preGain).connect(this.shaper).connect(fizz).connect(this.driveGain);

    // Cabinet: convolution with a generated impulse response, blended with
    // a dry path (clean tones keep some direct shimmer).
    this.amp = ctx.createGain();
    this.cleanGain.connect(this.amp);
    this.driveGain.connect(this.amp);
    this.cab = ctx.createConvolver();
    this.cab.normalize = true;
    this.cab.buffer = makeCabinetImpulse(ctx);
    this.cabWet = ctx.createGain();
    this.cabDry = ctx.createGain();
    this.amp.connect(this.cab).connect(this.cabWet);
    this.amp.connect(this.cabDry);

    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.cabWet.connect(this.master);
    this.cabDry.connect(this.master);

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -10;
    this.limiter.knee.value = 8;
    this.limiter.ratio.value = 6;
    this.limiter.attack.value = 0.004;
    this.limiter.release.value = 0.18;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.master.connect(this.limiter).connect(this.analyser).connect(ctx.destination);

    // Metronome bypasses the amp.
    this.clickBus = ctx.createGain();
    this.clickBus.gain.value = 0.55;
    this.clickBus.connect(this.limiter);

    this.setTone(this.tone);
  }

  /** Fetches and decodes the samples (once). */
  load() {
    if (this.loaded) return this.loaded;
    if (!this.ctx) this._createContext();
    this.loaded = Promise.all(
      SAMPLE_NOTES.map(async (midi) => {
        const response = await fetch(`${this.sampleBase}${midi}.m4a`);
        if (!response.ok) throw new Error(`Sample ${midi} failed to load (${response.status})`);
        const data = await response.arrayBuffer();
        const buffer = await new Promise((resolve, reject) => {
          const p = this.ctx.decodeAudioData(data, resolve, reject);
          if (p && p.then) p.then(resolve, reject);
        });
        this.samples.set(midi, buffer);
      })
    ).then(() => this);
    this.loaded.catch(() => {
      this.loaded = null;
    });
    return this.loaded;
  }

  get ready() {
    return this.samples.size === SAMPLE_NOTES.length;
  }

  /** 'clean' | 'crunch' | 'drive' */
  setTone(name) {
    this.tone = TONES[name] ? name : 'clean';
    if (!this.ctx) return;
    const t = TONES[this.tone];
    const now = this.ctx.currentTime;
    const set = (param, value) => param.setTargetAtTime(value, now, 0.03);
    set(this.cleanGain.gain, t.clean);
    set(this.driveGain.gain, t.drive);
    set(this.preGain.gain, t.preGain);
    set(this.cabWet.gain, t.wet);
    set(this.cabDry.gain, 1 - t.wet);
  }

  setVolume(value) {
    this.volume = value;
    if (this.master) this.master.gain.setTargetAtTime(Math.max(0, Math.min(1.5, value)), this.ctx.currentTime, 0.03);
  }

  /** Per-track gain (mute/solo/volume): 0..1. */
  setTrackGain(track, gain) {
    this.trackGains.set(track, gain);
    const bus = this.trackBuses.get(track);
    if (bus) bus.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.02);
  }

  _bus(track) {
    let bus = this.trackBuses.get(track);
    if (!bus) {
      bus = this.ctx.createGain();
      bus.gain.value = this.trackGains.has(track) ? this.trackGains.get(track) : 1;
      bus.connect(this.input);
      this.trackBuses.set(track, bus);
    }
    return bus;
  }

  _sampleFor(midi) {
    let best = SAMPLE_NOTES[0];
    for (const n of SAMPLE_NOTES) if (Math.abs(n - midi) < Math.abs(best - midi)) best = n;
    return { buffer: this.samples.get(best), rate: Math.pow(2, (midi - best) / 12) };
  }

  /**
   * Schedules one note event (see playback.js) at audio time `when`.
   * Durations in the event are song seconds; `speed` converts them.
   */
  playNote(event, when, speed = 1) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const duration = Math.max(0.03, event.duration / speed);
    const key = `${event.track}:${event.string}`;

    // A new pick (or hammer) on this string chokes whatever it was ringing.
    const prev = this.lastVoice.get(key);
    if (prev && prev.end > when) this._choke(prev, when, event.legatoIn ? 0.006 : 0.012);

    if (event.grace && when - 0.07 > ctx.currentTime) {
      this._voice({ midi: event.grace.midi, track: event.track, velocity: event.velocity * 0.8, when: when - 0.07, duration: 0.07 });
      event = { ...event, legatoIn: event.grace.legato || event.legatoIn };
    }

    const voice = this._voice({
      midi: event.midi,
      track: event.track,
      velocity: event.velocity,
      when,
      duration,
      legatoIn: event.legatoIn,
      palmMute: event.palmMute,
      dead: event.dead,
      harmonic: event.harmonic,
      letRing: event.letRing,
      vibrato: event.vibrato,
      bend: event.bend,
      slide: event.slide,
      slideTo: event.slideTo,
    });
    if (voice) this.lastVoice.set(key, voice);
    this.stats.notes++;
  }

  _voice(o) {
    const ctx = this.ctx;
    const { buffer, rate } = this._sampleFor(o.midi);
    if (!buffer) return null;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    src.connect(filter).connect(env).connect(this._bus(o.track));

    const when = Math.max(o.when, ctx.currentTime);
    let end = when + o.duration;
    let peak = 0.55 * (o.velocity ?? 0.8);
    let offset = 0;

    filter.type = 'lowpass';
    filter.frequency.value = 9000;
    filter.Q.value = 0.3;

    if (o.dead) {
      // Choked string: a short filtered thump with no pitch to speak of.
      filter.frequency.value = 1300;
      filter.Q.value = 1.2;
      end = when + Math.min(o.duration, 0.06);
      peak *= 0.75;
    } else if (o.palmMute) {
      filter.frequency.value = 700;
      filter.Q.value = 0.9;
      end = when + Math.min(o.duration, 0.32);
      peak *= 1.1;
    } else if (o.harmonic) {
      filter.type = 'highpass';
      filter.frequency.value = 440 * Math.pow(2, (o.midi - 69) / 12) * 0.75;
      end = when + Math.max(o.duration, 1.2);
      peak *= 0.8;
    }
    if (o.legatoIn) {
      offset = 0.014; // skip the pick attack
      peak *= 0.8;
    }
    if (o.letRing) end = Math.max(end, when + 2.5);

    // Envelope: fast attack, the sample's own decay, then a release.
    const g = env.gain;
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(peak, when + (o.legatoIn ? 0.008 : 0.003));
    if (o.palmMute) g.setTargetAtTime(0.0001, when + 0.02, 0.075);
    if (o.dead) g.setTargetAtTime(0.0001, when + 0.01, 0.018);
    g.setTargetAtTime(0, end, o.harmonic ? 0.25 : 0.045);

    // Pitch: base rate, then bends / slides on playbackRate.
    const pr = src.playbackRate;
    pr.setValueAtTime(rate, when);
    const span = end - when;
    if (o.bend && o.bend.length) {
      pr.setValueAtTime(rate * Math.pow(2, o.bend[0].value / 12), when);
      for (const p of o.bend.slice(1)) {
        pr.linearRampToValueAtTime(rate * Math.pow(2, p.value / 12), when + Math.min(1, p.position) * span);
      }
    }
    if (o.slide === 'in-below' || o.slide === 'in-above') {
      pr.setValueAtTime(rate * Math.pow(2, (o.slide === 'in-below' ? -3 : 3) / 12), when);
      pr.linearRampToValueAtTime(rate, when + Math.min(0.09, span * 0.5));
    }
    if (o.slideTo !== undefined && (o.slide === 'shift' || o.slide === 'legato')) {
      const glide = Math.min(0.22, span * 0.45);
      pr.setValueAtTime(rate, end - glide);
      pr.linearRampToValueAtTime(rate * Math.pow(2, (o.slideTo - o.midi) / 12), end);
    }
    if (o.slide === 'out-down' || o.slide === 'out-up') {
      const glide = Math.min(0.18, span * 0.5);
      pr.setValueAtTime(rate, end - glide);
      pr.linearRampToValueAtTime(rate * Math.pow(2, (o.slide === 'out-down' ? -7 : 7) / 12), end);
      g.setTargetAtTime(0, end - glide * 0.5, 0.05);
    }

    let lfo = null;
    if (o.vibrato && src.detune) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = 5.6;
      const depth = ctx.createGain();
      depth.gain.value = 28; // cents
      lfo.connect(depth).connect(src.detune);
      lfo.start(when + Math.min(0.12, span * 0.3));
      lfo.stop(end + 0.5);
    }

    const stopAt = end + (o.harmonic ? 1.4 : 0.4);
    src.start(when, offset);
    src.stop(stopAt);
    const voice = { src, env, end, stopAt, lfo };
    this.live.add(voice);
    src.onended = () => {
      this.live.delete(voice);
      try {
        env.disconnect();
      } catch {
        /* already gone */
      }
    };
    return voice;
  }

  _choke(voice, at, tau) {
    const g = voice.env.gain;
    try {
      g.cancelScheduledValues(at);
      g.setTargetAtTime(0, at, tau);
    } catch {
      /* voice already ended */
    }
    voice.end = at;
  }

  /** Metronome click: synthesized, accented on the downbeat. */
  click(when, accent = false) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = accent ? 1760 : 1175;
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(accent ? 1 : 0.6, when + 0.001);
    env.gain.setTargetAtTime(0, when + 0.002, 0.012);
    osc.connect(env).connect(this.clickBus);
    osc.start(when);
    osc.stop(when + 0.08);
    this.stats.clicks++;
  }

  /** Fades every sounding and queued voice out now (pause/stop/seek). */
  silence() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const voice of this.live) {
      this._choke(voice, now, 0.015);
      try {
        voice.src.stop(now + 0.12);
      } catch {
        /* stop() already called with an earlier time on some engines */
      }
    }
    this.lastVoice.clear();
  }

  /** Peak level of the output over the last analyser frame (0..1). */
  level() {
    if (!this.analyser) return 0;
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v));
    return peak;
  }

  /** Output latency, so the cursor matches what is heard. */
  get outputLatency() {
    if (!this.ctx) return 0;
    return (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0);
  }
}

/** Soft-clipping transfer curve with slight asymmetry (tube-like even harmonics). */
function makeDriveCurve() {
  const n = 2048;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const y = Math.tanh(2.2 * x + 0.12 * x * x);
    curve[i] = y * 0.92;
  }
  return curve;
}

/**
 * A short, generated impulse response standing in for a closed-back 4x12
 * with V30-style speakers: a dense decaying burst whose spectrum is shaped
 * like a guitar cabinet (bass bump ~110 Hz, presence peak ~2.4 kHz, steep
 * roll-off above ~5 kHz). Computed with plain IIR filters, so it is
 * available synchronously and needs no download.
 */
function makeCabinetImpulse(ctx) {
  const sr = ctx.sampleRate;
  const length = Math.round(sr * 0.06);
  const buffer = ctx.createBuffer(1, length, sr);
  const data = buffer.getChannelData(0);
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff - 0.5;
  };
  for (let i = 0; i < length; i++) {
    const t = i / sr;
    data[i] = rand() * Math.exp(-t / 0.0045) + (i === 0 ? 1.5 : 0);
  }
  const filters = [
    biquad('highpass', 75, 0.7, 0, sr),
    biquad('peaking', 110, 1.2, 4, sr),
    biquad('peaking', 2400, 1.4, 4, sr),
    biquad('peaking', 450, 1, -2, sr),
    biquad('lowpass', 4800, 0.9, 0, sr),
    biquad('lowpass', 6000, 0.7, 0, sr),
  ];
  for (const f of filters) f.run(data);
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < length; i++) data[i] /= peak || 1;
  return buffer;
}

/** RBJ cookbook biquad, applied in place. */
function biquad(type, freq, q, gainDb, sr) {
  const w0 = (2 * Math.PI * freq) / sr;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lowpass') {
    b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else {
    b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A;
    a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A;
  }
  return {
    run(x) {
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < x.length; i++) {
        const x0 = x[i];
        const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
        x2 = x1; x1 = x0; y2 = y1; y1 = y0;
        x[i] = y0;
      }
    },
  };
}
