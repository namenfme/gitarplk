/**
 * What stands between the instrument and the room: a guitar amplifier with
 * its speaker cabinet, a bass amplifier, and the wooden body of an acoustic.
 */

import { Chain, Coupling, Doubler, Saturator } from './filters.js';

/** Speaker cabinet with a microphone in front of it. */
const CABINETS = {
  // Closed 4x12: thick lows, a bite around 3 kHz and nothing above 6 kHz.
  stack: {
    bands: [
      ['high', 82, 0.9],
      ['peak', 118, 1.3, 3.5],
      ['peak', 430, 0.8, -4.5],
      ['peak', 1500, 1.2, -1.5],
      ['peak', 2900, 1.1, 6],
      ['low', 5200, 0.85],
      ['low', 5600, 0.7],
    ],
    echo: [0.00037, 0.22, 0.00093, -0.12],
  },
  // Open-back 2x12: airier, for clean sounds.
  combo: {
    bands: [
      ['high', 92, 0.8],
      ['peak', 180, 1, 2.5],
      ['peak', 520, 0.8, -3],
      ['peak', 2400, 0.9, 4],
      ['highshelf', 4200, 0.7, -2],
      ['low', 6800, 0.75],
    ],
    echo: [0.00029, 0.18, 0.00071, -0.1],
  },
};

/**
 * Tones of the guitar amp. Signal path: pickup → input filter → boost →
 * stage 1 → stage 2 → tone controls → cabinet.
 */
export const TONES = {
  clean: { label: 'Clean', high: 60, bands: [['peak', 2600, 0.8, 2]], g1: 1.1, bias1: 0.12, mid: [30, 11000], g2: 0.7, bias2: 0, out: 1.25, cab: 'combo' },
  crunch: { label: 'Crunch', high: 95, bands: [['peak', 750, 0.7, 4]], g1: 9, bias1: 0.35, mid: [90, 7000], g2: 1.6, bias2: 0.1, out: 0.42, cab: 'stack' },
  drive: { label: 'Drive', high: 130, bands: [['peak', 820, 0.7, 6]], g1: 42, bias1: 0.3, mid: [120, 5600], g2: 4.2, bias2: 0.12, out: 0.33, cab: 'stack' },
};

export class GuitarAmp {
  constructor(rate, tone = 'clean', block = 128) {
    this.rate = rate;
    this.hot = new Float32Array(block * 2);
    this.doubler = new Doubler();
    this.halver = new Doubler();
    this.stage1 = new Saturator();
    this.stage2 = new Saturator();
    this.delay = new Float32Array(256);
    this.d = 0;
    this.setTone(tone);
  }

  setTone(name) {
    const tone = TONES[name] || TONES.clean;
    if (this.tone === tone) return;
    this.tone = tone;
    this.input = new Chain(this.rate, [['high', tone.high, 0.7], ...tone.bands]);
    this.between = new Coupling(this.rate * 2, tone.mid[0], tone.mid[1]);
    this.stage1.setBias(tone.bias1);
    this.stage2.setBias(tone.bias2);
    const cabinet = CABINETS[tone.cab];
    this.cabinet = new Chain(this.rate, cabinet.bands);
    const [t1, g1, t2, g2] = cabinet.echo;
    this.echo = [Math.round(t1 * this.rate), g1, Math.round(t2 * this.rate), g2];
  }

  process(x, n) {
    const { hot, tone } = this;
    this.input.process(x, n);
    this.doubler.up(x, hot, n);
    this.stage1.process(hot, 2 * n, tone.g1);
    this.between.process(hot, 2 * n);
    this.stage2.process(hot, 2 * n, tone.g2);
    this.halver.down(hot, x, n);
    this.cabinet.process(x, n);
    // Reflections off the baffle: the small ripples every miked speaker has.
    const { delay } = this;
    const [t1, g1, t2, g2] = this.echo;
    let { d } = this;
    for (let i = 0; i < n; i++) {
      const v = x[i];
      delay[d] = v;
      x[i] = (v + g1 * delay[(d - t1) & 255] + g2 * delay[(d - t2) & 255]) * tone.out;
      d = (d + 1) & 255;
    }
    this.d = d;
  }
}

/** Bass: a touch of valve warmth, gentle levelling and a 4x10 cabinet. */
export class BassAmp {
  constructor(rate) {
    this.stage = new Saturator();
    this.stage.setBias(0.18);
    this.pre = new Chain(rate, [['high', 34, 0.7], ['lowshelf', 95, 0.7, 3], ['peak', 420, 0.8, -2.5]]);
    this.post = new Chain(rate, [['peak', 1300, 0.8, 3], ['low', 4600, 0.7]]);
    this.env = 0;
    this.attack = 1 - Math.exp(-1 / (0.006 * rate));
    this.fall = 1 - Math.exp(-1 / (0.16 * rate));
  }

  process(x, n) {
    this.pre.process(x, n);
    let { env } = this;
    const { attack, fall } = this;
    for (let i = 0; i < n; i++) {
      const v = Math.abs(x[i]);
      env += (v > env ? attack : fall) * (v - env);
      x[i] *= env > 0.12 ? Math.sqrt(0.12 / env) : 1;
    }
    this.env = env;
    this.stage.process(x, n, 1.9);
    this.post.process(x, n);
  }
}

/** Wooden bodies: resonances of the air and the top, and what the pickup kept back. */
export const BODIES = {
  steel: [
    ['high', 70, 0.7],
    ['peak', 106, 3, 5],
    ['peak', 212, 2.6, 6],
    ['peak', 390, 2, 1.5],
    ['peak', 1900, 0.55, 6],
    ['highshelf', 4800, 0.7, 8],
    ['low', 13500, 0.7],
  ],
  nylon: [
    ['high', 62, 0.7],
    ['highshelf', 5000, 0.7, 2],
  ],
  harp: [['high', 45, 0.7], ['peak', 250, 0.8, 2]],
  // The piano recordings are of soft notes: bring the hammers forward.
  piano: [['high', 30, 0.7], ['peak', 1700, 0.6, 6], ['highshelf', 3200, 0.7, 7]],
  banjo: [
    ['high', 150, 0.7],
    ['peak', 320, 1.4, 5],
    ['peak', 760, 1.6, 6],
    ['peak', 2300, 1, 4],
    ['highshelf', 5200, 0.7, 7],
    ['low', 11000, 0.7],
  ],
};
