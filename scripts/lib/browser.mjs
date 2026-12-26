/** What the browser checks share: a page that reports its errors, an ear, a hand. */
import fs from 'node:fs';
import path from 'node:path';

/** Opens a page of its own (own storage) and collects everything that goes wrong on it. */
export async function newPage(browser, base, { width = 1440, height = 900, device, theme = 'dark', ...options } = {}) {
  const context = await browser.newContext({ baseURL: base, viewport: { width, height }, ...device, ...options });
  await context.addInitScript((value) => {
    if (!localStorage.getItem('gitarplk.theme')) localStorage.setItem('gitarplk.theme', value);
  }, theme);
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.errors = [];
  page.on('pageerror', (error) => page.errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && page.errors.push(message.text()));
  return page;
}

/** Loudest moment (RMS of 90 ms) of what the engine plays in the next `ms`. */
export function hear(page, ms = 600) {
  return page.evaluate(async (time) => {
    const { engine } = window.__gitarplk;
    if (!engine.context) return 0;
    await engine.opening;
    if (!window.__ear) {
      window.__ear = engine.context.createAnalyser();
      window.__ear.fftSize = 4096;
      engine.node.connect(window.__ear);
      await new Promise((done) => setTimeout(done, 120));
    }
    const data = new Float32Array(4096);
    let loudest = 0;
    for (const until = performance.now() + time; performance.now() < until; ) {
      window.__ear.getFloatTimeDomainData(data);
      loudest = Math.max(loudest, Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length));
      await new Promise((done) => setTimeout(done, 40));
    }
    return loudest;
  }, ms);
}

/** What the player is doing. */
export const state = (page) =>
  page.evaluate(() => {
    const { player, sheet } = window.__gitarplk;
    return { state: player.state, time: player.currentTime, bar: player.barAt(), loop: player.loop, speed: player.speed, track: player.trackIndex, tracks: player.song?.tracks.length, bars: player.song?.masterBars.length, mode: sheet.page?.mode, height: sheet.page?.height };
  });

export const until = (page, wanted, timeout = 5000) => page.waitForFunction((name) => window.__gitarplk?.player?.state === name, wanted, { timeout });

/** Song seconds per second of the clock on the wall. */
export function pace(page, ms = 1500) {
  return page.evaluate(async (time) => {
    const { player } = window.__gitarplk;
    const [from, at] = [performance.now(), player.currentTime];
    await new Promise((done) => setTimeout(done, time));
    return (player.currentTime - at) / ((performance.now() - from) / 1000);
  }, ms);
}

/** Where a beat stands in the window; `row` counts strings from the top. */
export function place(page, mi, bi = 0, row = 0) {
  return page.evaluate(([m, b, r]) => {
    const { page: paper, host } = window.__gitarplk.sheet;
    const bar = paper.bars[m];
    const system = paper.systems[bar.system];
    const box = host.getBoundingClientRect();
    return { x: box.left + bar.columns[b].x, y: box.top + system.y + system.staffTop + r * paper.gap };
  }, [mi, bi, row]);
}

/** Darkness of the drawn sheet: 0 when nothing is painted. */
export const ink = (page) =>
  page.evaluate(() => {
    let painted = 0;
    for (const canvas of document.querySelectorAll('#sheet .sheet-lines canvas')) {
      if (!canvas.width) continue;
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 3; i < data.length; i += 16) if (data[i] > 40) painted++;
    }
    return painted;
  });

/** Drops a file on the page the way a mouse does. */
export async function drop(page, file) {
  const transfer = await page.evaluateHandle(([data, name]) => {
    const list = new DataTransfer();
    list.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name));
    return list;
  }, [fs.readFileSync(file).toString('base64'), path.basename(file)]);
  for (const type of ['dragenter', 'dragover', 'drop']) await page.dispatchEvent('body', type, { dataTransfer: transfer });
}

/** Whether anything sticks out of the window sideways. */
export const overflow = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
