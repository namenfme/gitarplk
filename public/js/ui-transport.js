/**
 * Transport bar: play/pause/stop, measure stepping, the position slider with
 * the loop range drawn on it, loop / metronome / count-in toggles, speed
 * (25–150 %) and zoom. Wired to the engine's Player; holds no state of its
 * own beyond what is on screen.
 *
 * Phones get the same controls in two tiers: the essentials in the bar and
 * the rest in a sheet behind the "⋯" button (#tp-extra), see style.css.
 */

const STATUS = {
  empty: 'Idle',
  ready: 'Ready',
  loading: 'Loading sound…',
  playing: 'Playing',
  paused: 'Paused',
};

export class TransportBar {
  /** @param {import('../engine/player.js').Player} player */
  constructor(player, root) {
    this.player = player;
    this.root = root;
    const $ = (id) => document.getElementById(id);
    this.els = {
      play: $('tp-play-pause'),
      stop: $('tp-stop'),
      prev: $('tp-prev'),
      next: $('tp-next'),
      progress: $('tp-progress'),
      fill: $('tp-progress-fill'),
      loopRange: $('tp-loop-range'),
      current: $('tp-time-current'),
      total: $('tp-time-total'),
      loop: $('tp-loop'),
      metronome: $('tp-metronome'),
      countIn: $('tp-countin'),
      speed: $('tp-speed'),
      speedLabel: $('tp-speed-label'),
      speedDown: $('tp-speed-down'),
      speedUp: $('tp-speed-up'),
      zoomIn: $('tp-zoom-in'),
      zoomOut: $('tp-zoom-out'),
      zoomLabel: $('tp-zoom-label'),
      more: $('tp-more'),
      extra: $('tp-extra'),
      status: $('tp-status'),
    };
    this._scrubbing = false;
    this._bind();
    player.on('state', (state) => this._renderState(state));
    player.on('position', (pos) => this._renderPosition(pos));
    player.on('options', (options) => this._renderOptions(options));
    player.on('selection', () => this._renderLoopRange());
    player.on('error', (error) => {
      this.els.status.textContent = `Audio error: ${error.message}`;
    });
    this._renderState(player.state);
  }

  _bind() {
    const { els, player } = this;
    els.play.addEventListener('click', () => player.toggle());
    els.stop.addEventListener('click', () => player.stop());
    els.prev.addEventListener('click', () => player.stepMeasure(-1));
    els.next.addEventListener('click', () => player.stepMeasure(1));
    els.loop.addEventListener('click', () => player.toggleLoop());
    els.metronome.addEventListener('click', () => player.setMetronome(!player.metronome));
    els.countIn.addEventListener('click', () => player.setCountIn(!player.countIn));

    els.speed.addEventListener('input', () => player.setSpeed(Number(els.speed.value) / 100));
    els.speedDown.addEventListener('click', () => player.setSpeed(player.speed - 0.05));
    els.speedUp.addEventListener('click', () => player.setSpeed(player.speed + 0.05));
    // The chip cycles through practice speeds; the slider is in the sheet.
    const presets = [0.5, 0.75, 1];
    els.speedLabel.addEventListener('click', () => {
      const next = presets.find((p) => p > player.speed + 0.001) ?? presets[0];
      player.setSpeed(next);
    });

    els.zoomIn.addEventListener('click', () => player.setZoom(player.renderer.zoom + 0.15));
    els.zoomOut.addEventListener('click', () => player.setZoom(player.renderer.zoom - 0.15));

    els.more.addEventListener('click', () => this.setSheet(!els.extra.classList.contains('open')));
    document.addEventListener('pointerdown', (e) => {
      if (els.extra.classList.contains('open') && !els.extra.contains(e.target) && !els.more.contains(e.target)) this.setSheet(false);
    });

    // Scrubbing: preview the position while dragging, seek on release.
    els.progress.addEventListener('input', () => {
      this._scrubbing = true;
      const time = (Number(els.progress.value) / 1000) * player.duration;
      els.current.textContent = formatTime(time);
      els.fill.style.width = `${els.progress.value / 10}%`;
    });
    els.progress.addEventListener('change', () => {
      this._scrubbing = false;
      player.seek((Number(els.progress.value) / 1000) * player.duration);
    });
  }

  setSheet(open) {
    this.els.extra.classList.toggle('open', open);
    this.els.more.setAttribute('aria-expanded', String(open));
  }

  _renderState(state) {
    const { els } = this;
    const hasSong = state !== 'empty';
    this.root.classList.toggle('is-disabled', !hasSong);
    this.root.classList.toggle('is-playing', state === 'playing');
    for (const el of this.root.querySelectorAll('button, input')) el.disabled = !hasSong;
    els.play.disabled = !hasSong || state === 'loading';
    const playing = state === 'playing';
    els.play.innerHTML = `<svg><use href="#i-${playing ? 'pause' : 'play'}"/></svg>`;
    els.play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    els.play.title = playing ? 'Pause (Space)' : 'Play (Space)';
    els.status.textContent = STATUS[state] || state;
    els.total.textContent = formatTime(this.player.duration);
    if (state === 'ready') this._renderLoopRange();
  }

  _renderPosition({ time, duration }) {
    if (this._scrubbing) return;
    const ratio = duration ? time / duration : 0;
    this.els.current.textContent = formatTime(time);
    this.els.total.textContent = formatTime(duration);
    this.els.fill.style.width = `${ratio * 100}%`;
    this.els.progress.value = String(Math.round(ratio * 1000));
  }

  _renderOptions(options) {
    const { els } = this;
    const pct = Math.round(options.speed * 100);
    els.speed.value = String(pct);
    els.speedLabel.textContent = `${pct}%`;
    els.speedLabel.classList.toggle('changed', pct !== 100);
    els.loop.setAttribute('aria-pressed', String(options.loop));
    els.metronome.setAttribute('aria-pressed', String(options.metronome));
    els.countIn.setAttribute('aria-pressed', String(options.countIn));
    els.zoomLabel.textContent = `${Math.round(options.zoom * 100)}%`;
    this._renderLoopRange();
  }

  _renderLoopRange() {
    const { player, els } = this;
    if (!player.selection || !player.loopEnabled || !player.duration) {
      els.loopRange.classList.add('hidden');
      return;
    }
    const span = player._loopSpan();
    els.loopRange.classList.remove('hidden');
    els.loopRange.style.left = `${(span.start / player.duration) * 100}%`;
    els.loopRange.style.width = `${((span.end - span.start) / player.duration) * 100}%`;
  }
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
