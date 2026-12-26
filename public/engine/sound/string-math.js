/**
 * The mathematics of one vibrating string, shared by the player's string
 * voices (strings.js) and by the script that prepares the plucks
 * (scripts/build-strings.mjs).
 *
 * A string is a loop: a wave runs to the bridge and back once per period and
 * loses a little on every trip.
 *
 *     x[n] = loss( stiffness( x[n - D] ) ) + pluck[n]
 *
 *   loss       a first-order shelf: low partials fade at D0 dB per second,
 *              high ones at D1, crossing over around `corner` Hz
 *   stiffness  a chain of first-order all-pass filters. Steel is stiff, so
 *              high partials travel faster and sound sharp of a pure harmonic
 *   D          the delay that is left after both filters, so that the
 *              fundamental lands exactly on the wanted frequency
 */

/** Coefficients of the loss shelf for a string at f0 Hz: [b0, b1, a1]. */
export function lossShelf(D0, D1, corner, f0, rate, out = [0, 0, 0]) {
  const g0 = Math.pow(10, -D0 / (20 * f0));
  const g1 = Math.pow(10, -D1 / (20 * f0));
  const k = Math.tan((Math.PI * Math.min(corner, rate * 0.45)) / rate);
  out[0] = (g1 + g0 * k) / (1 + k);
  out[1] = (g0 * k - g1) / (1 + k);
  out[2] = (k - 1) / (k + 1);
  return out;
}

/** Phase delay in samples of b0 + b1 z^-1 over 1 + a1 z^-1 at w radians per sample. */
export function shelfDelay(b0, b1, a1, w) {
  const c = Math.cos(w);
  const s = Math.sin(w);
  return -(Math.atan2(-b1 * s, b0 + b1 * c) - Math.atan2(-a1 * s, 1 + a1 * c)) / w;
}

/** Phase delay in samples of one all-pass section (a + z^-1) / (1 + a z^-1). */
export function allpassDelay(a, w) {
  const c = Math.cos(w);
  const s = Math.sin(w);
  let phase = -(Math.atan2(-s, a + c) - Math.atan2(-a * s, 1 + a * c));
  while (phase < 0) phase += 2 * Math.PI;
  return phase / w;
}

/**
 * All-pass coefficient that makes `sections` sections bend the partials of a
 * string at f0 the way inharmonicity B does: partial k at k f0 sqrt(1 + B k²).
 */
export function stiffnessCoefficient(B, f0, rate, sections) {
  if (!sections || B < 1e-6) return 0;
  const period = rate / f0;
  const partials = Math.min(24, Math.floor(Math.min(6000, rate * 0.4) / f0));
  if (partials < 2) return 0;
  const w0 = (2 * Math.PI * f0) / rate;
  const error = (a) => {
    const base = sections * allpassDelay(a, w0);
    let sum = 0;
    for (let k = 2; k <= partials; k++) {
      const stretch = Math.sqrt((1 + B * k * k) / (1 + B));
      const wanted = period * (1 - 1 / stretch);
      const got = base - sections * allpassDelay(a, k * w0 * stretch);
      sum += (got - wanted) ** 2 / k;
    }
    return sum;
  };
  // One minimum between 0 (no stiffness) and -0.95: golden-section search.
  const g = (Math.sqrt(5) - 1) / 2;
  let lo = -0.95;
  let hi = 0;
  let c = hi - g * (hi - lo);
  let d = lo + g * (hi - lo);
  let ec = error(c);
  let ed = error(d);
  for (let i = 0; i < 18; i++) {
    if (ec < ed) {
      hi = d;
      d = c;
      ed = ec;
      c = hi - g * (hi - lo);
      ec = error(c);
    } else {
      lo = c;
      c = d;
      ec = ed;
      d = lo + g * (hi - lo);
      ed = error(d);
    }
  }
  return (lo + hi) / 2;
}

/** Loop delay left for the delay line once the filters have taken their share. */
export function loopDelay(f0, rate, shelf, a, sections) {
  const w = (2 * Math.PI * f0) / rate;
  return rate / f0 - shelfDelay(shelf[0], shelf[1], shelf[2], w) - (sections && a ? sections * allpassDelay(a, w) : 0);
}

/**
 * Natural fading of the three kinds of string, in dB per second, measured on
 * the recordings (partial by partial, all notes).
 */
export const STRING_DECAY = {
  electric: { D0: 4, D1: 55, corner: 2200, sections: 4, B: 6e-5 },
  mute: { D0: 60, D1: 260, corner: 620, sections: 4, B: 6e-5 },
  bass: { D0: 4, D1: 60, corner: 900, sections: 4, B: 1e-4 },
  nylon: { D0: 9, D1: 104, corner: 3000, sections: 3, B: 4e-5 },
};

export const midiToHz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
