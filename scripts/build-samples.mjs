/**
 * Builds packs of instrument recordings from CC0 libraries.
 *
 * Run with: node scripts/build-samples.mjs [pack ...]      (macOS: uses afconvert)
 *
 * drums and piano go to public/samples/, where the page loads them. electric,
 * bass and nylon go to scripts/sources/: scripts/build-strings.mjs takes the
 * plucks for the string model out of them.
 *
 * You only need this to change the sounds; the finished packs are committed.
 * Sources are downloaded once into a cache folder (SAMPLE_CACHE, default: the
 * system temp folder). Provenance and licences: public/samples/README.md.
 *
 * What happens to a sample
 *   - drum microphones (close + overhead + bottom) are mixed to one mono hit
 *   - leading silence is cut, the tail is faded, the peak goes to -1 dBFS
 *   - tuned notes are measured, and their deviation from equal temperament is
 *     stored in cents so the player can cancel it
 *   - electric guitar and bass get a seamless loop: a whole number of periods,
 *     levelled and cross-faded (build-strings.mjs only reads the attack)
 *
 * Pack format (.bin): uint32 LE header length, JSON header, then the AAC (m4a)
 * files back to back. Header: { samples: [{ id, midi?, cents?, gain, offset,
 * length, onset, loop?: [start, end], decay? }] }. Times are in seconds,
 * decay in dB per second.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAYED = path.join(ROOT, 'public', 'samples');
const SOURCES = path.join(ROOT, 'scripts', 'sources');
const CACHE = process.env.SAMPLE_CACHE || path.join(os.tmpdir(), 'gitarplk-sample-cache');
const SR = 44100;

const gh = (repo, file) => `https://raw.githubusercontent.com/sfzinstruments/${repo}/HEAD/${file.split('/').map(encodeURIComponent).join('/')}`;

/* ------------------------------------------------------------------ *
 * What goes into each pack
 * ------------------------------------------------------------------ */

const PITCH = { c: 0, db: 1, d: 2, eb: 3, e: 4, f: 5, gb: 6, g: 7, ab: 8, a: 9, bb: 10, b: 11 };
const NAMES = Object.keys(PITCH);
/** Library note name for a MIDI number; both guitar libraries count octaves one higher than usual. */
const libName = (midi) => `${NAMES[midi % 12]}${Math.floor(midi / 12)}`;

const GUITARS = 'karoryfer.black-and-green-guitars';
const BASSES = 'karoryfer.black-and-blue-basses';
const RUSTY = 'karoryfer.big-rusty-drums';
const SWIRLY = 'karoryfer.swirly-drums';
const VIRTUOSITY = 'virtuosity_drums';

const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

/** A Big Rusty Drums hit: [folder/mic, gain] pairs mixed together. */
const rusty = (id, folder, file, mics, extra = {}) => ({
  id,
  mics: mics.map(([mic, gain]) => [gh(RUSTY, `Samples/${folder}/${mic}/${file}.flac`), gain]),
  ...extra,
});
const perc = (id, file, extra = {}) => ({ id, mics: [[gh(VIRTUOSITY, `Samples/perc/mid/${file}_Mid.wav`), 1]], length: 0.6, ...extra });

const KICK = [['kick', 1], ['oh', 0.55], ['sn', 0.2]];
const SNARE = [['top', 0.8], ['btm', 0.35], ['oh', 0.75]];
const TOM = [['cl', 1], ['oh', 0.6]];
const HAT = [['cl', 0.8], ['oh', 0.6]];
const CYMBAL = [['oh', 1], ['cl', 0.35]];

const PACKS = {
  electric: {
    bitrate: 80000,
    loop: true,
    samples: [
      ...range(40, 86, 2).map((midi) => ({ id: `n${midi}`, midi, length: 4.4, mics: [[gh(GUITARS, `Samples/black/ord/twang_${libName(midi)}_mf_rr1.wav`), 1]] })),
      // Short, damped notes: the base for palm mutes and dead notes.
      ...range(40, 64, 3).flatMap((midi) => [1, 2].map((rr) => ({
        id: `m${midi}_${rr}`, midi, length: 0.45, noLoop: true, mics: [[gh(GUITARS, `Samples/black/stac/staccato_${libName(midi)}_rr${rr}.wav`), 1]],
      }))),
    ],
  },
  bass: {
    bitrate: 80000,
    loop: true,
    samples: range(23, 59, 3).map((midi) => ({ id: `n${midi}`, midi, length: 5, mics: [[gh(BASSES, `Samples/darkblack/reg/darkblack_${libName(midi)}_f_rr1.wav`), 1]] })),
  },
  nylon: {
    bitrate: 80000,
    samples: [40, 43, 45, 48, 50, 53, 55, 58, 61, 64, 67, 70, 73, 76, 79, 83].map((midi) => ({ id: `n${midi}`, midi, length: 3.2, mics: [[nylonFile(midi), 1]] })),
  },
  piano: {
    bitrate: 80000,
    samples: [['A0', 33], ['E1', 40], ['B1', 47], ['F2', 53], ['C3', 60], ['G3', 67], ['D4', 74], ['A4', 81], ['E5', 88]].map(([name, midi]) => ({
      id: `n${midi}`, midi, length: 3.4, mics: [[gh('Osiris_Piano', `UC/A/Piano_UC_MicA_${name}_vl2.flac`), 1]],
    })),
  },
  drums: {
    bitrate: 96000,
    samples: [
      rusty('kick', 'kick_24/kick', 'k_vl12_rr1', KICK, { length: 0.6 }),
      rusty('kick2', 'kick_24/kick', 'k_vl12_rr2', KICK, { length: 0.6 }),
      rusty('kickSoft', 'kick_24/kick', 'k_vl6_rr1', KICK, { length: 0.6 }),
      rusty('snare', 'snare_14/center', 'sn_center_vl9_rr1', SNARE, { length: 0.6 }),
      rusty('snare2', 'snare_14/center', 'sn_center_vl9_rr2', SNARE, { length: 0.6 }),
      rusty('snareMid', 'snare_14/center', 'sn_center_vl6_rr1', SNARE, { length: 0.55 }),
      rusty('snareSoft', 'snare_14/center', 'sn_center_vl2_rr1', SNARE, { length: 0.4 }),
      rusty('rimshot', 'snare_14/rimshot', 'sn_rims_vl5_rr1', SNARE, { length: 0.6 }),
      rusty('stick', 'snare_14/sidestick', 'sn_ss_vl3_rr1', SNARE, { length: 0.35 }),
      rusty('hat', 'hihat_14/cl', 'ht_cl_vl5_rr1', HAT, { length: 0.35, highpass: 180 }),
      rusty('hat2', 'hihat_14/cl', 'ht_cl_vl5_rr2', HAT, { length: 0.35, highpass: 180 }),
      rusty('hatSoft', 'hihat_14/cl', 'ht_cl_vl3_rr1', HAT, { length: 0.3, highpass: 180 }),
      rusty('hatFoot', 'hihat_14/chik', 'ht_chik_vl4_rr1', HAT, { length: 0.3, highpass: 180 }),
      rusty('hatHalf', 'hihat_14/ho', 'ht_ho_vl4_rr1', HAT, { length: 1, highpass: 180 }),
      rusty('hatOpen', 'hihat_14/open', 'ht_open_vl5_rr1', HAT, { length: 1.6, highpass: 180 }),
      rusty('crash', 'crash_17/cr', 'cr_vl5_rr1', CYMBAL, { length: 3, highpass: 150 }),
      rusty('china', 'china_18/cn', 'cn_vl4_rr1', CYMBAL, { length: 2.2, highpass: 150 }),
      rusty('ride', 'ride_22/rd', 'rd_vl8_rr1', CYMBAL, { length: 2.2, highpass: 150 }),
      rusty('ride2', 'ride_22/rd', 'rd_vl8_rr2', CYMBAL, { length: 2.2, highpass: 150 }),
      rusty('rideBell', 'ride_22/bl', 'rd_bl_vl4_rr1', CYMBAL, { length: 2.2, highpass: 150 }),
      { id: 'splash', length: 1.3, highpass: 180, mics: [[gh(SWIRLY, 'Samples/splash/splash_vl10_rr1.wav'), 1]] },
      rusty('tomHigh', 'tom_14/center', 't14_vl5_rr1', TOM, { length: 0.9 }),
      rusty('tomMid', 'tom_15/center', 't15_vl6_rr1', TOM, { length: 1 }),
      rusty('tomLow', 'tom_18/center', 't18_vl7_rr1', TOM, { length: 1.2 }),
      rusty('tomFloor', 'tom_22/center', 't22_vl6_rr1', TOM, { length: 1.3 }),
      { id: 'cowbell', length: 0.4, mics: [[gh(SWIRLY, 'Samples/cowbell/cowbell_vl8_rr1.wav'), 1]] },
      perc('tambourine', 'tambourine/Tamb1_Shake_rr1', { length: 0.45, highpass: 300 }),
      perc('shaker', 'shaker/LShaker_Shake1D_rr1', { length: 0.35, highpass: 300 }),
      perc('claves', 'claves/Claves1_Hit_v3_rr1', { length: 0.3 }),
      perc('congaHigh', 'conga/Conga_22_HitN_101_127_rr1', { length: 0.7 }),
      perc('congaLow', 'tumba/Tumba_24_HitN_101_127_rr1', { length: 0.8 }),
      perc('bongoHigh', 'bongoh/BongoH_Hit1_v3_rr1', { length: 0.5 }),
      perc('bongoLow', 'bongol/BongoL_Hit1_v3_rr1', { length: 0.5 }),
      perc('agogoHigh', 'agogo/Agogo_High_v3_rr1', { length: 0.6 }),
      perc('agogoLow', 'agogo/Agogo_Low_v2_rr1', { length: 0.6 }),
      perc('triangle', 'triangle/Triangle1_Hit_v2_rr1', { length: 1.4, highpass: 400 }),
    ],
  },
};

/** FreePats ships one archive; its notes are named like "F#3.flac" with E2 = MIDI 40. */
function nylonFile(midi) {
  const sharp = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `nylon:${sharp[midi % 12]}${Math.floor(midi / 12) - 1}.flac`;
}

/* ------------------------------------------------------------------ *
 * Files
 * ------------------------------------------------------------------ */

const NYLON_URL = 'https://freepats.zenvoid.org/Guitar/SpanishClassicalGuitar/SpanishClassicalGuitar-SFZ+FLAC-20190618.7z';

async function download(url) {
  const file = path.join(CACHE, url.replace(/^https?:\/\//, '').replace(/[^\w.#-]+/g, '_'));
  if (!fs.existsSync(file)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} for ${url}`);
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  return file;
}

async function resolveSource(source) {
  if (!source.startsWith('nylon:')) return download(source);
  const dir = path.join(CACHE, 'nylon');
  if (!fs.existsSync(dir)) {
    const archive = await download(NYLON_URL);
    fs.mkdirSync(dir);
    execFileSync('tar', ['-xf', archive, '-C', dir]);
  }
  return path.join(dir, 'SpanishClassicalGuitar-SFZ+FLAC-20190618', 'samples', source.slice(6));
}

/** Decodes any audio file to mono float samples at 44.1 kHz. */
function decode(file) {
  const wav = path.join(CACHE, `decode-${process.pid}.wav`);
  execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEF32@${SR}`, file, wav]);
  const b = fs.readFileSync(wav);
  let pos = 12;
  let channels = 1;
  while (pos + 8 <= b.length) {
    const id = b.toString('latin1', pos, pos + 4);
    const size = b.readUInt32LE(pos + 4);
    if (id === 'fmt ') channels = b.readUInt16LE(pos + 10);
    if (id === 'data') {
      const frames = Math.floor(Math.min(size, b.length - pos - 8) / 4 / channels);
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += b.readFloatLE(pos + 8 + (i * channels + c) * 4);
        out[i] = sum / channels;
      }
      return out;
    }
    pos += 8 + size + (size % 2);
  }
  throw new Error(`No audio data in ${file}`);
}

function encode(samples, bitrate) {
  const wav = path.join(CACHE, `encode-${process.pid}.wav`);
  const m4a = path.join(CACHE, `encode-${process.pid}.m4a`);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.length * 2, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.length * 2, 40);
  const pcm = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  fs.writeFileSync(wav, Buffer.concat([header, pcm]));
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', String(bitrate), '-q', '127', wav, m4a]);
  return fs.readFileSync(m4a);
}

/* ------------------------------------------------------------------ *
 * Processing
 * ------------------------------------------------------------------ */

function highpass(x, freq) {
  const w = (2 * Math.PI * freq) / SR;
  const alpha = Math.sin(w) / Math.SQRT2;
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const [b0, b1, b2, a1, a2] = [(1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

const peakOf = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rmsOf = (x, from, to) => {
  let e = 0;
  const end = Math.min(x.length, to);
  for (let i = Math.max(0, from); i < end; i++) e += x[i] * x[i];
  return Math.sqrt(e / Math.max(1, end - from));
};

/** Cuts silence before the attack, keeping 2 ms so the transient stays intact. */
function trimStart(x) {
  const peak = peakOf(x);
  let first = 0;
  while (first < x.length && Math.abs(x[first]) < peak * 0.03) first++;
  const from = Math.max(0, first - Math.round(0.002 * SR));
  const out = x.slice(from);
  const ramp = Math.min(out.length, Math.round(0.001 * SR));
  for (let i = 0; i < ramp; i++) out[i] *= i / ramp;
  return out;
}

function fadeOut(x, seconds) {
  const n = Math.min(x.length, Math.round(seconds * SR));
  for (let i = 0; i < n; i++) x[x.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / n);
  return x;
}

/** Normalised correlation between x[a..a+n) and x[b..b+n). */
function correlate(x, a, b, n) {
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) {
    const p = x[a + i];
    const q = x[b + i];
    xy += p * q;
    xx += p * p;
    yy += q * q;
  }
  return xy / Math.sqrt(xx * yy + 1e-20);
}

/** Period in samples, found near the expected pitch and refined over many cycles. */
function measurePeriod(x, midi) {
  const expected = SR / (440 * 2 ** ((midi - 69) / 12));
  const start = Math.round(0.25 * SR);
  const window = Math.min(Math.round(0.35 * SR), Math.floor((x.length - start) / 2));
  const best = (centre, reach) => {
    let lag = 0;
    let top = -2;
    for (let l = Math.max(2, Math.floor(centre - reach)); l <= Math.ceil(centre + reach); l++) {
      const c = correlate(x, start, start + l, window);
      if (c > top) { top = c; lag = l; }
    }
    const [l, m, r] = [-1, 0, 1].map((d) => correlate(x, start, start + lag + d, window));
    const bend = l - 2 * m + r;
    return { lag: lag + (bend ? (0.5 * (l - r)) / bend : 0), score: top };
  };
  let { lag, score } = best(expected, expected * 0.09);
  // An octave error in the file name would show up as a better match at half the lag.
  const half = best(expected / 2, expected * 0.045).score;
  let cycles = 1;
  while (lag * cycles * 2 < 0.12 * SR) {
    cycles *= 2;
    lag = best(lag * cycles, Math.max(2, lag * 0.2)).lag / cycles;
  }
  return { period: lag, score, half };
}

/**
 * Turns the sustain into a loop that can repeat for ever: levels the decay,
 * picks a loop of whole periods whose ends match best, cross-fades into it
 * and repeats a little past the end (decoders may shift a sample or two).
 */
function makeLoop(x, period) {
  // Decay in dB/s over the part we want to loop.
  const step = Math.round(0.05 * SR);
  const points = [];
  for (let i = Math.round(0.7 * SR); i + step < Math.min(x.length, 3 * SR); i += step) points.push([i / SR, 20 * Math.log10(rmsOf(x, i, i + step) + 1e-9)]);
  const mean = (k) => points.reduce((s, p) => s + p[k], 0) / points.length;
  const [mt, md] = [mean(0), mean(1)];
  const slope = points.reduce((s, [t, d]) => s + (t - mt) * (d - md), 0) / points.reduce((s, [t]) => s + (t - mt) ** 2, 0);
  const decay = Math.max(2, Math.min(24, -slope));

  // Search loop starts from 0.7 s (most notes end before that, so they keep the
  // recorded tone) and loop lengths of 0.25-0.8 s; prefer the best match, then
  // a longer loop.
  const fade = Math.round(Math.max(0.08 * SR, period * 3));
  const usable = x.length - Math.round(0.35 * SR); // the library's own fade-out
  let pick = null;
  for (let at = 0.7; at <= 1.45; at += 0.1) {
    const start = Math.round(at * SR);
    for (let cycles = Math.ceil((0.25 * SR) / period); cycles <= (0.8 * SR) / period; cycles++) {
      const guess = start + Math.round(cycles * period);
      for (let end = guess - 2; end <= guess + 2; end++) {
        if (end + 4096 > usable) continue;
        const fit = correlate(x, start - fade, end - fade, fade);
        const score = fit + 0.02 * ((end - start) / SR);
        if (!pick || score > pick.score) pick = { start, end, score, fit };
      }
    }
  }
  if (!pick) return null;

  const { start, end } = pick;
  const out = x.slice(0, end + 4096);
  for (let i = start - fade; i < out.length; i++) if (i >= start) out[i] *= 10 ** ((decay * (i - start)) / SR / 20);
  // Match the loudness of both ends exactly, spread over the loop.
  const ratio = rmsOf(out, start - fade, start) / rmsOf(out, end - fade, end);
  for (let i = start; i < end; i++) out[i] *= 1 + (ratio - 1) * ((i - start) / (end - start));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[end - fade + i] = out[end - fade + i] * (1 - t) + out[start - fade + i] * t;
  }
  for (let i = 0; i < 4096; i++) out[end + i] = out[start + i];
  return { data: out, loop: [start / SR, end / SR], decay, score: pick.fit };
}

/* ------------------------------------------------------------------ *
 * Build
 * ------------------------------------------------------------------ */

async function buildSample(spec, pack) {
  let mix = null;
  for (const [source, gain] of spec.mics) {
    const mic = decode(await resolveSource(source));
    if (!mix) mix = new Float32Array(mic.length);
    for (let i = 0; i < Math.min(mix.length, mic.length); i++) mix[i] += mic[i] * gain;
  }
  highpass(mix, spec.highpass || (spec.midi ? 25 : 30));
  let x = trimStart(mix).slice(0, Math.round(spec.length * SR));
  const info = { id: spec.id };
  let note = '';

  if (spec.midi !== undefined) {
    info.midi = spec.midi;
    if (!spec.noLoop) {
      const { period, score, half } = measurePeriod(x, spec.midi);
      const cents = 1200 * Math.log2(SR / period / (440 * 2 ** ((spec.midi - 69) / 12)));
      if (Math.abs(cents) > 70 || score < 0.5) throw new Error(`${spec.id}: does not sound like MIDI ${spec.midi} (${cents.toFixed(0)} cents, match ${score.toFixed(2)})`);
      info.cents = Math.round(cents * 10) / 10;
      note = `${cents.toFixed(1).padStart(6)} cents  match ${score.toFixed(3)}  half ${half.toFixed(2)}`;
      const looped = pack.loop && makeLoop(x, period);
      if (looped) {
        x = looped.data;
        info.loop = looped.loop.map((t) => Math.round(t * SR) / SR);
        info.decay = Math.round(looped.decay * 10) / 10;
        note += `  loop ${(looped.loop[1] - looped.loop[0]).toFixed(2)}s fit ${looped.score.toFixed(3)}  decay ${looped.decay.toFixed(1)} dB/s`;
      }
    }
  }
  if (!info.loop) fadeOut(x, Math.min(0.5, spec.length * 0.35));

  const peak = peakOf(x) || 1;
  for (let i = 0; i < x.length; i++) x[i] *= 0.89 / peak;
  // How much louder or quieter than its neighbours the note is, measured over
  // the first 250 ms; the player divides it out again.
  // Short (damped) notes are measured over their first 100 ms only.
  const window = (spec.noLoop ? 0.1 : 0.25) * SR;
  info.gain = Math.round((0.2 / rmsOf(x, 0, Math.min(x.length, window))) * 1000) / 1000;
  const threshold = 0.89 * 0.03;
  info.onset = Math.round((x.findIndex((v) => Math.abs(v) >= threshold) / SR) * 100000) / 100000;
  const data = encode(x, pack.bitrate);
  console.log(`  ${spec.id.padEnd(11)} ${(x.length / SR).toFixed(2)}s ${String(Math.round(data.length / 1024)).padStart(3)} KB  gain ${info.gain.toFixed(2)}  ${note}`);
  return { info, data };
}

const wanted = process.argv.slice(2);
fs.mkdirSync(CACHE, { recursive: true });
for (const dir of [PLAYED, SOURCES]) fs.mkdirSync(dir, { recursive: true });
for (const [name, pack] of Object.entries(PACKS)) {
  if (wanted.length && !wanted.includes(name)) continue;
  console.log(`\n${name}`);
  const built = [];
  for (const spec of pack.samples) built.push(await buildSample(spec, pack));
  let offset = 0;
  const samples = built.map(({ info, data }) => {
    const entry = { ...info, offset, length: data.length };
    offset += data.length;
    return entry;
  });
  const header = Buffer.from(JSON.stringify({ samples }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(header.length);
  const file = Buffer.concat([size, header, ...built.map((b) => b.data)]);
  fs.writeFileSync(path.join(['drums', 'piano'].includes(name) ? PLAYED : SOURCES, `${name}.bin`), file);
  console.log(`  -> public/samples/${name}.bin  ${(file.length / 1024).toFixed(0)} KB, ${samples.length} samples`);
}
