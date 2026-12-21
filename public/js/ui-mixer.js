/**
 * Mixer drawer: one row per track of the song - guitars, bass, drums, keys,
 * everything the file holds. Each row shows the part in the score, mutes or
 * solos it, sets its volume and, for electric guitars, its amp tone. A
 * master volume sits under the list.
 *
 * Rows are built once per song and then updated in place, so a slider being
 * dragged is never replaced under the pointer.
 */

import { instrumentOf, describeTrack } from '../engine/instruments.js';

const TONES = [
  ['clean', 'Clean'],
  ['crunch', 'Crunch'],
  ['drive', 'Drive'],
];

export class TrackMixer {
  /** @param {import('../engine/player.js').Player} player */
  constructor(player, { list, count, volume }) {
    this.player = player;
    this.list = list;
    this.count = count;
    this.volume = volume;
    this.song = null;
    this.rows = new Map(); // track index → row elements

    player.on('tracks', () => this.sync());
    player.on('state', (state) => {
      if (state === 'ready' || state === 'empty') this.render();
    });
    volume.addEventListener('input', () => player.audio.setVolume(Number(volume.value) / 100));
  }

  /** Rebuilds the rows when the song changed, else just updates them. */
  render() {
    const { player } = this;
    if (player.song === this.song && this.rows.size) return this.sync();
    this.song = player.song;
    this.rows.clear();
    this.list.innerHTML = '';
    const tracks = this.song ? player.audibleTracks : [];
    this.count.textContent = `${tracks.length} track${tracks.length === 1 ? '' : 's'}`;
    if (!this.song) return;

    for (const index of tracks) {
      const track = this.song.tracks[index];
      const info = instrumentOf(track);
      const name = track.name || `${info.short} ${index + 1}`;
      const row = document.createElement('div');
      row.className = 'mixer-row';
      row.dataset.kind = info.kind;
      row.style.setProperty('--kind', info.color);
      row.innerHTML = `
        <button type="button" class="mx-show" title="Show this part in the score">
          <svg aria-hidden="true"><use href="#i-${info.kind}"/></svg>
        </button>
        <button type="button" class="mx-info" title="Show this part in the score">
          <span class="mx-name"></span>
          <span class="mx-meta"></span>
        </button>
        <button type="button" class="mx-btn mx-mute" title="Mute">M</button>
        <button type="button" class="mx-btn mx-solo" title="Solo">S</button>
        <label class="mx-volume">
          <span class="sr-only"></span>
          <input type="range" min="0" max="150" step="1">
        </label>
        ${info.sound === 'electric' ? `<div class="mx-tone segmented small" role="radiogroup" aria-label="Amp tone">${TONES.map(([tone, label]) => `<button type="button" role="radio" data-tone="${tone}">${label}</button>`).join('')}</div>` : ''}`;
      row.querySelector('.mx-name').textContent = name;
      row.querySelector('.mx-meta').textContent = describeTrack(track, info);
      row.querySelector('.mx-volume .sr-only').textContent = `Volume of ${name}`;
      const els = {
        row,
        show: row.querySelector('.mx-show'),
        mute: row.querySelector('.mx-mute'),
        solo: row.querySelector('.mx-solo'),
        volume: row.querySelector('.mx-volume input'),
        tones: [...row.querySelectorAll('[data-tone]')],
      };
      const show = () => player.showTrack(index);
      els.show.addEventListener('click', show);
      row.querySelector('.mx-info').addEventListener('click', show);
      els.mute.addEventListener('click', () => player.setMuted(index, !player.muted.has(index)));
      els.solo.addEventListener('click', () => player.setSolo(index, !player.soloed.has(index)));
      els.volume.addEventListener('input', () => player.setTrackVolume(index, Number(els.volume.value) / 100));
      for (const button of els.tones) button.addEventListener('click', () => player.setTrackTone(index, button.dataset.tone));
      this.rows.set(index, els);
      this.list.appendChild(row);
    }
    this.sync();
  }

  /** Mirrors mute / solo / shown / volume / tone of every row. */
  sync() {
    const { player } = this;
    if (player.song !== this.song) return this.render();
    for (const [index, els] of this.rows) {
      const shown = player.trackIndex === index;
      els.row.classList.toggle('shown', shown);
      els.row.classList.toggle('silent', !player.isAudible(index));
      els.show.setAttribute('aria-pressed', String(shown));
      els.mute.setAttribute('aria-pressed', String(player.muted.has(index)));
      els.solo.setAttribute('aria-pressed', String(player.soloed.has(index)));
      if (document.activeElement !== els.volume) els.volume.value = String(Math.round(player.trackVolume(index) * 100));
      const tone = player.trackTone(index);
      for (const button of els.tones) button.setAttribute('aria-checked', String(button.dataset.tone === tone));
    }
  }
}

export { describeTrack as describe };
