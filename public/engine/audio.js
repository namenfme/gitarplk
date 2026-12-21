/**
 * The band: every track of a song played on the Web Audio API.
 *
 * Instruments
 *   electric, bass, nylon (also steel-string and harp), piano (also bells),
 *   drums      real recorded samples (CC0 packs, see /samples/README.md),
 *              loaded only when a song uses them
 *   strings, pad, brass, reed, choir, organ, synth lead
 *              small subtractive synth voices, no download
 *
 * Signal chain
 *
 *   voice ─▶ track strip: input ─▶ [amp | bass EQ + comp | drum comp | EQ] ─▶ fader ─▶ mute/solo ─▶ pan ─┐
 *                                                                                    └─▶ reverb send   │
 *   mix bus ◀───────────────────────────────────────────────────────────────────────────────────────────┘
 *     ─▶ master volume ─▶ glue compressor ─▶ limiter ─▶ analyser ─▶ speakers      (reverb returns here too)
 *
 *   Each electric guitar part has its own amp (clean / crunch / drive:
 *   pre-EQ, oversampled waveshaper, generated 4x12 cabinet impulse).
 *
 * Tuned samples carry their measured tuning error (cents) and a seamless
 * loop with a decay rate, so a note rings as long as the score asks for,
 * even at 25 % speed. A new note on a string chokes the one before; drums
 * choke within their group (a closing hi-hat stops the open one).
 */

import { instrumentOf, toneOf, drumInfo } from './instruments.js';

/** Sample pack used by each sound; sounds without one are synthesised. */
const PACK_OF = {
  electric: 'electric', nylon: 'nylon', steel: 'nylon', harp: 'nylon',
  bass: 'bass', synthbass: 'bass', piano: 'piano', bells: 'piano', drums: 'drums',
};

/** How loud each sound sits in the band (linear), and how much reverb it gets. */
const LEVEL = {
  electric: 1.6, nylon: 1.15, steel: 1.15, harp: 0.9, bass: 0.32, synthbass: 0.3, piano: 0.95, bells: 0.55, drums: 1,
  strings: 0.38, pad: 0.3, brass: 0.38, reed: 0.38, choir: 0.38, organ: 0.28, synthlead: 0.3,
};
const REVERB = {
  electric: 0.09, nylon: 0.16, steel: 0.16, harp: 0.22, bass: 0, synthbass: 0, piano: 0.17, bells: 0.25, drums: 0.11,
  strings: 0.3, pad: 0.3, brass: 0.2, reed: 0.2, choir: 0.3, organ: 0.14, synthlead: 0.15,
};

/** Release time constant (seconds) once a note's written length is over. */
const RELEASE = { electric: 0.045, bass: 0.05, synthbass: 0.05, nylon: 0.07, steel: 0.07, harp: 0.25, piano: 0.12, bells: 0.4 };

const TONES = {
  clean: { clean: 0.9, drive: 0, preGain: 1, wet: 0.45 },
  crunch: { clean: 0.12, drive: 0.42, preGain: 9, wet: 0.85 },
  drive: { clean: 0, drive: 0.3, preGain: 32, wet: 1 },
};

/** Synth voices: oscillators [type, detune cents, gain], filter, envelope, vibrato [Hz, cents]. */
const PATCHES = {
  strings: { osc: [['sawtooth', -8, 0.5], ['sawtooth', 8, 0.5]], filter: ['lowpass', 2400, 0.6], attack: 0.14, sustain: 0.85, release: 0.35, vibrato: [5, 6] },
  pad: { osc: [['sawtooth', -11, 0.35], ['sawtooth', 11, 0.35], ['triangle', 0, 0.5]], filter: ['lowpass', 1700, 0.5], attack: 0.3, sustain: 0.9, release: 0.6 },
  brass: { osc: [['sawtooth', 0, 0.8], ['sawtooth', 6, 0.35]], filter: ['lowpass', 1300, 1.1], sweep: 2.4, attack: 0.04, sustain: 0.8, release: 0.15, vibrato: [5.5, 5] },
  reed: { osc: [['square', 0, 0.45], ['sawtooth', 3, 0.3]], filter: ['lowpass', 2200, 1.6], attack: 0.03, sustain: 0.85, release: 0.1, vibrato: [5.5, 8] },
  choir: { osc: [['sawtooth', -6, 0.5], ['sawtooth', 6, 0.5]], formants: [[730, 7, 1], [1090, 9, 0.5], [2440, 12, 0.25]], attack: 0.16, sustain: 0.9, release: 0.4, vibrato: [5, 10] },
  organ: { osc: [['sine', 0, 0.55], ['sine', 1200, 0.35], ['sine', 1902, 0.22], ['sine', 2400, 0.14]], attack: 0.006, sustain: 1, release: 0.05, vibrato: [6.2, 5] },
  synthlead: { osc: [['sawtooth', -4, 0.5], ['square', 4, 0.3]], filter: ['lowpass', 3400, 1], attack: 0.01, sustain: 0.8, release: 0.12, vibrato: [5.5, 10] },
};

/** Drum sample choices: round robins, and quieter layers for soft hits. */
const DRUM_ROUND_ROBIN = { kick: ['kick', 'kick2'], snare: ['snare', 'snare2'], hat: ['hat', 'hat2'], ride: ['ride', 'ride2'] };
const DRUM_SOFT = { kick: 'kickSoft', snare: 'snareSoft', hat: 'hatSoft' };

export class BandAudio {
  /**
   * @param {object} [options]
   * @param {string} [options.sampleBase] where the .bin packs are served
   * @param {BaseAudioContext} [options.context] e.g. an OfflineAudioContext in tests
   */
  constructor({ sampleBase = '/samples/', context = null } = {}) {
    this.sampleBase = sampleBase;
    this.ctx = null;
    this.banks = new Map(); // pack name → SampleBank
    this.loading = new Map(); // pack name → Promise
    this.strips = new Map(); // track index → Strip
    this.needed = new Set(['electric']);
    this.lastVoice = new Map(); // `${track}:${lane}` → voice
    this.live = new Set();
    this.robin = 0;
    this.volume = 0.9;
    this.stats = { notes: 0, drums: 0, clicks: 0 };
    if (context) this._setup(context);
  }

  /* ---------------------------------------------------------------- *
   * Context
   * ---------------------------------------------------------------- */

  /**
   * Creates/resumes the AudioContext. Must be called synchronously inside a
   * user gesture (tap, click, key) so iOS Safari lets audio start.
   */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this._setup(new Ctx({ latencyHint: 'interactive' }));
      // Play through the ringer switch on iOS 16.4+ (media, not a UI sound).
      try {
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
      } catch {
        /* not supported */
      }
    }
    const ctx = this.ctx;
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(() => {});
    // A one-sample silent buffer started inside the gesture unlocks iOS.
    if (!this._unlocked && ctx.createBufferSource) {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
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

  /** Output latency, so the cursor matches what is heard. */
  get outputLatency() {
    if (!this.ctx) return 0;
    return (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0);
  }

  _setup(ctx) {
    this.ctx = ctx;
    this.cabImpulse = makeCabinetImpulse(ctx);

    this.mix = ctx.createGain();
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.glue = ctx.createDynamicsCompressor();
    setParams(this.glue, { threshold: -12, knee: 8, ratio: 3, attack: 0.006, release: 0.2 });
    this.limiter = ctx.createDynamicsCompressor();
    setParams(this.limiter, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.1 });
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.mix.connect(this.master).connect(this.glue).connect(this.limiter).connect(this.analyser).connect(ctx.destination);

    this.reverbIn = ctx.createGain();
    this.reverb = ctx.createConvolver();
    this.reverb.normalize = true;
    this.reverb.buffer = makeRoomImpulse(ctx);
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.55;
    this.reverbIn.connect(this.reverb).connect(reverbOut).connect(this.master);

    // Metronome bypasses the band processing.
    this.clickBus = ctx.createGain();
    this.clickBus.gain.value = 0.5;
    this.clickBus.connect(this.master);
  }

  /* ---------------------------------------------------------------- *
   * Tracks and samples
   * ---------------------------------------------------------------- */

  /**
   * Sets up one channel strip per track and remembers which sample packs
   * the song needs. Safe to call before unlock(): strips are built lazily.
   * @param {object} song finished song
   * @param {object} [options]
   * @param {Object<number,string>} [options.tones] amp tone per track index
   */
  prepare(song, { tones = {} } = {}) {
    for (const strip of this.strips.values()) strip.dispose();
    this.strips.clear();
    this.lastVoice.clear();
    this.song = song;
    this.trackSettings = song.tracks.map((track, index) => {
      const info = instrumentOf(track);
      return { info, tone: tones[index] || toneOf(track), volume: fileVolume(track), pan: track.pan || 0, gain: 1 };
    });
    this.needed = new Set(this.trackSettings.map((s) => PACK_OF[s.info.sound]).filter(Boolean));
    if (this.ctx) this._buildStrips();
  }

  _buildStrips() {
    if (!this.trackSettings) return;
    this.trackSettings.forEach((settings, index) => {
      if (!this.strips.has(index)) this.strips.set(index, new Strip(this, settings));
    });
  }

  /** Fetches and decodes the packs the prepared song needs. */
  load() {
    if (!this.ctx) this.unlock();
    this._buildStrips();
    return Promise.all([...this.needed].map((name) => this._loadPack(name))).then(() => this);
  }

  _loadPack(name) {
    if (this.banks.has(name)) return Promise.resolve(this.banks.get(name));
    if (!this.loading.has(name)) {
      const promise = loadPack(this.ctx, `${this.sampleBase}${name}.bin`)
        .then((bank) => {
          this.banks.set(name, bank);
          return bank;
        })
        .finally(() => this.loading.delete(name));
      this.loading.set(name, promise);
    }
    return this.loading.get(name);
  }

  get ready() {
    return [...this.needed].every((name) => this.banks.has(name));
  }

  /** Names of the packs still missing (for a loading message). */
  get missing() {
    return [...this.needed].filter((name) => !this.banks.has(name));
  }

  /** 'clean' | 'crunch' | 'drive' for one electric guitar part. */
  setTrackTone(index, tone) {
    const settings = this.trackSettings && this.trackSettings[index];
    if (!settings || !TONES[tone]) return;
    settings.tone = tone;
    const strip = this.strips.get(index);
    if (strip && strip.amp) strip.amp.setTone(tone);
  }

  trackTone(index) {
    const settings = this.trackSettings && this.trackSettings[index];
    return settings ? settings.tone : 'clean';
  }

  /** Fader 0..1.5 (1 = as mixed in the file). */
  setTrackVolume(index, volume) {
    const settings = this.trackSettings && this.trackSettings[index];
    if (!settings) return;
    settings.volume = Math.max(0, Math.min(1.5, volume));
    const strip = this.strips.get(index);
    if (strip) ramp(strip.fader.gain, settings.volume * LEVEL[settings.info.sound], this.ctx);
  }

  trackVolume(index) {
    const settings = this.trackSettings && this.trackSettings[index];
    return settings ? settings.volume : 1;
  }

  /** Mute / solo gate: 0 or 1. */
  setTrackGain(index, gain) {
    const settings = this.trackSettings && this.trackSettings[index];
    if (!settings) return;
    settings.gain = gain;
    const strip = this.strips.get(index);
    if (strip) ramp(strip.gate.gain, gain, this.ctx);
  }

  setVolume(value) {
    this.volume = Math.max(0, Math.min(1.5, value));
    if (this.master) ramp(this.master.gain, this.volume, this.ctx);
  }

  /* ---------------------------------------------------------------- *
   * Playing
   * ---------------------------------------------------------------- */

  /**
   * Schedules one event from playback.js at audio time `when`. Durations in
   * the event are song seconds; `speed` converts them.
   */
  play(event, when, speed = 1) {
    if (!this.ctx) return;
    const strip = this.strips.get(event.track);
    if (!strip) return;
    when = Math.max(when + (event.delay || 0) / speed, this.ctx.currentTime);
    if (event.type === 'drum') {
      this._drum(strip, event, when, speed);
      return;
    }
    const pack = PACK_OF[strip.sound];
    const bank = pack ? this.banks.get(pack) : null;
    if (pack && !bank) return;

    const duration = Math.max(0.03, event.duration / speed);
    const key = `${event.track}:${event.lane ?? event.string}`;
    const prev = this.lastVoice.get(key);
    if (prev && prev.end > when) this._choke(prev, when, event.legatoIn ? 0.006 : 0.012);

    if (event.grace && when - 0.07 > this.ctx.currentTime) {
      const grace = { midi: event.grace.midi, velocity: event.velocity * 0.8, when: when - 0.07, duration: 0.07 };
      if (bank) this._sampled(strip, bank, grace);
      event = { ...event, legatoIn: event.grace.legato || event.legatoIn };
    }

    const o = { ...event, when, duration };
    const voice = bank ? this._sampled(strip, bank, o) : this._synth(strip, PATCHES[strip.sound] || PATCHES.synthlead, o);
    if (voice) this.lastVoice.set(key, voice);
    this.stats.notes++;
  }

  /** Back-compatible name used by older callers. */
  playNote(event, when, speed) {
    this.play(event, when, speed);
  }

  _sampled(strip, bank, o) {
    const ctx = this.ctx;
    const sound = strip.sound;
    const muted = (o.palmMute || o.dead) && bank.has('m');
    const sample = bank.nearest(o.midi, muted ? 'm' : 'n');
    if (!sample) return null;

    const src = ctx.createBufferSource();
    src.buffer = sample.buffer;
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    src.connect(filter).connect(env).connect(strip.input);

    const when = o.when;
    const rate = Math.pow(2, (o.midi - sample.midi - (sample.cents || 0) / 100) / 12);
    let end = when + o.duration;
    let peak = velocityGain(o.velocity) * (sample.gain || 1) * 0.9;
    let offset = sample.shift || 0;
    let release = RELEASE[sound] || 0.06;

    filter.type = 'lowpass';
    filter.frequency.value = sound === 'steel' ? 12000 : 9000;
    filter.Q.value = 0.3;
    if (sound === 'synthbass') {
      filter.frequency.value = 900;
      filter.Q.value = 4;
    } else if (sound === 'bells') {
      filter.type = 'highpass';
      filter.frequency.value = 300;
    }

    if (o.dead) {
      // Choked string: a short filtered thump with no pitch to speak of.
      filter.frequency.value = 1300;
      filter.Q.value = 1.2;
      end = when + Math.min(o.duration, 0.06);
      peak *= 0.7;
    } else if (o.palmMute) {
      filter.frequency.value = muted ? 2600 : 700;
      filter.Q.value = 0.8;
      end = when + Math.min(o.duration, 0.3);
      peak *= muted ? 0.95 : 1.1;
    } else if (o.harmonic) {
      filter.type = 'highpass';
      filter.frequency.value = 440 * Math.pow(2, (o.midi - 69) / 12) * 0.75;
      end = when + Math.max(o.duration, 1.2);
      release = 0.25;
      peak *= 0.8;
    }
    if (o.legatoIn) {
      offset += 0.014; // skip the pick attack
      peak *= 0.8;
    }
    if (o.letRing) end = Math.max(end, when + 2.5);

    // Envelope: fast attack, the sample's own decay, then (when it loops) a
    // steady exponential decay at the measured rate, and a release.
    const g = env.gain;
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(peak, when + (o.legatoIn ? 0.008 : 0.002));
    if (o.palmMute && !muted) g.setTargetAtTime(0.0001, when + 0.02, 0.075);
    if (o.palmMute && muted) g.setTargetAtTime(0.0001, when + 0.05, 0.12);
    if (o.dead) g.setTargetAtTime(0.0001, when + 0.01, 0.018);
    if (sample.loop && !muted && !o.dead) {
      src.loop = true;
      src.loopStart = sample.loop[0] + (sample.shift || 0);
      src.loopEnd = Math.min(sample.buffer.duration, sample.loop[1] + (sample.shift || 0));
      const loopAt = when + Math.max(0, src.loopStart - offset) / rate;
      if (loopAt < end && sample.decay) g.setTargetAtTime(0, loopAt, 8.686 / (sample.decay * rate));
    }
    g.setTargetAtTime(0, end, release);

    // Pitch: base rate, then bends / slides / vibrato.
    const pr = src.playbackRate;
    pr.setValueAtTime(rate, when);
    const span = end - when;
    if (o.bend && o.bend.length) {
      pr.setValueAtTime(rate * Math.pow(2, o.bend[0].value / 12), when);
      for (const p of o.bend.slice(1)) pr.linearRampToValueAtTime(rate * Math.pow(2, p.value / 12), when + Math.min(1, p.position) * span);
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
      lfo.stop(end + release * 6);
    }

    const stopAt = end + release * 6 + 0.02;
    src.start(when, Math.min(offset, sample.buffer.duration - 0.01));
    src.stop(stopAt);
    return this._track({ src, env, end, stopAt, lfo });
  }

  _synth(strip, patch, o) {
    const ctx = this.ctx;
    const when = o.when;
    const end = when + o.duration;
    const freq = 440 * Math.pow(2, (o.midi - 69) / 12);
    const env = ctx.createGain();
    env.connect(strip.input);

    let head = env;
    const filters = [];
    if (patch.formants) {
      const sum = ctx.createGain();
      for (const [f, q, gain] of patch.formants) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = f;
        bp.Q.value = q;
        const amount = ctx.createGain();
        amount.gain.value = gain * 3;
        sum.connect(bp).connect(amount).connect(env);
      }
      head = sum;
    } else if (patch.filter) {
      const filter = ctx.createBiquadFilter();
      filter.type = patch.filter[0];
      filter.frequency.value = Math.min(16000, patch.filter[1] + freq);
      filter.Q.value = patch.filter[2];
      if (patch.sweep) {
        filter.frequency.setValueAtTime(filter.frequency.value * patch.sweep, when);
        filter.frequency.setTargetAtTime(filter.frequency.value, when + 0.02, 0.08);
      }
      filter.connect(env);
      filters.push(filter);
      head = filter;
    }

    const oscs = patch.osc.map(([type, detune, gain]) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const amount = ctx.createGain();
      amount.gain.value = gain;
      osc.connect(amount).connect(head);
      return osc;
    });
    if (patch.vibrato || o.vibrato) {
      const [rate, depth] = patch.vibrato || [5.5, 12];
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const amount = ctx.createGain();
      amount.gain.value = o.vibrato ? depth * 2.5 : depth;
      lfo.connect(amount);
      for (const osc of oscs) amount.connect(osc.detune);
      oscs.push(lfo);
    }
    if (o.bend && o.bend.length) {
      for (const osc of oscs.slice(0, patch.osc.length)) {
        osc.frequency.setValueAtTime(freq * Math.pow(2, o.bend[0].value / 12), when);
        for (const p of o.bend.slice(1)) osc.frequency.linearRampToValueAtTime(freq * Math.pow(2, p.value / 12), when + Math.min(1, p.position) * o.duration);
      }
    }

    const peak = velocityGain(o.velocity) * 0.5;
    const g = env.gain;
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(peak, when + patch.attack);
    g.setTargetAtTime(peak * patch.sustain, when + patch.attack, 0.2);
    g.setTargetAtTime(0, Math.max(end, when + patch.attack), patch.release / 3);
    const stopAt = Math.max(end, when + patch.attack) + patch.release * 2 + 0.05;
    for (const osc of oscs) {
      osc.start(when);
      osc.stop(stopAt);
    }
    return this._track({ src: oscs[0], extra: oscs.slice(1), env, end, stopAt });
  }

  _drum(strip, event, when, speed) {
    const bank = this.banks.get('drums');
    if (!bank) return;
    const info = drumInfo(event.drum);
    const velocity = Math.max(0.05, event.velocity ?? 0.8);
    let id = info.sound;
    if (velocity < 0.42 && DRUM_SOFT[id]) id = DRUM_SOFT[id];
    else if (DRUM_ROUND_ROBIN[id]) id = DRUM_ROUND_ROBIN[id][this.robin++ % DRUM_ROUND_ROBIN[id].length];
    const sample = bank.get(id) || bank.get(info.sound);
    if (!sample) return;

    // A closing or pedalled hi-hat stops the open one.
    if (info.group) {
      const prev = strip.groups.get(info.group);
      if (prev && prev.end > when) this._choke(prev, when, 0.025);
    }

    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = sample.buffer;
    // ±1 % pitch so repeated hits do not sound machine-gunned.
    src.playbackRate.value = info.rate * (1 + (Math.random() - 0.5) * 0.02);
    const env = ctx.createGain();
    src.connect(env).connect(strip.panBus(info.pan));
    const peak = velocityGain(velocity) * info.gain;
    env.gain.setValueAtTime(peak, when);
    let end = when + sample.buffer.duration / src.playbackRate.value;
    if (info.choke) {
      end = when + info.choke / Math.min(1, speed);
      env.gain.setTargetAtTime(0, end, 0.03);
    }
    const stopAt = end + 0.2;
    src.start(when, sample.shift || 0);
    src.stop(stopAt);
    const voice = this._track({ src, env, end, stopAt });
    if (info.group) strip.groups.set(info.group, voice);
    this.stats.drums++;
  }

  _track(voice) {
    this.live.add(voice);
    voice.src.onended = () => {
      this.live.delete(voice);
      try {
        voice.env.disconnect();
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
      const stopAt = at + tau * 8;
      if (stopAt < voice.stopAt) {
        voice.src.stop(stopAt);
        for (const osc of voice.extra || []) osc.stop(stopAt);
        if (voice.lfo) voice.lfo.stop(stopAt);
        voice.stopAt = stopAt;
      }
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
    for (const voice of this.live) this._choke(voice, now, 0.015);
    this.lastVoice.clear();
    for (const strip of this.strips.values()) strip.groups.clear();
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
}

/** The old single-guitar engine's name, kept for existing imports. */
export { BandAudio as GuitarAudio };

/* ------------------------------------------------------------------ *
 * Channel strip
 * ------------------------------------------------------------------ */

class Strip {
  constructor(audio, settings) {
    const ctx = audio.ctx;
    this.ctx = ctx;
    this.sound = settings.info.sound;
    this.input = ctx.createGain();
    this.fader = ctx.createGain();
    this.fader.gain.value = settings.volume * LEVEL[this.sound];
    this.gate = ctx.createGain();
    this.gate.gain.value = settings.gain;
    this.groups = new Map();
    this.panBuses = new Map();
    this.nodes = [];

    let head = this.input;
    const chain = (node) => {
      head.connect(node);
      this.nodes.push(node);
      head = node;
      return node;
    };
    if (this.sound === 'electric') {
      this.amp = new Amp(ctx, audio.cabImpulse);
      head.connect(this.amp.input);
      head = this.amp.output;
      this.amp.setTone(settings.tone);
    } else if (this.sound === 'bass' || this.sound === 'synthbass') {
      chain(biquadNode(ctx, 'highpass', 32, 0.7));
      chain(biquadNode(ctx, 'peaking', 750, 0.9, 3));
      const grit = chain(ctx.createWaveShaper());
      grit.curve = makeDriveCurve(1.4);
      const comp = chain(ctx.createDynamicsCompressor());
      setParams(comp, { threshold: -20, knee: 6, ratio: 4, attack: 0.008, release: 0.12 });
    } else if (this.sound === 'steel') {
      chain(biquadNode(ctx, 'highshelf', 3500, 0.7, 4));
      chain(biquadNode(ctx, 'peaking', 250, 1, -2));
    } else if (this.sound === 'drums') {
      const comp = chain(ctx.createDynamicsCompressor());
      setParams(comp, { threshold: -16, knee: 4, ratio: 3, attack: 0.004, release: 0.15 });
    }
    head.connect(this.fader);
    this.fader.connect(this.gate);

    this.panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (this.panner) {
      this.panner.pan.value = settings.pan;
      this.gate.connect(this.panner).connect(audio.mix);
    } else {
      this.gate.connect(audio.mix);
    }
    this.send = ctx.createGain();
    this.send.gain.value = REVERB[this.sound] ?? 0.1;
    this.gate.connect(this.send).connect(audio.reverbIn);
  }

  /** Drums: a few pre-panned buses (one per kit position) instead of a panner per hit. */
  panBus(pan) {
    if (!pan || !this.ctx.createStereoPanner) return this.input;
    let bus = this.panBuses.get(pan);
    if (!bus) {
      bus = this.ctx.createStereoPanner();
      bus.pan.value = pan;
      bus.connect(this.input);
      this.panBuses.set(pan, bus);
    }
    return bus;
  }

  dispose() {
    for (const node of [this.input, this.fader, this.gate, this.panner, this.send, ...this.nodes, ...this.panBuses.values()]) {
      try {
        if (node) node.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    if (this.amp) this.amp.dispose();
  }
}

/** Guitar amp: clean and drive channels into a cabinet impulse response. */
class Amp {
  constructor(ctx, impulse) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    // Clean channel: a touch of high shelf sparkle and low-end tightening.
    this.cleanGain = ctx.createGain();
    this.input.connect(biquadNode(ctx, 'highpass', 70, 0.7)).connect(biquadNode(ctx, 'highshelf', 3200, 0.7, 2)).connect(this.cleanGain);

    // Drive channel.
    this.preGain = ctx.createGain();
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = makeDriveCurve(2.2);
    this.shaper.oversample = '4x';
    this.driveGain = ctx.createGain();
    this.input
      .connect(biquadNode(ctx, 'highpass', 110, 0.7))
      .connect(biquadNode(ctx, 'peaking', 850, 0.8, 5))
      .connect(this.preGain)
      .connect(this.shaper)
      .connect(biquadNode(ctx, 'lowpass', 5200, 0.5))
      .connect(this.driveGain);

    // Cabinet: convolution blended with a dry path (clean tones keep shimmer).
    const amp = ctx.createGain();
    this.cleanGain.connect(amp);
    this.driveGain.connect(amp);
    this.cab = ctx.createConvolver();
    this.cab.normalize = true;
    this.cab.buffer = impulse;
    this.cabWet = ctx.createGain();
    this.cabDry = ctx.createGain();
    amp.connect(this.cab).connect(this.cabWet).connect(this.output);
    amp.connect(this.cabDry).connect(this.output);
    this.nodes = [this.input, this.cleanGain, this.preGain, this.shaper, this.driveGain, amp, this.cab, this.cabWet, this.cabDry];
  }

  setTone(name) {
    const t = TONES[name] || TONES.clean;
    ramp(this.cleanGain.gain, t.clean, this.ctx);
    ramp(this.driveGain.gain, t.drive, this.ctx);
    ramp(this.preGain.gain, t.preGain, this.ctx);
    ramp(this.cabWet.gain, t.wet, this.ctx);
    ramp(this.cabDry.gain, 1 - t.wet, this.ctx);
  }

  dispose() {
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        /* already disconnected */
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Sample packs
 * ------------------------------------------------------------------ */

class SampleBank {
  constructor(samples) {
    this.byId = new Map(samples.map((s) => [s.id, s]));
    this.tuned = new Map(); // prefix → samples sorted by midi
    for (const s of samples) {
      if (s.midi === undefined) continue;
      const prefix = s.id.replace(/\d.*$/, '');
      if (!this.tuned.has(prefix)) this.tuned.set(prefix, []);
      this.tuned.get(prefix).push(s);
    }
    for (const list of this.tuned.values()) list.sort((a, b) => a.midi - b.midi);
    this.rr = 0;
  }

  get(id) {
    return this.byId.get(id) || null;
  }

  has(prefix) {
    return this.tuned.has(prefix);
  }

  /** Nearest sample in pitch; round-robins between equally near ones. */
  nearest(midi, prefix = 'n') {
    const list = this.tuned.get(prefix) || this.tuned.get('n');
    if (!list || !list.length) return null;
    let best = list[0];
    for (const s of list) if (Math.abs(s.midi - midi) < Math.abs(best.midi - midi)) best = s;
    const ties = list.filter((s) => s.midi === best.midi);
    return ties.length > 1 ? ties[this.rr++ % ties.length] : best;
  }
}

/** Pack format: uint32 header length, JSON header, AAC files back to back. */
async function loadPack(ctx, url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Sound pack ${url} failed to load (${response.status})`);
  const data = await response.arrayBuffer();
  const headerLength = new DataView(data).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headerLength)));
  const base = 4 + headerLength;
  const samples = await Promise.all(
    header.samples.map(async (s) => {
      const buffer = await decode(ctx, data.slice(base + s.offset, base + s.offset + s.length));
      return { ...s, buffer, shift: decoderShift(buffer, s.onset || 0) };
    })
  );
  return new SampleBank(samples);
}

function decode(ctx, bytes) {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(bytes, resolve, reject);
    if (p && p.then) p.then(resolve, reject);
  });
}

/**
 * Decoders differ in how much encoder delay they trim; the attack's measured
 * position against the one recorded at build time gives the difference.
 */
function decoderShift(buffer, onset) {
  const data = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  const threshold = peak * 0.03;
  let first = 0;
  while (first < data.length && Math.abs(data[first]) < threshold) first++;
  const shift = first / buffer.sampleRate - onset;
  return shift > 0.0005 && shift < 0.1 ? shift : 0;
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/** Velocity (0..1.1) → gain, roughly how loudness follows playing strength. */
function velocityGain(velocity) {
  return Math.pow(Math.max(0, velocity ?? 0.8), 1.5);
}

/** The file's mixer volume (GP default 13/16) as a fader gain where the default is 1. */
function fileVolume(track) {
  const v = track.volume ?? 0.8;
  return Math.min(1.5, Math.pow(v / 0.8125, 2));
}

function ramp(param, value, ctx) {
  if (ctx) param.setTargetAtTime(value, ctx.currentTime, 0.03);
  else param.value = value;
}

function setParams(comp, values) {
  for (const [name, value] of Object.entries(values)) comp[name].value = value;
}

function biquadNode(ctx, type, frequency, q, gain = 0) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = q;
  f.gain.value = gain;
  return f;
}

/** Soft-clipping transfer curve with slight asymmetry (tube-like even harmonics). */
function makeDriveCurve(amount) {
  const n = 2048;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(amount * x + 0.12 * x * x) * (amount > 2 ? 0.92 : 1 / Math.tanh(amount));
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
  const length = Math.round(sr * 0.05);
  const buffer = ctx.createBuffer(1, length, sr);
  const data = buffer.getChannelData(0);
  const rand = seeded(1234567);
  for (let i = 0; i < length; i++) data[i] = rand() * Math.exp(-i / sr / 0.0045) + (i === 0 ? 1.5 : 0);
  const filters = [
    biquad('highpass', 75, 0.7, 0, sr),
    biquad('peaking', 110, 1.2, 4, sr),
    biquad('peaking', 2400, 1.4, 4, sr),
    biquad('peaking', 450, 1, -2, sr),
    biquad('lowpass', 4800, 0.9, 0, sr),
    biquad('lowpass', 6000, 0.7, 0, sr),
  ];
  for (const f of filters) f.run(data);
  normalise(data);
  return buffer;
}

/** A small room: stereo decaying noise, darker as it fades (RT60 about 1.3 s). */
function makeRoomImpulse(ctx) {
  const sr = ctx.sampleRate;
  const length = Math.round(sr * 1.5);
  const predelay = Math.round(sr * 0.012);
  const buffer = ctx.createBuffer(2, length, sr);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    const rand = seeded(c ? 99991 : 424242);
    let lp = 0;
    for (let i = predelay; i < length; i++) {
      const t = (i - predelay) / sr;
      const k = Math.min(0.95, 0.25 + t * 0.6); // the tail loses its highs
      lp = lp * k + rand() * (1 - k);
      data[i] = lp * Math.exp((-6.9 * t) / 1.3) * (1 + 2 * (1 - k));
    }
    // A few early reflections.
    for (const [ms, g] of [[7, 0.5], [13, 0.35], [21, 0.28], [29, 0.2]]) data[predelay + Math.round((ms + c * 1.7) * sr / 1000)] += g * (c ? -1 : 1);
    biquad('highpass', 180, 0.7, 0, sr).run(data);
  }
  return buffer;
}

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff - 0.5;
  };
}

function normalise(data) {
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < data.length; i++) data[i] /= peak || 1;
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
