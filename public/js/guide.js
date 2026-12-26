/** The guide: its examples are drawn like every tab here, and can be heard. */

import { initTheme } from './theme.js';
import { readSong, BASS, DRUMS, GUITAR } from './notation.js';
import { Sheet } from '../engine/sheet/sheet.js';
import { SoundEngine } from '../engine/sound/engine.js';
import { Player } from '../engine/player.js';

initTheme(document.getElementById('btn-theme'));

const PARTS = { guitar: GUITAR, bass: BASS, drums: DRUMS };
const engine = new SoundEngine();
let player = null; // one voice for the page: an example stops the one before
let playing = null;

const examples = [...document.querySelectorAll('[data-tab]')].map((figure) => {
  const { tab, part = 'guitar', time = '4/4', tempo = '90' } = figure.dataset;
  const song = readSong({ tempo: Number(tempo), time: time.split('/').map(Number), parts: [{ name: part, ...PARTS[part], bars: tab.split('||') }] });
  const name = figure.dataset.name || 'the example';
  figure.innerHTML = `<button class="round" type="button" aria-label="Play ${name}"><svg aria-hidden="true"><use href="#i-play"/></svg></button><div aria-hidden="true"></div>`;
  const sheet = new Sheet(figure.lastChild, { bare: true });
  sheet.zoom = 1.15;
  sheet.setSong(song, 0);
  const example = { figure, song, sheet, button: figure.firstChild };
  figure.addEventListener('click', () => (playing === example ? stop() : play(example)));
  return example;
});
document.fonts?.ready.then(() => examples.forEach(({ sheet }) => sheet.relayout()));

function show(example, on) {
  example.button.querySelector('use').setAttribute('href', on ? '#i-pause' : '#i-play');
  if (!on) example.sheet.hideCursor();
}

function stop() {
  if (!playing) return;
  const last = playing;
  playing = null;
  player.stop();
  show(last, false);
}

function play(example) {
  stop();
  if (!player) {
    player = new Player({ sheet: example.sheet, engine, follow: false });
    player.on('ended', stop);
  }
  player.sheet = example.sheet;
  player.load(example.song, { show: 0 });
  playing = example;
  show(example, true);
  player.play();
}

window.__gitarplk = { engine, examples, get player() { return player; } }; // for the browser checks in scripts/
