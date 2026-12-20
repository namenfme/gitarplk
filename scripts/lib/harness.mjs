/**
 * Shared bits of the browser checks (verify-ui, verify-mobile).
 *
 * Each run starts its own server on a free port over a temporary copy of
 * data/ (GITARPLK_DATA_DIR), so the checks never touch the real catalogue and
 * need nothing running beforehand. Set BASE=http://host:port to aim them at
 * a server that is already up instead.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSong, createMasterBar, createTrack, createMeasure, createBeat, createNote, serializeSong, finishSong } from '../../public/engine/model.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIXTURES = path.join(ROOT, 'tests', 'fixtures', 'gp');

/* ---------------- Results ---------------- */

export function createChecks({ quiet = false } = {}) {
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ name, ok: Boolean(ok) });
    if (!ok || !quiet || process.env.VERBOSE) {
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`);
    }
  };
  const summary = () => {
    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
    return failed.length === 0;
  };
  return { check, summary, results };
}

/* ---------------- Server ---------------- */

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** @returns {Promise<{ base: string, dataDir: string|null, stop: () => Promise<void> }>} */
export async function startServer() {
  if (process.env.BASE) return { base: process.env.BASE.replace(/\/$/, ''), dataDir: null, stop: async () => {} };

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitarplk-verify-'));
  for (const file of ['songs.json', 'rig-catalog.json']) {
    fs.copyFileSync(path.join(ROOT, 'data', file), path.join(dataDir, file));
  }
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), GITARPLK_DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));

  const base = `http://localhost:${port}`;
  const deadline = Date.now() + 10000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/songs`);
      if (res.ok) break;
    } catch {
      /* not up yet */
    }
    if (child.exitCode !== null || Date.now() > deadline) {
      child.kill();
      throw new Error(`Server did not start:\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 100));
  }

  const stop = async () => {
    child.kill();
    await new Promise((r) => (child.exitCode !== null ? r() : child.once('exit', r)));
    fs.rmSync(dataDir, { recursive: true, force: true });
  };
  return { base, dataDir, stop };
}

/* ---------------- Fixtures ---------------- */

export const RIG = {
  preset: 'Test Preset',
  guitar: 'Test Guitar',
  amp: { model: 'Test Amp', settings: { Gain: 7, Bass: 6, Mid: 4, Treble: 8 } },
  cab: 'Test 4x12',
  pedals: [{ model: 'Test Overdrive', type: 'Overdrive', settings: { Drive: '6' } }],
  notes: 'Fixture created by the verify scripts.',
};

/**
 * A steady timing fixture in GITARPLK's own format: `bars` bars of 4/4 at
 * `bpm`, one quarter note per beat climbing the low E string. At 120 BPM a
 * bar lasts exactly 2 s, which makes "is the cursor where the clock says"
 * easy to check.
 */
export function timingScore({ bpm = 120, bars = 16 } = {}) {
  const song = createSong({ title: 'Timing Exercise', artist: 'GITARPLK Test Harness', tempo: bpm });
  const track = createTrack({ name: 'Guitar', program: 29 });
  song.tracks.push(track);
  for (let i = 0; i < bars; i++) {
    song.masterBars.push(createMasterBar());
    const beats = [];
    for (let b = 0; b < 4; b++) {
      const beat = createBeat({ duration: 4 });
      beat.notes.push(createNote(6 - (b % 2), (i + b) % 12));
      beats.push(beat);
    }
    track.measures.push(createMeasure(beats));
  }
  return serializeSong(finishSong(song));
}

export async function postJson(base, url, body) {
  const res = await fetch(`${base}${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

/** Chromium flags: let audio start without a real gesture, no device needed. */
export const BROWSER_ARGS = ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream'];
