/**
 * GITARPLK entry point: wires the UI to the tab engine.
 *
 *   SongLibrary  --(record)-->  loadScore  --(model)-->  Player ──> TabRenderer (canvas)
 *                                                           └────> GuitarAudio (Web Audio)
 *   TransportBar / TrackMixer  <--(events)--  Player
 *   AddSongDashboard  --(POST /api/songs)-->  SongLibrary.load()
 */

import { TabRenderer } from './engine/renderer.js';
import { GuitarAudio } from './engine/audio.js';
import { Player } from './engine/player.js';
import { TransportBar } from './js/ui-transport.js';
import { TrackMixer } from './js/ui-mixer.js';
import { SongLibrary, setRigCollapsed } from './js/song-library.js';
import { AddSongDashboard } from './js/ui-add-song.js';
import { loadScore } from './js/score-loader.js';

const PHONE_QUERY = '(max-width: 900px), (max-height: 500px)';

document.addEventListener('DOMContentLoaded', async () => {
  const viewport = document.getElementById('tab-viewport');
  const audio = new GuitarAudio();
  const renderer = new TabRenderer(viewport);
  const player = new Player({ renderer, audio });
  const modal = document.getElementById('add-song-modal');

  player.bindKeys(document, { enabled: () => modal.classList.contains('hidden') });
  player.bindGestures();

  // iOS (and Chrome's autoplay policy) only allow audio after a gesture: the
  // very first tap anywhere creates the AudioContext and starts fetching the
  // samples, so pressing Play later is instant.
  const unlock = () => {
    audio.unlock();
    audio.load().catch(() => {});
  };
  document.addEventListener('pointerdown', unlock, { once: true, capture: true });
  document.addEventListener('keydown', unlock, { once: true, capture: true });

  new TransportBar(player, document.getElementById('transport-bar'));
  const mixer = new TrackMixer(player, {
    list: document.getElementById('mixer-list'),
    count: document.getElementById('mixer-count'),
    notice: document.getElementById('mixer-notice'),
    tonePicker: document.getElementById('tone-picker'),
    volume: document.getElementById('master-volume'),
  });

  // Debug/test handle (used by the Playwright checks in scripts/).
  window.__gitarplk = { player, audio, renderer };

  /* ---------------- Song directory drawer ---------------- */
  const sidebar = document.querySelector('.sidebar');
  const sidebarBackdrop = document.getElementById('sidebar-backdrop');
  const toggleSidebarBtn = document.getElementById('btn-toggle-sidebar');
  const setSidebar = (open) => {
    sidebar.classList.toggle('open', open);
    sidebarBackdrop.classList.toggle('visible', open);
    toggleSidebarBtn.setAttribute('aria-expanded', String(open));
  };
  toggleSidebarBtn.addEventListener('click', () => setSidebar(!sidebar.classList.contains('open')));
  sidebarBackdrop.addEventListener('click', () => setSidebar(false));
  document.getElementById('song-list').addEventListener('click', (event) => {
    if (event.target.closest('li')) setSidebar(false);
  });

  /* ---------------- Loading a song ---------------- */
  const loadingEl = document.getElementById('tab-loading');
  const errorEl = document.getElementById('score-error');
  const hintEl = document.getElementById('tab-hint');
  let loadToken = 0;

  async function openSong(record) {
    const token = ++loadToken;
    errorEl.classList.add('hidden');
    viewport.classList.remove('hidden');
    loadingEl.classList.remove('hidden');
    player.unload();
    try {
      const { model, guitars, notice, tone } = await loadScore(record);
      if (token !== loadToken) return;
      player.load(model, { tracks: guitars });
      player.setTone(tone);
      mixer.setNotice(notice);
      if (!localStorage.getItem('gitarplk.hintSeen')) hintEl.classList.remove('hidden');
    } catch (error) {
      if (token !== loadToken) return;
      console.warn('Could not open score', error);
      viewport.classList.add('hidden');
      errorEl.classList.remove('hidden');
      document.getElementById('score-error-text').textContent = error.message;
    } finally {
      if (token === loadToken) loadingEl.classList.add('hidden');
    }
  }
  viewport.addEventListener('pointerdown', () => {
    if (!hintEl.classList.contains('hidden')) {
      hintEl.classList.add('hidden');
      localStorage.setItem('gitarplk.hintSeen', '1');
    }
  });

  const library = new SongLibrary({ onSelect: (record) => openSong(record) });
  const originalSelect = library.select.bind(library);
  library.select = (id) => {
    player.unload();
    errorEl.classList.add('hidden');
    hintEl.classList.add('hidden');
    originalSelect(id);
  };

  await new AddSongDashboard({
    onSaved: async (saved) => {
      await library.load();
      if (saved && saved.id) library.select(saved.id);
    },
    getArtists: () => library.artists(),
    audio,
  }).init();

  /* ---------------- Attach a Guitar Pro file to a rig-only entry ---------------- */
  const attachBtn = document.getElementById('btn-attach-score');
  const attachInput = document.getElementById('attach-score-file');
  const attachError = document.getElementById('attach-score-error');

  attachBtn.addEventListener('click', () => {
    if (!library.currentSong) return;
    attachError.classList.add('hidden');
    attachInput.value = '';
    attachInput.click();
  });

  attachInput.addEventListener('change', async () => {
    const song = library.currentSong;
    const file = attachInput.files && attachInput.files[0];
    if (!song || !file) return;
    const label = attachBtn.textContent;
    attachBtn.disabled = true;
    attachBtn.textContent = 'Uploading…';
    try {
      // Check the file in the browser first: a clear error beats a broken upload.
      const { parseGuitarPro } = await import('./engine/parser-gp.js');
      await parseGuitarPro(await file.arrayBuffer());

      const body = new FormData();
      body.append('score', file);
      const response = await fetch(`/api/songs/${song.id}/score`, { method: 'POST', body });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Upload failed (${response.status})`);

      const stop = player.on('state', (state) => {
        if (state !== 'ready') return;
        stop();
        player.play();
      });
      await library.load();
      library.select(result.id);
    } catch (error) {
      attachError.textContent = error.message;
      attachError.classList.remove('hidden');
    } finally {
      attachBtn.disabled = false;
      attachBtn.textContent = label;
    }
  });

  /* ---------------- Panels ---------------- */
  const metaPanel = document.getElementById('song-meta-panel');
  document.getElementById('btn-toggle-rig').addEventListener('click', () => {
    setRigCollapsed(metaPanel, !metaPanel.classList.contains('rig-collapsed'));
  });

  const mixerPanel = document.getElementById('mixer-panel');
  if (window.matchMedia(PHONE_QUERY).matches) mixerPanel.classList.add('collapsed');
  document.getElementById('btn-toggle-mixer').addEventListener('click', () => {
    mixerPanel.classList.toggle('collapsed');
  });

  library.load().catch((error) => console.error('Failed to load song list', error));
});
