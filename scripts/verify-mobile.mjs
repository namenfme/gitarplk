/**
 * Mobile layout audit: screenshots + automated checks on phone viewports.
 * Run with: npm run verify:mobile   (server must be running on :3000)
 *
 * Devices: iPhone 13 (390x844) and Pixel 7 (412x915), portrait and landscape.
 * Screens: song list drawer, a rig-only song, a song with a score, the three
 * Add Song steps, the mixer drawer, and the transport bar.
 *
 * Checks, per screen:
 *   - no horizontal page scroll
 *   - every visible tap target is at least 44x44 CSS px
 *   - text inputs are at least 16px (smaller makes iOS Safari zoom on focus)
 *   - an open modal fits the viewport and its footer buttons are reachable
 *   - the score viewport is not covered by the transport bar
 * plus static checks that the page opts into safe-area insets.
 *
 * Screenshots go to scripts/screenshot-<device>-<orientation>-<screen>.png
 * (git-ignored). A throwaway alphaTex song is created and deleted again.
 */
import fs from 'node:fs';
import { chromium, devices } from 'playwright';

const BASE = 'http://localhost:3000';
const MIN_TAP = 44;
const MIN_INPUT_FONT = 16;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  if (!ok || process.env.VERBOSE) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  }
};

const DEVICES = [
  ['iphone13', devices['iPhone 13']],
  ['pixel7', devices['Pixel 7']],
];

const FIXTURE = {
  title: `Mobile Fixture ${Date.now()}`,
  artist: 'GITARPLK Test Harness',
  album: 'Fixture Album',
  year: 2024,
  bpm: 120,
  difficulty: 'Beginner',
  rig: {
    preset: 'Test Preset',
    guitar: 'Test Guitar',
    amp: { model: 'Test Amp', settings: { Gain: 7, Bass: 6, Mid: 4, Treble: 8 } },
    cab: 'Test 4x12',
    pedals: [{ model: 'Test Overdrive', type: 'Overdrive', settings: { Drive: '6' } }],
    notes: 'Fixture created by verify-mobile.mjs.',
  },
  source: {
    format: 'alphatex',
    data: '\\title "Scale Exercise"\n\\tempo 120\n.\n0.6.4 2.6.4 3.6.4 5.6.4 | 0.5.4 2.5.4 3.5.4 5.5.4 |\n0.4.4 2.4.4 3.4.4 5.4.4 | 0.3.4 2.3.4 4.3.4 5.3.4 |',
  },
};

/* ------------------------------------------------------------------ *
 * Static checks
 * ------------------------------------------------------------------ */

const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
check('viewport meta opts into viewport-fit=cover', /viewport-fit=cover/.test(html));
check('styles use env(safe-area-inset-bottom)', /env\(safe-area-inset-bottom/.test(css));
check('styles use env(safe-area-inset-left/right)', /env\(safe-area-inset-(left|right)/.test(css));

/* ------------------------------------------------------------------ *
 * In-page measurements
 * ------------------------------------------------------------------ */

/** Runs in the page: returns every layout problem on the current screen. */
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
  // horizontal scroller (the artist chip row) are meant to peek in.
  const inHorizontalScroller = (el) => Boolean(el.closest('.artist-filters, .rig-inspector'));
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
  const bar = document.querySelector('#transport-bar');
  if (bar && !document.querySelector('.modal-overlay:not(.hidden)')) {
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
 * Run
 * ------------------------------------------------------------------ */

const created = await fetch(`${BASE}/api/songs`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(FIXTURE),
}).then((r) => r.json());
check('fixture song created via API', Boolean(created.id), `id=${created.id}`);

let browser;
try {
  browser = await chromium.launch();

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

      await page.goto(BASE, { waitUntil: 'networkidle' });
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
      await page.fill('#song-search', FIXTURE.title);
      await page.waitForTimeout(200);
      await page.locator('#song-list li').first().tap();
      await page.waitForFunction(
        () => document.querySelector('#alphatab-surface').querySelectorAll('canvas, svg').length > 0,
        null,
        { timeout: 30000 }
      );
      await page.waitForFunction(() => !document.querySelector('#tp-play-pause').disabled, null, { timeout: 60000 });
      await page.waitForTimeout(500);
      await inspect('tab');

      // Transport bar close-up
      await page.locator('#transport-bar').screenshot({ path: `scripts/screenshot-${tag}-transport.png` });

      // Mixer drawer
      await page.tap('#btn-toggle-mixer');
      await page.waitForTimeout(350);
      await inspect('mixer');
      await page.tap('#btn-toggle-mixer');
      await page.waitForTimeout(350);

      // Add Song, all three steps
      await page.tap('#btn-open-modal');
      await page.waitForTimeout(300);
      await inspect('add-1-song');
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
      await inspect('add-3-score');
      await page.tap('#btn-close-modal');

      check(`${tag}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
      await context.close();
    }
  }
} finally {
  if (browser) await browser.close();
  if (created.id) await fetch(`${BASE}/api/songs/${created.id}`, { method: 'DELETE' }).catch(() => {});
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length === 0 ? 0 : 1);
