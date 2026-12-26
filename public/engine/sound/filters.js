/**
 * Building blocks of the sound engine: filters, oversampling, waves, noise.
 * Everything works in place on short Float32Array blocks and allocates
 * nothing while sound is running.
 */

/** One second-order filter section (transposed direct form II). */
export class Biquad {
  constructor() {
    this.b0 = 1;
    this.b1 = 0;
    this.b2 = 0;
    this.a1 = 0;
    this.a2 = 0;
    this.z1 = 0;
    this.z2 = 0;
  }

  reset() {
    this.z1 = 0;
    this.z2 = 0;
  }

  /**
   * @param {'low'|'high'|'peak'|'lowshelf'|'highshelf'|'band'} type
   * @param {number} f Hz   @param {number} q   @param {number} db gain for peak and shelves
   */
  set(type, f, q, db, rate) {
    const w = (2 * Math.PI * Math.min(f, rate * 0.47)) / rate;
    const c = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const A = Math.pow(10, (db || 0) / 40);
    let b0;
    let b1;
    let b2;
    let a0;
    let a1;
    let a2;
    if (type === 'low' || type === 'high') {
      const k = type === 'low' ? 1 - c : 1 + c;
      b0 = k / 2;
      b1 = type === 'low' ? k : -k;
      b2 = k / 2;
      a0 = 1 + alpha;
      a1 = -2 * c;
      a2 = 1 - alpha;
    } else if (type === 'band') {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * c;
      a2 = 1 - alpha;
    } else if (type === 'peak') {
      b0 = 1 + alpha * A;
      b1 = -2 * c;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * c;
      a2 = 1 - alpha / A;
    } else {
      const s = type === 'lowshelf' ? 1 : -1;
      const k = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - s * (A - 1) * c + k);
      b1 = s * 2 * A * (A - 1 - s * (A + 1) * c);
      b2 = A * (A + 1 - s * (A - 1) * c - k);
      a0 = A + 1 + s * (A - 1) * c + k;
      a1 = -s * 2 * (A - 1 + s * (A + 1) * c);
      a2 = A + 1 + s * (A - 1) * c - k;
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
    return this;
  }

  process(x, n) {
    const { b0, b1, b2, a1, a2 } = this;
    let { z1, z2 } = this;
    for (let i = 0; i < n; i++) {
      const v = x[i];
      const y = b0 * v + z1;
      z1 = b1 * v - a1 * y + z2;
      z2 = b2 * v - a2 * y;
      x[i] = y;
    }
    this.z1 = z1;
    this.z2 = z2;
  }

  /** Gain in dB at f Hz (for tests and tuning). */
  response(f, rate) {
    const w = (2 * Math.PI * f) / rate;
    const mag = (p, q, r) => (p + q * Math.cos(w) + r * Math.cos(2 * w)) ** 2 + (q * Math.sin(w) + r * Math.sin(2 * w)) ** 2;
    return 10 * Math.log10(mag(this.b0, this.b1, this.b2) / mag(1, this.a1, this.a2));
  }
}

/** Several sections in a row: new Chain(rate, [['peak', 2800, 1, 6], ['low', 5000, 0.8]]). */
export class Chain {
  constructor(rate, bands) {
    this.rate = rate;
    this.set(bands);
  }

  set(bands) {
    this.sections = bands.map(([type, f, q, db]) => new Biquad().set(type, f, q, db, this.rate));
  }

  reset() {
    for (const section of this.sections) section.reset();
  }

  process(x, n) {
    for (let i = 0; i < this.sections.length; i++) this.sections[i].process(x, n);
  }

  response(f) {
    return this.sections.reduce((sum, section) => sum + section.response(f, this.rate), 0);
  }
}

/* ------------------------------------------------------------------ *
 * Oversampling
 * ------------------------------------------------------------------ */

/**
 * Doubles or halves the sample rate with a pair of all-pass branches (a
 * half-band filter that costs four multiplications per sample). Distortion
 * runs at the doubled rate so that the overtones it creates do not fold back
 * into the audible range. The four coefficients are tuned for a clean stop
 * band above 0.4 of the doubled rate; tests/sound.test.mjs checks it.
 */
const A0 = 0.07986642623635751;
const A1 = 0.5453536510711322;
const B0 = 0.28382934487410993;
const B1 = 0.8344118914807379;

export class Doubler {
  constructor() {
    this.s = new Float64Array(8);
  }

  reset() {
    this.s.fill(0);
  }

  /** x[0..n) → out[0..2n) */
  up(x, out, n) {
    const s = this.s;
    let ax0 = s[0];
    let ay0 = s[1];
    let ay1 = s[2];
    let bx0 = s[3];
    let by0 = s[4];
    let by1 = s[5];
    for (let i = 0; i < n; i++) {
      const v = x[i];
      let y = A0 * (v - ay0) + ax0;
      let z = A1 * (y - ay1) + ay0;
      ax0 = v;
      ay0 = y;
      ay1 = z;
      out[2 * i] = z;
      y = B0 * (v - by0) + bx0;
      z = B1 * (y - by1) + by0;
      bx0 = v;
      by0 = y;
      by1 = z;
      out[2 * i + 1] = z;
    }
    s[0] = ax0;
    s[1] = ay0;
    s[2] = ay1;
    s[3] = bx0;
    s[4] = by0;
    s[5] = by1;
  }

  /** x[0..2n) → out[0..n) */
  down(x, out, n) {
    const s = this.s;
    let ax0 = s[0];
    let ay0 = s[1];
    let ay1 = s[2];
    let bx0 = s[3];
    let by0 = s[4];
    let by1 = s[5];
    let held = s[6];
    for (let i = 0; i < n; i++) {
      let v = x[2 * i];
      let y = A0 * (v - ay0) + ax0;
      const p = A1 * (y - ay1) + ay0;
      ax0 = v;
      ay0 = y;
      ay1 = p;
      out[i] = 0.5 * (p + held);
      v = x[2 * i + 1];
      y = B0 * (v - by0) + bx0;
      held = B1 * (y - by1) + by0;
      bx0 = v;
      by0 = y;
      by1 = held;
    }
    s[0] = ax0;
    s[1] = ay0;
    s[2] = ay1;
    s[3] = bx0;
    s[4] = by0;
    s[5] = by1;
    s[6] = held;
  }
}

/* ------------------------------------------------------------------ *
 * Valve-style saturation
 * ------------------------------------------------------------------ */

/**
 * y = x / sqrt(1 + x²) with a bias for even overtones. Instead of the curve
 * itself this returns its average between two neighbouring samples, which has
 * an exact closed form and takes most of the aliasing away.
 */
export class Saturator {
  constructor() {
    this.x1 = 0;
    this.r1 = 1;
    this.dc = 0;
    this.setBias(0);
  }

  setBias(bias) {
    this.bias = bias;
    this.rest = bias / Math.sqrt(1 + bias * bias);
    this.x1 = bias;
    this.r1 = Math.sqrt(1 + bias * bias);
  }

  process(x, n, gain) {
    const { bias, rest } = this;
    let { x1, r1 } = this;
    for (let i = 0; i < n; i++) {
      const v = x[i] * gain + bias;
      const r = Math.sqrt(1 + v * v);
      x[i] = (v + x1) / (r + r1) - rest;
      x1 = v;
      r1 = r;
    }
    this.x1 = x1;
    this.r1 = r1;
  }
}

/** First-order high- and low-pass in one go: takes rumble and fizz off between stages. */
export class Coupling {
  constructor(rate, high, low) {
    this.rate = rate;
    this.h = 0;
    this.l = 0;
    this.set(high, low);
  }

  set(high, low) {
    this.kh = 1 - Math.exp((-2 * Math.PI * high) / this.rate);
    this.kl = 1 - Math.exp((-2 * Math.PI * low) / this.rate);
  }

  reset() {
    this.h = 0;
    this.l = 0;
  }

  process(x, n) {
    const { kh, kl } = this;
    let { h, l } = this;
    for (let i = 0; i < n; i++) {
      h += kh * (x[i] - h);
      l += kl * (x[i] - h - l);
      x[i] = l;
    }
    this.h = h;
    this.l = l;
  }
}

/* ------------------------------------------------------------------ *
 * Noise and wave tables
 * ------------------------------------------------------------------ */

/** Small, fast, repeatable random numbers in 0..1. */
export class Random {
  constructor(seed = 1) {
    this.state = seed >>> 0 || 1;
  }

  next() {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state / 4294967296;
  }

  /** -1..1 */
  signed() {
    return this.next() * 2 - 1;
  }
}

export const TABLE = 2048;

/**
 * One cycle of a wave for every octave, each with only the overtones that
 * still fit below 18 kHz, so that no note aliases.
 * @param {(k: number) => number} partial level of overtone k (1 = fundamental)
 */
export function makeWave(partial, rate) {
  const levels = [];
  for (let octave = 0; octave < 10; octave++) {
    const top = 32 * 2 ** octave; // highest fundamental this level serves
    const count = Math.max(1, Math.min(200, Math.floor(Math.min(18000, rate * 0.42) / top)));
    const table = new Float32Array(TABLE + 1);
    for (let k = 1; k <= count; k++) {
      const level = partial(k);
      if (!level) continue;
      const soften = 0.5 + 0.5 * Math.cos((Math.PI * (k - 1)) / (count + 1));
      // A turning pointer instead of Math.sin: the tables take milliseconds.
      const step = (2 * Math.PI * k) / TABLE;
      const cos = Math.cos(step);
      const sin = Math.sin(step);
      let x = level * (count > 8 ? soften : 1);
      let y = 0;
      for (let i = 0; i < TABLE; i++) {
        table[i] += y;
        const turned = x * cos - y * sin;
        y = x * sin + y * cos;
        x = turned;
      }
    }
    table[TABLE] = table[0];
    levels.push(table);
  }
  let peak = 0;
  for (const v of levels[3]) peak = Math.max(peak, Math.abs(v));
  for (const table of levels) for (let i = 0; i <= TABLE; i++) table[i] /= peak || 1;
  return levels;
}

export const waveLevel = (hz) => Math.max(0, Math.min(9, Math.ceil(Math.log2(hz / 32))));
