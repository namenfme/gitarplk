/**
 * Shared by the tests and the browser checks (verify-ui, verify-mobile).
 *
 * Each run starts its own server on a free port with an empty data folder of
 * its own (GITARPLK_DATA_DIR), so nothing here can touch the real catalogue
 * and nothing has to be running beforehand. Set BASE=http://host:port to aim
 * the browser checks at a server that is already up instead.
 */
import crypto from 'node:crypto';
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

export function createChecks() {
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push(Boolean(ok));
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`);
  };
  const summary = () => {
    const passed = results.filter(Boolean).length;
    console.log(`\n${passed}/${results.length} checks passed.`);
    return passed === results.length;
  };
  return { check, summary };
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

/**
 * @returns {Promise<{ base: string, admin: object, stop: () => Promise<void> }>}
 *   admin: headers of a request made by an admin
 */
export async function startServer({ env = {} } = {}) {
  if (process.env.BASE) return { base: process.env.BASE.replace(/\/$/, ''), admin: {}, stop: async () => {} };

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitarplk-'));
  const token = `gpk_${crypto.randomBytes(32).toString('base64url')}`;
  const tokens = path.join(dir, 'admin-tokens.json');
  fs.writeFileSync(tokens, JSON.stringify({ tokens: [{ device: 'Test laptop', sha256: crypto.createHash('sha256').update(token).digest('hex') }] }));
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), GITARPLK_DATA_DIR: path.join(dir, 'data'), GITARPLK_ADMIN_TOKENS: tokens, ADMIN_TOKEN: '', SITE_URL: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));

  const base = `http://localhost:${port}`;
  const deadline = Date.now() + 10000;
  for (;;) {
    const up = await fetch(`${base}/api/songs`).then((res) => res.ok, () => false);
    if (up) break;
    if (child.exitCode !== null || Date.now() > deadline) {
      child.kill();
      throw new Error(`Server did not start:\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 50));
  }

  const stop = async () => {
    child.kill();
    await new Promise((r) => (child.exitCode !== null ? r() : child.once('exit', r)));
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { base, admin: { Authorization: `Bearer ${token}` }, token, dataDir: path.join(dir, 'data'), stop };
}

/** Cloudflare names every visitor's address; each has a limit of their own. */
export const visitor = () => ({ 'CF-Connecting-IP': `10.${[0, 0, 0].map(() => crypto.randomInt(256)).join('.')}` });

/** Gives the site an admin with a name and a password, and its sign-in page an address. */
export async function setLogin(server, login = {}) {
  const wanted = { name: 'admin', password: `test-${crypto.randomBytes(9).toString('base64url')}`, page: 'stage-door', ...login };
  const res = await fetch(`${server.base}/api/admin/login`, { method: 'PUT', headers: { ...server.admin, 'Content-Type': 'application/json' }, body: JSON.stringify(wanted) });
  if (!res.ok) throw new Error(`The login could not be set: ${await res.text()}`);
  return wanted;
}

/** Publishes a tab the way the New tab page does. `score`: bytes or a serialized song. */
export async function publish(base, { title, artist = 'GITARPLK Test Harness', score = timingScore(), name }, headers = {}) {
  const form = new FormData();
  if (title !== undefined) form.append('title', title);
  form.append('artist', artist);
  const bytes = Buffer.isBuffer(score) ? score : JSON.stringify(score);
  if (score) form.append('score', new Blob([bytes]), name || 'tab.json');
  const res = await fetch(`${base}/api/songs`, { method: 'POST', body: form, headers: { ...(process.env.BASE ? {} : visitor()), ...headers } });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

/* ---------------- Fixtures ---------------- */

export const fixture = (name) => fs.readFileSync(path.join(FIXTURES, name));

/**
 * A steady exercise in the site's own format: `bars` bars of 4/4, one quarter
 * note per beat. At 120 BPM a bar lasts exactly 2 s, which makes "is the
 * cursor where the clock says" easy to check.
 */
export function timingScore({ bpm = 120, bars = 16 } = {}) {
  const song = createSong({ title: 'Timing Exercise', artist: 'GITARPLK Test Harness', tempo: bpm });
  const guitar = createTrack({ name: 'Guitar', program: 27 });
  const bass = createTrack({ name: 'Bass', program: 33, strings: [43, 38, 33, 28] });
  const drums = createTrack({ name: 'Drums', program: 0, strings: [], isPercussion: true });
  song.tracks.push(guitar, bass, drums);
  for (let i = 0; i < bars; i++) {
    song.masterBars.push(createMasterBar({ section: i === 0 ? 'Intro' : i === 8 ? 'Chorus' : '' }));
    const quarter = (notes) => createBeat({ duration: 4, notes });
    guitar.measures.push(createMeasure([0, 1, 2, 3].map((b) => quarter([createNote(6 - (b % 2), (i + b) % 12)]))));
    bass.measures.push(createMeasure([0, 1, 2, 3].map(() => quarter([createNote(4, i % 5)]))));
    drums.measures.push(createMeasure([0, 1, 2, 3].map((b) => quarter([{ drum: 42 }, { drum: b % 2 ? 38 : 36 }]))));
  }
  return serializeSong(finishSong(song));
}

/** Chromium flags: sound without a device, started only by a real gesture. */
export const BROWSER_ARGS = ['--autoplay-policy=user-gesture-required'];
