/**
 * Everything that is not a string: keys, bowed strings, brass, voices and
 * synths, made from wave tables, FM and ringing modes; plus the player for
 * the drum and piano recordings.
 */

import { TABLE, makeWave, waveLevel } from './filters.js';
import { midiToHz } from './string-math.js';

/** Overtone recipes. */
const RECIPES = {
  saw: (k) => 1 / k,
  square: (k) => (k % 2 ? 1 / k : 0),
  sine: (k) => (k === 1 ? 1 : 0),
  // Drawbars 8 8 6 5 3 2 4, one octave down so that the 16' is overtone 1.
  organ: (k) => ({ 1: 0.75, 2: 1, 3: 0.5, 4: 0.6, 6: 0.32, 8: 0.36, 10: 0.1, 12: 0.12, 16: 0.14 })[k] || 0,
  reed: (k) => (k % 2 ? 1 / Math.pow(k, 0.85) : 0.28 / k),
  brass: (k) => Math.exp(-((k - 2.5) ** 2) / 26) / Math.pow(k, 0.55),
  bow: (k) => (1 / k) * (1 + 0.5 * Math.cos(k * 1.7)),
  glottis: (k) => 1 / Math.pow(k, 1.35),
};

/**
 * Patches. osc: [wave, detune in cents, level, octave shift]. cut: filter in
 * overtones above the note plus a fixed part, swept from `open` times that.
 */
export const PATCHES = {
  organ: { osc: [['organ', 0, 1, -1]], attack: 0.006, decay: 1, sustain: 1, release: 0.05, rotor: 6.4, level: 0.5 },
  strings: { osc: [['bow', -7, 0.6, 0], ['bow', 6, 0.6, 0], ['saw', 1, 0.3, 0]], cut: [5, 1500, 0.6], attack: 0.09, decay: 0.5, sustain: 0.9, release: 0.22, vibrato: [5.4, 9, 0.25], level: 0.42 },
  brass: { osc: [['brass', 0, 1, 0], ['saw', 5, 0.18, 0]], cut: [7, 700, 0.35], attack: 0.035, decay: 0.3, sustain: 0.85, release: 0.09, vibrato: [5, 7, 0.35], level: 0.5 },
  reed: { osc: [['reed', 0, 1, 0]], cut: [8, 1400, 0.7], attack: 0.03, decay: 0.3, sustain: 0.9, release: 0.08, vibrato: [5.2, 11, 0.3], level: 0.5 },
  flute: { osc: [['sine', 0, 1, 0], ['reed', 0, 0.12, 0]], breath: 0.05, attack: 0.05, decay: 0.2, sustain: 0.92, release: 0.1, vibrato: [5, 12, 0.35], level: 0.6 },
  voice: { osc: [['glottis', -4, 0.6, 0], ['glottis', 4, 0.6, 0]], breath: 0.015, attack: 0.06, decay: 0.4, sustain: 0.95, release: 0.13, vibrato: [5.3, 22, 0.28], level: 0.75 },
  choir: { osc: [['glottis', -9, 0.5, 0], ['glottis', 8, 0.5, 0], ['glottis', 1, 0.4, 0]], breath: 0.03, attack: 0.16, decay: 0.4, sustain: 0.95, release: 0.35, vibrato: [4.8, 14, 0.2], level: 0.7 },
  lead: { osc: [['saw', -5, 0.6, 0], ['square', 5, 0.4, 0]], cut: [9, 1200, 1.6], attack: 0.006, decay: 0.35, sustain: 0.8, release: 0.1, vibrato: [5.6, 10, 0.3], level: 0.42 },
  pad: { osc: [['saw', -9, 0.5, 0], ['saw', 9, 0.5, 0], ['sine', 0, 0.4, -1]], cut: [3, 700, 0.5], attack: 0.28, decay: 1, sustain: 0.9, release: 0.6, level: 0.45 },
  synthbass: { osc: [['saw', 0, 0.8, 0], ['square', 4, 0.5, -1]], cut: [3, 260, 3], attack: 0.004, decay: 0.28, sustain: 0.65, release: 0.06, level: 0.6 },
  epiano: { fm: { ratio: 1, index: 1.5, fall: 5, tine: 14, tineLevel: 0.22, tineFall: 16 }, attack: 0.002, decay: 2.4, sustain: 0, release: 0.12, level: 0.6 },
  bells: { modes: [[1, 1, 1.4], [2.76, 0.5, 2.8], [5.4, 0.3, 5], [8.93, 0.14, 9]], attack: 0.001, decay: 3, sustain: 0, release: 0.5, level: 0.45 },
  mallet: { modes: [[1, 1, 5], [3.93, 0.32, 13], [9.2, 0.12, 24]], attack: 0.001, decay: 2, sustain: 0, release: 0.12, level: 0.75 },
};

/** Vowels sung by the voice patches, laid over the whole part. */
export const VOWELS = [
  ['high', 110, 0.7],
  ['peak', 620, 2.2, 9],
  ['peak', 1080, 3, 6],
  ['peak', 1700, 1, -7],
  ['peak', 2650, 3, 8],
  ['low', 5200, 0.7],
];

const waveCache = new Map();

/** The wave tables a patch needs, built the first time it is asked for. */
export function wavesFor(patch, rate) {
  for (const [name] of patch.osc || []) {
    const key = `${name}@${rate}`;
    if (!waveCache.has(key)) waveCache.set(key, makeWave(RECIPES[name], rate));
  }
  return (patch.osc || []).map(([name]) => waveCache.get(`${name}@${rate}`));
}

const TAU = 2 * Math.PI;

export class SynthVoice {
  constructor(rate) {
    this.rate = rate;
    this.waves = [];
    this.active = false;
    this.phase = new Float64Array(3);
    this.ring = new Float64Array(8);
    this.level = 0;
  }

  start(patch, { hz, gain }) {
    this.patch = patch;
    this.waves = wavesFor(patch, this.rate);
    this.gain = gain * patch.level;
    this.active = true;
    this.released = false;
    this.phase[0] = 0;
    this.phase[1] = 0.37;
    this.phase[2] = 0.71;
    this.ring.fill(0);
    this.env = 0;
    this.stage = 0;
    this.age = 0;
    this.lp1 = 0;
    this.lp2 = 0;
    this.fmEnv = 1;
    this.tineEnv = 1;
    this.fading = 1;
    this.hz = hz;
    this.struck = Boolean(patch.modes); // resonators, set ringing by one impulse
  }

  tune(hz) {
    this.hz = hz;
  }

  release() {
    this.released = true;
  }

  damp() {
    this.released = true;
    this.fast = true;
  }

  render(out, from, to, random) {
    const { patch, rate } = this;
    const n = to - from;
    // Envelope, one step per block with a straight line in between.
    const seconds = n / rate;
    const before = this.env;
    if (this.released) {
      this.env *= Math.exp(-seconds / (this.fast ? 0.008 : patch.release / 2.2));
    } else if (this.stage === 0) {
      this.env = Math.min(1, this.env + seconds / patch.attack);
      if (this.env >= 1) this.stage = 1;
    } else {
      this.env += (patch.sustain - this.env) * (1 - Math.exp(-seconds / patch.decay));
    }
    const slope = (this.env - before) / n;
    let env = before;
    let hz = this.hz;
    this.age += seconds;
    if (patch.vibrato && !this.straight) {
      const [speed, cents, wait] = patch.vibrato;
      const depth = Math.max(0, Math.min(1, (this.age - wait) / 0.35)) * cents;
      hz *= Math.pow(2, (depth * Math.sin(TAU * speed * this.age)) / 1200);
    }
    const { gain } = this;
    let peak = 0;

    if (patch.fm) {
      const { fm } = patch;
      let [p, q] = this.phase;
      const step = hz / rate;
      const fall = Math.exp(-fm.fall / rate / 2);
      const tineFall = Math.exp(-fm.tineFall / rate / 2);
      let { fmEnv, tineEnv } = this;
      for (let i = from; i < to; i++) {
        env += slope;
        const tine = fm.tineLevel * tineEnv * Math.sin(TAU * q);
        const v = env * gain * Math.sin(TAU * p + fm.index * (0.25 + 0.75 * fmEnv) * gain * Math.sin(TAU * p * fm.ratio) + tine);
        p += step;
        q += step * fm.tine;
        if (p >= 1) p -= 1;
        if (q >= 1) q -= Math.floor(q);
        fmEnv *= fall;
        tineEnv *= tineFall;
        out[i] += v;
        if (v > peak) peak = v;
      }
      this.phase[0] = p;
      this.phase[1] = q;
      this.fmEnv = fmEnv;
      this.tineEnv = tineEnv;
    } else if (patch.modes) {
      const { ring } = this;
      patch.modes.forEach(([ratio, level, fall], m) => {
        const f = hz * ratio;
        if (f > rate * 0.42) return;
        const w = (TAU * f) / rate;
        const r = Math.exp(-(fall * (0.6 + f / 2600)) / rate);
        const c = 2 * r * Math.cos(w);
        const rr = r * r;
        let y1 = ring[2 * m];
        let y2 = ring[2 * m + 1];
        for (let i = from; i < to; i++) {
          const hit = this.struck && i === from ? level * Math.sin(w) : 0;
          const y = hit + c * y1 - rr * y2;
          y2 = y1;
          y1 = y;
          out[i] += y * gain * (this.released ? before + slope * (i - from) : 1);
        }
        ring[2 * m] = y1;
        ring[2 * m + 1] = y2;
        peak = Math.max(peak, Math.abs(y1) * gain, Math.abs(y2) * gain);
      });
      this.struck = false;
      if (!this.released) this.env = 1;
    } else {
      const { osc, cut, breath } = patch;
      let k = 1;
      if (cut) {
        const sweep = cut[2] + (1 - cut[2]) * Math.min(1, this.age / (cut[2] > 1 ? 0.16 : 0.08));
        const f = Math.min(rate * 0.4, (cut[0] * hz + cut[1]) * sweep);
        k = 1 - Math.exp((-TAU * f) / rate);
      }
      const { phase } = this;
      let { lp1, lp2 } = this;
      const buffer = SCRATCH;
      buffer.fill(0, 0, n);
      for (let o = 0; o < osc.length; o++) {
        const [, cents, level, octave] = osc[o];
        const f = hz * Math.pow(2, cents / 1200 + octave);
        const table = this.waves[o][waveLevel(f)];
        const step = (f / rate) * TABLE;
        let p = phase[o] * TABLE;
        for (let i = 0; i < n; i++) {
          const j = p | 0;
          buffer[i] += level * (table[j] + (table[j + 1] - table[j]) * (p - j));
          p += step;
          if (p >= TABLE) p -= TABLE;
        }
        phase[o] = p / TABLE;
      }
      for (let i = 0; i < n; i++) {
        env += slope;
        let v = buffer[i];
        if (breath) v += breath * random.signed();
        lp1 += k * (v - lp1);
        lp2 += k * (lp1 - lp2);
        v = lp2 * env * gain;
        out[from + i] += v;
        if (v > peak) peak = v;
      }
      this.lp1 = lp1;
      this.lp2 = lp2;
    }
    this.level = peak;
    if ((this.released && this.env < 1e-4) || (!patch.sustain && this.age > 0.4 && peak < 4e-5)) {
      this.active = false;
      this.fast = false;
    }
  }
}

const SCRATCH = new Float32Array(512);

/* ------------------------------------------------------------------ *
 * Recordings: drums and piano
 * ------------------------------------------------------------------ */

export class SampleVoice {
  constructor(rate) {
    this.rate = rate;
    this.active = false;
    this.level = 0;
  }

  /** @param {{ data: Float32Array, rate: number, start?: number }} sample */
  start(sample, { rate = 1, gain, left = 1, right = 1 }) {
    this.data = sample.data;
    this.pos = sample.start || 0;
    this.step = (rate * sample.rate) / this.rate;
    this.gain = gain;
    this.left = left;
    this.right = right;
    this.env = 1;
    this.fade = 1;
    this.active = true;
    this.released = false;
    this.level = gain;
  }

  /** Fades out with the given time constant in seconds. */
  release(seconds = 0.09) {
    this.released = true;
    this.fade = Math.exp(-1 / (seconds * this.rate));
  }

  damp() {
    this.release(0.008);
  }

  render(left, right, from, to) {
    const { data, step, gain, fade } = this;
    const gl = gain * this.left;
    const gr = gain * this.right;
    const end = data.length - 3;
    let { pos, env } = this;
    let peak = 0;
    for (let i = from; i < to; i++) {
      if (pos >= end) {
        this.active = false;
        break;
      }
      const k = pos | 0;
      const t = pos - k;
      let v;
      if (t === 0) v = data[k];
      else {
        const a = k > 0 ? data[k - 1] : 0;
        const b = data[k];
        const c = data[k + 1];
        const d = data[k + 2];
        v = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
      }
      v *= env;
      env *= fade;
      left[i] += v * gl;
      if (right) right[i] += v * gr;
      if (v > peak) peak = v;
      pos += step;
    }
    this.pos = pos;
    this.env = env;
    this.level = peak * gain;
    if (this.released && env < 2e-4) this.active = false;
  }
}

/** Playback step for a pitched recording, before the difference in sample rate. */
export const pitchStep = (sample, hz) => hz / midiToHz(sample.midi + (sample.cents || 0) / 100);
