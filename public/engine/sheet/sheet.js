/**
 * The sheet on screen: a tall element whose visible lines are drawn on
 * canvases, with everything that moves (the bar being played, the cursor,
 * the sounding notes, the loop, the editor's caret) in light layers above
 * and below, so that playing never redraws the page.
 *
 * It scrolls with the document. Only the lines near the window exist.
 */

import { layoutTrack, xAtTick, xOfBeat } from './layout.js';
import { Painter } from './painter.js';

const KEEP = 500; // px of lines kept drawn above and below the window
export const MIN_ZOOM = 0.6;
export const MAX_ZOOM = 2;

export class Sheet {
  /**
   * @param {HTMLElement} host the element the sheet fills
   * @param {object} [options]
   * @param {boolean} [options.bare] only the notes, for short examples
   * @param {() => { top: number, bottom: number }} [options.insets] px of the window covered by bars
   */
  constructor(host, { bare = false, insets = () => ({ top: 0, bottom: 0 }) } = {}) {
    this.host = host;
    this.bare = bare;
    this.insets = insets;
    this.song = null;
    this.trackIndex = 0;
    this.page = null;
    this.zoom = 1;
    this.lines = new Map(); // system index → canvas
    this.spare = [];
    this.selection = null;
    this.sounding = '';

    const layer = (name, parent = host) => {
      const el = document.createElement('div');
      el.className = name;
      el.hidden = true;
      parent.appendChild(el);
      return el;
    };
    host.classList.add('sheet');
    this.loopLayer = layer('sheet-loop');
    this.loopLayer.hidden = false;
    this.barMark = layer('sheet-bar');
    this.canvases = layer('sheet-lines');
    this.canvases.hidden = false;
    this.cursor = layer('sheet-cursor');
    this.beatMark = document.createElement('canvas');
    this.beatMark.className = 'sheet-beat';
    this.beatMark.hidden = true;
    host.appendChild(this.beatMark);
    this.caret = layer('sheet-caret');
    this.edges = ['from', 'to'].map((side) => {
      const edge = document.createElement('button');
      edge.type = 'button';
      edge.className = `sheet-edge ${side}`;
      edge.dataset.edge = side;
      edge.setAttribute('aria-label', side === 'from' ? 'Drag to move the start of the loop' : 'Drag to move the end of the loop');
      edge.hidden = true;
      host.appendChild(edge);
      return edge;
    });

    this._update = () => {
      if (this._queued) return;
      this._queued = requestAnimationFrame(() => {
        this._queued = 0;
        this.sync();
      });
    };
    this._retheme = () => requestAnimationFrame(() => this.redraw());
    window.addEventListener('scroll', this._update, { passive: true });
    window.addEventListener('resize', this._update, { passive: true });
    document.addEventListener('themechange', this._retheme);
    // A frame later: a new layout changes the height of what is being observed.
    this._observer = new ResizeObserver(() => requestAnimationFrame(() => {
      if (this.host.clientWidth && this.page && Math.abs(this.host.clientWidth - this.page.width) > 1) this.relayout();
    }));
    this._observer.observe(host);
  }

  destroy() {
    window.removeEventListener('scroll', this._update);
    window.removeEventListener('resize', this._update);
    document.removeEventListener('themechange', this._retheme);
    this._observer.disconnect();
    this.host.replaceChildren();
  }

  /* ---------------------------------------------------------------- *
   * What to show
   * ---------------------------------------------------------------- */

  setSong(song, trackIndex = 0) {
    this.song = song;
    this.trackIndex = trackIndex;
    this.selection = null;
    this.hideCursor();
    this.hideCaret();
    this.relayout();
  }

  get track() {
    return this.song ? this.song.tracks[this.trackIndex] : null;
  }

  setTrack(index) {
    const anchor = this._anchor();
    this.trackIndex = index;
    this.relayout();
    this._restore(anchor);
  }

  setZoom(zoom) {
    const next = Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) * 100) / 100;
    if (next === this.zoom) return next;
    const anchor = this._anchor();
    this.zoom = next;
    this.relayout();
    this._restore(anchor);
    return next;
  }

  /** The bar at the top of the window and how far down it is. */
  _anchor() {
    if (!this.page || !this.page.systems.length) return null;
    const top = window.scrollY + this.insets().top - this.top;
    const system = this.page.systems.find((l) => l.y + l.height > top + 10);
    return system && top > 0 ? { mi: system.first, offset: system.y - top } : null;
  }

  _restore(anchor) {
    if (!anchor || !this.page.bars[anchor.mi]) return;
    const system = this.page.systems[this.page.bars[anchor.mi].system];
    window.scrollTo(0, system.y - anchor.offset + this.top - this.insets().top);
  }

  /** Distance of the sheet from the top of the document. */
  get top() {
    return this.host.getBoundingClientRect().top + window.scrollY;
  }

  relayout() {
    const width = this.host.clientWidth;
    for (const canvas of this.lines.values()) this._drop(canvas);
    this.lines.clear();
    this.sounding = '';
    if (!this.song || !this.track || !width) {
      this.page = null;
      this.canvases.style.height = '0px';
      this.hideCursor();
      return;
    }
    this.page = layoutTrack(this.song, this.track, { width, zoom: this.zoom, bare: this.bare });
    this._connect();
    this.style = this._readStyle();
    this.canvases.style.height = `${Math.ceil(this.page.height)}px`;
    this._drawLoop();
    this.sync();
    this.barMark.hidden = true; // its bar has moved: place it again
    if (this.at) this.setCursor(this.at.mi, this.at.tick);
  }

  redraw() {
    if (!this.page) return;
    this.style = this._readStyle();
    for (const [index, canvas] of this.lines) this._paint(index, canvas);
    this.sounding = '';
    if (this.at) this.setCursor(this.at.mi, this.at.tick);
  }

  _readStyle() {
    const css = getComputedStyle(this.host);
    const read = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    return {
      font: read('--sheet-font', 'system-ui, sans-serif'),
      colors: {
        paper: read('--paper', '#fff'),
        ink: read('--ink', '#000'),
        soft: read('--ink-soft', '#444'),
        muted: read('--ink-muted', '#777'),
        stem: read('--stem', '#333'),
        line: read('--staff', '#bbb'),
        bar: read('--barline', '#888'),
      },
    };
  }

  /** Pairs hammer-ons and slides with the notes they lead to. */
  _connect() {
    this.links = new Map();
    if (this.page.mode !== 'tab') return;
    const last = new Map(); // `${voice}:${string}` → { mi, beat, note }
    this.track.measures.forEach((measure, mi) => {
      measure.voices.forEach((voice, v) => {
        for (const beat of voice) {
          for (const note of beat.notes) {
            const key = `${v}:${note.string}`;
            const here = { mi, beat, note };
            const before = last.get(key);
            if (before && before.note.legato) this.links.set(before.note, { to: here, kind: note.fret >= before.note.fret ? 'H' : 'P' });
            else if (before && (before.note.slide === 'shift' || before.note.slide === 'legato')) this.links.set(before.note, { to: here, kind: 'slide' });
            last.set(key, here);
          }
          if (!beat.notes.length) for (const key of [...last.keys()]) if (key.startsWith(`${v}:`)) last.delete(key);
        }
      });
    });
  }

  /* ---------------------------------------------------------------- *
   * Drawing lines
   * ---------------------------------------------------------------- */

  /** Draws the lines that came near the window and recycles the others. */
  sync() {
    if (!this.page) return;
    const from = window.scrollY - this.top - KEEP;
    const to = from + window.innerHeight + 2 * KEEP;
    for (const [index, canvas] of this.lines) {
      const l = this.page.systems[index];
      if (l.y + l.height < from || l.y > to) {
        this._drop(canvas);
        this.lines.delete(index);
      }
    }
    for (const l of this.page.systems) {
      if (l.y + l.height < from || l.y > to || this.lines.has(l.index)) continue;
      const canvas = this.spare.pop() || document.createElement('canvas');
      this.canvases.appendChild(canvas);
      this.lines.set(l.index, canvas);
      this._paint(l.index, canvas);
    }
  }

  _drop(canvas) {
    canvas.remove();
    if (this.spare.length < 10) this.spare.push(canvas);
  }

  _view() {
    return { song: this.song, track: this.track, page: this.page, links: this.links, ...this.style };
  }

  _paint(index, canvas, ratio = Math.min(3, window.devicePixelRatio || 1)) {
    const system = this.page.systems[index];
    const { width } = this.page;
    const height = Math.ceil(system.height);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.style.top = `${system.y}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    new Painter(this._view(), ctx, system).paint();
  }

  /* ---------------------------------------------------------------- *
   * Cursor
   * ---------------------------------------------------------------- */

  /** Marks the moment being played: bar `mi`, `tick` ticks into it. */
  setCursor(mi, tick) {
    const bar = this.page && this.page.bars[mi];
    if (!bar) {
      this.at = { mi, tick };
      this._hideMarks();
      return;
    }
    const system = this.page.systems[bar.system];
    const { s } = this.page;
    const top = system.y + system.staffTop - 9 * s;
    const height = system.staffHeight + 18 * s;
    if (!this.at || this.at.mi !== mi || this.barMark.hidden) {
      place(this.barMark, bar.x, top, bar.width, height);
      this.cursor.style.height = `${height}px`;
    }
    this.at = { mi, tick };
    this.cursor.hidden = false;
    this.cursor.style.transform = `translate3d(${xAtTick(bar, tick)}px, ${top}px, 0)`;
    this._markBeat(bar, system, tick);
  }

  /** Redraws the notes that sound at `tick` inverted, on their own small canvas. */
  _markBeat(bar, system, tick) {
    const beats = [];
    for (const voice of bar.voices) {
      const beat = voice.beats.find((b) => b.start <= tick + 0.5 && tick + 0.5 < b.start + b.ticks);
      if (beat && beat.notes.length) beats.push(beat);
    }
    const key = `${bar.index}:${beats.map((b) => b.start).join(',')}`;
    if (key === this.sounding) return;
    this.sounding = key;
    const canvas = this.beatMark;
    canvas.hidden = !beats.length;
    if (!beats.length) return;
    const { s } = this.page;
    const xs = beats.map((b) => xOfBeat(bar, b));
    const left = Math.min(...xs) - 26 * s;
    const width = Math.max(...xs) - left + 26 * s;
    const topEdge = system.staffTop - 38 * s;
    const height = system.staffHeight + 76 * s;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.style.transform = `translate3d(${left}px, ${system.y + topEdge}px, 0)`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, -left * ratio, -topEdge * ratio);
    new Painter(this._view(), ctx, system).sounding(bar, beats);
  }

  hideCursor() {
    this.at = null;
    this._hideMarks();
  }

  _hideMarks() {
    this.barMark.hidden = true;
    this.cursor.hidden = true;
    this.beatMark.hidden = true;
    this.sounding = '';
  }

  /** The editor's caret: around one string of a beat, or around the whole beat (row null). */
  setCaret(mi, bi, row) {
    const bar = this.page && this.page.bars[mi];
    if (!bar) return this.hideCaret();
    const system = this.page.systems[bar.system];
    const { s, gap } = this.page;
    const beat = this.track.measures[mi].voices[0][bi];
    const x = beat ? xOfBeat(bar, beat) : bar.columns[0].x;
    const top = system.y + system.staffTop;
    if (row === null) place(this.caret, x - 11 * s, top - 26 * s, 22 * s, system.staffHeight + 40 * s);
    else place(this.caret, x - 11 * s, top + (row - 1) * gap - 9.5 * s, 22 * s, 19 * s);
    return undefined;
  }

  hideCaret() {
    this.caret.hidden = true;
  }

  /* ---------------------------------------------------------------- *
   * Loop
   * ---------------------------------------------------------------- */

  /** @param {{ from: number, to: number } | null} selection bars, inclusive */
  setSelection(selection) {
    this.selection = selection;
    this._drawLoop();
  }

  _drawLoop() {
    this.loopLayer.replaceChildren();
    const { selection, page } = this;
    if (!selection || !page || !page.bars[selection.from]) {
      for (const edge of this.edges) edge.hidden = true;
      return;
    }
    const to = Math.min(selection.to, page.bars.length - 1);
    const { s } = page;
    for (let i = page.bars[selection.from].system; i <= page.bars[to].system; i++) {
      const system = page.systems[i];
      const first = page.bars[Math.max(selection.from, system.first)];
      const last = page.bars[Math.min(to, system.last)];
      const part = document.createElement('div');
      place(part, first.x, system.y + system.staffTop - 9 * s, last.x + last.width - first.x, system.staffHeight + 18 * s);
      this.loopLayer.appendChild(part);
    }
    [page.bars[selection.from], page.bars[to]].forEach((bar, i) => {
      const system = page.systems[bar.system];
      place(this.edges[i], (i ? bar.x + bar.width : bar.x) - 14, system.y + system.staffTop - 9 * s, 28, system.staffHeight + 18 * s);
    });
  }

  /* ---------------------------------------------------------------- *
   * Finding places
   * ---------------------------------------------------------------- */

  /**
   * What is under a point of the window.
   * @returns {{ mi, bi, tick, row } | null} bar, beat of the leading voice,
   *   ticks into the bar, and the string (tab) or line position (staff)
   */
  hitTest(clientX, clientY) {
    if (!this.page) return null;
    const box = this.host.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;
    const system = this.page.systems.find((l) => y >= l.y && y < l.y + l.height);
    if (!system) return null;
    let bar = this.page.bars[system.first];
    for (let mi = system.first; mi <= system.last; mi++) if (x >= this.page.bars[mi].x) bar = this.page.bars[mi];
    let column = bar.columns[0];
    for (const c of bar.columns) if (Math.abs(c.x - x) < Math.abs(column.x - x)) column = c;
    const voice = this.track.measures[bar.index].voices[0] || [];
    let bi = 0;
    voice.forEach((beat, i) => {
      if (beat.start <= column.tick) bi = i;
    });
    const rel = (y - system.y - system.staffTop) / this.page.gap;
    const row = this.page.mode === 'tab' ? Math.max(1, Math.min(this.page.lines, Math.round(rel) + 1)) : Math.round(rel * 2);
    return { mi: bar.index, bi, tick: column.tick, row };
  }

  /** Rectangle of a bar's staff in the sheet. */
  barRect(mi) {
    const bar = this.page && this.page.bars[mi];
    if (!bar) return null;
    const system = this.page.systems[bar.system];
    return { x: bar.x, y: system.y + system.staffTop, width: bar.width, height: system.staffHeight };
  }

  /* ---------------------------------------------------------------- *
   * Scrolling
   * ---------------------------------------------------------------- */

  /**
   * Brings a bar's line into comfortable reading position: the line being
   * played near the top with the next ones visible below it.
   */
  scrollToBar(mi, { smooth = true, force = false } = {}) {
    const bar = this.page && this.page.bars[mi];
    if (!bar) return;
    const system = this.page.systems[bar.system];
    const { top, bottom } = this.insets();
    const room = window.innerHeight - top - bottom;
    const y = this.top + system.y - window.scrollY - top;
    let target;
    if (system.height > room) {
      // No room for the whole line (a phone on its side): show the staff.
      const staff = y + system.staffTop;
      const spare = Math.max(0, room - system.staffHeight);
      if (!force && staff >= Math.min(8, spare / 2) && staff + system.staffHeight <= room - Math.min(8, spare / 2)) return;
      target = staff - spare / 2;
    } else {
      const next = this.page.systems[bar.system + 1];
      const wanted = system.height + (next ? Math.min(next.height, room * 0.4) : 0);
      if (!force && y >= -4 && y + Math.min(wanted, room) <= room) return;
      target = y - Math.min(room * 0.12, 56);
    }
    target = Math.max(0, window.scrollY + target);
    if (smooth) this._glide(target);
    else window.scrollTo(0, target);
  }

  _glide(target) {
    this.stopScroll();
    const from = window.scrollY;
    const distance = target - from;
    if (Math.abs(distance) < 2) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(distance) > window.innerHeight * 3) {
      window.scrollTo(0, target);
      return;
    }
    const start = performance.now();
    const length = 420;
    const frame = (now) => {
      const t = Math.min(1, (now - start) / length);
      window.scrollTo(0, from + distance * (1 - (1 - t) ** 3));
      this._scrolling = t < 1 ? requestAnimationFrame(frame) : 0;
    };
    this._scrolling = requestAnimationFrame(frame);
  }

  stopScroll() {
    cancelAnimationFrame(this._scrolling);
    this._scrolling = 0;
  }

  /* ---------------------------------------------------------------- *
   * Paper
   * ---------------------------------------------------------------- */

  /**
   * All lines of the shown part, laid out for A4 in black on white.
   * @returns {HTMLElement} ordinary block elements, so pages break between lines
   */
  forPrint(width = 720) {
    const screen = { page: this.page, style: this.style };
    const sheet = document.createElement('div');
    this.page = layoutTrack(this.song, this.track, { width, zoom: 0.82 });
    this.style = { font: screen.style.font, colors: { paper: '#fff', ink: '#000', soft: '#222', muted: '#666', stem: '#222', line: '#999', bar: '#555' } };
    for (const system of this.page.systems) {
      const canvas = document.createElement('canvas');
      this._paint(system.index, canvas, 3);
      canvas.style.cssText = `display:block;width:${width}px;height:${Math.ceil(system.height)}px;break-inside:avoid`;
      sheet.appendChild(canvas);
    }
    Object.assign(this, screen);
    return sheet;
  }
}

function place(el, x, y, width, height) {
  el.hidden = false;
  el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  el.style.width = `${width}px`;
  el.style.height = `${height}px`;
}
