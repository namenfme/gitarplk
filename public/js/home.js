/** Home page: search, opening a file, the band under the photos, the strings. */

import { initTheme } from './theme.js';
import { matches } from './song-page.js';
import { bindDrop } from './drop.js';
import { demoSong, STRINGS_PART } from './demo-song.js';
import { heroStrings } from './strings.js';
import { Sheet } from '../engine/sheet/sheet.js';
import { SoundEngine } from '../engine/sound/engine.js';
import { Player } from '../engine/player.js';

const $ = (id) => document.getElementById(id);
initTheme($('btn-theme'));
if (location.hash === '#add') location.replace('/new'); // the old address of "add a song"

/* ---------------- Search: filters the list that is already here ---------------- */

const search = $('search'); // only there when there are songs
const list = $('song-list');
if (search) {
  // A page opened with ?q= holds only the matches: typing on needs all songs.
  const partial = new URLSearchParams(location.search).has('q');
  const filter = () => {
    const query = search.value.trim();
    let found = 0;
    for (const group of list.children) {
      let here = 0;
      for (const row of group.querySelectorAll('[data-find]')) {
        row.hidden = !matches(row.dataset.find, query);
        if (!row.hidden) here++;
      }
      group.hidden = !here;
      found += here;
    }
    $('songs-count').textContent = `${found} ${found === 1 ? 'song' : 'songs'}`;
    $('songs-none').hidden = found > 0;
  };
  if (!partial) search.addEventListener('input', filter);
  search.form.addEventListener('submit', (event) => {
    if (partial) return;
    event.preventDefault();
    const rows = [...list.querySelectorAll('[data-find]')].filter((row) => !row.hidden);
    if (search.value.trim() && rows.length === 1) rows[0].querySelector('a').click();
    else $('songs').scrollIntoView({ behavior: 'smooth' });
  });
}

/* ---------------- Opening a file: it goes to the new-tab page ---------------- */

async function openFile(file) {
  const [{ readScoreFile }, { saveDraft }] = await Promise.all([import('./score.js'), import('./draft.js')]);
  try {
    await readScoreFile(file); // an unreadable file is refused here, not on the next page
    await saveDraft({ name: file.name, bytes: await file.arrayBuffer() });
    location.assign('/new#draft');
  } catch (error) {
    const { toast } = await import('./toast.js');
    toast(error.message);
  }
}
for (const button of document.querySelectorAll('[data-open-file]')) button.addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => {
  const [file] = $('file').files;
  if (file) openFile(file);
  $('file').value = '';
});
bindDrop($('drop'), openFile);

/* ---------------- The band ---------------- */

const engine = new SoundEngine();
const sheet = new Sheet($('band-sheet'));
sheet.zoom = window.innerWidth < 600 ? 0.85 : 1.1;
const player = new Player({ sheet, engine, follow: false });
player.load(demoSong(), { show: 0 });
player.setLoop({ from: 0, to: 3 });
document.fonts?.ready.then(() => sheet.relayout());

const parts = [...document.querySelectorAll('.band-part')];
parts.forEach((_, i) => player.setMuted(i, true));
const show = () => parts.forEach((button, i) => button.setAttribute('aria-pressed', String(player.playing && player.isAudible(i))));
parts.forEach((button, i) => {
  button.addEventListener('click', () => {
    const on = !player.playing || player.muted.has(i);
    if (!player.playing) parts.forEach((_, other) => player.setMuted(other, true));
    player.setMuted(i, !on);
    if (on) player.showTrack(i);
    if (parts.every((_, other) => player.muted.has(other))) player.stop();
    else player.play();
    show();
  });
});
player.on('state', show);

/* ---------------- The strings ---------------- */

const OPEN = [64, 59, 55, 50, 45, 40];
heroStrings($('hero'), $('strings'), async (string, velocity) => {
  const opened = engine.open();
  await opened;
  await engine.supply(['plucks']);
  engine.touch({ track: STRINGS_PART, midi: OPEN[string], lane: string, velocity, seconds: 2.4 });
});

window.__gitarplk = { player, sheet, engine }; // for the browser checks in scripts/
