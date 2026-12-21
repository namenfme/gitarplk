/**
 * Tablature renderer (Canvas 2D).
 *
 * Layout is pure arithmetic over the model: measures get a natural width from
 * their rhythm, are packed greedily into systems (lines) that fill the
 * container width, and each system gets a height from the techniques it has
 * to show. Drawing is virtualised: every system is its own absolutely
 * positioned <canvas> inside a tall "sheet", and only systems near the
 * visible part of the scroll container exist at all (canvases are pooled).
 * Native scrolling therefore stays smooth on weak phones, and a redraw
 * (cursor highlight, selection) touches one small canvas.
 *
 * Three kinds of staff share the layout: tablature for fretted tracks, a
 * five-line percussion staff for drums (noteheads at their kit position) and
 * a five-line staff with a clef for parts written as pitches (keys, voice).
 * Rhythm (stems, beams, rests) is drawn under every staff the same way.
 *
 * The playback cursor and the editor caret are DOM elements moved with
 * transforms, so they animate without repainting anything.
 */

import { bendLabel } from './model.js';
import { drumInfo } from './instruments.js';

const DEFAULT_COLORS = {
  bg: '#151821',
  line: '#3b4252',
  ink: '#e9ecf2',
  muted: '#8b93a7',
  accent: '#ff7a45',
  accentInk: '#1a0f0a',
  select: 'rgba(255, 122, 69, 0.13)',
  technique: '#9fb4ff',
  section: '#ffc061',
};

const DEFAULT_FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const OVERSCAN = 400; // px of systems kept alive above and below the viewport

export class TabRenderer {
  /**
   * @param {HTMLElement} viewport - the scrolling element
   * @param {object} [options]
   * @param {(hit: object, event: PointerEvent) => void} [options.onTap]
   */
  constructor(viewport, options = {}) {
    this.viewport = viewport;
    this.options = options;
    this.song = null;
    this.track = null;
    this.zoom = options.zoom || 1;
    this.systems = [];
    this.measureLayout = []; // per master bar: { system, x, width, beats: [{x, w}] }
    this.links = new Map(); // note → { to: {mi, bi, note} }
    this.highlight = null; // { mi, bi }
    this.selection = null; // { from, to }
    this.pool = [];
    this.live = new Map(); // system index → canvas
    this.width = 0;
    this.dpr = 1;
    this.maxMeasures = options.maxMeasures || Infinity;

    this.sheet = document.createElement('div');
    this.sheet.className = 'tab-sheet';
    this.cursorBar = document.createElement('div');
    this.cursorBar.className = 'tab-cursor-bar';
    this.cursorBeat = document.createElement('div');
    this.cursorBeat.className = 'tab-cursor-beat';
    this.caret = document.createElement('div');
    this.caret.className = 'tab-edit-caret';
    for (const el of [this.cursorBar, this.cursorBeat, this.caret]) {
      el.hidden = true;
      this.sheet.appendChild(el);
    }
    viewport.appendChild(this.sheet);

    this._onScroll = () => this._schedule();
    viewport.addEventListener('scroll', this._onScroll, { passive: true });
    this._resizeObserver = new ResizeObserver(() => {
      if (this.viewport.clientWidth !== this.width) this.relayout();
    });
    this._resizeObserver.observe(viewport);

    this._onPointer = (event) => {
      if (!this.options.onTap || event.button > 0) return;
      const hit = this.hitTest(event.clientX, event.clientY);
      if (hit) this.options.onTap(hit, event);
    };
    this.sheet.addEventListener('click', this._onPointer);

    // Light / dark switch: the palette comes from CSS variables, so redraw.
    this._onTheme = () => requestAnimationFrame(() => this.relayout());
    document.addEventListener('themechange', this._onTheme);
  }

  destroy() {
    this.viewport.removeEventListener('scroll', this._onScroll);
    document.removeEventListener('themechange', this._onTheme);
    this._resizeObserver.disconnect();
    this.sheet.remove();
  }

  /* ---------------------------------------------------------------- *
   * Public API
   * ---------------------------------------------------------------- */

  setSong(song, trackIndex = 0) {
    this.song = song;
    this.track = song ? song.tracks[trackIndex] : null;
    this._updateMode();
    this.highlight = null;
    this.selection = null;
    this._computeLinks();
    this.relayout();
  }

  setTrack(trackIndex) {
    this.track = this.song.tracks[trackIndex];
    this._updateMode();
    this._computeLinks();
    this.relayout();
  }

  /** 'tab' | 'drums' | 'notation' for the shown track. */
  _updateMode() {
    const t = this.track;
    this.mode = !t ? 'tab' : t.isPercussion ? 'drums' : t.strings && t.strings.length ? 'tab' : 'notation';
    this.clef = 'treble';
    if (this.mode === 'notation') {
      const pitches = [];
      for (const m of t.measures) for (const v of m.voices) for (const b of v) for (const n of b.notes) if (n.pitch !== undefined) pitches.push(n.pitch);
      pitches.sort((a, b) => a - b);
      if (pitches.length && pitches[Math.floor(pitches.length / 2)] < 57) this.clef = 'bass';
    }
  }

  /** Staff position (half-steps below the top line) of a note on a five-line staff. */
  notePosition(note) {
    if (this.mode === 'drums') return drumInfo(note.drum).line;
    return pitchPosition(note.pitch, this.clef).position;
  }

  setZoom(zoom) {
    const clamped = Math.min(2.2, Math.max(0.5, zoom));
    if (Math.abs(clamped - this.zoom) < 0.001) return this.zoom;
    // Keep the measure at the top of the view in place across the relayout.
    const anchor = this.measureAtY(this.viewport.scrollTop);
    this.zoom = clamped;
    this.relayout();
    if (anchor !== null) {
      const sys = this.systems[this.measureLayout[anchor].system];
      if (sys) this.viewport.scrollTop = sys.y;
    }
    return this.zoom;
  }

  /** Highlights the notes of a beat and positions the playback cursor. */
  setCursor(mi, bi, fraction = 0) {
    if (!this.track || mi === null || mi === undefined || !this.measureLayout[mi]) {
      this.cursorBar.hidden = true;
      this.cursorBeat.hidden = true;
      this._setHighlight(null);
      return null;
    }
    const m = this.measureLayout[mi];
    const sys = this.systems[m.system];
    const beats = m.beats;
    let x;
    if (beats.length && bi >= 0 && bi < beats.length) {
      const cur = beats[bi];
      const nextX = bi + 1 < beats.length ? beats[bi + 1].x : m.x + m.width - 6 * this.s;
      x = cur.x + (nextX - cur.x) * Math.min(1, Math.max(0, fraction));
    } else {
      x = m.x + 12 * this.s + (m.width - 18 * this.s) * fraction;
    }
    const top = sys.y + sys.staffTop - 8 * this.s;
    const height = sys.staffHeight + 16 * this.s;
    this.cursorBar.hidden = false;
    this.cursorBar.style.transform = `translate(${m.x}px, ${top}px)`;
    this.cursorBar.style.width = `${m.width}px`;
    this.cursorBar.style.height = `${height}px`;
    this.cursorBeat.hidden = false;
    this.cursorBeat.style.transform = `translate(${x - 1}px, ${top}px)`;
    this.cursorBeat.style.height = `${height}px`;
    this._setHighlight(bi >= 0 ? { mi, bi } : null);
    return { x, y: sys.y, height: sys.height, system: m.system };
  }

  hideCursor() {
    this.setCursor(null);
  }

  /** Editor caret around one string position of a beat. */
  setCaret(mi, bi, string) {
    const m = this.measureLayout[mi];
    if (!m) {
      this.caret.hidden = true;
      return null;
    }
    const sys = this.systems[m.system];
    const x = m.beats[bi] ? m.beats[bi].x : m.x + 14 * this.s;
    const y = sys.y + sys.staffTop + (string - 1) * this.lineGap;
    const w = 20 * this.s;
    const h = 14 * this.s;
    this.caret.hidden = false;
    this.caret.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px)`;
    this.caret.style.width = `${w}px`;
    this.caret.style.height = `${h}px`;
    return { x, y, system: m.system };
  }

  hideCaret() {
    this.caret.hidden = true;
  }

  setSelection(selection) {
    this.selection = selection && selection.from <= selection.to ? selection : null;
    this._redrawAll();
  }

  /** Scrolls so a system is comfortably in view; smooth unless told not to. */
  scrollToMeasure(mi, { smooth = true, force = false } = {}) {
    const m = this.measureLayout[mi];
    if (!m) return;
    const sys = this.systems[m.system];
    const vp = this.viewport;
    const top = vp.scrollTop;
    const bottom = top + vp.clientHeight;
    const margin = Math.min(80, vp.clientHeight * 0.15);
    if (!force && sys.y >= top + 4 && sys.y + sys.height <= bottom - margin) return;
    // Put the playing system about a fifth of the way down the viewport, so
    // the next line is already visible underneath.
    const target = Math.max(0, sys.y - Math.min(vp.clientHeight * 0.2, 60));
    if (smooth && 'scrollBehavior' in document.documentElement.style) {
      vp.scrollTo({ top: target, behavior: 'smooth' });
    } else {
      vp.scrollTop = target;
    }
  }

  /** Which measure sits at a content y offset (used to anchor zoom). */
  measureAtY(y) {
    const sys = this.systems.find((s) => y < s.y + s.height) || this.systems[this.systems.length - 1];
    return sys ? sys.first : null;
  }

  /**
   * Maps a pointer position to { mi, bi, string, systemIndex }.
   * bi is the nearest beat of voice 0 (or -1 in an empty measure).
   */
  hitTest(clientX, clientY) {
    const rect = this.sheet.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const sysIndex = this.systems.findIndex((s) => y >= s.y && y < s.y + s.height);
    if (sysIndex < 0) return null;
    const sys = this.systems[sysIndex];
    let mi = sys.first;
    for (let i = sys.first; i <= sys.last; i++) {
      const m = this.measureLayout[i];
      if (x >= m.x) mi = i;
    }
    const m = this.measureLayout[mi];
    let bi = -1;
    let best = Infinity;
    m.beats.forEach((b, i) => {
      const d = Math.abs(b.x - x);
      if (d < best) {
        best = d;
        bi = i;
      }
    });
    const stringCount = this.track.strings.length;
    const rel = (y - sys.y - sys.staffTop) / this.lineGap;
    const string = stringCount ? Math.min(stringCount, Math.max(1, Math.round(rel) + 1)) : undefined;
    return { mi, bi, string, systemIndex: sysIndex, x, y };
  }

  /** Content-space rectangle of a measure's staff. */
  measureRect(mi) {
    const m = this.measureLayout[mi];
    if (!m) return null;
    const sys = this.systems[m.system];
    return { x: m.x, y: sys.y + sys.staffTop, width: m.width, height: sys.staffHeight };
  }

  get visibleMeasureCount() {
    return this.measureLayout.length;
  }

  /* ---------------------------------------------------------------- *
   * Layout
   * ---------------------------------------------------------------- */

  get s() {
    return this.zoom;
  }

  get lineGap() {
    return (this.mode === 'tab' || !this.mode ? 12 : 9) * this.zoom;
  }

  relayout() {
    this.width = this.viewport.clientWidth;
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.colors = this._readColors();
    this.fontFamily = getComputedStyle(this.viewport).getPropertyValue('--tab-font').trim() || DEFAULT_FONT;
    for (const canvas of this.live.values()) this._release(canvas);
    this.live.clear();
    if (!this.song || !this.track || !this.width) {
      this.systems = [];
      this.measureLayout = [];
      this.sheet.style.height = '0px';
      return;
    }

    const s = this.s;
    const usable = Math.max(120, this.width - 2 * this.margin);
    const gutter = 30 * s;
    const count = Math.min(this.song.masterBars.length, this.maxMeasures);

    const natural = [];
    for (let mi = 0; mi < count; mi++) natural.push(this._measureNatural(mi));

    // Greedy line breaking.
    const systems = [];
    let current = null;
    for (let mi = 0; mi < count; mi++) {
      const w = natural[mi].width;
      if (!current || (current.natural + w > usable - gutter && current.last >= current.first)) {
        current = { first: mi, last: mi - 1, natural: 0 };
        systems.push(current);
      }
      current.last = mi;
      current.natural += w;
    }

    this.measureLayout = new Array(count);
    let y = 6 * s;
    systems.forEach((sys, index) => {
      const isLast = index === systems.length - 1;
      let stretch = (usable - gutter) / sys.natural;
      if (isLast && stretch > 1.35) stretch = 1.15;
      stretch = Math.max(stretch, 0.5);
      let x = this.margin + gutter;
      for (let mi = sys.first; mi <= sys.last; mi++) {
        const nat = natural[mi];
        const width = nat.width * stretch;
        const extra = width - nat.width;
        const beatSpace = nat.beatsWidth || 1;
        let bx = x + nat.lead;
        const beats = nat.beats.map((bw) => {
          const scaled = bw + extra * (bw / beatSpace);
          const pos = { x: bx + Math.min(11 * s, scaled * 0.42), w: scaled };
          bx += scaled;
          return pos;
        });
        this.measureLayout[mi] = { system: index, x, width, beats };
        x += width;
      }
      Object.assign(sys, this._systemMetrics(sys));
      sys.y = y;
      sys.index = index;
      y += sys.height;
    });

    this.systems = systems;
    this.sheet.style.height = `${Math.ceil(y + 10 * s)}px`;
    this._schedule(true);
  }

  get margin() {
    return Math.max(8, Math.min(20, this.width * 0.02));
  }

  _measureNatural(mi) {
    const s = this.s;
    const mb = this.song.masterBars[mi];
    const prev = this.song.masterBars[mi - 1];
    const measure = this.track.measures[mi];
    const voice = (measure && measure.voices[0]) || [];
    let lead = 10 * s;
    if (!prev || prev.timeSignature[0] !== mb.timeSignature[0] || prev.timeSignature[1] !== mb.timeSignature[1]) lead += 20 * s;
    if (mb.repeatStart) lead += 10 * s;
    const tail = (mb.repeatCount > 1 ? 12 : 4) * s;
    const beats = voice.map((beat) => {
      let w = s * (15 + 21 * Math.sqrt(beat.ticks / 960));
      if (this.mode === 'notation' && beat.notes.some((n) => pitchPosition(n.pitch, this.clef).sharp)) w += 7 * s;
      if (beat.notes.some((n) => n.fret >= 10 || n.harmonic)) w += 5 * s;
      if (beat.notes.some((n) => n.bend)) w += 10 * s;
      if (beat.notes.some((n) => n.grace)) w += 12 * s;
      if (beat.notes.some((n) => n.tie || n.ghost)) w += 6 * s;
      return w;
    });
    const beatsWidth = beats.reduce((a, b) => a + b, 0) || 50 * s;
    return { lead, tail, beats, beatsWidth, width: lead + beatsWidth + tail };
  }

  /** Vertical metrics of a system: only the lanes it needs. */
  _systemMetrics(sys) {
    const s = this.s;
    const lanes = { section: false, ending: false, text: false, bend: false, harmonic: false, pm: false, letRing: false, vibrato: false };
    for (let mi = sys.first; mi <= sys.last; mi++) {
      const mb = this.song.masterBars[mi];
      if (mb.section) lanes.section = true;
      if (mb.alternateEndings) lanes.ending = true;
      for (const voice of this.track.measures[mi].voices) {
        for (const beat of voice) {
          if (beat.text) lanes.text = true;
          for (const n of beat.notes) {
            if (n.bend) lanes.bend = true;
            if (n.harmonic && n.harmonic !== 'natural') lanes.harmonic = true;
            if (n.palmMute) lanes.pm = true;
            if (n.letRing) lanes.letRing = true;
            if (n.vibrato || beat.vibrato) lanes.vibrato = true;
          }
        }
      }
    }
    const laneY = {};
    let y = 14 * s; // measure numbers
    const order = [['section', 16], ['ending', 15], ['text', 13], ['harmonic', 12], ['letRing', 12], ['pm', 12], ['vibrato', 10], ['bend', 26]];
    for (const [name, h] of order) {
      if (lanes[name]) {
        laneY[name] = y;
        y += h * s;
      }
    }
    if (this.mode !== 'tab') {
      // Five lines; room above and below for cymbals and ledger lines.
      let top = 0;
      let bottom = 8;
      for (let mi = sys.first; mi <= sys.last; mi++) {
        for (const voice of this.track.measures[mi].voices) {
          for (const beat of voice) {
            for (const n of beat.notes) {
              const pos = this.notePosition(n);
              top = Math.min(top, pos);
              bottom = Math.max(bottom, pos);
            }
          }
        }
      }
      const half = this.lineGap / 2;
      const staffTop = y + 8 * s + Math.max(0, -top + 1) * half;
      const staffHeight = 4 * this.lineGap;
      const rhythmTop = staffTop + Math.max(staffHeight, bottom * half) + 9 * s;
      return { laneY, staffTop, staffHeight, rhythmTop, height: rhythmTop + 30 * s + 14 * s, notesTop: top, notesBottom: bottom };
    }
    const staffTop = y + 6 * s;
    const staffHeight = (this.track.strings.length - 1) * this.lineGap;
    const rhythmTop = staffTop + staffHeight + 7 * s;
    const height = rhythmTop + 30 * s + 14 * s;
    return { laneY, staffTop, staffHeight, rhythmTop, height };
  }

  /** Pairs each legato / slide origin with the note it travels to. */
  _computeLinks() {
    this.links = new Map();
    if (!this.track || this.mode !== 'tab') return;
    const last = new Map();
    this.track.measures.forEach((measure, mi) => {
      (measure.voices[0] || []).forEach((beat, bi) => {
        if (!beat.notes.length) last.clear();
        for (const note of beat.notes) {
          const prev = last.get(note.string);
          if (prev && prev.note.target !== undefined) this.links.set(prev.note, { from: prev, to: { mi, bi, note } });
          if (note.tie && prev) this.links.set(note, { tieFrom: prev, from: prev, to: { mi, bi, note } });
          last.set(note.string, { mi, bi, note });
        }
      });
    });
  }

  /* ---------------------------------------------------------------- *
   * Virtualised drawing
   * ---------------------------------------------------------------- */

  _schedule(immediate) {
    if (immediate) {
      this._sync();
      return;
    }
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this._sync();
    });
  }

  /** Creates canvases for systems in (or near) view and recycles the rest. */
  _sync() {
    const top = this.viewport.scrollTop - OVERSCAN;
    const bottom = this.viewport.scrollTop + this.viewport.clientHeight + OVERSCAN;
    const wanted = new Set();
    for (const sys of this.systems) {
      if (sys.y + sys.height >= top && sys.y <= bottom) wanted.add(sys.index);
    }
    for (const [index, canvas] of this.live) {
      if (!wanted.has(index)) {
        this._release(canvas);
        this.live.delete(index);
      }
    }
    for (const index of wanted) {
      if (!this.live.has(index)) {
        const canvas = this._acquire();
        this.live.set(index, canvas);
        this._drawSystem(index, canvas);
      }
    }
  }

  get liveSystemCount() {
    return this.live.size;
  }

  _acquire() {
    const canvas = this.pool.pop() || document.createElement('canvas');
    canvas.className = 'tab-system';
    this.sheet.insertBefore(canvas, this.cursorBar);
    return canvas;
  }

  _release(canvas) {
    canvas.remove();
    if (this.pool.length < 12) this.pool.push(canvas);
  }

  _redrawAll() {
    for (const [index, canvas] of this.live) this._drawSystem(index, canvas);
  }

  _redrawMeasure(mi) {
    const m = this.measureLayout[mi];
    if (!m) return;
    const canvas = this.live.get(m.system);
    if (canvas) this._drawSystem(m.system, canvas);
  }

  _setHighlight(next) {
    const prev = this.highlight;
    if (prev && next && prev.mi === next.mi && prev.bi === next.bi) return;
    this.highlight = next;
    const systems = new Set();
    if (prev && this.measureLayout[prev.mi]) systems.add(this.measureLayout[prev.mi].system);
    if (next && this.measureLayout[next.mi]) systems.add(this.measureLayout[next.mi].system);
    for (const index of systems) {
      const canvas = this.live.get(index);
      if (canvas) this._drawSystem(index, canvas);
    }
  }

  _readColors() {
    const style = getComputedStyle(this.viewport);
    const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
    return {
      bg: read('--tab-bg', DEFAULT_COLORS.bg),
      line: read('--tab-line', DEFAULT_COLORS.line),
      ink: read('--tab-ink', DEFAULT_COLORS.ink),
      muted: read('--tab-muted', DEFAULT_COLORS.muted),
      accent: read('--tab-accent', DEFAULT_COLORS.accent),
      accentInk: read('--tab-accent-ink', DEFAULT_COLORS.accentInk),
      select: read('--tab-select', DEFAULT_COLORS.select),
      technique: read('--tab-technique', DEFAULT_COLORS.technique),
      section: read('--tab-section', DEFAULT_COLORS.section),
    };
  }

  _drawSystem(index, canvas) {
    const sys = this.systems[index];
    const { dpr, width } = this;
    const pxW = Math.round(width * dpr);
    const pxH = Math.round(sys.height * dpr);
    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${sys.height}px`;
    canvas.style.transform = `translateY(${sys.y}px)`;
    canvas.dataset.system = String(index);

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, sys.height);
    new SystemPainter(this, ctx, sys).paint();
  }
}

/* ================================================================== *
 * Painting one system
 * ================================================================== */

class SystemPainter {
  constructor(renderer, ctx, sys) {
    this.r = renderer;
    this.ctx = ctx;
    this.sys = sys;
    this.s = renderer.s;
    this.c = renderer.colors;
    this.track = renderer.track;
    this.song = renderer.song;
    this.gap = renderer.lineGap;
  }

  stringY(string) {
    return this.sys.staffTop + (string - 1) * this.gap;
  }

  /** y of a five-line staff position (half-steps below the top line). */
  posY(position) {
    return this.sys.staffTop + (position * this.gap) / 2;
  }

  font(size, weight = 600) {
    return `${weight} ${Math.round(size * this.s * 10) / 10}px ${this.r.fontFamily || DEFAULT_FONT}`;
  }

  paint() {
    const { ctx, sys, r } = this;
    const firstX = r.measureLayout[sys.first].x;
    const lastM = r.measureLayout[sys.last];
    const endX = lastM.x + lastM.width;

    this.paintSelection();
    this.paintStaffLines(firstX, endX);
    this.paintTuning(firstX);
    for (let mi = sys.first; mi <= sys.last; mi++) this.paintMeasure(mi);
    this.paintTechniqueRuns();
    ctx.globalAlpha = 1;
  }

  paintSelection() {
    const sel = this.r.selection;
    if (!sel) return;
    const { ctx, sys } = this;
    ctx.fillStyle = this.c.select;
    for (let mi = Math.max(sel.from, sys.first); mi <= Math.min(sel.to, sys.last); mi++) {
      const m = this.r.measureLayout[mi];
      ctx.fillRect(m.x, sys.staffTop - 10 * this.s, m.width, sys.staffHeight + 20 * this.s);
    }
  }

  paintStaffLines(x0, x1) {
    const { ctx } = this;
    ctx.strokeStyle = this.c.line;
    ctx.lineWidth = Math.max(1, 0.9 * this.s);
    ctx.beginPath();
    const lines = this.r.mode === 'tab' ? this.track.strings.length : 5;
    for (let i = 1; i <= lines; i++) {
      const y = Math.round(this.stringY(i)) + 0.5;
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.stroke();
  }

  paintTuning(firstX) {
    const { ctx } = this;
    if (this.r.mode === 'drums') {
      // Percussion clef: two thick bars across the middle of the staff.
      ctx.fillStyle = this.c.ink;
      const x = firstX - 19 * this.s;
      for (const dx of [0, 5]) ctx.fillRect(x + dx * this.s, this.posY(2), 2.6 * this.s, this.posY(6) - this.posY(2));
      return;
    }
    if (this.r.mode === 'notation') {
      this.paintClef(firstX - 17 * this.s);
      return;
    }
    ctx.fillStyle = this.c.muted;
    ctx.font = this.font(8.5, 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const x = firstX - 15 * this.s;
    this.track.strings.forEach((pitch, i) => {
      ctx.fillText(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][((pitch % 12) + 12) % 12], x, this.stringY(i + 1));
    });
  }

  paintMeasure(mi) {
    const { ctx, sys, s, c } = this;
    const m = this.r.measureLayout[mi];
    const mb = this.song.masterBars[mi];
    const prev = this.song.masterBars[mi - 1];
    const top = sys.staffTop;
    const bottom = sys.staffTop + sys.staffHeight;
    const measure = this.track.measures[mi];

    // Bar lines
    ctx.strokeStyle = c.muted;
    ctx.lineWidth = Math.max(1, s);
    ctx.beginPath();
    const right = Math.round(m.x + m.width) - 0.5;
    ctx.moveTo(right, top);
    ctx.lineTo(right, bottom);
    if (mi === sys.first) {
      ctx.moveTo(Math.round(m.x) + 0.5, top);
      ctx.lineTo(Math.round(m.x) + 0.5, bottom);
    }
    ctx.stroke();

    // Measure number
    ctx.fillStyle = c.muted;
    ctx.font = this.font(8, 500);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(String(mi + 1), m.x + 2 * s, 11 * s);

    // Repeats
    const midY = (top + bottom) / 2;
    if (mb.repeatStart) {
      ctx.fillStyle = c.ink;
      ctx.fillRect(m.x + 1 * s, top, 3 * s, bottom - top);
      ctx.fillRect(m.x + 6 * s, top, 1.2 * s, bottom - top);
      this.dot(m.x + 10 * s, midY - this.gap / 2);
      this.dot(m.x + 10 * s, midY + this.gap / 2);
    }
    if (mb.repeatCount > 1) {
      const x = m.x + m.width;
      ctx.fillStyle = c.ink;
      ctx.fillRect(x - 4 * s, top, 3 * s, bottom - top);
      ctx.fillRect(x - 7.5 * s, top, 1.2 * s, bottom - top);
      this.dot(x - 11 * s, midY - this.gap / 2);
      this.dot(x - 11 * s, midY + this.gap / 2);
      ctx.font = this.font(9, 700);
      ctx.textAlign = 'right';
      ctx.fillText(`×${mb.repeatCount}`, x - 2 * s, top - 4 * s);
    }

    // Time signature
    if (!prev || prev.timeSignature[0] !== mb.timeSignature[0] || prev.timeSignature[1] !== mb.timeSignature[1]) {
      const x = m.x + (mb.repeatStart ? 22 : 12) * s;
      const size = Math.max(10, (sys.staffHeight / 2) * 0.95 / s);
      ctx.fillStyle = c.ink;
      ctx.font = this.font(size, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      this.knockout(x, top + sys.staffHeight * 0.27, size * s * 0.8, size * s * 0.9);
      this.knockout(x, top + sys.staffHeight * 0.73, size * s * 0.8, size * s * 0.9);
      ctx.fillStyle = c.ink;
      ctx.fillText(String(mb.timeSignature[0]), x, top + sys.staffHeight * 0.27);
      ctx.fillText(String(mb.timeSignature[1]), x, top + sys.staffHeight * 0.73);
    }

    // Section and alternate endings
    if (mb.section && sys.laneY.section !== undefined) {
      ctx.fillStyle = c.section;
      ctx.font = this.font(10, 800);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(mb.section, m.x + 2 * s, sys.laneY.section);
    }
    if (mb.alternateEndings && sys.laneY.ending !== undefined) {
      const y = sys.laneY.ending + 3 * s;
      ctx.strokeStyle = c.ink;
      ctx.lineWidth = s;
      ctx.beginPath();
      ctx.moveTo(m.x + 2 * s, y + 10 * s);
      ctx.lineTo(m.x + 2 * s, y);
      ctx.lineTo(m.x + m.width - 4 * s, y);
      ctx.stroke();
      const nums = [];
      for (let b = 0; b < 8; b++) if (mb.alternateEndings & (1 << b)) nums.push(`${b + 1}.`);
      ctx.fillStyle = c.ink;
      ctx.font = this.font(9, 700);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(nums.join(' '), m.x + 5 * s, y + 2 * s);
    }

    // Notes of every voice; rhythm of voice 0
    const notation = this.r.mode !== 'tab';
    measure.voices.forEach((voice, v) => {
      voice.forEach((beat, bi) => {
        const pos = this.beatX(mi, bi, v);
        if (pos === null) return;
        const highlighted = v === 0 && this.r.highlight && this.r.highlight.mi === mi && this.r.highlight.bi === bi;
        if (notation) this.paintNoteheads(beat, pos, highlighted, v);
        else this.paintBeat(mi, bi, beat, pos, highlighted, v);
      });
    });
    this.paintRhythm(mi, measure.voices[0] || []);
  }

  /** x of a beat; voice 1+ beats are positioned by their tick. */
  beatX(mi, bi, voiceIndex = 0) {
    const m = this.r.measureLayout[mi];
    if (voiceIndex === 0) return m.beats[bi] ? m.beats[bi].x : null;
    const voice0 = this.track.measures[mi].voices[0] || [];
    const beat = this.track.measures[mi].voices[voiceIndex][bi];
    let best = null;
    voice0.forEach((b, i) => {
      if (b.start <= beat.start) best = i;
    });
    if (best === null) return m.beats[0] ? m.beats[0].x : m.x + 14 * this.s;
    const b0 = voice0[best];
    const frac = b0.ticks ? (beat.start - b0.start) / b0.ticks : 0;
    const nextX = m.beats[best + 1] ? m.beats[best + 1].x : m.x + m.width - 6 * this.s;
    return m.beats[best].x + (nextX - m.beats[best].x) * frac;
  }

  knockout(x, y, w, h) {
    this.ctx.clearRect(x - w / 2, y - h / 2, w, h);
  }

  dot(x, y, radius = 1.7) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, radius * this.s, 0, Math.PI * 2);
    ctx.fill();
  }

  noteLabel(note) {
    if (note.dead) return 'x';
    let label = String(note.fret);
    if (note.harmonic === 'natural') label = `<${note.harmonicFret ?? note.fret}>`;
    if (note.tie || note.ghost) label = `(${label})`;
    return label;
  }

  paintBeat(mi, bi, beat, x, highlighted, voiceIndex) {
    const { ctx, s, c, sys } = this;
    ctx.font = this.font(11, 650);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const note of beat.notes) {
      const y = this.stringY(note.string);
      const label = this.noteLabel(note);
      const w = ctx.measureText(label).width + 4 * s;
      const h = 11 * s;
      if (highlighted) {
        ctx.fillStyle = c.accent;
        roundRect(ctx, x - w / 2 - 1 * s, y - h / 2 - 1 * s, w + 2 * s, h + 2 * s, 3 * s);
        ctx.fill();
        ctx.fillStyle = c.accentInk;
      } else {
        this.knockout(x, y, w, h);
        ctx.fillStyle = note.tie ? c.muted : voiceIndex > 0 ? c.technique : c.ink;
      }
      ctx.fillText(label, x, y + 0.5 * s);

      if (note.grace) this.paintGrace(note, x, y);
      if (note.slide) this.paintSlideMark(mi, bi, note, x, y);
      if (note.bend && sys.laneY.bend !== undefined) this.paintBend(note, x, y, mi, bi);
      if (note.accent) {
        ctx.strokeStyle = c.ink;
        ctx.lineWidth = s;
        const ay = sys.staffTop - 5 * s;
        ctx.beginPath();
        ctx.moveTo(x - 3 * s, ay - 2.5 * s);
        ctx.lineTo(x + 3 * s, ay);
        ctx.lineTo(x - 3 * s, ay + 2.5 * s);
        ctx.stroke();
      }
      const link = this.r.links.get(note);
      if (link && !link.tieFrom && note.legato) this.paintArc(link, note.legatoKind || 'H');
      if (link && link.tieFrom === undefined && note.slide === 'legato' && !note.legato) this.paintArc(link, '');
      ctx.font = this.font(11, 650);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
    }

    if (beat.text && sys.laneY.text !== undefined) {
      ctx.fillStyle = c.muted;
      ctx.font = this.font(9, 500);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(beat.text, x - 4 * s, sys.laneY.text);
    }
  }

  paintGrace(note, x, y) {
    const { ctx, s, c } = this;
    ctx.save();
    ctx.font = this.font(7.5, 600);
    const gx = x - 13 * s;
    this.knockout(gx, y, 8 * s, 8 * s);
    ctx.fillStyle = c.muted;
    ctx.fillText(String(note.grace.fret), gx, y);
    ctx.strokeStyle = c.muted;
    ctx.lineWidth = 0.8 * s;
    ctx.beginPath();
    ctx.moveTo(gx + 3 * s, y - 5 * s);
    ctx.quadraticCurveTo(gx + 6 * s, y - 9 * s, x - 3 * s, y - 6 * s);
    ctx.stroke();
    ctx.restore();
  }

  paintSlideMark(mi, bi, note, x, y) {
    const { ctx, s, c } = this;
    ctx.strokeStyle = c.technique;
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    const d = 3 * s;
    if (note.slide === 'in-below') {
      ctx.moveTo(x - 15 * s, y + d);
      ctx.lineTo(x - 7 * s, y - d);
    } else if (note.slide === 'in-above') {
      ctx.moveTo(x - 15 * s, y - d);
      ctx.lineTo(x - 7 * s, y + d);
    } else if (note.slide === 'out-up') {
      ctx.moveTo(x + 7 * s, y + d);
      ctx.lineTo(x + 15 * s, y - d);
    } else if (note.slide === 'out-down') {
      ctx.moveTo(x + 7 * s, y - d);
      ctx.lineTo(x + 15 * s, y + d);
    } else {
      const link = this.r.links.get(note);
      if (!link) return;
      const to = this.r.measureLayout[link.to.mi];
      const sameSystem = to && to.system === this.sys.index;
      const x2 = sameSystem ? to.beats[link.to.bi].x : this.r.measureLayout[this.sys.last].x + this.r.measureLayout[this.sys.last].width;
      const up = link.to.note.fret > note.fret;
      ctx.moveTo(x + 7 * s, up ? y + d : y - d);
      ctx.lineTo(x2 - 7 * s, up ? y - d : y + d);
    }
    ctx.stroke();
  }

  paintArc(link, label) {
    const { ctx, s, c } = this;
    const from = link.from;
    const fromM = this.r.measureLayout[from.mi];
    const toM = this.r.measureLayout[link.to.mi];
    if (!fromM || fromM.system !== this.sys.index) return;
    const x1 = fromM.beats[from.bi].x;
    const sameSystem = toM && toM.system === this.sys.index;
    const lastM = this.r.measureLayout[this.sys.last];
    const x2 = sameSystem ? toM.beats[link.to.bi].x : lastM.x + lastM.width;
    const y = this.stringY(from.note.string) - 6.5 * s;
    const lift = Math.min(5 * s, 2.5 * s + (x2 - x1) * 0.05);
    ctx.strokeStyle = c.technique;
    ctx.lineWidth = 1.1 * s;
    ctx.beginPath();
    ctx.moveTo(x1 + 2 * s, y);
    ctx.quadraticCurveTo((x1 + x2) / 2, y - lift * 2, x2 - 2 * s, y);
    ctx.stroke();
    if (label) {
      ctx.fillStyle = c.technique;
      ctx.font = this.font(7.5, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(label, (x1 + x2) / 2, y - lift - 0.5 * s);
    }
  }

  paintBend(note, x, y) {
    const { ctx, s, c, sys } = this;
    const points = note.bend.points;
    const max = Math.max(...points.map((p) => p.value));
    const first = points[0].value;
    const last = points[points.length - 1].value;
    const topY = sys.laneY.bend + 9 * s;
    const startX = x + 6 * s;
    ctx.strokeStyle = c.technique;
    ctx.fillStyle = c.technique;
    ctx.lineWidth = 1.2 * s;
    ctx.font = this.font(8, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    const arrow = (ax, ay, dir) => {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - 2.6 * s, ay + 4.5 * s * dir);
      ctx.lineTo(ax + 2.6 * s, ay + 4.5 * s * dir);
      ctx.closePath();
      ctx.fill();
    };

    if (first > 0) {
      // Pre-bend: straight up from the note.
      ctx.beginPath();
      ctx.moveTo(x, y - 6 * s);
      ctx.lineTo(x, topY + 4 * s);
      ctx.stroke();
      arrow(x, topY, 1);
      ctx.fillText(bendLabel(first), x, topY - 1 * s);
      if (last < first) {
        ctx.beginPath();
        ctx.moveTo(x + 3 * s, topY + 2 * s);
        ctx.quadraticCurveTo(x + 12 * s, topY, x + 14 * s, y - 8 * s);
        ctx.stroke();
        arrow(x + 14 * s, y - 4 * s, -1);
      }
      return;
    }
    const peakX = startX + 10 * s;
    ctx.beginPath();
    ctx.moveTo(startX - 3 * s, y);
    ctx.quadraticCurveTo(peakX, y, peakX, topY + 4 * s);
    ctx.stroke();
    arrow(peakX, topY, 1);
    ctx.fillText(bendLabel(max), peakX, topY - 1 * s);
    if (last < max - 0.01) {
      ctx.beginPath();
      ctx.moveTo(peakX + 1 * s, topY + 3 * s);
      ctx.quadraticCurveTo(peakX + 9 * s, topY + 3 * s, peakX + 10 * s, y - 8 * s);
      ctx.stroke();
      arrow(peakX + 10 * s, y - 4 * s, -1);
    }
  }

  /* ---------------- Five-line staff (drums, pitched parts) ---------------- */

  paintNoteheads(beat, x, highlighted, voiceIndex) {
    const { ctx, s, c, sys } = this;
    const half = this.gap / 2;
    const color = highlighted ? c.accent : voiceIndex > 0 ? c.technique : c.ink;
    const hollow = beat.duration <= 2;
    let lowest = -Infinity;
    // Two notes a step apart cannot share a column: the lower one shifts right.
    const placed = [];
    for (const note of beat.notes) {
      const pos = this.r.notePosition(note);
      const clash = placed.some((p) => Math.abs(p - pos) === 1);
      placed.push(pos);
      const nx = clash ? x + this.gap * 1.05 : x;
      const y = this.posY(pos);
      lowest = Math.max(lowest, y);

      // Ledger lines above and below the staff.
      ctx.strokeStyle = c.line;
      ctx.lineWidth = Math.max(1, 0.9 * s);
      ctx.beginPath();
      for (let p = -2; p >= pos; p -= 2) {
        ctx.moveTo(nx - half * 1.7, this.posY(p));
        ctx.lineTo(nx + half * 1.7, this.posY(p));
      }
      for (let p = 10; p <= pos; p += 2) {
        ctx.moveTo(nx - half * 1.7, this.posY(p));
        ctx.lineTo(nx + half * 1.7, this.posY(p));
      }
      ctx.stroke();

      if (highlighted) {
        ctx.fillStyle = c.select;
        ctx.beginPath();
        ctx.arc(nx, y, half * 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
      const head = this.r.mode === 'drums' ? drumInfo(note.drum).head : 'o';
      this.paintHead(head, nx, y, half, color, hollow, note.ghost);
      if (this.r.mode === 'notation' && pitchPosition(note.pitch, this.r.clef).sharp) {
        ctx.fillStyle = color;
        ctx.font = this.font(10, 600);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('\u266F', nx - half * 2.6, y);
      }
      if (note.accent) {
        ctx.strokeStyle = color;
        ctx.lineWidth = s;
        const ay = Math.min(this.posY(Math.min(-1, sys.notesTop ?? 0)) - 6 * s, y - 8 * s);
        ctx.beginPath();
        ctx.moveTo(x - 3 * s, ay - 2.5 * s);
        ctx.lineTo(x + 3 * s, ay);
        ctx.lineTo(x - 3 * s, ay + 2.5 * s);
        ctx.stroke();
      }
    }
    // Stem from the lowest notehead down into the rhythm row.
    if (beat.notes.length && beat.duration > 1 && voiceIndex === 0) {
      ctx.strokeStyle = c.muted;
      ctx.lineWidth = Math.max(1, 1.1 * s);
      ctx.beginPath();
      ctx.moveTo(x, lowest + half * 0.6);
      ctx.lineTo(x, sys.rhythmTop);
      ctx.stroke();
    }
    if (beat.text && sys.laneY.text !== undefined) {
      ctx.fillStyle = c.muted;
      ctx.font = this.font(9, 500);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(beat.text, x - 4 * s, sys.laneY.text);
    }
  }

  /** One notehead: o (oval), x, X (heavy cross), ox (circled cross), half, d (diamond), t (triangle). */
  paintHead(kind, x, y, half, color, hollow, ghost) {
    const { ctx, s } = this;
    const w = half * 1.25;
    const h = half * 0.95;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1, 1.3 * s);
    if (kind === 'o') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.35);
      ctx.beginPath();
      ctx.ellipse(0, 0, w, h * 0.78, 0, 0, Math.PI * 2);
      if (hollow) {
        ctx.lineWidth = Math.max(1, 1.4 * s);
        ctx.stroke();
      } else ctx.fill();
      ctx.restore();
    } else if (kind === 'x' || kind === 'X' || kind === 'ox') {
      const r = kind === 'X' ? h * 1.1 : h * 0.9;
      ctx.lineWidth = Math.max(1, (kind === 'X' ? 1.8 : 1.35) * s);
      ctx.beginPath();
      ctx.moveTo(x - r, y - r);
      ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r);
      ctx.lineTo(x - r, y + r);
      ctx.stroke();
      if (kind === 'ox') {
        ctx.lineWidth = Math.max(1, s);
        ctx.beginPath();
        ctx.arc(x, y, r * 1.45, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (kind === 'half') {
      ctx.lineWidth = Math.max(1, 1.2 * s);
      ctx.beginPath();
      ctx.arc(x, y, h * 1.1, 0, Math.PI * 2);
      ctx.moveTo(x - h * 1.1, y + h * 1.1);
      ctx.lineTo(x + h * 1.1, y - h * 1.1);
      ctx.stroke();
    } else if (kind === 'd') {
      ctx.beginPath();
      ctx.moveTo(x, y - h * 1.1);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x, y + h * 1.1);
      ctx.lineTo(x - w, y);
      ctx.closePath();
      ctx.lineWidth = Math.max(1, 1.3 * s);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x, y - h * 1.1);
      ctx.lineTo(x + w, y + h * 0.9);
      ctx.lineTo(x - w, y + h * 0.9);
      ctx.closePath();
      if (hollow) ctx.stroke();
      else ctx.fill();
    }
    if (ghost) {
      ctx.lineWidth = Math.max(1, s);
      ctx.beginPath();
      ctx.arc(x - w * 1.5, y, h * 1.5, Math.PI * 0.7, Math.PI * 1.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + w * 1.5, y, h * 1.5, -Math.PI * 0.3, Math.PI * 0.3);
      ctx.stroke();
    }
  }

  /** A compact treble or bass clef drawn with curves (no music font needed). */
  paintClef(x) {
    const { ctx, s } = this;
    const g = this.gap;
    ctx.strokeStyle = this.c.ink;
    ctx.fillStyle = this.c.ink;
    ctx.lineWidth = Math.max(1, 1.5 * s);
    if (this.r.clef === 'bass') {
      const y = this.posY(2); // F line
      ctx.beginPath();
      ctx.arc(x - g * 0.25, y, g * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - g * 0.5, y - g * 0.1);
      ctx.bezierCurveTo(x - g * 0.4, y - g * 1.1, x + g * 1.1, y - g * 1.0, x + g * 0.9, y + g * 0.3);
      ctx.bezierCurveTo(x + g * 0.75, y + g * 1.2, x, y + g * 2, x - g * 0.6, y + g * 2.3);
      ctx.stroke();
      this.dot(x + g * 1.35, this.posY(1), 1.4);
      this.dot(x + g * 1.35, this.posY(3), 1.4);
      return;
    }
    const y = this.posY(6); // G line
    ctx.beginPath();
    ctx.moveTo(x + g * 0.1, this.posY(10.5));
    ctx.lineTo(x + g * 0.25, this.posY(-2));
    ctx.bezierCurveTo(x + g * 1.2, this.posY(-1), x - g * 1.0, this.posY(3.2), x - g * 0.55, this.posY(5.4));
    ctx.bezierCurveTo(x - g * 0.2, this.posY(7.6), x + g * 1.1, this.posY(7.4), x + g * 0.95, y);
    ctx.bezierCurveTo(x + g * 0.8, this.posY(4.8), x - g * 0.25, this.posY(5), x - g * 0.05, y);
    ctx.stroke();
    this.dot(x - g * 0.15, this.posY(10.3), 1.8);
  }

  /** Lanes that run across beats: P.M., let ring, vibrato, harmonics. */
  paintTechniqueRuns() {
    const { sys } = this;
    if (this.r.mode !== 'tab') return;
    const runs = { pm: [], letRing: [], vibrato: [], harmonic: [] };
    for (let mi = sys.first; mi <= sys.last; mi++) {
      const m = this.r.measureLayout[mi];
      (this.track.measures[mi].voices[0] || []).forEach((beat, bi) => {
        const x = m.beats[bi].x;
        const end = x + Math.max(8 * this.s, m.beats[bi].w * 0.8);
        const add = (lane, on, label) => {
          const list = runs[lane];
          const prev = list[list.length - 1];
          if (!on) {
            if (prev) prev.closed = true;
            return;
          }
          if (prev && !prev.closed && prev.label === label) prev.x2 = end;
          else list.push({ x1: x, x2: end, label });
        };
        add('pm', beat.notes.some((n) => n.palmMute), 'P.M.');
        add('letRing', beat.notes.some((n) => n.letRing), 'let ring');
        add('vibrato', beat.vibrato || beat.notes.some((n) => n.vibrato), '');
        const h = beat.notes.find((n) => n.harmonic && n.harmonic !== 'natural');
        add('harmonic', Boolean(h), h ? { artificial: 'A.H.', pinch: 'P.H.', tap: 'T.H.', semi: 'S.H.', feedback: 'Fdbk' }[h.harmonic] || 'Harm.' : '');
      });
    }
    this.paintRun(runs.pm, sys.laneY.pm, true);
    this.paintRun(runs.letRing, sys.laneY.letRing, true);
    this.paintRun(runs.harmonic, sys.laneY.harmonic, false);
    if (sys.laneY.vibrato !== undefined) {
      for (const run of runs.vibrato) this.paintWave(run.x1, run.x2, sys.laneY.vibrato + 5 * this.s);
    }
  }

  paintRun(list, laneY, dashed) {
    if (laneY === undefined) return;
    const { ctx, s, c } = this;
    for (const run of list) {
      ctx.fillStyle = c.technique;
      ctx.font = this.font(8, 700);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const y = laneY + 5 * s;
      ctx.fillText(run.label, run.x1 - 6 * s, y);
      const textEnd = run.x1 - 6 * s + ctx.measureText(run.label).width + 3 * s;
      if (dashed && run.x2 > textEnd + 6 * s) {
        ctx.strokeStyle = c.technique;
        ctx.lineWidth = s;
        ctx.setLineDash([3 * s, 2.5 * s]);
        ctx.beginPath();
        ctx.moveTo(textEnd, y);
        ctx.lineTo(run.x2, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(run.x2, y - 3 * s);
        ctx.lineTo(run.x2, y + 3 * s);
        ctx.stroke();
      }
    }
  }

  paintWave(x1, x2, y) {
    const { ctx, s, c } = this;
    ctx.strokeStyle = c.technique;
    ctx.lineWidth = 1.3 * s;
    ctx.beginPath();
    const step = 3 * s;
    let up = true;
    ctx.moveTo(x1, y);
    for (let x = x1; x < x2; x += step) {
      ctx.quadraticCurveTo(x + step / 2, y + (up ? -2.5 : 2.5) * s, x + step, y);
      up = !up;
    }
    ctx.stroke();
  }

  /** Stems, beams, flags, dots, tuplets and rests under the staff. */
  paintRhythm(mi, voice) {
    const { ctx, s, c, sys } = this;
    const m = this.r.measureLayout[mi];
    const mb = this.song.masterBars[mi];
    const stemTop = sys.rhythmTop;
    const stemBottom = stemTop + 20 * s;
    const groupTicks = mb.timeSignature[1] === 8 && mb.timeSignature[0] % 3 === 0 ? 1440 : 960;
    ctx.strokeStyle = c.muted;
    ctx.fillStyle = c.muted;
    ctx.lineWidth = Math.max(1, 1.1 * s);

    const beamable = (b) => !b.rest && b.duration >= 8;
    const groups = [];
    let group = null;
    voice.forEach((beat, bi) => {
      const g = Math.floor(beat.start / groupTicks);
      if (beamable(beat)) {
        if (group && group.g === g && group.end === bi - 1) {
          group.end = bi;
        } else {
          group = { g, start: bi, end: bi };
          groups.push(group);
        }
      } else {
        group = null;
      }
    });

    voice.forEach((beat, bi) => {
      const x = m.beats[bi].x;
      if (beat.rest) {
        this.paintRest(beat, x, stemTop + 10 * s);
        return;
      }
      if (beat.duration === 1) return;
      const len = beat.duration === 2 ? 11 * s : 20 * s;
      ctx.beginPath();
      ctx.moveTo(x, stemTop);
      ctx.lineTo(x, stemTop + len);
      ctx.stroke();
      if (beat.tremolo) {
        // Tremolo picking: slashes across the stem.
        const marks = Math.max(1, Math.log2(beat.tremolo) - 2);
        for (let k = 0; k < marks; k++) {
          const ty = stemTop + 4 * s + k * 3.2 * s;
          ctx.beginPath();
          ctx.moveTo(x - 3.5 * s, ty + 1.6 * s);
          ctx.lineTo(x + 3.5 * s, ty - 1.6 * s);
          ctx.stroke();
        }
      }
      if (beat.dots) {
        this.dot(x + 4 * s, stemTop + len - 2 * s, 1.3);
        if (beat.dots > 1) this.dot(x + 7.5 * s, stemTop + len - 2 * s, 1.3);
      }
    });

    const beamH = 2.6 * s;
    const levels = (d) => Math.max(0, Math.log2(d) - 2); // 8 → 1, 16 → 2 …
    for (const gr of groups) {
      if (gr.start === gr.end) {
        // Lone flagged note: flags instead of a beam.
        const beat = voice[gr.start];
        const x = m.beats[gr.start].x;
        for (let l = 0; l < levels(beat.duration); l++) {
          const y = stemBottom - l * 4.5 * s;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.quadraticCurveTo(x + 6 * s, y - 2 * s, x + 7 * s, y - 7 * s);
          ctx.stroke();
        }
        continue;
      }
      for (let bi = gr.start; bi <= gr.end; bi++) {
        const x = m.beats[bi].x;
        const beat = voice[bi];
        const lv = levels(beat.duration);
        for (let l = 0; l < lv; l++) {
          const y = stemBottom - beamH - l * 4.2 * s;
          if (bi < gr.end && levels(voice[bi + 1].duration) > l) {
            ctx.fillRect(x - 0.5 * s, y, m.beats[bi + 1].x - x + 1 * s, beamH);
          } else if (l > 0 && !(bi > gr.start && levels(voice[bi - 1].duration) > l)) {
            // Partial beam stub pointing into the group.
            const dir = bi === gr.end ? -1 : 1;
            ctx.fillRect(dir > 0 ? x : x - 6 * s, y, 6 * s, beamH);
          } else if (l === 0 && bi === gr.end) {
            // covered by the previous segment
          }
        }
      }
    }

    // Tuplet numbers: runs of tuplet beats, labelled once per n beats.
    let run = null;
    const flush = () => {
      if (!run) return;
      const x1 = m.beats[run.start].x;
      const x2 = m.beats[run.end].x;
      ctx.font = this.font(8, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(String(run.n), (x1 + x2) / 2, stemBottom + 2 * s);
      run = null;
    };
    voice.forEach((beat, bi) => {
      if (beat.tuplet) {
        if (run && run.n === beat.tuplet.n && bi - run.start < beat.tuplet.n) run.end = bi;
        else {
          flush();
          run = { start: bi, end: bi, n: beat.tuplet.n };
        }
      } else flush();
    });
    flush();
  }

  paintRest(beat, x, y) {
    const { ctx, s } = this;
    if (beat.duration <= 2) {
      const w = 7 * s;
      ctx.fillRect(x - w / 2, beat.duration === 1 ? y - 2 * s : y - 4 * s + 2 * s, w, 2.6 * s);
      return;
    }
    if (beat.duration === 4) {
      ctx.beginPath();
      ctx.moveTo(x - 1.5 * s, y - 7 * s);
      ctx.lineTo(x + 2.5 * s, y - 2.5 * s);
      ctx.lineTo(x - 1.5 * s, y + 1 * s);
      ctx.lineTo(x + 2.5 * s, y + 5 * s);
      ctx.quadraticCurveTo(x - 3 * s, y + 3 * s, x - 0.5 * s, y + 8 * s);
      ctx.stroke();
      return;
    }
    const flags = Math.max(1, Math.log2(beat.duration) - 2);
    ctx.beginPath();
    ctx.moveTo(x + 2.5 * s, y - 5 * s);
    ctx.lineTo(x - 1.5 * s, y + 6 * s);
    ctx.stroke();
    for (let f = 0; f < flags; f++) this.dot(x - 0.5 * s + f * -1.2 * s, y - 4 * s + f * 3.5 * s, 1.5);
  }
}

const LETTERS = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]; // C C# D D# E F F# G G# A A# B
const SHARP = [false, true, false, true, false, false, true, false, true, false, true, false];

/**
 * Where a MIDI pitch sits on a five-line staff, spelled with sharps.
 * @returns {{ position: number, sharp: boolean }} half-steps below the top line
 */
export function pitchPosition(pitch, clef = 'treble') {
  if (pitch === undefined || pitch === null) return { position: 4, sharp: false };
  const pc = ((pitch % 12) + 12) % 12;
  const diatonic = (Math.floor(pitch / 12) - 1) * 7 + LETTERS[pc];
  const top = clef === 'bass' ? 26 : 38; // A3 or F5 on the top line
  return { position: top - diatonic, sharp: SHARP[pc] };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
