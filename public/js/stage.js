/** What the song page and the new-tab page share: sheet, engine, player, dock. */

import { Sheet } from '../engine/sheet/sheet.js';
import { SoundEngine } from '../engine/sound/engine.js';
import { Player } from '../engine/player.js';
import { bindKeys, bindSheet } from '../engine/controls.js';
import { Dock } from './dock.js';
import { partDetails, partName } from './tracks.js';
import { toast } from './toast.js';

const ZOOM_KEY = 'gitarplk.zoom';

/** @param {{ keys?: () => boolean, onTap?: Function, top?: () => number }} [options] */
export function createStage({ keys = () => true, onTap, top = () => 0 } = {}) {
  const dock = document.getElementById('dock');
  const sheet = new Sheet(document.getElementById('sheet'), { insets: () => ({ top: top(), bottom: dock.offsetHeight }) });
  sheet.zoom = startZoom();
  const engine = new SoundEngine();
  const player = new Player({ sheet, engine });
  bindKeys(player, { enabled: keys });
  bindSheet(player, { onTap });
  const controls = new Dock(player, { onPrint: () => printSheet(player) });

  player.on('options', ({ zoom }) => {
    try {
      localStorage.setItem(ZOOM_KEY, String(zoom));
    } catch {
      /* private mode */
    }
  });
  player.on('loop', (loop) => sheet.host.classList.toggle('looping', Boolean(loop)));
  const line = document.getElementById('part-line');
  const describe = () => {
    const name = partName(player.song, player.trackIndex);
    const details = partDetails(player.song.tracks[player.trackIndex]);
    line.innerHTML = '<b></b> <span></span>';
    line.firstChild.textContent = name;
    line.lastChild.textContent = details === name ? '' : details;
  };
  player.on('song', describe);
  player.on('tracks', describe);
  player.on('error', (error) => toast(`The sound could not start: ${error.message}`));

  // Notes are drawn in the page's font: draw again once it has arrived.
  document.fonts?.ready.then(() => sheet.relayout());
  window.__gitarplk = { player, sheet, engine }; // for the browser checks in scripts/
  return { player, sheet, engine, dock: controls };
}

/** Phones hold the tab closer: slightly smaller, so a line holds two bars. */
function startZoom() {
  try {
    const saved = Number(localStorage.getItem(ZOOM_KEY));
    if (saved >= 0.6 && saved <= 2) return saved;
  } catch {
    /* private mode */
  }
  return window.innerWidth < 600 ? 0.9 : 1.1;
}

/** Prints the part on the sheet: black on white, whole lines on every page. */
function printSheet(player) {
  document.querySelector('.print-sheet')?.remove();
  const { song, trackIndex, sheet } = player;
  const paper = document.createElement('div');
  paper.className = 'print-sheet';
  const heading = document.createElement('h1');
  heading.textContent = document.querySelector('h1')?.textContent.trim() || song.title || 'Tab';
  const details = document.createElement('p');
  details.textContent = [document.querySelector('.song-by a')?.textContent, partName(song, trackIndex), partDetails(song.tracks[trackIndex])].filter(Boolean).join(', ');
  paper.append(heading, details, sheet.forPrint());
  document.body.appendChild(paper);
  window.addEventListener('afterprint', () => paper.remove(), { once: true });
  window.print();
}
