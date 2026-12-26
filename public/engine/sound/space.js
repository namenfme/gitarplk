/**
 * The room and the master bus: a stereo reverb and a limiter.
 */

/**
 * A small recording room. Eight delay lines feed one another through a
 * lossless mixing matrix, so every echo becomes eight new ones; a filter in
 * each line makes the highs die first, as they do in a real room.
 */
export class Room {
  constructor(rate, { seconds = 1.15, damping = 4200 } = {}) {
    this.rate = rate;
    const lengths = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0613, 0.0673, 0.0739];
    this.size = 2 ** Math.ceil(Math.log2(0.08 * rate));
    this.mask = this.size - 1;
    this.lines = lengths.map(() => new Float32Array(this.size));
    this.taps = lengths.map((s) => Math.round(s * rate) | 1);
    this.gains = lengths.map((s) => Math.pow(10, (-3 * s) / seconds));
    this.lp = new Float64Array(8);
    this.k = 1 - Math.exp((-2 * Math.PI * damping) / rate);
    this.w = 0;
    this.pre = new Float32Array(this.size);
    this.preTap = Math.round(0.011 * rate);
    // Two all-pass diffusers blur the attack before it enters the tank.
    this.diffusers = [0.0047, 0.0036].map((s) => ({ line: new Float32Array(1024), tap: Math.min(1000, Math.round(s * rate)), w: 0 }));
    this.hp = 0;
    this.kh = 1 - Math.exp((-2 * Math.PI * 180) / rate);
    this.o = new Float64Array(8);
    this.quiet = 1 << 30;
  }

  clear() {
    for (const line of this.lines) line.fill(0);
    this.pre.fill(0);
    this.lp.fill(0);
    for (const d of this.diffusers) d.line.fill(0);
    this.quiet = 1 << 30;
  }

  /** Reads the mono send, adds the reverb to left and right. */
  process(send, left, right, n, level) {
    let loud = false;
    for (let i = 0; i < n; i += 4) if (send[i] > 1e-6 || send[i] < -1e-6) loud = true;
    this.quiet = loud ? 0 : this.quiet + n;
    if (this.quiet > this.rate * 2.5) return;

    const { lines, taps, gains, lp, mask, k, pre, preTap, o, kh } = this;
    const [d1, d2] = this.diffusers;
    let { w, hp } = this;
    for (let i = 0; i < n; i++) {
      pre[w & mask] = send[i];
      let x = pre[(w - preTap) & mask];
      hp += kh * (x - hp);
      x -= hp;
      let y = d1.line[(d1.w - d1.tap) & 1023];
      let v = x + 0.62 * y;
      d1.line[d1.w] = v;
      d1.w = (d1.w + 1) & 1023;
      x = y - 0.62 * v;
      y = d2.line[(d2.w - d2.tap) & 1023];
      v = x + 0.62 * y;
      d2.line[d2.w] = v;
      d2.w = (d2.w + 1) & 1023;
      x = y - 0.62 * v;

      for (let j = 0; j < 8; j++) {
        lp[j] += k * (lines[j][(w - taps[j]) & mask] - lp[j]);
        o[j] = lp[j] * gains[j];
      }
      // Hadamard matrix in three rounds of sums and differences.
      const a0 = o[0] + o[1];
      const a1 = o[0] - o[1];
      const a2 = o[2] + o[3];
      const a3 = o[2] - o[3];
      const a4 = o[4] + o[5];
      const a5 = o[4] - o[5];
      const a6 = o[6] + o[7];
      const a7 = o[6] - o[7];
      const b0 = a0 + a2;
      const b1 = a1 + a3;
      const b2 = a0 - a2;
      const b3 = a1 - a3;
      const b4 = a4 + a6;
      const b5 = a5 + a7;
      const b6 = a4 - a6;
      const b7 = a5 - a7;
      const q = 0.35355339;
      const p = w & mask;
      lines[0][p] = x + (b0 + b4) * q;
      lines[1][p] = x + (b1 + b5) * q;
      lines[2][p] = -x + (b2 + b6) * q;
      lines[3][p] = x + (b3 + b7) * q;
      lines[4][p] = -x + (b0 - b4) * q;
      lines[5][p] = x + (b1 - b5) * q;
      lines[6][p] = x + (b2 - b6) * q;
      lines[7][p] = -x + (b3 - b7) * q;
      left[i] += level * (o[0] - o[2] + o[4] + o[6]);
      right[i] += level * (o[1] + o[3] - o[5] + o[7]);
      w = (w + 1) & mask;
    }
    this.w = w;
    this.hp = hp;
  }
}

/**
 * Keeps the mix below full scale. It looks 2 ms ahead, so the gain is
 * already down when a peak arrives, and it glues the band together a little
 * on the way there.
 */
export class Limiter {
  constructor(rate, ceiling = 0.93) {
    this.ceiling = ceiling;
    this.ahead = Math.round(0.002 * rate);
    this.size = 256;
    this.l = new Float32Array(this.size);
    this.r = new Float32Array(this.size);
    this.w = 0;
    this.gain = 1;
    this.glue = 1;
    this.env = 0;
    this.down = 1 - Math.exp(-1 / (0.0006 * rate));
    this.up = 1 - Math.exp(-1 / (0.12 * rate));
    this.envUp = 1 - Math.exp(-1 / (0.012 * rate));
    this.envDown = 1 - Math.exp(-1 / (0.18 * rate));
    this.hold = 0;
    this.holdFor = this.ahead + 8;
    this.peak = 0;
  }

  process(left, right, n) {
    const { l, r, ahead, ceiling, down, up, envUp, envDown, holdFor } = this;
    const mask = this.size - 1;
    let { w, gain, env, hold, peak } = this;
    for (let i = 0; i < n; i++) {
      // Glue: 2:1 above -14 dB, slow.
      const m = Math.abs(left[i]) > Math.abs(right[i]) ? Math.abs(left[i]) : Math.abs(right[i]);
      env += (m > env ? envUp : envDown) * (m - env);
      const squeeze = env > 0.2 ? Math.sqrt(0.2 / env) : 1;
      const a = left[i] * squeeze;
      const b = right[i] * squeeze;
      const p = Math.abs(a) > Math.abs(b) ? Math.abs(a) : Math.abs(b);
      if (p >= peak) {
        peak = p;
        hold = holdFor;
      } else if (hold > 0) hold--;
      else peak = p;
      const want = peak > ceiling ? ceiling / peak : 1;
      gain += (want < gain ? down : up) * (want - gain);
      l[w] = a;
      r[w] = b;
      const t = (w - ahead) & mask;
      left[i] = Math.max(-1, Math.min(1, l[t] * gain));
      right[i] = Math.max(-1, Math.min(1, r[t] * gain));
      w = (w + 1) & mask;
    }
    this.w = w;
    this.gain = gain;
    this.env = env;
    this.hold = hold;
    this.peak = peak;
  }
}
