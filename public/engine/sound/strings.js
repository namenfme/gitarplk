/**
 * Plucked strings, simulated.
 *
 * A StringVoice is one string ringing: a delay line one period long whose
 * output is fed back through the string's losses and stiffness (see
 * string-math.js). A short recorded pluck starts it. Because the string
 * really is a loop and not a recording, everything a player does to it is a
 * change to the loop: a bend shortens it, a hammer-on shortens it in one
 * step, a slide steps from fret to fret, a palm mute makes it lossy, and a
 * chord can ring for as long as the score asks.
 */

import { lossShelf, loopDelay, stiffnessCoefficient, STRING_DECAY, midiToHz } from './string-math.js';

/** How each guitar-like sound is strung: which plucks, how it fades. */
export const STRING_SOUNDS = {
  electric: { set: 'electric', decay: { ...STRING_DECAY.electric }, noise: 0, release: [170, 420], tone: 9000 },
  steel: { set: 'electric', decay: { ...STRING_DECAY.electric, D0: 8, D1: 80, corner: 2600 }, noise: 0.05, release: [150, 420], tone: 16000 },
  nylon: { set: 'nylon', decay: { ...STRING_DECAY.nylon }, noise: 0.012, release: [130, 380], tone: 9000 },
  harp: { set: 'nylon', decay: { ...STRING_DECAY.nylon, D0: 6 }, noise: 0, release: [45, 160], tone: 7000 },
  banjo: { set: 'electric', decay: { ...STRING_DECAY.electric, D0: 34, D1: 170, corner: 3200 }, noise: 0.08, release: [160, 400], tone: 16000 },
  bass: { set: 'bass', decay: { ...STRING_DECAY.bass }, noise: 0, release: [150, 420], tone: 5200 },
};

const SECTIONS = 4;
const SCRATCH = new Float32Array(256);

/**
 * Stiffness coefficients per semitone, worked out once per sample rate.
 * @returns {{ [set: string]: Float64Array }}
 */
export function stiffnessTable(rate) {
  const table = {};
  for (const set of ['electric', 'bass', 'nylon']) {
    const B = STRING_DECAY[set].B;
    const row = new Float64Array(129);
    for (let midi = 12; midi <= 108; midi++) {
      // Higher up the neck the string is shorter and so a little stiffer.
      const stiff = B * Math.pow(2, (midi - (set === 'bass' ? 40 : 60)) / 24);
      row[midi] = stiffnessCoefficient(Math.min(3e-4, stiff), midiToHz(midi), rate, SECTIONS);
    }
    for (let midi = 0; midi < 12; midi++) row[midi] = row[12];
    for (let midi = 109; midi <= 128; midi++) row[midi] = row[108];
    table[set] = row;
  }
  return table;
}

export class StringVoice {
  constructor(rate) {
    this.rate = rate;
    this.size = 2 ** Math.ceil(Math.log2(rate / 17));
    this.mask = this.size - 1;
    // A string swings in two planes at once, up-down and sideways. They are
    // a hair apart in pitch and the first one fades faster: that is what
    // makes a long note shimmer instead of standing still.
    this.line = new Float32Array(this.size);
    this.side = new Float32Array(this.size);
    this.s = new Float64Array(SECTIONS + 1);
    this.t = new Float64Array(SECTIONS + 1);
    this.shelf = [0, 0, 0];
    this.active = false;
    this.w = 0;
    this.level = 0;
  }

  /**
   * Sets a silent string in motion.
   * @param {object} kit { config, table, plucks } of the sound
   * @param {object} o { pluck, hz, gain, bright, noise, D0, D1, corner, drift }
   */
  start(kit, o) {
    this.kit = kit;
    this.line.fill(0);
    this.side.fill(0);
    this.s.fill(0);
    this.t.fill(0);
    this.w = 0;
    this.drift = 1 + (o.drift ?? 0.0006);
    this.active = true;
    this.released = false;
    this.silent = 0;
    this.level = 1;
    this.D0 = o.D0;
    this.D1 = o.D1;
    this.corner = o.corner;
    this.hz = 0;
    this.tune(o.hz);
    this.D = this.goal;
    this.excite(o);
  }

  /** Adds a pluck to the string, ringing or not. */
  excite({ pluck, hz, gain, bright, noise = 0 }) {
    this.pluck = pluck;
    this.pos = 0;
    this.step = (pluck.rate / this.rate) * (hz / pluck.f0);
    this.gain = gain * pluck.gain;
    this.smooth = 1 - Math.exp((-2 * Math.PI * Math.min(bright, this.rate * 0.45)) / this.rate);
    this.lp = 0;
    this.noise = noise * gain;
    this.noiseHold = 0;
  }

  /** Aims the string at a new pitch; render() gets there within one block. */
  tune(hz) {
    if (Math.abs(hz - this.hz) < this.hz * 1e-6 && !this.dirty) return;
    this.hz = hz;
    this.dirty = false;
    lossShelf(this.D0, this.D1, this.corner, hz, this.rate, this.shelf);
    // The strongest the loop gets at any frequency; must stay below 1.
    this.shelfTop = Math.pow(10, -Math.min(this.D0, this.D1) / (20 * hz));
    const midi = 69 + 12 * Math.log2(hz / 440);
    const row = this.kit.table;
    const i = Math.max(0, Math.min(127, Math.floor(midi)));
    this.a = row[i] + (row[i + 1] - row[i]) * Math.max(0, Math.min(1, midi - i));
    this.goal = Math.max(2.01, Math.min(this.size / 1.01 - 8, loopDelay(hz, this.rate, this.shelf, this.a, SECTIONS)));
  }

  /** Changes how fast the string fades, in dB per second (low and high partials). */
  damp(D0, D1, corner = this.corner) {
    this.D0 = D0;
    this.D1 = D1;
    this.corner = corner;
    this.dirty = true;
    this.tune(this.hz);
  }

  release(D0, D1) {
    if (this.released) return;
    this.released = true;
    this.damp(Math.max(this.D0, D0), Math.max(this.D1, D1), Math.min(this.corner, 1800));
  }

  /** Adds samples from..to of this block to out. */
  render(out, from, to, random) {
    const n = to - from;
    this._drive(n, random);
    const goal = this.goal;
    this.level = this._ring(this.line, this.s, this.D, goal, 0.6, 1, out, from, n);
    // The sideways swing: slightly sharp, and it outlives the other one.
    const slow = Math.pow(10, (this.D0 * 0.35) / (20 * this.hz));
    this.level += this._ring(this.side, this.t, this.D * this.drift, goal * this.drift, 0.4, this.released ? 1 : Math.min(slow, 0.99995 / this.shelfTop), out, from, n);
    this.w = (this.w + n) & this.mask;
    this.D = goal;
    // A string is done once a whole period or more stays below -84 dB.
    if (this.level < 6e-5 && this.pos >= this.pluck.length - 2) {
      this.silent += n;
      if (this.silent > goal + 64) this.active = false;
    } else this.silent = 0;
  }

  /** The next n samples of the pluck, shaped by how hard it is played. */
  _drive(n, random) {
    const { pluck, step, gain, smooth, noise } = this;
    const { data } = pluck;
    const end = pluck.length - 2;
    let { pos, lp, noiseHold } = this;
    if (pos >= end) {
      if (this.driving) SCRATCH.fill(0);
      this.driving = false;
      return;
    }
    this.driving = true;
    for (let i = 0; i < n; i++) {
      let e = 0;
      if (pos < end) {
        const k = pos | 0;
        const t = pos - k;
        e = data[k] + (data[k + 1] - data[k]) * t;
        if (noise && k < 420) {
          // A little pick scrape: the brightest part of an acoustic attack.
          const v = random.signed();
          e += ((v - noiseHold) * noise * (420 - k)) / 420 / gain;
          noiseHold = v;
        }
        pos += step;
      }
      lp += smooth * (e * gain - lp);
      SCRATCH[i] = lp;
    }
    this.pos = pos;
    this.lp = lp;
    this.noiseHold = noiseHold;
  }

  /** n samples of one plane of the string; returns the peak. */
  _ring(line, s, D, goal, share, sustain, out, from, n) {
    const { mask, shelf, a, driving } = this;
    const b0 = shelf[0] * sustain;
    const b1 = shelf[1] * sustain;
    const a1 = shelf[2];
    let { w } = this;
    let z0 = s[0];
    let z1 = s[1];
    let z2 = s[2];
    let z3 = s[3];
    let z4 = s[4];
    const slope = (goal - D) / n;
    const still = slope < 1e-7 && slope > -1e-7;
    let whole = Math.floor(D);
    let f = D - whole;
    let c0 = (-f * (f - 1) * (f - 2)) / 6;
    let c1 = ((f + 1) * (f - 1) * (f - 2)) / 2;
    let c2 = (-(f + 1) * f * (f - 2)) / 2;
    let c3 = ((f + 1) * f * (f - 1)) / 6;
    let peak = 0;
    for (let i = 0; i < n; i++) {
      if (!still) {
        D += slope;
        whole = Math.floor(D);
        f = D - whole;
        const p = f * (f - 1);
        c0 = (-p * (f - 2)) / 6;
        c1 = ((f + 1) * (f - 1) * (f - 2)) / 2;
        c2 = (-(f + 1) * f * (f - 2)) / 2;
        c3 = ((f + 1) * p) / 6;
      }
      const r = w - whole;
      let v = c0 * line[(r + 1) & mask] + c1 * line[r & mask] + c2 * line[(r - 1) & mask] + c3 * line[(r - 2) & mask];
      let y = a * v + z0;
      z0 = v - a * y;
      v = a * y + z1;
      z1 = y - a * v;
      y = a * v + z2;
      z2 = v - a * y;
      v = a * y + z3;
      z3 = y - a * v;
      y = b0 * v + z4;
      z4 = b1 * v - a1 * y;
      if (driving) y += share * SCRATCH[i];
      line[w & mask] = y;
      w++;
      out[from + i] += y;
      if (y > peak) peak = y;
      else if (-y > peak) peak = -y;
    }
    s[0] = z0;
    s[1] = z1;
    s[2] = z2;
    s[3] = z3;
    s[4] = z4;
    return peak;
  }
}

/** The pluck recorded closest to a pitch; `turn` alternates between neighbours. */
export function choosePluck(list, midi, turn) {
  let best = 0;
  for (let i = 1; i < list.length; i++) if (Math.abs(list[i].midi - midi) < Math.abs(list[best].midi - midi)) best = i;
  if (turn % 3 === 1 && list[best + 1] && Math.abs(list[best + 1].midi - midi) <= 3) return list[best + 1];
  if (turn % 3 === 2 && list[best - 1] && Math.abs(list[best - 1].midi - midi) <= 3) return list[best - 1];
  return list[best];
}
