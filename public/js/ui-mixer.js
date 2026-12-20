/**
 * Mixer drawer: one row per guitar part (show in the tab, mute, solo), the
 * amp tone (clean / crunch / drive) and the master volume.
 *
 * Only guitar tracks reach this component; bass, drum and other parts are
 * filtered out on load (guitar-tracks.js) and listed in a notice instead.
 */

export class TrackMixer {
  /** @param {import('../engine/player.js').Player} player */
  constructor(player, { list, count, notice, tonePicker, volume }) {
    this.player = player;
    this.list = list;
    this.count = count;
    this.notice = notice;
    this.tonePicker = tonePicker;
    this.volume = volume;
    this.rejectedNotice = null;

    player.on('tracks', () => this.render());
    player.on('state', (state) => {
      if (state === 'ready' || state === 'empty') this.render();
    });
    player.on('options', (options) => this._renderTone(options.tone));

    tonePicker.addEventListener('click', (e) => {
      const button = e.target.closest('[data-tone]');
      if (button) player.setTone(button.dataset.tone);
    });
    volume.addEventListener('input', () => player.audio.setVolume(Number(volume.value) / 100));
    this._renderTone(player.audio.tone);
  }

  setNotice(text) {
    this.rejectedNotice = text;
    this.notice.textContent = text || '';
    this.notice.classList.toggle('hidden', !text);
  }

  render() {
    const { player } = this;
    const song = player.song;
    this.list.innerHTML = '';
    const tracks = song ? player.audibleTracks : [];
    this.count.textContent = `${tracks.length} guitar track${tracks.length === 1 ? '' : 's'}`;
    if (!song) return;

    for (const index of tracks) {
      const track = song.tracks[index];
      const row = document.createElement('div');
      row.className = 'mixer-row';
      row.classList.toggle('shown', player.trackIndex === index);
      const muted = player.muted.has(index);
      const solo = player.soloed.has(index);
      row.innerHTML = `
        <button type="button" class="mx-show" aria-pressed="${player.trackIndex === index}" title="Show this part">◉</button>
        <div class="mx-info">
          <span class="mx-name"></span>
          <span class="mx-meta"></span>
        </div>
        <button type="button" class="mx-btn mx-mute" aria-pressed="${muted}" title="Mute">M</button>
        <button type="button" class="mx-btn mx-solo" aria-pressed="${solo}" title="Solo">S</button>`;
      row.querySelector('.mx-name').textContent = track.name || `Guitar ${index + 1}`;
      row.querySelector('.mx-meta').textContent = `${track.strings.length} strings${track.capo ? ` · capo ${track.capo}` : ''}`;
      row.querySelector('.mx-show').addEventListener('click', () => player.showTrack(index));
      row.querySelector('.mx-info').addEventListener('click', () => player.showTrack(index));
      row.querySelector('.mx-mute').addEventListener('click', () => player.setMuted(index, !muted));
      row.querySelector('.mx-solo').addEventListener('click', () => player.setSolo(index, !solo));
      this.list.appendChild(row);
    }
  }

  _renderTone(tone) {
    for (const button of this.tonePicker.querySelectorAll('[data-tone]')) {
      button.setAttribute('aria-checked', String(button.dataset.tone === tone));
    }
  }
}
