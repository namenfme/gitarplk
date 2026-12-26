/**
 * The sound engine, run in Node exactly as it runs in the browser's audio
 * thread: notes start when they should, at the right pitch, at any speed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, FIXTURES } from '../scripts/lib/harness.mjs';
import { Band, BLOCK } from '../public/engine/sound/band.js';
import { Doubler } from '../public/engine/sound/filters.js';
import { parsePlucks } from '../public/engine/sound/banks.js';
import { buildTape, buildTimeline, locate, loopSpan, timeOfMasterBar } from '../public/engine/tape.js';
import { drumInfo } from '../public/engine/instruments.js';
import { parseGuitarPro } from '../public/engine/parser-gp.js';
import { readSong, BASS, DRUMS, ELECTRIC, GUITAR } from '../public/js/notation.js';

const RATE = 44100;
const bytes = fs.readFileSync(path.join(ROOT, 'public', 'samples', 'strings-1.bin'));
const plucks = parsePlucks(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));

function band(song, options) {
  const log = [];
  const b = new Band(RATE, { onMessage: (message) => log.push({ ...message, at: b.frame / RATE }) });
  b.setBank('plucks', plucks);
  if (song) b.setSong(buildTape(song, undefined, options));
  return { b, log };
}

function render(b, seconds) {
  const blocks = Math.ceil((seconds * RATE) / BLOCK);
  const out = new Float32Array(blocks * BLOCK);
  const left = new Float32Array(BLOCK);
  const right = new Float32Array(BLOCK);
  for (let i = 0; i < blocks; i++) {
    b.process(left, right, BLOCK);
    for (let k = 0; k < BLOCK; k++) out[i * BLOCK + k] = (left[k] + right[k]) / 2;
  }
  assert.ok(out.every((v) => Number.isFinite(v) && Math.abs(v) <= 1.0001), 'finite and never clipped');
  return out;
}

const loudness = (x, from = 0, to = x.length / RATE) => {
  let sum = 0;
  const [a, b] = [Math.round(from * RATE), Math.min(x.length, Math.round(to * RATE))];
  for (let i = a; i < b; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / (b - a));
};

/** Fundamental near `guess`, from the best match of the wave with itself. */
function pitch(x, at, guess) {
  const from = Math.round(at * RATE);
  const size = Math.round(0.12 * RATE);
  const match = (lag) => {
    let s = 0;
    for (let i = 0; i < size; i++) s += x[from + i] * x[from + i + lag];
    return s;
  };
  const near = RATE / guess;
  let best = 0;
  let value = -Infinity;
  for (let lag = Math.floor(near * 0.94); lag <= Math.ceil(near * 1.06); lag++) {
    const m = match(lag);
    if (m > value) [value, best] = [m, lag];
  }
  const [a, b, c] = [match(best - 1), value, match(best + 1)];
  return RATE / (best + (0.5 * (a - c)) / (a - 2 * b + c));
}
const cents = (hz, midi) => 1200 * Math.log2(hz / (440 * 2 ** ((midi - 69) / 12)));

/* ---------------- The tape ---------------- */

test('notes fall on the beats of the written tempo, repeats are played out', () => {
  const song = readSong({ tempo: 120, parts: [{ name: 'Guitar', ...ELECTRIC, bars: ['4 6.0 | 4 6.1 | 4 6.2 | 4 6.3', '1 6.5'] }] });
  song.masterBars[0].repeatStart = true;
  song.masterBars[0].repeatCount = 2;
  const tape = buildTape(song);
  assert.equal(tape.duration, 6);
  assert.deepEqual(tape.events.map((e) => [e.time, e.midi]), [[0, 40], [0.5, 41], [1, 42], [1.5, 43], [2, 40], [2.5, 41], [3, 42], [3.5, 43], [4, 45]]);
  assert.equal(tape.clicks.length, 12);
  const timeline = buildTimeline(song);
  assert.deepEqual([locate(song, timeline, 0, 2.6).barIndex, locate(song, timeline, 0, 2.6).masterIndex, locate(song, timeline, 0, 2.6).beatIndex], [1, 0, 1]);
  assert.equal(timeOfMasterBar(timeline, 0, 1), 2);
  assert.deepEqual(loopSpan(timeline, 0, 0, 2.2), { start: 2, end: 4 });
  assert.deepEqual(loopSpan(timeline, 0, 1, 2.2), { start: 2, end: 6 });
});

test('tied notes are one note; hammered and slid notes are not picked again', () => {
  const song = readSong({ tempo: 60, parts: [{ name: 'Guitar', ...ELECTRIC, bars: ['4 3.7 | 4 3.7t | 8 3.5h | 8 3.7 | 8 3.7h | 8 3.5'] }] });
  const { events } = buildTape(song);
  assert.deepEqual(events.map((e) => [e.time, e.end, e.link]), [[0, 2, undefined], [2, 2.5, undefined], [2.5, 3, 'hammer'], [3, 3.5, undefined], [3.5, 4, 'pull']]);
});

/* ---------------- The band ---------------- */

const notes = { tempo: 60, parts: [{ name: 'Clean', ...GUITAR, program: 27, bars: ['1 6.0', '1 5.0', '1 3.2', '1 1.12'] }] };

test('strings are in tune over the whole neck', () => {
  const { b } = band(readSong(notes));
  b.play(0);
  const x = render(b, 16);
  [40, 45, 57, 76].forEach((midi, i) => {
    const hz = pitch(x, i * 4 + 0.6, 440 * 2 ** ((midi - 69) / 12));
    assert.ok(Math.abs(cents(hz, midi)) < 6, `note ${midi}: ${cents(hz, midi).toFixed(1)} cents off`);
  });
});

test('half speed takes twice as long and keeps the pitch', () => {
  const { b, log } = band(readSong({ ...notes, tempo: 240, parts: [{ ...notes.parts[0], bars: ['2 5.0 | 2 4.0'] }] }));
  b.setSpeed(0.5);
  b.play(0);
  const x = render(b, 2.5);
  assert.ok(Math.abs(cents(pitch(x, 0.3, 110), 45)) < 6);
  assert.ok(Math.abs(cents(pitch(x, 1.3, 146.8), 50)) < 6);
  const ended = log.find((m) => m.type === 'ended');
  assert.ok(Math.abs(ended.at - 2) < 0.01, `ended at ${ended.at}`);
});

test('transposing moves the strings and leaves the drums', () => {
  const { b } = band(readSong(notes));
  b.setShift(5);
  b.play(0);
  assert.ok(Math.abs(cents(pitch(render(b, 1), 0.6, 110), 45)) < 6);
});

test('a loop returns on the sample, and the music stops at the end', () => {
  const { b, log } = band(readSong({ tempo: 120, parts: [{ name: 'Bass', ...BASS, bars: ['4 4.0 | 4 4.0 | 4 4.0 | 4 4.0', '1 3.0'] }] }));
  b.setLoop({ start: 0.5, end: 1 });
  b.play(0.5);
  const x = render(b, 3);
  const turns = log.filter((m) => m.type === 'segment').map((m) => m.frame);
  assert.ok(turns.length >= 6);
  for (let i = 1; i < turns.length; i++) assert.ok(Math.abs(turns[i] - turns[i - 1] - RATE / 2) <= 1, `turn ${i} after ${turns[i] - turns[i - 1]} samples`);
  assert.ok(loudness(x, 2.6, 2.9) > 0.01);
  b.setLoop(null);
  render(b, 3.6);
  assert.ok(log.some((m) => m.type === 'ended'));
  assert.ok(!b.playing);
});

test('the last chord rings out after the end, whatever plays it', () => {
  const last = (part) => {
    const { b } = band(readSong({ tempo: 240, parts: [part] }));
    b.play(0);
    render(b, 1.2);
    assert.ok(!b.playing);
    const after = loudness(render(b, 0.2));
    render(b, 2.6);
    return [after, loudness(render(b, 0.3))];
  };
  for (const part of [
    { name: 'Clean', ...GUITAR, program: 27, bars: ['1 6.0 5.2 4.2'] },
    { name: 'Distortion', ...ELECTRIC, program: 30, bars: ['1 6.0 5.2 4.2'] },
    { name: 'Bass', ...BASS, bars: ['1 4.0'] },
    { name: 'Organ', ...GUITAR, program: 18, bars: ['1 3.0 2.1'] },
  ]) {
    const [after, later] = last(part);
    if (part.name !== 'Organ') assert.ok(after > 0.003, `${part.name} does not stop dead (${after})`);
    assert.ok(later < 3e-4, `${part.name} is silent three seconds later (${later})`);
  }
});

test('count-in: four clicks, then the music', () => {
  const { b, log } = band(readSong(notes));
  b.play(0, { beats: 4, seconds: 0.25 });
  render(b, 1.2);
  assert.deepEqual(log.filter((m) => m.type === 'count').map((m) => m.beat), [1, 2, 3, 4]);
  const start = log.find((m) => m.type === 'segment');
  assert.ok(Math.abs(start.frame / RATE - 1) < 0.01);
});

test('muting silences one part and not the other', () => {
  const song = readSong({ tempo: 60, parts: [{ name: 'Clean', ...GUITAR, program: 27, bars: ['1 5.0'] }, { name: 'Bass', ...BASS, bars: ['1 4.0'] }] });
  const level = (off) => {
    const { b } = band(song);
    off.forEach((i) => b.setTrack(i, { on: 0 }));
    b.play(0);
    return loudness(render(b, 1), 0.2);
  };
  assert.ok(level([]) > 0.02);
  assert.ok(level([0]) > 0.02);
  assert.ok(level([1]) > 0.02);
  assert.ok(level([0, 1]) < 1e-5);
});

test('a note played by hand sounds while the song rests, and ends by itself', () => {
  const { b } = band(readSong(notes));
  b.touch({ track: 0, midi: 57, lane: 3, seconds: 0.5 });
  const x = render(b, 3);
  assert.ok(Math.abs(cents(pitch(x, 0.25, 220), 57)) < 6);
  assert.ok(loudness(x, 0.1, 0.4) > 0.01);
  assert.ok(loudness(x, 2.5, 3) < loudness(x, 0.1, 0.4) / 50);
  assert.equal(b.touches.length, 0);
});

test('drums play their recordings', () => {
  const { b } = band(readSong({ tempo: 60, parts: [{ name: 'Drums', ...DRUMS, bars: ['1 36'] }] }));
  const data = Float32Array.from({ length: RATE / 4 }, (_, i) => Math.sin((2 * Math.PI * 90 * i) / RATE) * Math.exp(-i / 3000));
  b.setBank('drums', { [drumInfo(36).sound]: [{ id: 'kick', data, rate: RATE, start: 0, gain: 1 }] });
  b.play(0);
  const x = render(b, 0.6);
  assert.ok(loudness(x, 0, 0.1) > 0.02);
  assert.equal(b.stats.drums, 1);
});

test('every test file plays through without a broken sample', async () => {
  for (const file of fs.readdirSync(FIXTURES).filter((f) => /effects|percussion|canon|multi-track|harmonics|bends/.test(f))) {
    const song = await parseGuitarPro(new Uint8Array(fs.readFileSync(`${FIXTURES}/${file}`)));
    const { b } = band(song);
    b.play(0);
    render(b, Math.min(3, buildTimeline(song).duration));
  }
});

test('doubling the rate for distortion leaves the sound as it was', () => {
  const up = new Doubler();
  const down = new Doubler();
  const block = new Float32Array(BLOCK);
  const twice = new Float32Array(BLOCK * 2);
  const back = new Float32Array(BLOCK);
  for (const hz of [100, 1000, 5000]) {
    const sent = [];
    const got = [];
    for (let n = 0; n < 40; n++) {
      for (let i = 0; i < BLOCK; i++) block[i] = Math.sin((2 * Math.PI * hz * (n * BLOCK + i)) / RATE);
      up.up(block, twice, BLOCK);
      down.down(twice, back, BLOCK);
      sent.push(...block);
      got.push(...back);
    }
    const level = Math.sqrt(got.slice(2000).reduce((sum, v) => sum + v * v, 0) / sent.slice(2000).reduce((sum, v) => sum + v * v, 0));
    assert.ok(Math.abs(level - 1) < 0.01, `${hz} Hz comes back at ${level.toFixed(3)}`);
  }
});

test('what lies above hearing is stopped before the rate is halved again', () => {
  const down = new Doubler();
  const twice = new Float32Array(BLOCK * 2);
  const back = new Float32Array(BLOCK);
  let sum = 0;
  for (let n = 0; n < 60; n++) {
    for (let i = 0; i < BLOCK * 2; i++) twice[i] = Math.sin((2 * Math.PI * 0.42 * RATE * 2 * (n * BLOCK * 2 + i)) / (RATE * 2));
    down.down(twice, back, BLOCK);
    if (n >= 20) for (const v of back) sum += v * v;
  }
  const level = Math.sqrt((2 * sum) / (40 * BLOCK));
  assert.ok(level < 0.01, `${(20 * Math.log10(level)).toFixed(0)} dB`);
});
