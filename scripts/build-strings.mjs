/**
 * Builds public/samples/strings-1.bin: the plucks that set the engine's
 * modelled strings in motion.
 *
 * Run with: node scripts/build-strings.mjs      (macOS: uses afconvert)
 *
 * You only need this to change the sound; the finished pack is committed.
 *
 * The engine does not play recordings of guitar notes. It simulates the
 * string (public/engine/sound/string-math.js) and only needs to know how it
 * was struck. That is what this script extracts from the CC0 recordings in
 * scripts/sources/: it fits the string model to each note and runs the note
 * backwards through it. Everything the model can explain by itself (the
 * ringing) cancels out, and what is left is the pluck: pick, fingers, pickup
 * and body, some 60 ms of it.
 *
 * Pack format: uint32 LE header length, JSON header, padding to 4 bytes, then
 * 16-bit PCM. Header: { rate, sets: { electric, mute, bass, nylon } }, each a
 * list of { midi, f0, B, gain, offset, length } with offset and length in
 * samples. `gain` brings the finished note to the same loudness everywhere.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lossShelf, stiffnessCoefficient, loopDelay, STRING_DECAY, midiToHz } from '../public/engine/sound/string-math.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'samples', 'strings-1.bin');
const RATE = 44100;
const TARGET_RMS = 0.1; // loudness every finished note is brought to

const SETS = {
  electric: { source: 'electric', take: (id) => id[0] === 'n' },
  mute: { source: 'electric', take: (id) => id[0] === 'm' },
  bass: { source: 'bass', take: (id) => id[0] === 'n' },
  nylon: { source: 'nylon', take: (id) => id[0] === 'n' },
};

/* ---------------------------------------------------------------- *
 * Reading the source packs (see build-samples.mjs for the format)
 * ---------------------------------------------------------------- */

function readPack(name, tmp) {
  const data = fs.readFileSync(path.join(ROOT, 'scripts', 'sources', `${name}.bin`));
  const headerLength = data.readUInt32LE(0);
  const { samples } = JSON.parse(data.subarray(4, 4 + headerLength));
  const base = 4 + headerLength;
  return samples.map((s) => {
    const file = path.join(tmp, `${name}-${s.id}`);
    fs.writeFileSync(`${file}.m4a`, data.subarray(base + s.offset, base + s.offset + s.length));
    execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEF32@${RATE}`, `${file}.m4a`, `${file}.wav`]);
    return { ...s, audio: readFloatWav(`${file}.wav`) };
  });
}

function readFloatWav(file) {
  const b = fs.readFileSync(file);
  for (let p = 12; p + 8 <= b.length; ) {
    const size = b.readUInt32LE(p + 4);
    if (b.toString('latin1', p, p + 4) === 'data') {
      const out = new Float32Array(size >> 2);
      for (let i = 0; i < out.length; i++) out[i] = b.readFloatLE(p + 8 + i * 4);
      return out;
    }
    p += 8 + size + (size & 1);
  }
  throw new Error(`No audio data in ${file}`);
}

/* ---------------------------------------------------------------- *
 * The string model, forwards and backwards
 * ---------------------------------------------------------------- */

function setup(p) {
  const shelf = lossShelf(p.D0, p.D1, p.corner, p.f0, RATE);
  const a = stiffnessCoefficient(p.B, p.f0, RATE, p.sections);
  return { shelf, a, M: p.sections, D: loopDelay(p.f0, RATE, shelf, a, p.sections) };
}

/** Third-order Lagrange read of x at i - (whole + f), f in 1..2 of the kernel. */
function tap(x, i, f) {
  const c0 = (-f * (f - 1) * (f - 2)) / 6;
  const c1 = ((f + 1) * (f - 1) * (f - 2)) / 2;
  const c2 = (-(f + 1) * f * (f - 2)) / 2;
  const c3 = ((f + 1) * f * (f - 1)) / 6;
  return c0 * (x[i + 1] || 0) + c1 * (x[i] || 0) + c2 * (x[i - 1] || 0) + c3 * (x[i - 2] || 0);
}

/** backwards: pluck = note - loop(note);  forwards: note = pluck + loop(note). */
function run(input, p, n, backwards) {
  const { shelf, a, M, D } = setup(p);
  const [b0, b1, a1] = shelf;
  const whole = Math.floor(D);
  const f = D - whole;
  const state = new Float64Array(M * 2);
  const out = new Float32Array(n);
  const line = backwards ? input : out;
  let x1 = 0;
  let y1 = 0;
  for (let i = 0; i < n; i++) {
    let v = tap(line, i - whole, f);
    for (let m = 0; m < M; m++) {
      const y = a * v + state[2 * m] - a * state[2 * m + 1];
      state[2 * m] = v;
      state[2 * m + 1] = y;
      v = y;
    }
    const y = b0 * v + b1 * x1 - a1 * y1;
    x1 = v;
    y1 = y;
    out[i] = backwards ? (input[i] || 0) - y : (input[i] || 0) + y;
  }
  return out;
}

/** Finds the exact pitch and stiffness at which the model explains a note best. */
function fit(sample, decay) {
  const x = sample.audio;
  const nominal = midiToHz(sample.midi + (sample.cents || 0) / 100);
  const from = Math.round(0.05 * RATE);
  const to = Math.min(x.length - 10, Math.round((decay === STRING_DECAY.mute ? 0.3 : 0.6) * RATE));
  const cost = (p) => {
    const e = run(x, p, to, true);
    let sum = 0;
    for (let i = from; i < to; i++) sum += (e[i] - 0.9 * e[i - 1]) ** 2;
    return sum;
  };
  let best = Infinity;
  let p = null;
  for (const B of [1e-6, 1e-5, 2e-5, 4e-5, 7e-5, 1.1e-4, 1.6e-4, 2.3e-4]) {
    for (let cents = -15; cents <= 25; cents += 1.25) {
      const q = { ...decay, B, f0: nominal * 2 ** (cents / 1200) };
      const c = cost(q);
      if (c < best) [best, p] = [c, q];
    }
  }
  let stepF = 0.0007;
  let stepB = 1.25;
  for (let round = 0; round < 14; round++) {
    for (const [key, factor] of [['f0', 1 + stepF], ['f0', 1 / (1 + stepF)], ['B', stepB], ['B', 1 / stepB]]) {
      const q = { ...p, [key]: p[key] * factor };
      const c = cost(q);
      if (c < best) [best, p] = [c, q];
    }
    stepF *= 0.7;
    stepB = 1 + (stepB - 1) * 0.8;
  }
  return p;
}

/** Loudness of the first 0.35 s after the attack, low bass weighted down a little. */
function loudness(x) {
  let hp = 0;
  let last = 0;
  let sum = 0;
  const from = Math.round(0.02 * RATE);
  const to = Math.min(x.length, Math.round(0.37 * RATE));
  const k = Math.exp((-2 * Math.PI * 90) / RATE);
  for (let i = 0; i < to; i++) {
    hp = k * (hp + x[i] - last);
    last = x[i];
    if (i >= from) sum += (0.5 * x[i] + 0.5 * hp) ** 2;
  }
  return Math.sqrt(sum / (to - from));
}

/* ---------------------------------------------------------------- *
 * Build
 * ---------------------------------------------------------------- */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gitarplk-strings-'));
const packs = {};
const header = { rate: RATE, sets: {} };
const chunks = [];
let offset = 0;
try {
  for (const [set, { source, take }] of Object.entries(SETS)) {
    packs[source] ||= readPack(source, tmp);
    const decay = STRING_DECAY[set];
    header.sets[set] = [];
    for (const sample of packs[source].filter((s) => take(s.id))) {
      const p = fit(sample, decay);
      const pluck = run(sample.audio, p, sample.audio.length, true);
      // Long enough for the pick noise and a few trips along the string.
      const seconds = Math.min(0.09, Math.max(0.045, 7 / p.f0));
      const length = Math.round(seconds * RATE);
      const fade = Math.round(length * 0.45);
      const cut = pluck.slice(0, length);
      for (let i = 0; i < fade; i++) cut[length - fade + i] *= 0.5 + 0.5 * Math.cos((Math.PI * i) / fade);
      const note = run(cut, p, Math.round(0.5 * RATE), false);
      const peak = cut.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      const pcm = Buffer.alloc(length * 2);
      for (let i = 0; i < length; i++) pcm.writeInt16LE(Math.round((cut[i] / peak) * 32767), i * 2);
      chunks.push(pcm);
      header.sets[set].push({
        midi: sample.midi,
        f0: Number(p.f0.toFixed(3)),
        B: Number(p.B.toPrecision(3)),
        gain: Number(((peak * TARGET_RMS) / loudness(note)).toPrecision(4)),
        offset,
        length,
      });
      offset += length;
      console.log(set.padEnd(9), String(sample.id).padEnd(7), `${p.f0.toFixed(1)} Hz`.padEnd(11), `B ${p.B.toExponential(1)}`, `${(seconds * 1000).toFixed(0)} ms`);
    }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

let json = JSON.stringify(header);
while ((4 + Buffer.byteLength(json)) % 4) json += ' ';
const size = Buffer.alloc(4);
size.writeUInt32LE(Buffer.byteLength(json));
fs.writeFileSync(OUT, Buffer.concat([size, Buffer.from(json), ...chunks]));
console.log(`${path.relative(ROOT, OUT)}: ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
