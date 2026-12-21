/**
 * Mobile check: layout audit, playback and gestures on phone viewports.
 * Run with: npm run verify:mobile   (starts its own server on a temp copy of data/)
 * or for some devices only: node scripts/verify-mobile.mjs --devices=iphoneSE,pixel7
 *
 * Devices, portrait and landscape: a 360x740 Android, iPhone SE (375x667),
 * iPhone 13 (390x844) and Pixel 7 (412x915).
 * Screens: song list drawer, a rig-only song, a song with a tab (idle and
 * playing), the transport's "more" sheet, the mixer drawer, the three Add
 * Song steps and the editor with its keypad.
 *
 * Checks, per screen:
 *   - no horizontal page scroll
 *   - every visible tap target is at least 44x44 CSS px
 *   - text inputs are at least 16px (smaller makes iOS Safari zoom on focus)
 *   - an open modal fits the viewport and its footer buttons are reachable
 *   - the tab viewport is not covered by the transport bar
 * and per device: audio starts on the first tap, notes play, the cursor
 * keeps time, only visible systems are drawn, pinch zooms, swipe seeks,
 * long-press selects a loop; plus static checks for safe-area insets.
 *
 * Screenshots go to scripts/screenshot-<device>-<orientation>-<screen>.png
 * (git-ignored).
 */
import fs from 'node:fs';
import { chromium, devices } from 'playwright';
import { createChecks, startServer, timingScore, postJson, RIG, FIXTURES, BROWSER_ARGS } from './lib/harness.mjs';

const MIN_TAP = 44;
const MIN_INPUT_FONT = 16;

const { check, summary } = createChecks({ quiet: true });

const ALL_DEVICES = [
  ['android360', { ...devices['Galaxy S9+'], viewport: { width: 360, height: 740 } }],
  ['iphoneSE', devices['iPhone SE']],
  ['iphone13', devices['iPhone 13']],
  ['pixel7', devices['Pixel 7']],
];
// `--devices=android360,iphoneSE` runs only those, so the set can be split
// across processes that run at the same time.
const only = (process.argv.find((a) => a.startsWith('--devices=')) || '').slice(10).split(',').filter(Boolean);
const DEVICES = only.length ? ALL_DEVICES.filter(([name]) => only.includes(name)) : ALL_DEVICES;
if (!DEVICES.length) throw new Error(`No such device: ${only.join(', ')}`);

/* ------------------------------------------------------------------ *
 * Static checks
 * ------------------------------------------------------------------ */

const html = fs.readFileSync(new URL('../site/app.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

check('viewport meta opts into viewport-fit=cover', /viewport-fit=cover/.test(html));
check('styles use env(safe-area-inset-bottom)', /env\(safe-area-inset-bottom/.test(css));
check('styles use env(safe-area-inset-left/right)', /env\(safe-area-inset-(left|right)/.test(css));

/* ------------------------------------------------------------------ *
 * Layout audit, run inside the page
 * ------------------------------------------------------------------ */

function audit({ MIN_TAP, MIN_INPUT_FONT }) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const problems = { overflow: null, taps: [], fonts: [], modal: [], overlap: [], clipped: [] };

  const isShown = (el) => {
    if (!el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    // Off-canvas (e.g. a closed drawer translated out of view) doesn't count.
    if (r.right <= 0 || r.left >= vw || r.bottom <= 0 || r.top >= vh) return false;
    // Inside the off-canvas song drawer while it is closed?
    const drawer = el.closest('.sidebar');
    if (drawer && getComputedStyle(drawer).position === 'fixed' && !drawer.classList.contains('open')) return false;
    // Covered by an open modal?
    const modal = document.querySelector('.modal-overlay:not(.hidden)');
    if (modal && !modal.contains(el)) return false;
    return true;
  };

  const label = (el) =>
    el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}` +
      (el.textContent.trim() ? `"${el.textContent.trim().slice(0, 18)}"` : '');

  const scrollW = document.documentElement.scrollWidth;
  if (scrollW > vw + 1) problems.overflow = `scrollWidth ${scrollW} > ${vw}`;

  const targets = document.querySelectorAll(
    'button, select, input:not([type=file]):not([type=hidden]), textarea, a[href], ' +
      '.step-item, #song-list li:not(.list-empty), .artist-chip, .pedal-suggestion, .format-pill, label.dropzone'
  );
  for (const el of targets) {
    if (!isShown(el)) continue;
    // A control wrapped in a bigger tappable label/pill inherits its area.
    const host = el.closest('label, .format-pill, .knob-control') || el;
    const r = host.getBoundingClientRect();
    const own = el.getBoundingClientRect();
    const w = Math.max(r.width, own.width);
    const h = Math.max(el.type === 'range' ? own.height : r.height, own.height);
    if (w < MIN_TAP - 0.5 || h < MIN_TAP - 0.5) {
      problems.taps.push(`${label(el)} ${Math.round(w)}x${Math.round(h)}`);
    }
  }

  // Controls that are only partly on screen (cut off at an edge). Items in a
  // horizontal scroller (artist chips, rig cards, editor toolbar) are meant to peek in.
  const inHorizontalScroller = (el) => Boolean(el.closest('.artist-filters, .rig-inspector, .editor-toolbar'));
  for (const el of targets) {
    if (!isShown(el) || inHorizontalScroller(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.left < -1 || r.right > vw + 1) problems.clipped.push(`${label(el)} x=${Math.round(r.left)}..${Math.round(r.right)}`);
  }

  for (const el of document.querySelectorAll('input:not([type=range]):not([type=file]):not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea')) {
    if (!isShown(el)) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size < MIN_INPUT_FONT) problems.fonts.push(`${label(el)} ${size}px`);
  }

  const modal = document.querySelector('.modal-overlay:not(.hidden) .modal-window');
  if (modal) {
    const r = modal.getBoundingClientRect();
    if (r.left < -1 || r.right > vw + 1) problems.modal.push(`window ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`);
    if (r.top < -1 || r.bottom > vh + 1) problems.modal.push(`window ${Math.round(r.top)}..${Math.round(r.bottom)} of ${vh}`);
    const submit = document.querySelector('#btn-submit-song');
    if (submit) {
      const s = submit.getBoundingClientRect();
      if (s.bottom > vh + 1 || s.top < 0) problems.modal.push(`submit button off-screen at y=${Math.round(s.top)}`);
    }
  }

  // Controls hidden behind the fixed transport bar (unreachable unless their
  // container can scroll them clear of it).
  // (Pages without a song, the home and artist pages, have no transport bar.)
  const bar = document.querySelector('#transport-bar');
  if (bar && getComputedStyle(bar).display !== 'none' && !document.querySelector('.modal-overlay:not(.hidden)')) {
    const top = bar.getBoundingClientRect().top;
    for (const el of targets) {
      if (!isShown(el) || bar.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom <= top + 1) continue;
      // Reachable if some ancestor can still scroll it into view.
      let scrollable = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const oy = getComputedStyle(p).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1 &&
            p.scrollTop + p.clientHeight < p.scrollHeight - 1) { scrollable = true; break; }
      }
      if (!scrollable) problems.overlap.push(`${label(el)} hidden behind the transport bar`);
    }
  }

  const viewport = document.querySelector('#tab-viewport');
  const transport = document.querySelector('#transport-bar');
  if (viewport && isShown(viewport) && transport) {
    const v = viewport.getBoundingClientRect();
    const t = transport.getBoundingClientRect();
    if (v.bottom > t.top + 1) problems.overlap.push(`tab viewport bottom ${Math.round(v.bottom)} under transport top ${Math.round(t.top)}`);
    if (v.height < 120) problems.overlap.push(`tab viewport only ${Math.round(v.height)}px tall`);
  }

  // Top bar items must not overlap each other.
  const topItems = [...document.querySelectorAll('.player-topbar .brand > *, .player-topbar .topbar-actions > *')]
    .filter(isShown)
    .map((el) => [label(el), el.getBoundingClientRect()]);
  for (let i = 0; i < topItems.length; i++) {
    for (let j = i + 1; j < topItems.length; j++) {
      const [a, ra] = topItems[i];
      const [b, rb] = topItems[j];
      if (ra.left < rb.right - 1 && rb.left < ra.right - 1 && ra.top < rb.bottom - 1 && rb.top < ra.bottom - 1) {
        problems.overlap.push(`${a} overlaps ${b}`);
      }
    }
    if (topItems[i][1].right > vw + 1) problems.overlap.push(`${topItems[i][0]} runs off the top bar`);
  }

  return problems;
}

/* ------------------------------------------------------------------ *
 * Gestures, fired as touch pointer events on the tab viewport.
 * ------------------------------------------------------------------ */

function touchGesture({ kind }) {
  const vp = document.querySelector('#tab-viewport');
  const r = vp.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + Math.min(r.height / 2, 200);
  const fire = (type, id, x, y) =>
    vp.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, isPrimary: id === 1 }));
  return new Promise((resolve) => {
    if (kind === 'pinch') {
      fire('pointerdown', 1, cx - 40, cy);
      fire('pointerdown', 2, cx + 40, cy);
      let step = 0;
      const tick = () => {
        step++;
        fire('pointermove', 1, cx - 40 - step * 6, cy);
        fire('pointermove', 2, cx + 40 + step * 6, cy);
        if (step < 10) return requestAnimationFrame(tick);
        fire('pointerup', 1, cx - 100, cy);
        fire('pointerup', 2, cx + 100, cy);
        setTimeout(resolve, 100);
      };
      requestAnimationFrame(tick);
    } else if (kind === 'swipe-left') {
      fire('pointerdown', 1, cx + 100, cy);
      fire('pointermove', 1, cx, cy + 4);
      fire('pointerup', 1, cx - 100, cy + 6);
      setTimeout(resolve, 100);
    } else if (kind === 'long-press') {
      fire('pointerdown', 1, cx, cy);
      setTimeout(() => {
        fire('pointerup', 1, cx, cy);
        resolve();
      }, 650);
    }
  });
}

/* ------------------------------------------------------------------ *
 * Run
 * ------------------------------------------------------------------ */

const server = await startServer();
const { base } = server;
const created = await postJson(base, '/api/songs', {
  title: 'Mobile Fixture',
  artist: 'GITARPLK Test Harness',
  album: 'Fixture Album',
  year: 2024,
  bpm: 120,
  difficulty: 'Beginner',
  rig: RIG,
  source: { format: 'gplk', data: timingScore({ bpm: 120, bars: 24 }) },
});
check('fixture song created via API', Boolean(created.body.id), `id=${created.body.id}`);

let browser;
try {
  browser = await chromium.launch({ args: BROWSER_ARGS });

  for (const [deviceName, descriptor] of DEVICES) {
    for (const orientation of ['portrait', 'landscape']) {
      const { width, height } = descriptor.viewport;
      const viewport = orientation === 'portrait' ? { width, height } : { width: height, height: width };
      const context = await browser.newContext({
        viewport,
        deviceScaleFactor: descriptor.deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
        userAgent: descriptor.userAgent,
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));

      const tag = `${deviceName}-${orientation}`;
      const shot = (screen) => page.screenshot({ path: `scripts/screenshot-${tag}-${screen}.png` });
      const inspect = async (screen) => {
        await shot(screen);
        const p = await page.evaluate(audit, { MIN_TAP, MIN_INPUT_FONT });
        const where = `${tag} ${screen}`;
        check(`${where}: no horizontal scroll`, !p.overflow, p.overflow || '');
        check(`${where}: tap targets >= ${MIN_TAP}px`, p.taps.length === 0, p.taps.join(', '));
        check(`${where}: input font >= ${MIN_INPUT_FONT}px`, p.fonts.length === 0, p.fonts.join(', '));
        check(`${where}: no controls cut off at the screen edge`, p.clipped.length === 0, p.clipped.join(', '));
        check(`${where}: modal fits`, p.modal.length === 0, p.modal.join(', '));
        check(`${where}: no overlaps`, p.overlap.length === 0, p.overlap.join(', '));
      };
      const player = (expr) => page.evaluate(`(() => { const g = window.__gitarplk; return ${expr}; })()`);

      await page.goto(base, { waitUntil: 'networkidle' });
      await page.waitForSelector('#song-list li');
      await page.waitForTimeout(300);

      // Song list drawer
      await page.tap('#btn-toggle-sidebar');
      await page.waitForTimeout(350);
      await inspect('list');

      // Rig-only song (picking it closes the drawer)
      await page.locator('#song-list li', { has: page.locator('.badge-needs-score') }).first().tap();
      await page.waitForTimeout(350);
      check(`${tag}: drawer closes after picking a song`,
        !(await page.locator('.sidebar').evaluate((el) => el.classList.contains('open'))));
      await inspect('needs-score');

      // Song with a score
      await page.tap('#btn-toggle-sidebar');
      await page.waitForTimeout(350);
      await page.fill('#song-search', 'Mobile Fixture');
      await page.waitForTimeout(200);
      await page.locator('#song-list li').first().tap();
      await page.waitForFunction(() => window.__gitarplk.player.state === 'ready', null, { timeout: 15000 });
      await page.waitForTimeout(300);
      check(`${tag}: tab renders`, (await page.locator('#tab-viewport canvas.tab-system').count()) > 0);
      const live = await player('[g.renderer.liveSystemCount, g.renderer.systems.length]');
      check(`${tag}: only visible systems are drawn`, live[0] < live[1], `${live[0]} of ${live[1]} systems live`);
      await inspect('tab');

      // Play: first tap unlocks audio (iOS rule), sound and cursor follow.
      await page.tap('#tp-play-pause');
      await page.waitForFunction(() => window.__gitarplk.player.state === 'playing', null, { timeout: 15000 });
      const t0 = await player('[g.player.currentTime, performance.now()]');
      await page.waitForTimeout(2200);
      const t1 = await player('[g.player.currentTime, performance.now(), g.audio.stats.notes, g.renderer.highlight && g.renderer.highlight.mi, g.player.wakeLockActive, g.audio.context.state]');
      const pace = (t1[0] - t0[0]) / ((t1[1] - t0[1]) / 1000);
      check(`${tag}: audio context running after tap`, t1[5] === 'running', t1[5]);
      check(`${tag}: notes play`, t1[2] > 0, `${t1[2]} notes`);
      check(`${tag}: cursor keeps time`, Math.abs(pace - 1) < 0.06 && t1[3] === Math.floor(t1[0] / 2), `pace ${pace.toFixed(3)}, bar ${t1[3]} at ${t1[0].toFixed(2)}s`);
      await inspect('playing');
      await page.locator('#transport-bar').screenshot({ path: `scripts/screenshot-${tag}-transport.png` });
      await page.tap('#tp-play-pause');

      // More sheet (speed, count-in, zoom)
      if (await page.locator('#tp-more').isVisible()) {
        await page.tap('#tp-more');
        await page.waitForTimeout(200);
        check(`${tag}: more sheet opens`, await page.locator('#tp-extra').isVisible());
        await inspect('more');
        await page.tap('#tp-speed-down');
        check(`${tag}: speed − in sheet`, (await page.locator('#tp-speed-label').textContent()) === '95%');
        await page.tap('#tp-speed-up');
        await page.tap('#tp-more');
      }

      // Gestures
      const z0 = await player('g.renderer.zoom');
      await page.evaluate(touchGesture, { kind: 'pinch' });
      await page.waitForTimeout(150);
      const z1 = await player('g.renderer.zoom');
      check(`${tag}: pinch zooms the tab`, z1 > z0 * 1.2, `${z0} -> ${z1.toFixed(2)}`);
      await page.evaluate(() => window.__gitarplk.player.setZoom(1));
      await page.evaluate(() => window.__gitarplk.player.seek(0));
      await page.evaluate(touchGesture, { kind: 'swipe-left' });
      await page.waitForTimeout(150);
      const swiped = await player('g.player.currentTime');
      check(`${tag}: swipe moves forward a measure`, swiped >= 2 && swiped < 4.01, `t=${swiped.toFixed(2)}s`);
      await page.evaluate(touchGesture, { kind: 'long-press' });
      const sel = await player('g.player.selection && g.player.loopEnabled');
      check(`${tag}: long-press selects a measure to loop`, Boolean(sel));
      await page.evaluate(() => window.__gitarplk.player.clearSelection());

      // Mixer drawer
      await page.tap('#btn-toggle-mixer');
      await page.waitForTimeout(350);
      await inspect('mixer');
      await page.tap('#btn-toggle-mixer');
      await page.waitForTimeout(350);

      // Add Song: all three steps, GP import and the editor keypad
      await page.tap('#btn-open-modal');
      await page.waitForTimeout(300);
      await inspect('add-1-song');
      await page.setInputFiles('#gp-file', `${FIXTURES}/gp5-effects.gp5`);
      await page.waitForFunction(() => document.querySelector('#gp-file-name').classList.contains('has-file'), null, { timeout: 10000 });
      check(`${tag}: GP import fills the form`, Number(await page.inputValue('#new-bpm')) > 0);
      await page.locator('.step-item[data-tab="tab-rig"]').tap();
      await page.waitForTimeout(250);
      await page.fill('#pedal-search', 'RAT');
      await page.waitForTimeout(300);
      await inspect('add-2-rig');
      await page.locator('.pedal-suggestion').first().tap();
      await page.waitForTimeout(250);
      await page.locator('.pedal-card').first().scrollIntoViewIfNeeded();
      await inspect('add-2-rig-pedal');
      await page.locator('.step-item[data-tab="tab-score"]').tap();
      await page.waitForTimeout(250);
      check(`${tag}: GP preview renders`, (await page.locator('#gp-preview canvas').count()) > 0);
      await inspect('add-3-score');
      await page.locator('label.format-option:has(input[value="gplk"])').tap();
      await page.waitForTimeout(300);
      for (const key of ['3', 'ArrowRight', '5']) await page.locator(`#editor-keypad [data-key="${key}"]`).tap();
      check(`${tag}: keypad enters frets`, /beat 2/.test(await page.locator('#ed-position').textContent()));
      await page.locator('#editor-keypad').scrollIntoViewIfNeeded();
      await inspect('add-3-editor');
      await page.tap('#btn-close-modal');

      check(`${tag}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
      await context.close();
    }
  }
} finally {
  if (browser) await browser.close();
  await server.stop();
}

process.exit(summary() ? 0 : 1);
