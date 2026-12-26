/** The list of parts: which one is on the sheet, mute, solo, volume, amp. */

import { instrumentOf } from '../engine/instruments.js';
import { tuningName } from '../engine/tuning.js';
import { TONES } from '../engine/sound/amp.js';
import { escapeHtml } from './song-page.js';

export const partName = (song, index) => song.tracks[index].name || `${instrumentOf(song.tracks[index]).label} ${index + 1}`;

/** "Electric guitar, Drop D, capo 2" */
export function partDetails(track) {
  const info = instrumentOf(track);
  if (track.isPercussion || !track.strings.length) return info.label;
  return [info.label, tuningName(track.strings), track.capo ? `capo ${track.capo}` : ''].filter(Boolean).join(', ');
}

export class TrackList {
  constructor(player, root) {
    this.player = player;
    this.root = root;
    this.rows = [];
    player.on('tracks', () => this.sync());
    root.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      const row = button && button.closest('[data-track]');
      if (!row) return;
      const index = Number(row.dataset.track);
      if (button.dataset.tone) player.setTrackTone(index, button.dataset.tone);
      else if (button.classList.contains('track-show')) player.showTrack(index);
      else if (button.dataset.key === 'mute') player.setMuted(index, !player.muted.has(index));
      else player.setSolo(index, !player.soloed.has(index));
    });
    root.addEventListener('input', (event) => {
      const row = event.target.closest('[data-track]');
      player.setTrackVolume(Number(row.dataset.track), Number(event.target.value) / 100);
    });
  }

  render() {
    const { song } = this.player;
    this.root.innerHTML = song.tracks
      .map((track, i) => {
        const info = instrumentOf(track);
        const name = escapeHtml(partName(song, i));
        const tones = info.sound === 'electric' ? `<div class="track-tone"><span>Amp</span><div class="choices">${Object.entries(TONES).map(([tone, { label }]) => `<button type="button" data-tone="${tone}">${label}</button>`).join('')}</div></div>` : '';
        return `<div class="track" data-track="${i}">
  <button type="button" class="track-show" title="Show this part"><svg aria-hidden="true"><use href="#i-${info.kind}"/></svg><span><b>${name}</b><small>${escapeHtml(partDetails(track))}</small></span></button>
  <div class="track-keys"><button type="button" data-key="mute" aria-label="Mute ${name}">Mute</button><button type="button" data-key="solo" aria-label="Solo ${name}">Solo</button></div>
  <input type="range" min="0" max="150" step="1" aria-label="Volume of ${name}">
  ${tones}</div>`;
      })
      .join('');
    this.rows = [...this.root.children];
    this.sync();
  }

  sync() {
    const { player } = this;
    this.rows.forEach((row, i) => {
      const shown = player.trackIndex === i;
      row.classList.toggle('silent', !player.isAudible(i));
      row.querySelector('.track-show').setAttribute('aria-pressed', String(shown));
      row.querySelector('[data-key="mute"]').setAttribute('aria-pressed', String(player.muted.has(i)));
      row.querySelector('[data-key="solo"]').setAttribute('aria-pressed', String(player.soloed.has(i)));
      const range = row.querySelector('input');
      const volume = Math.round(player.trackVolume(i) * 100);
      if (Number(range.value) !== volume) range.value = volume;
      range.style.setProperty('--at', `${volume / 1.5}%`);
      const amp = row.querySelector('.track-tone');
      if (!amp) return;
      amp.hidden = !shown;
      for (const b of amp.querySelectorAll('[data-tone]')) b.setAttribute('aria-pressed', String(b.dataset.tone === player.trackTone(i)));
    });
  }

  /** Scrolls the shown part into view when the list opens. */
  reveal() {
    const row = this.rows[this.player.trackIndex];
    if (row) row.scrollIntoView({ block: 'nearest' });
  }
}

