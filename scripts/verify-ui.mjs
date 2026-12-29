/**
 * What people do on a computer, in a real browser with real sound.
 * Run with: npm run verify:ui
 *
 * Each story gets a server with an empty catalogue and a browser window of
 * its own, so they run side by side: opening a file, a song's settings, the
 * player, writing a tab, the admin's buttons, the guide. Name stories to run
 * only those:
 *   npm run verify:ui -- player write
 * BROWSER=webkit runs them in the engine of Safari.
 */
import path from 'node:path';
import * as playwright from 'playwright';
import { BROWSER_ARGS, FIXTURES, createChecks, publish, setLogin, startServer, timingScore } from './lib/harness.mjs';
import { drop, hear, ink, newPage, overflow, pace, place, state, until } from './lib/browser.mjs';

const { check, summary } = createChecks();
const FILE = path.join(FIXTURES, 'gp5-canon.gp5');
const SOUND = 0.004;
const SILENCE = 0.0006;
const near = (a, b, by) => Math.abs(a - b) <= by;
const level = (value) => value.toFixed(4);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const stories = {
  /** A visitor plays with the home page, publishes a file and finds it again. */
  async home({ base, page }) {
    await page.goto('/');
    const headline = await page.evaluate(() => Math.max(...[...document.querySelectorAll('h1 span')].map((line) => line.getBoundingClientRect().right)) - window.innerWidth / 2);
    check('home: the headline leaves the photo free', headline < 0, `${Math.round(-headline)} px before the middle`);

    const { x, y } = await page.evaluate(() => {
      const box = document.getElementById('strings').getBoundingClientRect();
      return { x: box.left + box.width * 0.55, y: box.top + box.height / 12 };
    });
    await page.mouse.click(x, y);
    const string = await hear(page, 900);
    check('home: a string behind the words can be plucked', string > SOUND, level(string));

    await page.waitForTimeout(2600);
    const [guitar, , drums] = await page.locator('.band-part').all();
    await guitar.click();
    await until(page, 'playing');
    const alone = await hear(page, 900);
    check('home: the guitar photo plays the guitar', alone > SOUND && (await guitar.getAttribute('aria-pressed')) === 'true', level(alone));
    await drums.click();
    check('home: drums join in', (await drums.getAttribute('aria-pressed')) === 'true' && (await guitar.getAttribute('aria-pressed')) === 'true');
    await guitar.click();
    await drums.click();
    check('home: the last one off ends the music', (await state(page)).state === 'ready');

    await drop(page, path.join(FIXTURES, 'README.md'));
    check('home: a file that is not a tab is refused with a reason', /Guitar Pro/.test(await page.locator('.toast').textContent()));
    await drop(page, FILE);
    await page.waitForURL('**/new*');
    await page.locator('#draft').waitFor();
    const opened = await state(page);
    check('home: a dropped file opens on the new-tab page', opened.bars > 10 && (await page.inputValue('#new-title')) !== '', `${opened.bars} bars, “${await page.inputValue('#new-title')}”`);
    await page.click('#btn-play');
    await until(page, 'playing');
    const music = await hear(page);
    check('file: it plays before it is published', music > SOUND, level(music));
    await page.waitForTimeout(500); // the draft is written down after 0.7 s

    await page.reload();
    await page.click('#draft-open');
    await page.locator('#draft').waitFor();
    check('file: the draft is still there after a reload', (await state(page)).bars === opened.bars);
    await Promise.all([page.waitForNavigation(), page.click('#btn-over')]);
    check('file: Start over gives an empty page', (await page.locator('#start').isVisible()) && (await page.locator('#start-draft').isHidden()));

    await page.setInputFiles('#file', FILE);
    await page.locator('#draft').waitFor();
    await page.fill('#new-title', '');
    await page.click('#btn-publish');
    check('file: publishing without a name asks for it', /name of the song/.test(await page.locator('#publish-error').textContent()));
    await page.fill('#new-title', 'Canon in D');
    await page.fill('#new-artist', 'Pachelbel');
    await page.click('#btn-publish');
    await page.waitForURL('**/tab/*');
    await until(page, 'ready');
    check('file: published at an address people can read', /\/tab\/\d+-pachelbel-canon-in-d$/.test(page.url()), page.url().replace(base, ''));
    check('file: marked as not checked yet', await page.locator('#pending').isVisible());

    await page.goto('/');
    const rows = page.locator('.song-row:visible');
    const all = await rows.count();
    await page.fill('#search', 'zzz');
    check('search: nothing found is said plainly', (await page.locator('#songs-none').isVisible()) && (await rows.count()) === 0);
    await page.fill('#search', 'drop d');
    const tunings = await rows.locator('span').allTextContents();
    check('search: a tuning finds the songs in it', tunings.length > 3 && tunings.every((text) => text === 'Drop D'), `${tunings.length} of ${all} songs`);
    check('search: and the count says how many', (await page.locator('#songs-count').textContent()) === `${tunings.length} songs`);
    await page.press('#search', 'Enter');
    await page.waitForFunction(() => document.getElementById('songs').getBoundingClientRect().top < window.innerHeight / 3);
    check('search: Enter goes to the list when there are several', true);
    await page.fill('#search', 'PACHEL');
    check('search: finds by artist, whatever the case', (await rows.count()) === 1 && (await rows.getByRole('img', { name: 'Plays here' }).count()) === 1);
    await page.press('#search', 'Enter');
    await page.waitForURL('**/tab/*');
    check('search: Enter opens the only match', true);
  },

  /** A song's settings: strings to tune by, knobs at their numbers, ways on. */
  async sound({ base, page, admin }) {
    await page.goto('/song/pantera-walk');
    const pegs = page.locator('.peg');
    await pegs.first().click();
    const low = await hear(page, 900);
    check('sound: a string to tune by can be heard', low > SOUND && (await pegs.first().getAttribute('class')).includes('sounds'), level(low));
    await wait(2700);
    check('sound: and it falls silent as a string does', !(await pegs.first().getAttribute('class')).includes('sounds'));
    const pitch = await page.evaluate(async () => {
      const { engine } = window.__gitarplk;
      const ear = engine.context.createAnalyser();
      ear.fftSize = 16384;
      engine.node.connect(ear);
      document.querySelectorAll('.peg')[4].click(); // the B string, tuned down to A
      await new Promise((done) => setTimeout(done, 900));
      const wave = new Float32Array(16384);
      ear.getFloatTimeDomainData(wave);
      // How far the wave has to be moved to fall on itself.
      let [best, lag] = [-Infinity, 0];
      for (let by = Math.floor(engine.context.sampleRate / 1000); by < engine.context.sampleRate / 100; by++) {
        let sum = 0;
        for (let i = 0; i < 8192; i++) sum += wave[i] * wave[i + by];
        if (sum > best) [best, lag] = [sum, by];
      }
      return engine.context.sampleRate / lag;
    });
    // Moved by two or three waves it falls on itself as well.
    check('sound: each string has the note written on it', near(pitch * Math.round(220 / pitch), 220, 2.5), `${pitch.toFixed(1)} Hz`);

    const wrong = await page.evaluate(() => [...document.querySelectorAll('.knob')].map((knob) => {
      const value = parseFloat(knob.querySelector('dd').textContent) / (knob.querySelector('dt').textContent === 'Time' ? 100 : 1);
      const { a, b } = new DOMMatrix(getComputedStyle(knob.querySelector('path[class]')).transform);
      const turned = (Math.atan2(b, a) * 180) / Math.PI;
      return { name: knob.querySelector('dt').textContent, value, off: Math.abs(turned - (value - 5) * 30) };
    }).filter(({ off }) => Math.min(off, 360 - off) > 8)); // a delay's time is drawn to the nearest half
    check('sound: every knob points at its number', !wrong.length, JSON.stringify(wrong));
    const tab = page.getByRole('link', { name: 'Open the tab on Songsterr' });
    check('sound: the tab opens next to this page', (await tab.getAttribute('target')) === '_blank' && (await tab.getAttribute('rel')) === 'noopener' && /-tab-s\d+$/.test(await tab.getAttribute('href')));

    await page.click('text=All songs in this tuning');
    await page.waitForURL('**/?q=*');
    const list = await page.locator('.song-row span').allTextContents();
    check('sound: leads to the other songs in its tuning', list.length > 4 && list.every((text) => text === 'D standard'), `${list.length} songs`);
    await page.fill('.search input', 'walk');
    await Promise.all([page.waitForURL('**/?q=walk'), page.press('.search input', 'Enter')]);
    check('sound: a new search looks through all songs', (await page.locator('.song-row').count()) >= 1);

    const { body } = await publish(base, { title: 'Walk', artist: 'Pantera' }, admin);
    await page.goto('/song/pantera-walk');
    await until(page, 'ready');
    check('sound: a checked tab of the song takes its place', page.url().endsWith(`/tab/${body.id}-pantera-walk`));
    await page.click('.fold summary');
    check('sound: with the settings folded away above the sheet', await page.locator('.fold .amp').first().isVisible());
    await page.locator('.fold .peg').last().click();
    check('sound: strings can be pressed there too', await page.locator('.fold .peg.sounds').count() === 1);
  },

  /** Everything the player can do. */
  async player({ base, page }) {
    const { body } = await publish(base, { title: 'Timing Exercise', score: timingScore({ bpm: 120, bars: 32 }) });
    await page.goto(`/tab/${body.id}`);
    await until(page, 'ready');
    check('player: the tab is drawn', (await ink(page)) > 500, `${await ink(page)} points`);
    check('player: names the part and its tuning', /Guitar.*Standard tuning/s.test(await page.locator('#part-line').textContent()), await page.locator('#part-line').textContent());

    await page.click('#btn-play');
    await until(page, 'playing');
    const sound = await hear(page);
    check('player: Play makes sound', sound > SOUND, level(sound));
    const normal = await pace(page);
    check('player: the song keeps time with the clock', near(normal, 1, 0.03), `×${normal.toFixed(3)}`);
    const now = await state(page);
    check('player: the bar on the sheet is the bar the tempo says', now.bar === Math.floor(now.time / 2), `bar ${now.bar + 1} at ${now.time.toFixed(2)} s`);

    await page.click('[data-panel="speed"]');
    await page.click('[data-speed="0.5"]');
    await wait(150);
    const slow = await pace(page);
    check('player: 50 % speed is half the speed', near(slow, 0.5, 0.03), `×${slow.toFixed(3)}`);
    check('player: and says how fast that is', (await page.locator('#speed-bpm').textContent()) === '60 beats per minute');
    await page.keyboard.press('Escape');
    check('player: Escape closes the panel', await page.locator('#panel-speed').isHidden());

    await page.keyboard.press('Space');
    check('player: Space pauses', (await state(page)).state === 'paused');
    await wait(900);
    const quiet = await hear(page, 300);
    check('player: silent when paused', quiet < SILENCE, level(quiet));

    const note = await place(page, 5, 2, 5);
    await page.mouse.click(note.x, note.y);
    const at = await state(page);
    check('player: a click on a note moves there', near(at.time, 11, 0.02), `${at.time.toFixed(2)} s`);

    const [a, b] = [await place(page, 1, 1, 2), await place(page, 2, 2, 2)];
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, a.y + 4, { steps: 4 });
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
    const looped = await state(page);
    check('player: dragging across bars loops them', looped.loop?.from === 1 && looped.loop?.to === 2, JSON.stringify(looped.loop));
    await page.evaluate(() => window.__gitarplk.player.setSpeed(2));
    await page.keyboard.press('Space');
    await until(page, 'playing');
    const seen = await page.evaluate(async () => {
      const { player } = window.__gitarplk;
      let [low, high, turns, last] = [Infinity, 0, 0, 0];
      for (const end = performance.now() + 4600; performance.now() < end; ) {
        const t = player.currentTime;
        if (t < last - 1) turns++;
        [low, high, last] = [Math.min(low, t), Math.max(high, t), t];
        await new Promise((done) => setTimeout(done, 30));
      }
      return { low, high, turns };
    });
    check('player: the loop goes round and stays inside its bars', seen.turns === 2 && seen.low >= 1.99 && seen.high <= 6.01, `${seen.low.toFixed(2)}–${seen.high.toFixed(2)} s, ${seen.turns} turns`);
    await page.keyboard.press('Escape');
    check('player: Escape ends the loop, the music goes on', (await state(page)).loop === null && (await state(page)).state === 'playing');
  },

  /** Parts, count-in, following, and what is around the player. */
  async mix({ base, page }) {
    const { body } = await publish(base, { title: 'Timing Exercise', score: timingScore({ bpm: 120, bars: 32 }) });
    await page.goto(`/tab/${body.id}`);
    await until(page, 'ready');
    await page.evaluate(() => window.__gitarplk.player.setSpeed(2));
    await page.keyboard.press('Space');
    await until(page, 'playing');

    await page.click('#btn-part');
    const mute = page.locator('[data-key="mute"]');
    for (let i = 0; i < 3; i++) await mute.nth(i).click();
    await wait(1200);
    const muted = await hear(page, 400);
    check('mix: with every part muted there is silence', muted < SILENCE, level(muted));
    await page.locator('[data-key="solo"]').nth(2).click();
    const solo = await hear(page, 700);
    check('mix: solo brings the drums back', solo > SOUND, level(solo));
    await page.locator('[data-key="solo"]').nth(2).click();
    await wait(900);
    await page.keyboard.press('m');
    const clicks = await hear(page, 900);
    check('mix: the metronome clicks', clicks > SOUND, level(clicks));
    await page.keyboard.press('m');
    for (let i = 0; i < 3; i++) await mute.nth(i).click();
    await page.locator('.track-show').nth(2).click();
    check('mix: another part can be put on the sheet while it plays', (await state(page)).mode === 'drums' && (await state(page)).state === 'playing');
    await page.locator('.track-show').nth(0).click();
    await page.keyboard.press('Escape');

    await page.keyboard.press('Space');
    await page.keyboard.press('Home');
    await page.click('#btn-count');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.getElementById('play-count').textContent === '2');
    check('mix: counts in before the music', (await state(page)).time < 0.05);
    await page.waitForFunction(() => document.getElementById('play-count').hidden && window.__gitarplk.player.currentTime > 0.3);
    check('mix: and then starts', true);
    await page.click('#btn-count');
    await page.keyboard.press('Space');
    const paused = await state(page);
    await page.keyboard.press('Tab');
    await page.focus('#btn-metronome');
    await page.keyboard.press('Space');
    check('mix: Space belongs to the music after a click, to the button after Tab', paused.state === 'paused' && (await page.locator('#btn-metronome').getAttribute('aria-pressed')) === 'true' && (await state(page)).state === 'paused');
    await page.keyboard.press('Space');
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('Space');
    await until(page, 'playing');

    await page.evaluate(() => window.__gitarplk.player.seek(58));
    await wait(700);
    const visible = await place(page, 29);
    check('mix: the page follows the music', visible.y > 0 && visible.y < 800, `bar 30 at ${Math.round(visible.y)} px`);
    await page.waitForFunction(() => window.__gitarplk.player.state === 'ready', null, { timeout: 8000 });
    check('mix: at the end it goes back to the start', (await state(page)).time === 0);

    const before = await state(page);
    await page.keyboard.press('+');
    check('mix: + makes the tab larger', (await state(page)).height > before.height);
    await page.click('[data-panel="pitch"]');
    await page.click('[data-pitch-step="1"]');
    check('mix: the pitch is said in words', /1 semitone up/.test(await page.locator('#pitch-note').textContent()));
    await page.keyboard.press('Escape');

    const colour = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const dark = await colour();
    await page.click('#btn-theme');
    check('page: the theme switches from black to white', dark === 'rgb(0, 0, 0)' && (await colour()) === 'rgb(255, 255, 255)', `${dark}, ${await colour()}`);
    await page.reload();
    check('page: and stays so after a reload', (await colour()) === 'rgb(255, 255, 255)');
    await until(page, 'ready');

    await page.evaluate(() => {
      window.print = () => {
        window.__printed = document.querySelectorAll('.print-sheet canvas, .print-sheet img').length;
      };
    });
    await page.click('#btn-print');
    check('page: prints every line of the part', (await page.evaluate(() => window.__printed)) > 3, `${await page.evaluate(() => window.__printed)} lines`);
  },

  /** A tab written from nothing with the keyboard, published and played. */
  async write({ page }) {
    await page.goto('/new');
    await page.click('[data-write="guitar"]');
    const first = await place(page, 0, 0, 5);
    await page.mouse.click(first.x, first.y);
    await page.keyboard.press('3');
    const typed = await hear(page, 700);
    check('editor: a typed note is heard', typed > SOUND, level(typed));
    const notes = () => page.evaluate(() => {
      const { player } = window.__gitarplk;
      return player.song.tracks[player.trackIndex].measures[0].voices[0].map((b) => b.duration + (b.notes.length ? `:${b.notes.map((n) => n.drum ?? `${n.string}/${n.fret}`)}` : '')).join(' ');
    });
    check('editor: it stands where the click was', (await notes()) === '8:6/3 8 4 2', await notes());
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type('12');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('5');
    await page.keyboard.press('b');
    check('editor: 1 and 2 typed quickly are fret 12; arrows move', (await notes()) === '8:6/3 8:6/12 8:5/5 8 2', await notes());
    check('editor: B bends the note', await page.locator('[data-arg="bend"]').getAttribute('aria-pressed') === 'true');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    check('editor: undo takes the last steps back', (await notes()) === '8:6/3 8:6/12 4 2', await notes());
    await page.keyboard.press('Control+Shift+z');
    check('editor: redo brings them back', (await notes()) === '8:6/3 8:6/12 8:5/5 8 2', await notes());

    await page.click('[data-menu="bar"]');
    await page.fill('#bar-tempo', '150');
    await page.fill('#bar-section', 'Riff');
    await page.click('[data-do="addBar"]');
    await page.click('[data-menu="part"]');
    await page.click('[data-arg="drums"]');
    await page.keyboard.press('k');
    await page.keyboard.press('h');
    check('editor: a drum part, with K for the kick and H for the hi-hat', (await notes()) === '8:36,42 8 4 2' || (await notes()) === '8:42,36 8 4 2', await notes());
    await page.keyboard.press('Space');
    await until(page, 'playing');
    const music = await hear(page);
    check('editor: Space plays what is written', music > SOUND, level(music));
    await page.keyboard.press('Space');

    await page.fill('#new-title', 'My Riff');
    await wait(900);
    await page.reload();
    check('editor: after a reload the page offers the tab again', (await page.locator('#draft-name').textContent()) === 'My Riff');
    await page.click('#draft-open');
    await page.locator('#draft').waitFor();
    const again = await state(page);
    check('editor: nothing is lost', again.tracks === 2 && again.bars === 9 && (await page.inputValue('#new-title')) === 'My Riff', `${again.tracks} parts, ${again.bars} bars`);
    await page.fill('#new-artist', 'Somebody');
    await page.click('#btn-publish');
    await page.waitForURL('**/tab/*');
    await until(page, 'ready');
    const saved = await page.evaluate(() => window.__gitarplk.player.song);
    check('editor: the published tab is the written one', saved.tempo === 150 && saved.masterBars[0].section === 'Riff' && saved.tracks.length === 2, `${saved.tempo} bpm, “${saved.masterBars[0].section}”`);
    await page.keyboard.press('Space');
    await until(page, 'playing');
    check('editor: and it plays', (await hear(page)) > SOUND);
  },

  /** Sign-in, the three buttons under a song, a new password. */
  async admin({ base, page, admin }) {
    const login = await setLogin({ base, admin });
    const { body } = await publish(base, { title: 'By a Visitor' });
    const address = `/tab/${body.id}`;
    await page.goto(address);
    await until(page, 'ready');
    check('admin: visitors see no admin buttons', await page.locator('#admin-tools').isHidden());
    await page.goto(`/${login.page}`);
    await page.fill('#sign-in [name="name"]', login.name);
    await page.fill('#sign-in [name="password"]', 'not the password');
    await page.click('#sign-in [type="submit"]');
    await page.locator('#sign-in-error').waitFor();
    check('admin: a wrong password is refused', /is wrong/.test(await page.locator('#sign-in-error').textContent()));
    page.errors = page.errors.filter((text) => !/401/.test(text)); // browsers report the refusal
    await page.fill('#sign-in [name="password"]', login.password);
    await page.click('#sign-in [type="submit"]');
    await page.getByRole('heading', { name: 'You are signed in' }).waitFor();
    check('admin: scripts cannot read the session', !(await page.evaluate(() => document.cookie + JSON.stringify(localStorage))).includes('gitarplk='));

    await page.goto(address);
    await page.click('#btn-approve');
    await page.locator('#pending').waitFor({ state: 'detached' });
    const status = async () => (await fetch(`${base}/api/songs/${body.id}`)).json();
    check('admin: Mark as checked', (await status()).status === 'approved');
    await Promise.all([page.waitForNavigation(), page.setInputFiles('#replace-file', FILE)]);
    await until(page, 'ready');
    check('admin: Replace the file puts another tab on the page', (await status()).source.format === 'gp' && (await state(page)).bars > 16, `${(await state(page)).bars} bars`);
    page.once('dialog', (dialog) => dialog.accept());
    await page.click('#btn-delete');
    await page.waitForURL(`${base}/`);
    check('admin: Delete the song removes it', (await fetch(`${base}/api/songs/${body.id}`)).status === 404 && (await fetch(base + address)).status === 404);
    check('admin: and its row is gone', (await page.getByRole('img', { name: 'Plays here' }).count()) === 0);
    const own = await publish(base, { title: 'By the Admin' }, admin);
    await page.goto(`/tab/${own.body.id}`);
    check("admin: an admin's song needs no check", (await page.locator('#pending').count()) === 0);

    await page.goto(`/${login.page}`);
    await page.fill('#change-password [name="current"]', login.password);
    await page.fill('#change-password [name="password"]', 'a brand new password');
    await page.click('#change-password [type="submit"]');
    await page.locator('.toast').waitFor();
    await page.goto(`/tab/${own.body.id}`);
    check('admin: a new password, and this browser stays signed in', await page.locator('#admin-tools').isVisible());
    await page.goto(`/${login.page}`);
    await page.click('#sign-out');
    await page.locator('#sign-in').waitFor();
    await page.goto(`/tab/${own.body.id}`);
    check('admin: signed out, the buttons are gone', await page.locator('#admin-tools').isHidden());
  },

  /** The guide's examples, and no page wider than its window. */
  async guide({ base, page, admin }) {
    const { page: door } = await setLogin({ base, admin });
    await page.goto('/how-to-read-tabs');
    const [first, second] = await page.locator('.example .round').all();
    await first.click();
    const sound = await hear(page, 900);
    check('guide: an example plays', sound > SOUND, level(sound));
    await second.click();
    check('guide: the next one stops it', (await page.locator('.example use[href="#i-pause"]').count()) === 1);
    const { body } = await publish(base, { title: 'A Song With a Name Long Enough to Need Two Lines on Most Screens', artist: 'The Long Winded Orchestra of Somewhere' });
    for (const width of [1920, 1280, 1024, 768]) {
      await page.setViewportSize({ width, height: 800 });
      const wide = [];
      for (const url of ['/', '/new', '/how-to-read-tabs', '/song/radiohead-airbag', '/song/deftones-diamond-eyes', '/artist/nirvana', `/${door}`, `/tab/${body.id}`, '/nothing-here']) {
        await page.goto(url);
        if ((await overflow(page)) > 0) wide.push(`${url} by ${await overflow(page)} px`);
      }
      await page.goto('/new');
      await page.click('[data-write="guitar"]');
      if ((await overflow(page)) > 0) wide.push(`the editor by ${await overflow(page)} px`);
      check(`layout: nothing sticks out at ${width} px`, !wide.length, wide.join(', '));
    }
    page.errors = page.errors.filter((text) => !/404/.test(text)); // the page that is not there
  },
};

const names = process.argv.slice(2).filter((name) => stories[name]);
const engine = process.env.BROWSER || 'chromium';
const browser = await playwright[engine].launch(engine === 'chromium' ? { args: BROWSER_ARGS } : {});
await Promise.all((names.length ? names : Object.keys(stories)).map(async (name) => {
  const server = await startServer();
  const page = await newPage(browser, server.base);
  try {
    await stories[name]({ ...server, page });
  } catch (error) {
    check(`${name}: the story runs to its end`, false, error.message.split('\n').slice(0, 3).join(' '));
  }
  check(`${name}: no errors in the console`, !page.errors.length, page.errors.slice(0, 3).join(' | '));
  await page.context().close();
  await server.stop();
}));
await browser.close();
process.exitCode = summary() ? 0 : 1;
