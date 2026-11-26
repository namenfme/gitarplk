/**
 * GITARPLK entry point.
 *
 * Wires the UI modules to one AlphaTabPlayer instance:
 *
 *   SongLibrary       --(song record)-->  AlphaTabPlayer  --(events)-->  TransportBar
 *                                                         --(events)-->  TrackMixer
 *   AddSongDashboard  --(POST /api/songs)-->  SongLibrary.load()
 *
 * Loaded as an ES module, so AlphaTab's classic <script> tag in index.html has
 * already run by the time this executes and `window.alphaTab` exists.
 */

import { AlphaTabPlayer } from './js/alphatab-player.js';
import { TransportBar } from './js/ui-transport.js';
import { TrackMixer } from './js/ui-mixer.js';
import { SongLibrary, setRigCollapsed } from './js/song-library.js';
import { AddSongDashboard } from './js/ui-add-song.js';

document.addEventListener('DOMContentLoaded', async () => {
  const renderElement = document.getElementById('alphatab-surface');
  const scrollElement = document.getElementById('tab-viewport');

  const player = new AlphaTabPlayer(renderElement, scrollElement).init();

  new TransportBar(player, document.getElementById('transport-bar'));
  new TrackMixer(
    player,
    document.getElementById('mixer-list'),
    document.getElementById('mixer-count'),
    document.getElementById('mixer-notice')
  );

  // Song directory drawer: an off-canvas panel on mobile (see the
  // max-width: 900px breakpoint in style.css), a permanent column above it.
  const sidebar = document.querySelector('.sidebar');
  const sidebarBackdrop = document.getElementById('sidebar-backdrop');
  const toggleSidebarBtn = document.getElementById('btn-toggle-sidebar');
  const closeSidebar = () => {
    sidebar.classList.remove('open');
    sidebarBackdrop.classList.remove('visible');
    toggleSidebarBtn.setAttribute('aria-expanded', 'false');
  };
  toggleSidebarBtn.addEventListener('click', () => {
    const open = sidebar.classList.toggle('open');
    sidebarBackdrop.classList.toggle('visible', open);
    toggleSidebarBtn.setAttribute('aria-expanded', String(open));
  });
  sidebarBackdrop.addEventListener('click', closeSidebar);
  // Close on any song pick, even a rig-only entry with no score (which never
  // fires onSelect below) — the drawer's job is done once a choice is made.
  document.getElementById('song-list').addEventListener('click', (event) => {
    if (event.target.closest('li')) closeSidebar();
  });

  const library = new SongLibrary({
    onSelect: (song) => {
      player.load(song).catch((error) => {
        console.error('Failed to load song', error);
        alert(`Could not load "${song.title}": ${error.message}`);
      });
    },
  });

  await new AddSongDashboard({
    onSaved: () => library.load(),
    getArtists: () => library.artists(),
  }).init();

  // "Upload a tab for this song" on a rig-only entry attaches a Guitar Pro
  // file to *this* record (POST /api/songs/:id/score) instead of creating a
  // second song, then loads it and starts playback.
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
      const body = new FormData();
      body.append('score', file);
      const response = await fetch(`/api/songs/${song.id}/score`, { method: 'POST', body });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Upload failed (${response.status})`);

      // Start playback as soon as the freshly attached score is ready.
      const stopWaiting = player.on('ready', () => {
        stopWaiting();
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

  // Rig inspector fold on phones.
  const metaPanel = document.getElementById('song-meta-panel');
  document.getElementById('btn-toggle-rig').addEventListener('click', () => {
    setRigCollapsed(metaPanel, !metaPanel.classList.contains('rig-collapsed'));
  });

  // Collapse/expand the mixer drawer. On phones it overlays the workspace
  // (see the phone breakpoint in style.css - narrow screens and landscape
  // phones), so start collapsed there instead of covering the screen on
  // load; on desktop it stays open as a permanent column.
  const mixerPanel = document.getElementById('mixer-panel');
  if (window.matchMedia('(max-width: 900px), (max-height: 500px)').matches) {
    mixerPanel.classList.add('collapsed');
  }
  document.getElementById('btn-toggle-mixer').addEventListener('click', () => {
    mixerPanel.classList.toggle('collapsed');
  });

  library.load().catch((error) => {
    console.error('Failed to load song list', error);
  });
});
