/**
 * The bar at the bottom of a tab: parts, play, position, speed, loop,
 * metronome, count-in, pitch, size, print. It shows what the player says and
 * keeps nothing of its own but which panel is open.
 */

import { instrumentOf } from '../engine/instruments.js';
import { MAX_SHIFT, MAX_SPEED, MIN_SPEED } from '../engine/player.js';
import { MAX_ZOOM, MIN_ZOOM } from '../engine/sheet/sheet.js';
import { clock } from './song-page.js';
import { TrackList, partName } from './tracks.js';

const $ = (id) => document.getElementById(id);

export class Dock {
  /**
   * @param {import('../engine/player.js').Player} player
   * @param {{ onPrint?: () => void }} [actions]
   */
  constructor(player, { onPrint = () => {} } = {}) {
    this.player = player;
    this.root = $('dock');
    this.open = null; // { name, panel, button, byKey }
    this.tracks = new TrackList(player, $('track-list'));

    const press = (id, action) => $(id).addEventListener('click', action);
    press('btn-play', () => player.toggle());
    press('btn-start', () => player.seek(player.loopTimes ? player.loopTimes.start : 0));
    press('btn-loop', () => player.toggleLoop());
    press('btn-metronome', () => player.setMetronome(!player.metronome));
    press('btn-count', () => player.setCountIn(!player.countIn));
    press('btn-print', () => {
      this.close();
      onPrint();
    });
    this.root.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const { panel, speed, speedStep, pitchStep, sizeStep } = button.dataset;
      if (panel) this.toggle(panel, button, event.detail === 0);
      if (speed) player.setSpeed(Number(speed));
      if (speedStep) player.setSpeed(player.speed + Number(speedStep));
      if (pitchStep) player.setShift(player.shift + Number(pitchStep));
      if (sizeStep) player.setZoom(player.sheet.zoom + Number(sizeStep));
    });
    $('speed-range').addEventListener('input', (event) => player.setSpeed(Number(event.target.value) / 100));
    document.addEventListener('pointerdown', (event) => {
      if (this.open && !event.target.closest('#dock')) this.close();
      else if (this.open && !this.open.panel.contains(event.target) && !event.target.closest('[data-panel], .dock-extra')) this.close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.open) return;
      event.preventDefault();
      const { button, byKey } = this.open;
      this.close();
      // Someone at the mouse wants Space to play next, not to open this again.
      if (byKey) button.focus();
      else document.activeElement.blur();
    }, { capture: true });

    this._timeline();
    player.on('song', (song) => this._song(song));
    player.on('state', (state) => this._state(state));
    player.on('position', (place) => this._position(place));
    player.on('options', (options) => this._options(options));
    player.on('loop', () => this._loop());
    player.on('tracks', () => this._part());
    player.on('count', ({ beat }) => this._count(beat));
    this._state(player.state);
    this._options(player.options);
  }

  /* ---------------- Panels ---------------- */

  toggle(name, button, byKey = false) {
    if (this.open && this.open.name === name) return this.close();
    // Speed, pitch and size open from inside the "More" drawer on phones.
    const inDrawer = button.closest('.dock-extra.open');
    this.close();
    const panel = $(`panel-${name}`);
    if (name === 'extra') panel.classList.add('open');
    else {
      panel.hidden = false;
      if (name !== 'tracks') {
        const at = (inDrawer ? $('btn-more') : button).getBoundingClientRect();
        const width = panel.offsetWidth;
        panel.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, at.left + at.width / 2 - width / 2))}px`;
      }
    }
    button.setAttribute('aria-expanded', 'true');
    this.open = { name, panel, button, byKey };
    if (name === 'tracks') this.tracks.reveal();
    return undefined;
  }

  close() {
    if (!this.open) return;
    const { name, panel, button } = this.open;
    if (name === 'extra') panel.classList.remove('open');
    else panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    this.open = null;
  }

  /* ---------------- Position ---------------- */

  _timeline() {
    const { player } = this;
    const range = $('tl-range');
    const tip = $('tl-tip');
    const show = (ratio) => {
      const time = ratio * player.duration;
      const section = this.sections.filter((s) => s.time <= time + 0.01).pop();
      tip.textContent = section ? `${section.name}, ${clock(time)}` : clock(time);
      tip.style.left = `${Math.max(48, Math.min(window.innerWidth - 48, ratio * window.innerWidth))}px`;
      tip.hidden = false;
    };
    this.sections = [];
    range.addEventListener('input', () => {
      this.dragging = true;
      const ratio = range.value / 1000;
      $('tl-fill').style.transform = `scaleX(${ratio})`;
      $('time-now').textContent = clock(ratio * player.duration);
      show(ratio);
    });
    range.addEventListener('change', () => {
      this.dragging = false;
      tip.hidden = true;
      player.seek((range.value / 1000) * player.duration);
      range.blur(); // give the arrow keys back to the sheet
    });
    const line = range.parentElement;
    line.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse' && player.song) show(Math.max(0, Math.min(1, event.clientX / window.innerWidth)));
    });
    line.addEventListener('pointerleave', () => {
      if (!this.dragging) tip.hidden = true;
    });
  }

  _song(song) {
    const { player } = this;
    $('time-all').textContent = clock(player.duration);
    this.sections = [];
    for (const bar of player.timeline.bars) {
      const { section } = song.masterBars[bar.masterIndex];
      if (section) this.sections.push({ name: section, time: bar.time });
    }
    $('tl-marks').replaceChildren(...this.sections.filter((s) => s.time > 0).map((s) => {
      const mark = document.createElement('i');
      mark.style.left = `${((s.time / player.duration) * 100).toFixed(3)}%`;
      return mark;
    }));
    this.tracks.render();
    this._part();
  }

  _position({ time, duration }) {
    if (this.dragging) return;
    const ratio = duration ? time / duration : 0;
    $('tl-fill').style.transform = `scaleX(${ratio.toFixed(5)})`;
    const now = clock(time);
    if ($('time-now').textContent !== now) {
      $('time-now').textContent = now;
      $('tl-range').value = Math.round(ratio * 1000);
      $('tl-range').setAttribute('aria-valuetext', `${now} of ${clock(duration)}`);
    }
    if (this.counting && time > this.countedAt + 0.01) this._count(0); // the music has started
  }

  /** The count-in is shown on the play button: 1, 2, 3, 4. */
  _count(beat) {
    this.counting = beat;
    this.countedAt = this.player.currentTime;
    const el = $('play-count');
    el.hidden = !beat;
    el.textContent = beat || '';
    $('btn-play').querySelector('svg').style.display = beat ? 'none' : '';
  }

  /* ---------------- State ---------------- */

  _state(state) {
    const button = $('btn-play');
    const on = state === 'playing' || state === 'loading';
    $('play-icon').setAttribute('href', `#i-${on ? 'pause' : 'play'}`);
    button.setAttribute('aria-label', on ? 'Pause' : 'Play');
    button.title = on ? 'Pause (Space)' : 'Play (Space)';
    button.toggleAttribute('data-busy', state === 'loading');
    if (!on) this._count(0);
    for (const el of this.root.querySelectorAll('.dock-row button, .timeline input')) el.disabled = state === 'empty';
  }

  _options({ speed, shift, metronome, countIn, zoom }) {
    const percent = `${Math.round(speed * 100)}%`;
    $('speed-value').textContent = percent;
    $('speed-big').textContent = percent;
    const range = $('speed-range');
    range.value = Math.round(speed * 100);
    range.style.setProperty('--at', `${((speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100}%`);
    for (const b of $('speed-presets').children) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === speed));
    if (this.player.song) $('speed-bpm').textContent = `${Math.round(this.player.song.tempo * speed)} beats per minute`;
    const signed = shift > 0 ? `+${shift}` : String(shift).replace('-', '−');
    $('pitch-value').textContent = signed;
    $('pitch-big').textContent = signed;
    $('pitch-note').textContent = shift ? `${Math.abs(shift)} ${Math.abs(shift) === 1 ? 'semitone' : 'semitones'} ${shift > 0 ? 'up' : 'down'}. Drums stay as they are.` : 'As written';
    $('size-big').textContent = `${Math.round(zoom * 100)}%`;
    $('btn-metronome').setAttribute('aria-pressed', String(metronome));
    $('btn-count').setAttribute('aria-pressed', String(countIn));
    this.root.querySelector('[data-panel="speed"]').classList.toggle('is-set', speed !== 1);
    this.root.querySelector('[data-panel="pitch"]').classList.toggle('is-set', shift !== 0);
    const limit = (selector, off) => {
      this.root.querySelector(selector).disabled = off;
    };
    limit('[data-speed-step="-0.05"]', speed <= MIN_SPEED);
    limit('[data-speed-step="0.05"]', speed >= MAX_SPEED);
    limit('[data-pitch-step="-1"]', shift <= -MAX_SHIFT);
    limit('[data-pitch-step="1"]', shift >= MAX_SHIFT);
    limit('[data-size-step="-0.1"]', zoom <= MIN_ZOOM);
    limit('[data-size-step="0.1"]', zoom >= MAX_ZOOM);
  }

  _loop() {
    const { player } = this;
    const span = player.loopTimes;
    const mark = $('tl-loop');
    mark.hidden = !span;
    if (span) {
      mark.style.left = `${(span.start / player.duration) * 100}%`;
      mark.style.width = `${((span.end - span.start) / player.duration) * 100}%`;
    }
    $('btn-loop').setAttribute('aria-pressed', String(Boolean(span)));
  }

  _part() {
    const { song, trackIndex } = this.player;
    if (!song) return;
    $('part-icon').setAttribute('href', `#i-${instrumentOf(song.tracks[trackIndex]).kind}`);
    $('part-name').textContent = partName(song, trackIndex);
    $('part-count').textContent = song.tracks.length > 1 ? `${trackIndex + 1} of ${song.tracks.length} parts` : 'One part';
  }
}
