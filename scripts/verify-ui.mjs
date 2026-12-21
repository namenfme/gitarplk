/**
 * End-to-end check of the player in a real browser at 1280x800.
 * Run with: npm run verify:ui   (starts its own server on a temp copy of data/)
 *
 * Covers what a user does on a desktop:
 *   - the catalogue loads; a rig-only song shows its rig and the upload prompt
 *   - a Guitar Pro file attached to that song is parsed in the browser and
 *     drawn as tablature (canvas systems)
 *   - Play makes sound (notes reach the synth and the output level moves)
 *   - the cursor follows the clock: song time keeps pace with wall time, and
 *     the highlighted measure is the one the tempo says it should be
 *   - pause, speed, loop, metronome, stop, click-a-note, hotkeys, zoom
 *   - the mixer lists every part and switches an electric part's amp tone
 *   - Add Song: drop a GP file -> fields filled + preview -> saved -> plays;
 *     write a tab in the editor -> saved as 'gplk' -> reopens with its notes
 *   - Admin: sign in at /admin with a device token, approve and delete a song
 */
import { chromium } from 'playwright';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createChecks, startServer, timingScore, postJson, RIG, FIXTURES, BROWSER_ARGS } from './lib/harness.mjs';

const { check, summary } = createChecks();

// A device token for this run only; the server reads its hash from a temp file.
const ADMIN = `gpk_${crypto.randomBytes(32).toString('base64url')}`;
const adminDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitarplk-admin-'));
process.env.GITARPLK_ADMIN_TOKENS = path.join(adminDir, 'admin-tokens.json');
fs.writeFileSync(process.env.GITARPLK_ADMIN_TOKENS, JSON.stringify({ tokens: [{ device: 'verify-ui', sha256: crypto.createHash('sha256').update(ADMIN).digest('hex') }] }));

const server = await startServer();
const { base } = server;
const SHOTS = path.join(import.meta.dirname, 'screenshot-ui');

let browser;
try {
  /* ---------------- Fixtures via the API ---------------- */
  const timing = await postJson(base, '/api/songs', {
    title: 'Timing Exercise', artist: 'GITARPLK Test Harness', bpm: 120,
    tuning: 'Standard (E A D G B E)', rig: RIG,
    source: { format: 'gplk', data: timingScore({ bpm: 120, bars: 16 }) },
  });
  check('gplk song saved via API', timing.status === 201 || timing.status === 200, `id=${timing.body.id}`);

  const bad = await postJson(base, '/api/songs', {
    title: 'Broken', artist: 'X', source: { format: 'gplk', data: { masterBars: [], tracks: [] } },
  });
  check('server rejects an empty gplk score', bad.status === 400, bad.body.error);

  const rigOnly = await postJson(base, '/api/songs', {
    title: 'Rig Only Fixture', artist: 'GITARPLK Test Harness', bpm: 100, rig: RIG, source: { format: 'none' },
  });
  check('rig-only song saved', rigOnly.body.status === 'needs-score', `id=${rigOnly.body.id}`);

  /* ---------------- Browser ---------------- */
  browser = await chromium.launch({ args: BROWSER_ARGS });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(base, { waitUntil: 'networkidle' });

  check('no alphaTab on the page', await page.evaluate(() => typeof window.alphaTab === 'undefined' && !document.querySelector('script[src*="alphatab"]')));
  const songCount = await page.locator('#song-list li').count();
  check('song list renders', songCount > 100, `${songCount} songs`);
  check('artist filter chips render', (await page.locator('.artist-chip').count()) > 1);

  // Rig-only: shows rig + upload prompt, then attach a GP file.
  await page.locator('#song-list li', { hasText: 'Rig Only Fixture' }).click();
  check('rig-only song shows the upload prompt', await page.locator('#no-score-state').isVisible());
  check('rig-only song shows its rig', (await page.locator('#rig-amp-knobs .knob-unit').count()) >= 4);
  await page.setInputFiles('#attach-score-file', path.join(FIXTURES, 'gp5-effects.gp5'));
  await page.waitForFunction(() => window.__gitarplk.player.song, null, { timeout: 10000 });
  await page.waitForFunction(() => window.__gitarplk.player.state === 'playing', null, { timeout: 15000 }).catch(() => {});
  const attached = await page.evaluate(() => ({ state: window.__gitarplk.player.state, canvases: document.querySelectorAll('#tab-viewport canvas').length }));
  check('attached GP file renders and starts playing', attached.canvases > 0 && attached.state === 'playing', JSON.stringify(attached));
  await page.click('#tp-stop');

  // The timing song.
  await page.locator('#song-list li', { hasText: 'Timing Exercise' }).click();
  await page.waitForFunction(() => window.__gitarplk.player.state === 'ready', null, { timeout: 10000 });
  const render = await page.evaluate(() => ({
    canvases: document.querySelectorAll('#tab-viewport canvas.tab-system').length,
    painted: [...document.querySelectorAll('#tab-viewport canvas.tab-system')].some((c) => {
      const ctx = c.getContext('2d');
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const bg = [d[0], d[1], d[2]];
      for (let i = 0; i < d.length; i += 4 * 97) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 120) return true;
      return false;
    }),
  }));
  check('tab renders as canvas systems', render.canvases > 0, `${render.canvases} systems`);
  check('canvas has ink on it', render.painted);
  check('mixer lists the one part', (await page.locator('.mixer-row').count()) === 1);
  check('amp tone picked from the rig (Gain 7 -> drive)', (await page.locator('.mixer-row.shown .mx-tone [aria-checked="true"]').textContent()) === 'Drive');
  await page.screenshot({ path: `${SHOTS}-ready.png` });

  // Play: sound + cursor in time.
  await page.click('#tp-play-pause');
  await page.waitForFunction(() => window.__gitarplk.player.state === 'playing', null, { timeout: 15000 });
  const start = await page.evaluate(() => ({ song: window.__gitarplk.player.currentTime, wall: performance.now() }));
  let peak = 0;
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(250);
    peak = Math.max(peak, await page.evaluate(() => window.__gitarplk.audio.level()));
  }
  const now = await page.evaluate(() => {
    const g = window.__gitarplk;
    const cursor = document.querySelector('.tab-cursor-beat');
    return {
      song: g.player.currentTime, wall: performance.now(), notes: g.audio.stats.notes,
      highlight: g.renderer.highlight, cursorShown: !cursor.hidden,
      cursorX: new DOMMatrix(getComputedStyle(cursor).transform).m41,
      status: document.querySelector('#tp-status').textContent, clock: document.querySelector('#tp-time-current').textContent,
    };
  });
  const songElapsed = now.song - start.song;
  const wallElapsed = (now.wall - start.wall) / 1000;
  check('notes are sent to the synth', now.notes >= 4, `${now.notes} notes`);
  check('audio output level moves', peak > 0.001, `peak ${peak.toFixed(4)}`);
  check('status says Playing', now.status === 'Playing');
  check('song clock keeps pace with wall clock (±5%)', Math.abs(songElapsed / wallElapsed - 1) < 0.05, `${songElapsed.toFixed(2)}s song in ${wallElapsed.toFixed(2)}s`);
  const expectedBar = Math.floor(now.song / 2); // 120 BPM 4/4 -> 2 s a bar
  check('cursor is on the measure the tempo implies', now.highlight && now.highlight.mi === expectedBar, `at ${now.song.toFixed(2)}s: bar ${now.highlight && now.highlight.mi}, expected ${expectedBar}`);
  const expectedBeat = Math.floor((now.song % 2) / 0.5);
  check('cursor is on the beat the tempo implies (±1)', now.highlight && Math.abs(now.highlight.bi - expectedBeat) <= 1, `beat ${now.highlight && now.highlight.bi}, expected ${expectedBeat}`);
  await page.waitForTimeout(400);
  const x2 = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.tab-cursor-beat')).transform).m41);
  check('cursor moves', now.cursorShown && x2 !== now.cursorX, `${now.cursorX.toFixed(0)} -> ${x2.toFixed(0)}`);
  await page.screenshot({ path: `${SHOTS}-playing.png` });

  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  check('Space pauses', (await page.locator('#tp-status').textContent()) === 'Paused');

  // Speed
  await page.locator('#tp-speed').fill('50');
  check('speed slider sets 50%', (await page.locator('#tp-speed-label').textContent()) === '50%');
  await page.keyboard.press('ArrowUp');
  check('↑ raises speed by 5%', (await page.locator('#tp-speed-label').textContent()) === '55%');
  await page.click('#tp-play-pause');
  await page.waitForFunction(() => window.__gitarplk.player.state === 'playing');
  const s0 = await page.evaluate(() => [window.__gitarplk.player.currentTime, performance.now()]);
  await page.waitForTimeout(1500);
  const s1 = await page.evaluate(() => [window.__gitarplk.player.currentTime, performance.now()]);
  const rate = (s1[0] - s0[0]) / ((s1[1] - s0[1]) / 1000);
  check('playback runs at 55% speed', Math.abs(rate - 0.55) < 0.05, `rate ${rate.toFixed(3)}`);
  await page.click('#tp-stop');
  await page.locator('#tp-speed').fill('100');

  // Loop over measures 3-4 and play from inside it.
  await page.evaluate(() => window.__gitarplk.player.select(2, 3));
  check('selecting measures turns the loop on', (await page.locator('#tp-loop').getAttribute('aria-pressed')) === 'true');
  check('loop range shows on the progress bar', await page.locator('#tp-loop-range').isVisible());
  await page.evaluate(() => window.__gitarplk.player.seek(7.6));
  await page.click('#tp-play-pause');
  await page.waitForTimeout(1200);
  const looped = await page.evaluate(() => window.__gitarplk.player.currentTime);
  check('loop wraps back to its start', looped >= 4 && looped < 8, `t=${looped.toFixed(2)}s (loop 4-8s)`);
  await page.keyboard.press('KeyL');
  check('L toggles the loop off', (await page.locator('#tp-loop').getAttribute('aria-pressed')) === 'false');
  await page.click('#tp-stop');

  // Metronome makes clicks.
  await page.click('#tp-metronome');
  const clicks0 = await page.evaluate(() => window.__gitarplk.audio.stats.clicks);
  await page.click('#tp-play-pause');
  await page.waitForTimeout(1300);
  const clicks1 = await page.evaluate(() => window.__gitarplk.audio.stats.clicks);
  check('metronome clicks while playing', clicks1 - clicks0 >= 2, `${clicks1 - clicks0} clicks`);
  await page.click('#tp-stop');
  await page.click('#tp-metronome');
  check('stop rewinds to 0:00', (await page.locator('#tp-time-current').textContent()) === '0:00');

  // Click a note -> plays from that measure.
  await page.evaluate(() => window.__gitarplk.renderer.scrollToMeasure(5, { smooth: false, force: true }));
  const target = await page.evaluate(() => {
    const r = window.__gitarplk.renderer;
    const rect = r.measureRect(5);
    const box = r.viewport.getBoundingClientRect();
    return { x: box.left + rect.x + rect.width * 0.3, y: box.top + rect.y + rect.height * 0.75 - r.viewport.scrollTop };
  });
  await page.mouse.click(target.x, target.y);
  await page.waitForTimeout(400);
  const fromNote = await page.evaluate(() => ({ state: window.__gitarplk.player.state, t: window.__gitarplk.player.currentTime }));
  check('clicking a note plays from it', fromNote.state === 'playing' && fromNote.t >= 10 && fromNote.t < 12.5, `${fromNote.state} at ${fromNote.t.toFixed(2)}s (bar 6 = 10-12s)`);
  await page.click('#tp-stop');

  // Zoom
  const z0 = await page.evaluate(() => window.__gitarplk.renderer.zoom);
  await page.click('#tp-zoom-in');
  const z1 = await page.evaluate(() => window.__gitarplk.renderer.zoom);
  check('zoom in', z1 > z0, `${z0} -> ${z1}`);
  await page.click('#tp-zoom-out');

  // Tone switch
  await page.click('.mixer-row.shown .mx-tone [data-tone="clean"]');
  check('amp tone switches', (await page.evaluate(() => window.__gitarplk.audio.trackTone(window.__gitarplk.player.trackIndex))) === 'clean');

  /* ---------------- Add Song: Guitar Pro import ---------------- */
  await page.click('#btn-open-modal');
  check('add-song modal opens', await page.locator('#add-song-modal').isVisible());
  check('tuning list is populated', (await page.locator('#new-tuning option').count()) > 5);
  await page.setInputFiles('#gp-file', path.join(FIXTURES, 'gp5-canon.gp5'));
  await page.waitForFunction(() => document.querySelector('#gp-file-name').classList.contains('has-file'), null, { timeout: 10000 });
  const filled = await page.evaluate(() => ({
    title: document.querySelector('#new-title').value, artist: document.querySelector('#new-artist').value,
    bpm: document.querySelector('#new-bpm').value, tuning: document.querySelector('#new-tuning').selectedOptions[0].textContent,
  }));
  check('GP import fills title', filled.title.length > 0, filled.title);
  check('GP import fills artist', filled.artist.length > 0, filled.artist);
  check('GP import fills tempo', Number(filled.bpm) > 0, filled.bpm);
  check('GP import picks the tuning', /standard/i.test(filled.tuning), filled.tuning);
  await page.click('.step-item[data-tab="tab-score"]');
  await page.waitForTimeout(200);
  check('GP preview renders', (await page.locator('#gp-preview canvas').count()) > 0);
  check('GP summary lists tracks', (await page.locator('#gp-tracks li').count()) > 0);
  await page.screenshot({ path: `${SHOTS}-add-gp.png` });
  await page.click('.step-item[data-tab="tab-info"]');
  await page.fill('#new-title', 'Imported Canon');
  await page.click('#btn-submit-song');
  await page.waitForFunction(() => document.querySelector('#add-song-modal').classList.contains('hidden'), null, { timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => window.__gitarplk.player.state === 'ready', null, { timeout: 10000 }).catch(() => {});
  check('imported song is saved and opened', (await page.locator('#display-title').textContent()) === 'Imported Canon' &&
    (await page.evaluate(() => window.__gitarplk.player.state)) === 'ready');

  /* ---------------- Add Song: editor ---------------- */
  await page.click('#btn-open-modal');
  await page.fill('#new-title', 'Written In Editor');
  await page.fill('#new-artist', 'GITARPLK Test Harness');
  await page.click('.step-item[data-tab="tab-score"]');
  await page.click('label.format-option:has(input[value="gplk"])');
  await page.locator('#editor-viewport canvas').first().waitFor();
  // Caret starts on string 1 of the first beat; type from the keyboard.
  await page.locator('#editor-viewport').focus();
  for (const key of ['ArrowDown', 'ArrowDown', '5', 'h', 'ArrowRight', '7', 'ArrowRight', '1', '0', 'ArrowRight', 'x', 'ArrowRight', '0']) await page.keyboard.press(key);
  const ed = await page.evaluate(() => document.querySelector('#ed-position').textContent);
  check('editor caret moves with the keyboard', /Bar 2, beat 1, string 3/.test(ed), ed);
  await page.click('#ed-durations [data-duration="8"]');
  check('duration button marks the beat', (await page.locator('#ed-durations [data-duration="8"]').getAttribute('aria-pressed')) === 'true');
  await page.click('#ed-add-bar');
  check('add measure', /Bar 3/.test(await page.locator('#ed-position').textContent()));
  await page.screenshot({ path: `${SHOTS}-editor.png` });
  await page.click('#btn-submit-song');
  await page.waitForFunction(() => document.querySelector('#add-song-modal').classList.contains('hidden'), null, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => window.__gitarplk.player.state === 'ready', null, { timeout: 10000 }).catch(() => {});
  const written = await page.evaluate(() => {
    const p = window.__gitarplk.player;
    const notes = p.song ? p.song.tracks[0].measures.flatMap((m) => m.voices[0]).flatMap((b) => b.notes) : [];
    return { title: document.querySelector('#display-title').textContent, frets: notes.map((n) => (n.dead ? 'x' : n.fret)).join(' '), legato: notes.some((n) => n.legato) };
  });
  check('editor song saved and reopened', written.title === 'Written In Editor', written.title);
  check('editor notes survive the round trip', written.frets === '5 7 10 x 0', written.frets);
  check('hammer-on survives the round trip', written.legato);
  const listed = await fetch(`${base}/api/songs`).then((r) => r.json());
  const savedFormat = (listed.find((s) => s.title === 'Written In Editor') || {}).source;
  check("stored as format 'gplk'", savedFormat && savedFormat.format === 'gplk');

  // Validation
  await page.click('#btn-open-modal');
  await page.click('#btn-submit-song');
  check('empty form shows a validation error', await page.locator('#form-error').isVisible());
  await page.click('#btn-close-modal');

  /* ---------------- Admin on this device ---------------- */
  if (server.dataDir) { // a server started by this run, so it knows the token
    await page.goto(`${base}/admin`, { waitUntil: 'networkidle' });
    await page.fill('#admin-token', 'gpk_not-a-real-token');
    await page.click('#admin-form button[type="submit"]');
    await page.locator('#admin-error').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    check('admin sign-in refuses a wrong token', await page.locator('#admin-error').isVisible());
    await page.fill('#admin-token', ADMIN);
    await page.click('#admin-form button[type="submit"]');
    await page.locator('#admin-signed-in').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    check('admin sign-in accepts the device token', await page.locator('#admin-signed-in').isVisible());

    const review = await postJson(base, '/api/songs', {
      title: 'Admin Review Fixture', artist: 'GITARPLK Test Harness', bpm: 120, rig: RIG,
      source: { format: 'gplk', data: timingScore({ bpm: 120, bars: 4 }) },
    });
    await page.goto(`${base}/tab/${review.body.id}-x`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__gitarplk.player.state === 'ready', null, { timeout: 10000 }).catch(() => {});
    check('admin row shows on a song', await page.locator('#admin-tools').isVisible());
    check('a pending song offers Approve', await page.locator('#btn-admin-approve').isVisible());
    await page.click('#btn-admin-approve');
    await page.locator('#btn-admin-approve').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    const approved = await fetch(`${base}/api/songs/${review.body.id}`).then((r) => r.json());
    check('Approve publishes the song and clears its badge', approved.status === 'approved' && await page.locator('#display-status').isHidden(), approved.status);

    page.once('dialog', (dialog) => dialog.accept());
    await page.click('#btn-admin-delete');
    await page.waitForFunction(() => document.body.dataset.view === 'home', null, { timeout: 5000 }).catch(() => {});
    const gone = (await fetch(`${base}/api/songs/${review.body.id}`)).status;
    check('Delete removes the song and goes home', gone === 404 && await page.evaluate(() => document.body.dataset.view) === 'home', `GET ${gone}`);

    await page.goto(`${base}/tab/100001-x`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__gitarplk.player.state === 'ready', null, { timeout: 10000 }).catch(() => {});
    check('starter songs have no admin row', await page.locator('#admin-tools').isHidden());

    await page.goto(`${base}/admin`, { waitUntil: 'networkidle' });
    await page.click('#admin-sign-out');
    await page.goto(`${base}/tab/${timing.body.id}-x`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__gitarplk.player.state === 'ready', null, { timeout: 10000 }).catch(() => {});
    check('signed out: no admin row', await page.locator('#admin-tools').isHidden());
  }

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  if (browser) await browser.close();
  await server.stop();
  fs.rmSync(adminDir, { recursive: true, force: true });
}

process.exit(summary() ? 0 : 1);
