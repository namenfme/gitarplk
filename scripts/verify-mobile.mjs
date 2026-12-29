/**
 * The site on phones, upright and on their side: does everything fit, can
 * everything be pressed, does it play, do fingers work.
 * Run with: npm run verify:mobile
 *
 * iPhones run in WebKit, the engine of Safari, if Playwright has it (npx
 * playwright install webkit), else in Chromium like the Androids. Name
 * devices to run only those: npm run verify:mobile -- iphone13 pixel7-side
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, devices, webkit } from 'playwright';
import { BROWSER_ARGS, FIXTURES, createChecks, publish, setLogin, startServer, timingScore } from './lib/harness.mjs';
import { hear, ink, newPage, overflow, pace, place, state, until } from './lib/browser.mjs';

const { check, summary } = createChecks();
const TAP = 40; // px, the smallest button a finger hits reliably

const upright = {
  android360: { ...devices['Galaxy S9+'], viewport: { width: 360, height: 740 } },
  iphoneSE: devices['iPhone SE (3rd gen)'],
  iphone13: devices['iPhone 13'],
  pixel7: devices['Pixel 7'],
};
const DEVICES = Object.fromEntries(Object.entries(upright).flatMap(([name, device]) => [
  [name, device],
  [`${name}-side`, { ...device, viewport: { width: device.viewport.height, height: device.viewport.width } }],
]));

/** Buttons too small to hit, fields that make iPhones zoom in, things outside the window. */
const audit = (page) =>
  page.evaluate((least) => {
    const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 0;
    const name = (el) => el.id || el.getAttribute('aria-label') || el.textContent.trim().slice(0, 20) || el.className;
    const problems = [];
    for (const el of document.querySelectorAll('button, .button, input:not([type="range"]), select, .song-row a')) {
      if (!shown(el) || el.closest('.sheet')) continue;
      const box = (el.closest('label') || el).getBoundingClientRect();
      if (box.height < least || box.width < least) problems.push(`${name(el)} is ${Math.round(box.width)}×${Math.round(box.height)}`);
      if (el.matches('input, select') && parseFloat(getComputedStyle(el).fontSize) < 16) problems.push(`${name(el)} has small type`);
    }
    return problems;
  }, TAP);

/** Buttons of the player that lie on top of each other. */
const overlaps = (page) =>
  page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.dock-row button')].filter((el) => el.checkVisibility()).map((el) => [el.id || el.dataset.panel, el.getBoundingClientRect()]);
    return boxes.flatMap(([a, p], i) => boxes.slice(i + 1).filter(([, q]) => p.right > q.left + 1 && q.right > p.left + 1 && p.bottom > q.top + 1 && q.bottom > p.top + 1).map(([b]) => `${a} and ${b}`));
  });

/** A box that has to lie inside the window. */
const inside = async (page, selector) => {
  const box = await page.locator(selector).boundingBox();
  const { width, height } = page.viewportSize();
  return Boolean(box) && box.x >= -0.5 && box.y >= -0.5 && box.x + box.width <= width + 0.5 && box.y + box.height <= height + 0.5;
};

/** Real touches where the browser lets us (Chromium), else the same events by hand. */
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page).catch(() => null);
  if (cdp) {
    return (type, points) => cdp.send('Input.dispatchTouchEvent', { type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[type], touchPoints: type === 'up' ? [] : points.map((p, id) => ({ ...p, id })) });
  }
  let last = [];
  return async (type, points) => {
    await page.evaluate(([kind, list]) => {
      for (const { x, y, id } of list) {
        const target = document.elementFromPoint(x, y) || document.body;
        target.dispatchEvent(new PointerEvent(`pointer${kind}`, { bubbles: true, cancelable: true, pointerId: 10 + id, pointerType: 'touch', isPrimary: id === 0, clientX: x, clientY: y, button: kind === 'move' ? -1 : 0, buttons: kind === 'up' ? 0 : 1 }));
      }
    }, [type, (type === 'up' ? last : points).map((p, id) => ({ ...p, id }))]);
    last = points || [];
  };
}

async function story(name, { base, page, admin }) {
  const say = (what, ok, detail) => check(`${name}: ${what}`, ok, detail);
  const fits = async (what) => {
    const [wide, problems] = [await overflow(page), await audit(page)];
    say(`${what} fits, and its buttons can be hit`, wide <= 0 && !problems.length, [wide > 0 ? `${wide} px too wide` : '', ...problems].filter(Boolean).join('; '));
  };
  const { body: long } = await publish(base, { title: 'A Song With a Name Long Enough to Need Two Lines', artist: 'The Long Winded Orchestra', score: timingScore({ bpm: 120, bars: 24 }) });
  const { body: many } = await publish(base, { title: 'Many Parts', score: fs.readFileSync(path.join(FIXTURES, 'gp5-layout-configuration-multi-track-all.gp5')), name: 'x.gp5' });

  const login = await setLogin({ base, admin });
  await page.goto('/song/deftones-diamond-eyes'); // eight strings, sliders and knobs
  await fits('the page of a song');
  await page.tap('.peg');
  const string = await hear(page, 900);
  say('a string to tune by can be heard', string > 0.004, string.toFixed(3));
  await page.goto('/');
  const cut = await page.evaluate(() => [...document.querySelectorAll('h1 span')].filter((line) => line.getBoundingClientRect().right > window.innerWidth - 8).length);
  say('the headline is not cut off', cut === 0);
  for (const [url, what] of [['/', 'the home page'], ['/artist/pantera', 'the page of an artist'], ['/how-to-read-tabs', 'the guide'], [`/${login.page}`, 'the sign-in page']]) {
    await page.goto(url);
    await fits(what);
  }
  await page.fill('#sign-in [name="name"]', login.name);
  await page.fill('#sign-in [name="password"]', login.password);
  await page.tap('#sign-in [type="submit"]');
  await page.locator('#sign-out').waitFor();
  await fits('the page of an admin');
  await page.tap('#sign-out');
  await page.locator('#sign-in').waitFor();

  await page.goto(`/tab/${long.id}`);
  await until(page, 'ready');
  await fits('a tab');
  say('the tab is drawn and the player is in reach', (await ink(page)) > 200 && (await inside(page, '#dock')));
  const free = await page.evaluate(() => window.innerHeight - document.getElementById('dock').offsetHeight);
  say('the player leaves room for the tab', free > page.viewportSize().height * 0.6, `${free} of ${page.viewportSize().height} px`);

  const over = await overlaps(page);
  say('no button of the player covers another', !over.length, over.join(', '));

  await page.tap('#btn-play');
  await until(page, 'playing');
  const sound = await hear(page);
  say('one tap and it plays', sound > 0.004, sound.toFixed(3));
  const speed = await pace(page);
  say('it keeps time', Math.abs(speed - 1) < 0.04, `×${speed.toFixed(3)}`);

  await page.tap('[data-panel="speed"]');
  say('the speed panel is inside the window', await inside(page, '#panel-speed'));
  await fits('the speed panel');
  await page.tap('[data-speed="0.75"]');
  await page.tap('#btn-more');
  say('More opens the other tools', await inside(page, '#panel-extra'));
  await fits('the drawer');
  await page.tap('[data-panel="pitch"]');
  say('and a panel from there', await inside(page, '#panel-pitch'));
  await page.tap('#btn-part');
  say('the list of parts is inside the window', await inside(page, '#panel-tracks'));
  await fits('the list of parts');
  await page.tap('[data-track="2"] .track-show');
  say('a tap on a part puts it on the sheet', (await state(page)).mode === 'drums');
  await page.tap('[data-track="0"] .track-show');
  await page.tap('#btn-play');
  await page.evaluate(() => window.__gitarplk.player.seek(0));

  // On its side a phone shows little: bring the first line into the middle.
  const bring = (mi) => page.evaluate((m) => window.__gitarplk.sheet.scrollToBar(m, { force: true }), mi).then(() => page.waitForTimeout(700));
  await bring(1);
  const note = await place(page, 1, 2, 3);
  await page.touchscreen.tap(note.x, note.y);
  say('a tap on a note goes there', Math.abs((await state(page)).time - 3) < 0.02, `${(await state(page)).time.toFixed(2)} s`);

  const touch = await fingers(page);
  const hold = await place(page, 1, 1, 3);
  await touch('down', [hold]);
  await page.waitForTimeout(600);
  say('holding a bar loops it', JSON.stringify((await state(page)).loop) === '{"from":1,"to":1}', JSON.stringify((await state(page)).loop));
  const next = await place(page, 2, 2, 3);
  await touch('move', [{ x: (hold.x + next.x) / 2, y: (hold.y + next.y) / 2 }]);
  await touch('move', [next]);
  await touch('up');
  say('and dragging on adds bars', JSON.stringify((await state(page)).loop) === '{"from":1,"to":2}', JSON.stringify((await state(page)).loop));
  await page.tap('#btn-loop');
  say('Loop ends it', (await state(page)).loop === null);

  const before = await page.evaluate(() => window.__gitarplk.sheet.zoom);
  const middle = await place(page, 1, 1, 3);
  await touch('down', [{ x: middle.x - 30, y: middle.y }, { x: middle.x + 30, y: middle.y }]);
  for (const by of [40, 50, 60]) await touch('move', [{ x: middle.x - by, y: middle.y }, { x: middle.x + by, y: middle.y }]);
  await touch('up');
  const after = await page.evaluate(() => window.__gitarplk.sheet.zoom);
  say('two fingers make the tab larger', after > before * 1.5, `${before} → ${after}`);

  await page.goto(`/tab/${many.id}`);
  await until(page, 'ready');
  await page.tap('#btn-part');
  say('a long list of parts scrolls inside its panel', (await inside(page, '#panel-tracks')) && (await overflow(page)) <= 0, `${(await state(page)).tracks} parts`);

  await page.goto('/new');
  await fits('the new-tab page');
  await page.tap('[data-write="guitar"]');
  await fits('the editor');
  await bring(0);
  const line = await place(page, 0, 0, 4);
  await page.touchscreen.tap(line.x, line.y);
  for (const key of ['3', 'after', '1', '2']) await page.tap(`#pad-frets [data-pad="${key}"]`);
  const written = await page.evaluate(() => window.__gitarplk.player.song.tracks[0].measures[0].voices[0].map((b) => b.notes.map((n) => `${n.string}/${n.fret}`).join()).join(' ').trim());
  say('frets are written with the keys on the screen', written === '5/3 5/12', written);
  const caret = await page.locator('.sheet-caret').boundingBox();
  const dock = await page.locator('#dock').boundingBox();
  const tools = await page.locator('#tools').boundingBox();
  say('the caret stays in sight', caret && caret.y + caret.height <= dock.y + 1 && caret.y >= Math.max(0, tools.y + tools.height) - 1, caret && `caret ${Math.round(caret.y)}, tools end ${Math.round(tools.y + tools.height)}, keys start ${Math.round(dock.y)}`);
  await page.tap('[data-menu="part"]');
  await page.tap('#menu-part [data-arg="drums"]');
  await page.tap('#pad-drums [data-pad="36"]');
  say('drums have keys of their own', await page.evaluate(() => window.__gitarplk.player.song.tracks[1].measures[0].voices[0][0].notes[0]?.drum === 36));
  await page.tap('#btn-play');
  await until(page, 'playing');
  const own = await hear(page);
  say('and it plays', own > 0.004, own.toFixed(3));
}

const names = process.argv.slice(2).filter((name) => DEVICES[name]);
const queue = names.length ? names : Object.keys(DEVICES);
const android = await chromium.launch({ args: BROWSER_ARGS });
const iphone = await webkit.launch().catch(() => null);
console.log(iphone ? 'iPhones run in WebKit.\n' : 'WebKit is not installed: iPhones run in Chromium.\n');
// Four at a time: more would compete for the processor and spoil the timing.
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let name = queue.shift(); name; name = queue.shift()) {
    const server = await startServer();
    const { defaultBrowserType, ...device } = DEVICES[name];
    const page = await newPage(name.startsWith('iphone') && iphone ? iphone : android, server.base, { device, theme: name.endsWith('side') ? 'light' : 'dark' });
    try {
      await story(name, { ...server, page });
    } catch (error) {
      check(`${name}: the story runs to its end`, false, error.message.split('\n').slice(0, 4).join(' '));
    }
    check(`${name}: no errors in the console`, !page.errors.length, page.errors.slice(0, 3).join(' | '));
    await page.context().close();
    await server.stop();
  }
}));
await Promise.all([android.close(), iphone && iphone.close()]);
process.exitCode = summary() ? 0 : 1;
