/**
 * Song directory: the sidebar list, the search and artist filters, and the rig
 * inspector panel.
 *
 * Knows nothing about the tab engine - it hands whole song records to the
 * callback passed into `onSelect` and lets app.js wire that to the player. The "Add
 * Song" modal is a separate component (ui-add-song.js); this class only tells
 * it when to open and reloads the list once it saves.
 *
 * List items are real links (/tab/<id>-<words>), so they work without
 * JavaScript and for search engines; a plain click opens the song in place.
 * The rig inspector reads `song.rig`: the gear of the main guitar part.
 */

import { songPath, artistPath } from './slug.js';
import { hasPlayableScore } from './song-page.js';

export { hasPlayableScore };

export class SongLibrary {
  constructor({ onSelect, onFilter = () => {} }) {
    this.songs = [];
    this.currentSong = null;
    this.onSelect = onSelect;
    this.onFilter = onFilter;
    this.artistFilter = null;

    this.els = {
      list: document.getElementById('song-list'),
      search: document.getElementById('song-search'),
      artistFilters: document.getElementById('artist-filters'),
      emptyState: document.getElementById('empty-workspace'),
      noScoreState: document.getElementById('no-score-state'),
      metaPanel: document.getElementById('song-meta-panel'),
      viewport: document.getElementById('tab-viewport'),

      title: document.getElementById('display-title'),
      artist: document.getElementById('display-artist'),
      status: document.getElementById('display-status'),
      album: document.getElementById('display-album'),
      difficulty: document.getElementById('display-difficulty'),
      bpm: document.getElementById('display-bpm'),
      tuningChip: document.getElementById('display-tuning'),

      ampTitle: document.getElementById('rig-amp-title'),
      ampKnobs: document.getElementById('rig-amp-knobs'),
      cab: document.getElementById('rig-cab'),
      pedalsList: document.getElementById('rig-pedals-list'),
      tuning: document.getElementById('rig-tuning'),
      capo: document.getElementById('rig-capo'),
      presetName: document.getElementById('rig-preset-name'),
      guitar: document.getElementById('rig-guitar'),
      notes: document.getElementById('rig-notes'),
    };

    this.els.search.addEventListener('input', () => {
      this._renderList();
      this.onFilter(this.els.search.value);
    });
    // Links open in place; modified clicks (new tab…) keep their default.
    this.els.list.addEventListener('click', (event) => {
      const link = event.target.closest('a.s-link');
      if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button > 0) return;
      event.preventDefault();
      const li = link.closest('li');
      if (li) this.select(Number(li.dataset.songId));
    });
  }

  async load() {
    const response = await fetch('/api/songs');
    if (!response.ok) throw new Error(`Song list failed (${response.status})`);
    this.songs = sortSongs(await response.json());
    this._renderArtistFilters();
    this._renderList();
  }

  /** Sets the search text (e.g. from the home page search box). */
  setQuery(text) {
    if (this.els.search.value === text) return;
    this.els.search.value = text;
    this._renderList();
  }

  /** Shows only one artist's songs (null for all). */
  setArtist(artist) {
    this.artistFilter = artist;
    this._renderArtistFilters();
    this._renderList();
  }

  /** Distinct artists in the catalogue, for the quick-filter chips. */
  artists() {
    return [...new Set(this.songs.map((s) => s.artist))].sort();
  }

  _renderArtistFilters() {
    const artists = this.artists();
    this.els.artistFilters.innerHTML = '';

    const makeChip = (label, value) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'artist-chip';
      chip.textContent = label;
      chip.classList.toggle('active', this.artistFilter === value);
      chip.addEventListener('click', () => {
        this.artistFilter = this.artistFilter === value ? null : value;
        this._renderArtistFilters();
        this._renderList();
        this.onFilter(this.els.search.value);
      });
      this.els.artistFilters.appendChild(chip);
    };

    makeChip(`All (${this.songs.length})`, null);
    artists.forEach((artist) => {
      const count = this.songs.filter((s) => s.artist === artist).length;
      makeChip(`${artist} (${count})`, artist);
    });
  }

  /** Songs matching both the text search and the active artist chip. */
  _visibleSongs() {
    return this.filter(this.els.search.value);
  }

  /** Songs matching `query` (title, artist, album or tuning) and the artist chip. */
  filter(text) {
    const query = String(text || '').trim().toLowerCase();
    return this.songs.filter((song) => {
      if (this.artistFilter && song.artist !== this.artistFilter) return false;
      if (!query) return true;
      return (
        song.title.toLowerCase().includes(query) ||
        song.artist.toLowerCase().includes(query) ||
        (song.album || '').toLowerCase().includes(query) ||
        (song.tuning || '').toLowerCase().includes(query)
      );
    });
  }

  _renderList() {
    const items = this._visibleSongs();
    this.els.list.innerHTML = '';

    if (items.length === 0) {
      this.els.list.innerHTML = '<li class="list-empty">No songs match that filter.</li>';
      return;
    }

    const html = items.map((song) => {
      const active = this.currentSong && this.currentSong.id === song.id;
      return `<li data-song-id="${song.id}"${active ? ' class="active"' : ''}><a class="s-link" href="${escapeHtml(songPath(song))}">
        <span class="s-info">
          <span class="s-title">${escapeHtml(song.title)}</span>
          <span class="s-artist">${escapeHtml(song.artist)}</span>
          <span class="s-tuning">${escapeHtml(song.tuning || '')}</span>
        </span>
        <span class="s-tags">${hasPlayableScore(song) ? '<span class="badge-play">Play</span>' : ''}${statusBadge(song.status)}</span>
      </a></li>`;
    });
    this.els.list.innerHTML = html.join('');
  }

  select(id) {
    const song = this.songs.find((s) => s.id === id);
    if (!song) return;

    this.currentSong = song;
    this._renderList();
    this._showSong(song);

    // A catalogue entry with no attached score has a rig to show but nothing
    // to render, so the player is not invoked at all.
    if (hasPlayableScore(song)) {
      this.onSelect(song);
    }
  }

  /** Reloads the list and redraws the open song's badges; the score stays loaded. */
  async reload() {
    const id = this.currentSong && this.currentSong.id;
    await this.load();
    this.currentSong = this.songs.find((s) => s.id === id) || null;
    this._renderList();
    if (this.currentSong) this._showStatus(this.currentSong);
    return this.currentSong;
  }

  _showStatus(song) {
    // Approved is the normal case and needs no badge.
    const status = song.status || 'approved';
    this.els.status.textContent = status === 'pending' ? 'Pending review' : status === 'needs-score' ? 'Needs score' : '';
    this.els.status.className = `status-badge status-${status}${status === 'approved' ? ' hidden' : ''}`;
  }

  /** Back to the home view: no song open. */
  clearSelection() {
    this.currentSong = null;
    this._renderList();
    const { els } = this;
    els.emptyState.classList.remove('hidden');
    els.metaPanel.classList.add('hidden');
    els.viewport.classList.add('hidden');
    els.noScoreState.classList.add('hidden');
  }

  _showSong(song) {
    const { els } = this;
    const playable = hasPlayableScore(song);

    els.emptyState.classList.add('hidden');
    els.metaPanel.classList.remove('hidden');
    els.viewport.classList.toggle('hidden', !playable);
    els.noScoreState.classList.toggle('hidden', playable);

    // On phones the rig inspector starts folded away for a playable song so
    // the score gets the screen; a rig-only entry has nothing else to show.
    // (The fold only has an effect inside the phone breakpoint in style.css.)
    setRigCollapsed(els.metaPanel, playable);

    els.title.textContent = song.title;
    els.artist.textContent = song.artist;
    els.artist.href = artistPath(song.artist);
    this._showStatus(song);

    setChip(els.album, song.album && song.year ? `${song.album}, ${song.year}` : song.album);
    setChip(els.difficulty, song.difficulty);
    setChip(els.bpm, song.bpm ? `${song.bpm} BPM` : '');
    setChip(els.tuningChip, song.tuning || '');

    // The rig is project metadata rendered straight from the song record.
    const rig = song.rig || {};
    els.tuning.textContent = song.tuning || '—';
    els.capo.textContent = song.capo ? `Fret ${song.capo}` : 'None';
    els.presetName.textContent = rig.preset || '—';
    els.guitar.textContent = rig.guitar || '—';
    els.ampTitle.textContent = (rig.amp && rig.amp.model) || 'Standard Amp';
    els.cab.textContent = rig.cab || '';

    els.ampKnobs.innerHTML = '';
    const settings = (rig.amp && rig.amp.settings) || {};
    for (const [knob, value] of Object.entries(settings)) {
      els.ampKnobs.appendChild(knobUnit(knob, value));
    }

    els.pedalsList.innerHTML = '';
    if (rig.pedals && rig.pedals.length) {
      rig.pedals.forEach((pedal) => {
        const row = document.createElement('div');
        row.className = 'pedal-row';
        row.dataset.type = String(pedal.type || '').toLowerCase();
        const knobs = Object.entries(pedal.settings || {})
          .map(([knob, value]) => `${knob} ${value}`)
          .join(', ');
        row.innerHTML = `
          <span class="pedal-name">${escapeHtml(pedal.model)}</span>
          <span class="pedal-type">${escapeHtml(pedal.type || '')}</span>
          ${knobs ? `<span class="pedal-knobs-summary">${escapeHtml(knobs)}</span>` : ''}
        `;
        els.pedalsList.appendChild(row);
      });
    } else {
      els.pedalsList.innerHTML = '<span class="muted-note">No Pedals Active</span>';
    }

    if (rig.notes) {
      els.notes.textContent = rig.notes;
      els.notes.classList.remove('hidden');
    } else {
      els.notes.classList.add('hidden');
    }
  }
}

/** An amp knob drawn as a dial: the pointer angle shows the 0-10 value. */
export function knobUnit(knob, value) {
  const unit = document.createElement('div');
  unit.className = 'knob-unit';
  const v = Math.max(0, Math.min(10, Number(value) || 0));
  unit.style.setProperty('--v', String(v));
  unit.innerHTML = `<i class="knob-dial" aria-hidden="true"></i><strong>${escapeHtml(value)}</strong><span>${escapeHtml(knob)}</span>`;
  return unit;
}

/** Folds or unfolds the rig inspector and keeps its toggle button in sync. */
export function setRigCollapsed(metaPanel, collapsed) {
  metaPanel.classList.toggle('rig-collapsed', collapsed);
  const toggle = metaPanel.querySelector('#btn-toggle-rig');
  if (toggle) {
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.textContent = collapsed ? 'Rig ▾' : 'Rig ▴';
  }
}

/** Playable songs first, then by artist and title (the server's order too). */
export function sortSongs(songs) {
  return songs.slice().sort((a, b) =>
    Number(hasPlayableScore(b)) - Number(hasPlayableScore(a)) ||
    a.artist.localeCompare(b.artist) ||
    a.title.localeCompare(b.title)
  );
}

function statusBadge(status) {
  if (status === 'pending') return '<span class="badge-pending">Pending</span>';
  if (status === 'needs-score') return '<span class="badge-needs-score">Needs score</span>';
  return '';
}

function setChip(element, text) {
  element.textContent = text || '';
  element.classList.toggle('hidden', !text);
}

function escapeHtml(text) {
  return String(text ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
}
