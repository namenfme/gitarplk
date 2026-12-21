/**
 * GITARPLK entry point: wires the page to the tab engine.
 *
 *   SongLibrary  --(record)-->  loadScore  --(model)-->  Player ──> TabRenderer (canvas)
 *                                                           └────> BandAudio (Web Audio)
 *   TransportBar / TrackMixer  <--(events)--  Player
 *   AddSongDashboard  --(POST /api/songs)-->  SongLibrary.load()
 *
 * The server renders every page (home, /tab/<id>-…, /artist/…) with its text
 * in place; this script then takes over: songs open without a page load and
 * the address bar follows (history.pushState), so every song stays a link.
 */

import { TabRenderer } from './engine/renderer.js';
import { BandAudio } from './engine/audio.js';
import { Player } from './engine/player.js';
import { TransportBar } from './js/ui-transport.js';
import { TrackMixer } from './js/ui-mixer.js';
import { SongLibrary, setRigCollapsed, hasPlayableScore, sortSongs } from './js/song-library.js';
import { AddSongDashboard } from './js/ui-add-song.js';
import { loadScore } from './js/score-loader.js';
import { initTheme } from './js/theme.js';
import { songPath, artistPath, songIdFromPath, slugify } from './js/slug.js';
import { aboutHtml, songTitle, songCardHtml, partKinds } from './js/song-page.js';
import { adminToken, adminHeaders, checkAdminToken } from './js/admin.js';

const PHONE_QUERY = '(max-width: 900px), (max-height: 500px)';
const HOME_TITLE = document.title;

document.addEventListener('DOMContentLoaded', async () => {
  initTheme(document.getElementById('btn-theme'));
  const pageData = readPageData();

  const viewport = document.getElementById('tab-viewport');
  const about = document.getElementById('song-about');
  const aboutBody = document.getElementById('about-body');
  const noScoreAbout = document.getElementById('no-score-about');
  const audio = new BandAudio();
  const renderer = new TabRenderer(viewport);
  // The "About this tab" text sits under the score, after the canvas sheet.
  viewport.appendChild(about);
  // Canvas text is drawn in the page font: draw again once it has arrived.
  document.fonts?.ready.then(() => renderer.relayout());
  const player = new Player({ renderer, audio });
  const modal = document.getElementById('add-song-modal');

  player.bindKeys(document, { enabled: () => modal.classList.contains('hidden') });
  player.bindGestures();

  // iOS (and Chrome's autoplay policy) only allow audio after a gesture: the
  // very first tap anywhere creates the AudioContext and starts fetching the
  // sounds of the open song, so pressing Play later is instant.
  const unlock = () => {
    audio.unlock();
    if (player.song) audio.load().catch(() => {});
  };
  document.addEventListener('pointerdown', unlock, { once: true, capture: true });
  document.addEventListener('keydown', unlock, { once: true, capture: true });

  new TransportBar(player, document.getElementById('transport-bar'));
  new TrackMixer(player, {
    list: document.getElementById('mixer-list'),
    count: document.getElementById('mixer-count'),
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

  /* ---------------- Views: home / song ---------------- */
  const loadingEl = document.getElementById('tab-loading');
  const errorEl = document.getElementById('score-error');
  const hintEl = document.getElementById('tab-hint');
  const homeSearch = document.getElementById('home-search');
  let loadToken = 0;

  const setView = (view) => {
    document.body.dataset.view = view;
  };

  async function openSong(record) {
    const token = ++loadToken;
    errorEl.classList.add('hidden');
    viewport.classList.remove('hidden');
    loadingEl.classList.remove('hidden');
    about.classList.add('hidden');
    player.unload();
    try {
      const { model, show, tones } = await loadScore(record);
      if (token !== loadToken) return;
      player.load(model, { show, tones });
      if (audio.context) audio.load().catch(() => {});
      aboutBody.innerHTML = aboutHtml(record, model, show);
      about.classList.remove('hidden');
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

  const library = new SongLibrary({
    onSelect: (record) => openSong(record),
    onFilter: (text) => {
      if (homeSearch.value !== text) homeSearch.value = text;
      renderHomeCards(text);
    },
  });

  /** Opens a song in place and points the address bar at it. */
  const originalSelect = library.select.bind(library);
  library.select = (id, { push = true } = {}) => {
    const song = library.songs.find((s) => s.id === id);
    if (!song) return;
    ++loadToken;
    player.unload();
    errorEl.classList.add('hidden');
    hintEl.classList.add('hidden');
    about.classList.add('hidden');
    setView('song');
    if (push && location.pathname !== songPath(song)) history.pushState({ songId: id }, '', songPath(song));
    document.title = songTitle(song);
    if (!hasPlayableScore(song)) noScoreAbout.innerHTML = aboutHtml(song, null);
    originalSelect(id);
    showAdminTools(song);
    document.querySelector('.workspace').scrollTop = 0;
  };

  function showHome({ push = true } = {}) {
    ++loadToken;
    player.unload();
    errorEl.classList.add('hidden');
    hintEl.classList.add('hidden');
    library.clearSelection();
    setView(library.artistFilter ? 'artist' : 'home');
    const path = library.artistFilter ? artistPath(library.artistFilter) : '/';
    if (push && location.pathname !== path) history.pushState({}, '', path);
    document.title = HOME_TITLE;
  }

  window.addEventListener('popstate', () => {
    const id = songIdFromPath(location.pathname);
    if (id !== null && library.songs.some((s) => s.id === id)) library.select(id, { push: false });
    else showHome({ push: false });
  });

  /* ---------------- Home: search and song cards ---------------- */
  const cards = document.getElementById('featured-songs');
  const cardsEmpty = document.getElementById('featured-empty');
  const cardsCount = document.getElementById('featured-count');

  function renderHomeCards(text = homeSearch.value) {
    if (!library.songs.length) return;
    const query = text.trim();
    let songs = library.filter(query);
    if (!query) {
      const playable = songs.filter(hasPlayableScore);
      songs = sortSongs(playable.length ? playable : songs).slice(0, library.artistFilter ? 60 : 24);
    }
    const total = library.filter(query).length;
    cards.innerHTML = songs.slice(0, 60).map((song) => songCardHtml(song)).join('');
    cardsEmpty.classList.toggle('hidden', songs.length > 0);
    cardsCount.textContent = query ? `${total} found` : `${songs.length}${songs.length < total ? ` of ${total}` : ''}`;
  }
  homeSearch.addEventListener('input', () => {
    library.setQuery(homeSearch.value);
    renderHomeCards(homeSearch.value);
  });
  cards.addEventListener('click', (event) => {
    const link = event.target.closest('a.song-card');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button > 0) return;
    event.preventDefault();
    library.select(Number(link.dataset.songId));
  });

  /* ---------------- Add a song ---------------- */
  const dashboard = await new AddSongDashboard({
    onSaved: async (saved) => {
      await library.load();
      if (saved && saved.id) library.select(saved.id);
    },
    getArtists: () => library.artists(),
    audio,
  }).init();
  for (const button of document.querySelectorAll('[data-action="add-song"]')) {
    button.addEventListener('click', () => dashboard.open());
  }

  /* ---------------- Attach a Guitar Pro file to a rig-only entry ---------------- */
  // The same file picker serves an admin's "Replace tab" (see Admin tools).
  const attachBtn = document.getElementById('btn-attach-score');
  const attachInput = document.getElementById('attach-score-file');
  const attachError = document.getElementById('attach-score-error');
  let attachFrom = { button: attachBtn, error: attachError };

  const pickScore = (from) => {
    if (!library.currentSong) return;
    attachFrom = from;
    from.error.classList.add('hidden');
    attachInput.value = '';
    attachInput.click();
  };
  attachBtn.addEventListener('click', () => pickScore({ button: attachBtn, error: attachError }));

  attachInput.addEventListener('change', async () => {
    const song = library.currentSong;
    const file = attachInput.files && attachInput.files[0];
    if (!song || !file) return;
    const { button: uploadBtn, error: uploadError } = attachFrom;
    const label = uploadBtn.textContent;
    uploadBtn.disabled = true;
    uploadBtn.textContent = 'Uploading…';
    try {
      // Check the file in the browser first: a clear error beats a broken upload.
      const { parseGuitarPro } = await import('./engine/parser-gp.js');
      const parsed = await parseGuitarPro(await file.arrayBuffer());

      const body = new FormData();
      body.append('kinds', JSON.stringify(partKinds(parsed)));
      body.append('score', file);
      const response = await fetch(`/api/songs/${song.id}/score`, { method: 'POST', body, headers: adminHeaders() });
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
      uploadError.textContent = error.message;
      uploadError.classList.remove('hidden');
    } finally {
      uploadBtn.disabled = false;
      uploadBtn.textContent = label;
    }
  });

  /* ---------------- Admin tools: only on a device signed in at /admin ---------------- */
  const adminTools = document.getElementById('admin-tools');
  const approveBtn = document.getElementById('btn-admin-approve');
  const replaceBtn = document.getElementById('btn-admin-replace');
  const deleteBtn = document.getElementById('btn-admin-delete');
  const adminError = document.getElementById('admin-tools-error');
  let isAdmin = false;

  function showAdminTools(song) {
    // Starter songs ship with the code and cannot be changed from the site.
    const show = isAdmin && Boolean(song) && !song.starter;
    adminTools.classList.toggle('hidden', !show);
    adminError.classList.add('hidden');
    if (!show) return;
    approveBtn.classList.toggle('hidden', song.status !== 'pending');
    replaceBtn.classList.toggle('hidden', !hasPlayableScore(song));
  }

  /** Runs one admin request from a button; a refusal shows under the buttons. */
  async function adminAction(button, run) {
    adminError.classList.add('hidden');
    button.disabled = true;
    try {
      await run();
    } catch (error) {
      adminError.textContent = error.message;
      adminError.classList.remove('hidden');
    } finally {
      button.disabled = false;
    }
  }

  async function adminFetch(url, method) {
    const response = await fetch(url, { method, headers: adminHeaders() });
    const result = await response.json().catch(() => ({}));
    if (response.status === 401 || response.status === 403) {
      throw new Error(`${result.error || 'Not allowed'}. If this device's token was replaced, sign in again at /admin.`);
    }
    if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
    return result;
  }

  approveBtn.addEventListener('click', () => adminAction(approveBtn, async () => {
    const song = library.currentSong;
    if (!song) return;
    await adminFetch(`/api/songs/${song.id}/approve`, 'POST');
    showAdminTools(await library.reload());
  }));

  replaceBtn.addEventListener('click', () => pickScore({ button: replaceBtn, error: adminError }));

  deleteBtn.addEventListener('click', () => adminAction(deleteBtn, async () => {
    const song = library.currentSong;
    if (!song || !window.confirm(`Delete "${song.title}" by ${song.artist}? This cannot be undone.`)) return;
    await adminFetch(`/api/songs/${song.id}`, 'DELETE');
    await library.load();
    showHome();
    renderHomeCards();
  }));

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

  /* ---------------- First view, from the server-rendered page ---------------- */
  if (adminToken()) isAdmin = await checkAdminToken().catch(() => false);
  try {
    await library.load();
  } catch (error) {
    console.error('Failed to load song list', error);
    return;
  }
  if (pageData.view === 'artist' && pageData.artist) {
    library.setArtist(library.songs.find((s) => slugify(s.artist, 'artist') === slugify(pageData.artist, 'artist'))?.artist ?? pageData.artist);
  }
  if (pageData.view === 'song' && library.songs.some((s) => s.id === pageData.songId)) {
    library.select(pageData.songId, { push: false });
  } else {
    // The server already drew the home grid; it is redrawn only for a search.
    setView(pageData.view === 'artist' ? 'artist' : 'home');
  }
  if (location.hash === '#add') {
    history.replaceState(null, '', location.pathname);
    dashboard.open();
  }
});

function readPageData() {
  try {
    return JSON.parse(document.getElementById('page-data').textContent) || {};
  } catch {
    return {};
  }
}
