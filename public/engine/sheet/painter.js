/**
 * Draws one line of the sheet onto a canvas, or a single beat in its
 * "sounding now" look. Reads the plan made by layout.js and decides nothing
 * about positions itself.
 */

import { bendLabel } from '../model.js';
import { drumInfo } from '../instruments.js';
import { stringNames } from '../tuning.js';
import { drawGlyph } from './glyphs.js';
import { pitchPosition, xOfBeat } from './layout.js';

const HARMONIC_LABELS = { artificial: 'A.H.', pinch: 'P.H.', tap: 'T.H.', semi: 'S.H.', feedback: 'Fdbk.' };

export class Painter {
  /** @param {{ song, track, page, links, colors, font }} view */
  constructor(view, ctx, system) {
    Object.assign(this, view);
    this.ctx = ctx;
    this.system = system;
    this.s = view.page.s;
    this.gap = view.page.gap;
    this.c = view.colors;
    this.tab = view.page.mode === 'tab';
  }

  /* ---------------------------------------------------------------- *
   * Small helpers
   * ---------------------------------------------------------------- */

  type(size, weight = 600, width = '') {
    return `${weight} ${width ? `${width} ` : ''}${Math.round(size * this.s * 10) / 10}px ${this.font}`;
  }

  text(value, x, y, { size = 9, weight = 600, width = '', align = 'left', base = 'middle', color = this.c.ink } = {}) {
    const { ctx } = this;
    ctx.font = this.type(size, weight, width);
    ctx.textAlign = align;
    ctx.textBaseline = base;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  line(points, width = 1, color = this.c.ink) {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.75, width * this.s);
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }

  /** y of a string (1 = top) or of a five-line position (half spaces from the top line). */
  stringY(string) {
    return this.system.staffTop + (string - 1) * this.gap;
  }

  posY(position) {
    return this.system.staffTop + (position * this.gap) / 2;
  }

  erase(x, y, w, h) {
    this.ctx.clearRect(x - w / 2, y - h / 2, w, h);
  }

  /** A slur: thick in the middle, pointed at both ends. */
  arc(x1, y1, x2, y2, lift, color = this.c.soft) {
    const { ctx, s } = this;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 - lift * 1.35;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(mx, my, x2, y2);
    ctx.quadraticCurveTo(mx, my + Math.sign(lift) * 2.6 * s, x1, y1);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.7 * s;
    ctx.stroke();
  }

  /* ---------------------------------------------------------------- *
   * One line
   * ---------------------------------------------------------------- */

  paint() {
    this.staffLines();
    this.opening();
    for (let mi = this.system.first; mi <= this.system.last; mi++) this.bar(mi);
    if (this.tab) this.runs();
  }

  staffLines() {
    const { ctx, system, page } = this;
    ctx.fillStyle = this.c.line;
    const h = Math.max(1, Math.round(this.s));
    for (let i = 0; i < page.lines; i++) ctx.fillRect(system.x, Math.round(system.staffTop + i * this.gap - h / 2), system.right - system.x, h);
  }

  /** Clef or string names in the margin of the line. */
  opening() {
    const { system, page, s } = this;
    const x = system.x;
    if (this.tab) {
      stringNames(this.track.strings).forEach((name, i) => {
        this.text(name, x - page.gutter, this.stringY(i + 1) + 0.5 * s, { size: 9.5, weight: 500, color: this.c.muted });
      });
    } else if (page.mode === 'drums') drawGlyph(this.ctx, 'percussion', x - 14 * s, this.posY(4), this.gap, this.c.ink);
    else if (page.clef === 'bass') drawGlyph(this.ctx, 'bass', x - 16 * s, this.posY(2), this.gap, this.c.ink);
    else drawGlyph(this.ctx, 'treble', x - 15 * s, this.posY(6), this.gap, this.c.ink);
    this.ctx.fillStyle = this.c.bar;
    this.ctx.fillRect(Math.round(x), system.staffTop, Math.max(1, Math.round(1.2 * s)), system.staffHeight);
  }

  bar(mi) {
    const { ctx, system, page, s, c } = this;
    const bar = page.bars[mi];
    const master = this.song.masterBars[mi];
    const before = this.song.masterBars[mi - 1];
    const top = system.staffTop;
    const height = system.staffHeight;
    const right = bar.x + bar.width;

    ctx.fillStyle = c.bar;
    const thin = Math.max(1, Math.round(1.2 * s));
    ctx.fillRect(Math.round(right) - thin, top, thin, height);

    // Repeat signs and the end of the piece.
    const middle = top + height / 2;
    const dots = (x) => {
      ctx.fillStyle = c.ink;
      for (const dy of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(x, middle + (dy * this.gap) / (page.lines % 2 ? 2 : 1), 1.9 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    if (master.repeatStart) {
      ctx.fillStyle = c.ink;
      ctx.fillRect(bar.x, top, 3.6 * s, height);
      ctx.fillRect(bar.x + 5.8 * s, top, 1.2 * s, height);
      dots(bar.x + 10.8 * s);
    }
    if (master.repeatCount > 1 || (mi === this.song.masterBars.length - 1 && !page.bare)) {
      ctx.fillStyle = c.ink;
      ctx.fillRect(right - 3.6 * s, top, 3.6 * s, height);
      ctx.fillRect(right - 7 * s, top, 1.2 * s, height);
    }
    if (master.repeatCount > 1) {
      dots(right - 11.4 * s);
      if (master.repeatCount > 2) this.text(`${master.repeatCount}×`, right, top - 9 * s, { size: 10, weight: 700, align: 'right' });
    }

    if (!page.bare) this.text(String(mi + 1), bar.x + 1 * s, system.numbers, { size: 9, weight: 500, color: c.muted });

    if (page.bare) {
      // only the notes
    } else if (!before || before.timeSignature[0] !== master.timeSignature[0] || before.timeSignature[1] !== master.timeSignature[1]) {
      const size = Math.min(26, (height / s) * 0.44);
      const [num, den] = master.timeSignature;
      const w = Math.max(String(num).length, String(den).length) * size * 0.62 * s;
      const x = bar.x + (master.repeatStart ? 12 : 3.5) * s + Math.max(w / 2, 11 * s);
      const from = Math.max(bar.x + 1.5 * s, x - w / 2);
      ctx.clearRect(from, top - s, x + w / 2 - from, height + 2 * s);
      this.text(String(num), x, middle - size * 0.5 * s, { size, weight: 800, align: 'center' });
      this.text(String(den), x, middle + size * 0.53 * s, { size, weight: 800, align: 'center' });
    }

    this.headings(mi, bar, master);

    bar.voices.forEach((voice) => {
      if (voice.beats.every((b) => !b.notes.length)) {
        this.emptyVoice(bar, voice);
        return;
      }
      for (const beat of voice.beats) {
        const x = xOfBeat(bar, beat);
        if (!beat.notes.length) this.rest(beat, x, voice.role);
        else if (this.tab) this.tabBeat(beat, x);
        if (beat.text) this.text(beat.text, x - 5 * s, system.lanes.text + 7 * s, { size: 10.5, weight: 600 });
      }
      if (this.tab) this.tabRhythm(bar, voice, master);
      else this.staffVoice(bar, voice, master);
    });
  }

  headings(mi, bar, master) {
    const { system, s, c, ctx } = this;
    const { heading, ending } = system.lanes;
    if (heading !== undefined) {
      let x = bar.x;
      const y = heading + 10 * s;
      if (master.section) {
        ctx.font = this.type(11, 750);
        const w = ctx.measureText(master.section).width + 12 * s;
        ctx.fillStyle = c.ink;
        roundRect(ctx, x, y - 8.5 * s, w, 17 * s, 3 * s);
        ctx.fill();
        this.text(master.section, x + 6 * s, y + 0.7 * s, { size: 11, weight: 750, color: c.paper });
        x += w + 10 * s;
      }
      const tempo = mi === 0 && !this.page.bare ? { bpm: master.tempoChanges?.find((t) => t.position === 0)?.bpm ?? this.song.tempo, position: 0 } : null;
      const marks = (master.tempoChanges || []).filter((t) => !(tempo && t.position === 0));
      if (tempo) marks.unshift(tempo);
      for (const mark of marks) {
        const mx = Math.max(x, bar.x + mark.position * bar.width);
        drawGlyph(ctx, 'head', mx + 4 * s, y + 4 * s, 6.4 * s, c.ink);
        ctx.fillStyle = c.ink;
        ctx.fillRect(mx + 7.1 * s, y - 9 * s, 1.1 * s, 12.5 * s);
        this.text(`= ${Math.round(mark.bpm)}`, mx + 13 * s, y + 0.7 * s, { size: 11.5, weight: 650 });
        x = mx + 52 * s;
      }
    }
    if (master.alternateEndings && ending !== undefined) {
      const y = ending + 3 * s;
      this.line([[bar.x + 2 * s, y + 12 * s], [bar.x + 2 * s, y], [bar.x + bar.width - 5 * s, y]], 1.1, c.ink);
      const numbers = [];
      for (let bit = 0; bit < 8; bit++) if (master.alternateEndings & (1 << bit)) numbers.push(bit + 1);
      this.text(`${numbers.join(', ')}.`, bar.x + 6 * s, y + 7.5 * s, { size: 10, weight: 700 });
    }
  }

  /* ---------------------------------------------------------------- *
   * Tablature
   * ---------------------------------------------------------------- */

  label(note) {
    if (note.harmonic === 'natural') return `‹${note.harmonicFret ?? note.fret}›`;
    if (note.ghost || note.tie) return `(${note.fret})`;
    return String(note.fret);
  }

  fret(note, x, active = false) {
    const { ctx, s, c } = this;
    const y = this.stringY(note.string);
    const size = note.tie ? 11.5 : 13.5;
    const label = this.label(note);
    ctx.font = this.type(size, 650, 'semi-condensed');
    const w = note.dead ? 9 * s : ctx.measureText(label).width;
    if (active) {
      ctx.fillStyle = c.ink;
      roundRect(ctx, x - Math.max(w + 7 * s, 16 * s) / 2, y - 8 * s, Math.max(w + 7 * s, 16 * s), 16 * s, 4 * s);
      ctx.fill();
    } else this.erase(x, y, w + 3.5 * s, 12 * s);
    const color = active ? c.paper : note.tie || note.ghost ? c.muted : c.ink;
    if (note.dead) drawGlyph(ctx, 'cross', x, y, 8 * s, color);
    else this.text(label, x, y + 0.9 * s, { size, weight: 650, width: 'semi-condensed', align: 'center', color });
    return w;
  }

  tabBeat(beat, x) {
    const { s, c, ctx, system } = this;
    for (const note of beat.notes) {
      const y = this.stringY(note.string);
      const w = this.fret(note, x);
      if (note.grace) {
        const gx = x - w / 2 - 11 * s;
        ctx.font = this.type(9.5, 650, 'semi-condensed');
        this.erase(gx, y, ctx.measureText(String(note.grace.fret)).width + 2 * s, 9 * s);
        this.text(String(note.grace.fret), gx, y + 0.6 * s, { size: 9.5, weight: 650, width: 'semi-condensed', align: 'center' });
        this.arc(gx + 1 * s, y - 6 * s, x - 1 * s, y - 7.5 * s, 3 * s);
      }
      if (note.slide) this.slide(note, x, y, w);
      if (note.bend) this.bend(note, x, y, w);
      const link = this.links.get(note);
      if (link && link.kind !== 'slide') {
        // The letter needs the string above to be free.
        const above = (b) => b.notes.some((n) => n.string === note.string - 1);
        this.hammer(link, x, y, !above(beat) && !above(link.to.beat));
      }
      if (note.staccato) {
        ctx.fillStyle = c.ink;
        ctx.beginPath();
        ctx.arc(x, y + 9 * s, 1.3 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (beat.notes.some((n) => n.accent) && system.lanes.accent !== undefined) this.accent(x, system.lanes.accent + 4 * s);
    if (beat.stroke) this.brush(beat, x);
  }

  accent(x, y) {
    const { s } = this;
    this.line([[x - 4 * s, y - 2.8 * s], [x + 4 * s, y], [x - 4 * s, y + 2.8 * s]], 1.3);
  }

  /** Arrow of a strummed chord: from the low strings to the high ones and back. */
  brush(beat, x) {
    const { s, ctx, c } = this;
    const strings = beat.notes.map((n) => n.string);
    const top = this.stringY(Math.min(...strings)) - 5 * s;
    const low = this.stringY(Math.max(...strings)) + 5 * s;
    const ax = x - (beat.notes.some((n) => n.grace) ? 23 : 12) * s;
    // A down stroke starts at the thick strings, which are at the bottom.
    const [from, to] = beat.stroke === 'down' ? [low, top] : [top, low];
    const dir = Math.sign(to - from);
    this.line([[ax, from], [ax, to - dir * 3 * s]], 1.1);
    ctx.fillStyle = c.ink;
    ctx.beginPath();
    ctx.moveTo(ax, to);
    ctx.lineTo(ax - 2.8 * s, to - dir * 5.5 * s);
    ctx.lineTo(ax + 2.8 * s, to - dir * 5.5 * s);
    ctx.fill();
  }

  /** Where a linked note is drawn, or the edge of the line if it is on another one. */
  place(ref) {
    const bar = this.page.bars[ref.mi];
    if (!bar || bar.system !== this.system.index) return null;
    return xOfBeat(bar, ref.beat);
  }

  /** Hammer-on or pull-off: a slur with its letter. */
  hammer({ to, kind }, x, y, letter) {
    const { s, system, c } = this;
    const end = this.place(to) ?? system.right;
    const lift = Math.min(6.5 * s, 3 * s + (end - x) * 0.05);
    this.arc(x + 1.5 * s, y - 7.5 * s, end - 1.5 * s, y - 7.5 * s, lift);
    if (!letter) return;
    this.erase((x + end) / 2, y - 9.5 * s - lift, 7 * s, 7.4 * s);
    this.text(kind, (x + end) / 2, y - 9 * s - lift, { size: 8.5, weight: 750, align: 'center', color: c.soft });
  }

  slide(note, x, y, w) {
    const { s, c, system } = this;
    const d = 3.6 * s;
    const near = w / 2 + 2.5 * s;
    if (note.slide === 'in-below') return this.line([[x - near - 9 * s, y + d], [x - near, y - d * 0.6]], 1.3, c.soft);
    if (note.slide === 'in-above') return this.line([[x - near - 9 * s, y - d], [x - near, y + d * 0.6]], 1.3, c.soft);
    if (note.slide === 'out-up') return this.line([[x + near, y + d * 0.6], [x + near + 10 * s, y - d]], 1.3, c.soft);
    if (note.slide === 'out-down') return this.line([[x + near, y - d * 0.6], [x + near + 10 * s, y + d]], 1.3, c.soft);
    const link = this.links.get(note);
    if (!link) return undefined;
    const end = this.place(link.to) ?? system.right + 4 * s;
    const up = link.to.note.fret >= note.fret ? 1 : -1;
    this.line([[x + near, y + d * up], [end - 8 * s, y - d * up]], 1.3, c.soft);
    if (note.slide === 'legato') this.arc(x + 1.5 * s, y - 8 * s, end - 1.5 * s, y - 8 * s, 4 * s);
    return undefined;
  }

  bend(note, x, y, w) {
    const { ctx, s, c, system } = this;
    const { points } = note.bend;
    const lane = system.lanes.bend;
    if (lane === undefined) return;
    const top = lane + 12 * s;
    const color = c.soft;
    const head = (hx, hy, dir) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx - 2.9 * s, hy + dir * 5.5 * s);
      ctx.lineTo(hx + 2.9 * s, hy + dir * 5.5 * s);
      ctx.fill();
    };
    const curve = (x1, y1, cx, cy, x2, y2) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(0.75, 1.2 * s);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.stroke();
    };
    const name = (value, nx) => this.text(value === 2 ? 'full' : bendLabel(value), nx, top - 6.5 * s, { size: 9, weight: 700, align: 'center', color });
    const peak = Math.max(...points.map((p) => p.value));
    const first = points[0].value;
    const last = points[points.length - 1].value;
    let px = x + w / 2 + 9 * s;
    if (first > 0) {
      px = x;
      this.line([[x, y - 8 * s], [x, top + 4 * s]], 1.2, color);
      head(x, top, 1);
      name(first, x);
    } else {
      curve(x + w / 2 + 1.5 * s, y, px, y, px, top + 4 * s);
      head(px, top, 1);
      name(peak, px);
    }
    if (last < peak - 0.05) {
      const rx = px + 10 * s;
      const ry = last > 0.3 ? (top + y) / 2 : y - 7 * s;
      curve(px + 1.5 * s, top + 2 * s, rx, top + 2 * s, rx, ry - 4 * s);
      head(rx, ry, -1);
      if (last > 0.3) this.text(bendLabel(last), rx + 5 * s, ry - 3 * s, { size: 8, weight: 700, color });
    }
  }

  /** Markings that run along the line: palm mute, let ring, vibrato, harmonics. */
  runs() {
    const { system, page, s } = this;
    const { lanes } = system;
    const kinds = [
      ['palm', (b) => (b.notes.some((n) => n.palmMute) ? 'P.M.' : '')],
      ['letRing', (b) => (b.notes.some((n) => n.letRing) ? 'let ring' : '')],
      ['harmonic', (b) => HARMONIC_LABELS[b.notes.find((n) => n.harmonic && n.harmonic !== 'natural')?.harmonic] || ''],
      ['vibrato', (b) => (b.vibrato ? 'wide' : b.notes.some((n) => n.vibrato) ? 'light' : '')],
    ];
    for (const [lane, read] of kinds) {
      if (lanes[lane] === undefined) continue;
      let run = null;
      const close = () => {
        if (run) this.run(lane, run, lanes[lane] + 6 * s);
        run = null;
      };
      for (let mi = system.first; mi <= system.last; mi++) {
        const bar = page.bars[mi];
        const [voice] = bar.voices;
        voice.beats.forEach((beat, bi) => {
          const label = read(beat);
          const x = xOfBeat(bar, beat);
          const next = voice.beats[bi + 1];
          const end = next ? xOfBeat(bar, next) - 7 * s : bar.x + bar.width - 5 * s;
          if (!label) {
            if (beat.notes.length || !run) close();
            return;
          }
          if (run && run.label === label) {
            run.end = end;
            run.last = x;
          } else {
            close();
            run = { label, x, end, last: x };
          }
        });
      }
      close();
    }
  }

  run(lane, { label, x, end, last }, y) {
    const { ctx, s, c } = this;
    if (lane === 'vibrato') {
      const wide = label === 'wide';
      const step = (wide ? 4.6 : 3.4) * s;
      const h = (wide ? 3.4 : 2.1) * s;
      ctx.strokeStyle = c.soft;
      ctx.lineWidth = Math.max(0.9, 1.5 * s);
      ctx.beginPath();
      ctx.moveTo(x - 4 * s, y);
      let up = true;
      for (let wx = x - 4 * s; wx < Math.max(end, x + 14 * s) - step; wx += step) {
        ctx.quadraticCurveTo(wx + step / 2, y + (up ? -h : h) * 1.6, wx + step, y);
        up = !up;
      }
      ctx.stroke();
      return;
    }
    this.text(label, x - 6 * s, y + 0.5 * s, { size: 9.5, weight: 650, color: c.soft });
    if (lane === 'harmonic' || last === x) return;
    ctx.font = this.type(9.5, 650);
    const from = x - 6 * s + ctx.measureText(label).width + 4 * s;
    if (end - from < 8 * s) return;
    ctx.setLineDash([4 * s, 3 * s]);
    this.line([[from, y], [end, y]], 1, c.soft);
    ctx.setLineDash([]);
    this.line([[end, y - 3.5 * s], [end, y + 3.5 * s]], 1, c.soft);
  }

  /* ---------------------------------------------------------------- *
   * Rhythm
   * ---------------------------------------------------------------- */

  /** Stems, beams, flags and dots of a tablature voice, below or above the strings. */
  tabRhythm(bar, voice, master) {
    const { system, s } = this;
    const up = voice.role === 'up';
    const near = up ? system.stemsUp + 23 * s : system.stemsDown;
    const far = up ? system.stemsUp + 2 * s : system.stemsDown + 21 * s;
    const stems = voice.beats.map((beat) => ({ beat, x: xOfBeat(bar, beat), near, far }));
    this.rhythm(stems, master, up ? -1 : 1);
  }

  /**
   * @param {Array<{ beat, x, near, far }>} stems near: end at the note, far: end at the beam
   * @param {number} dir 1 beams below, -1 beams above
   */
  rhythm(stems, master, dir) {
    const { ctx, s, c } = this;
    const [num, den] = master.timeSignature;
    const group = den >= 8 && num % 3 === 0 ? (3 * 3840) / den : 960;
    const flags = (d) => Math.max(0, Math.log2(d) - 2);
    const thick = 3.2 * s;
    const step = 5 * s;

    ctx.fillStyle = c.stem;
    const width = Math.max(1, 1.2 * s);
    for (const { beat, x, near, far } of stems) {
      if (!beat.notes.length || beat.duration < 2) continue;
      // Half notes get a short stem in tablature, where there is no notehead.
      const end = beat.duration === 2 && this.tab ? near + (far - near) * 0.5 : far;
      ctx.fillRect(x - width / 2, Math.min(near, end), width, Math.abs(end - near));
      if (beat.dots) {
        for (let d = 0; d < beat.dots; d++) {
          ctx.beginPath();
          // Four beams fill the whole stem: the dot goes above them.
          ctx.arc(x + (4.6 + d * 4) * s, near + dir * (flags(beat.duration) > 3 ? -2.4 : 3) * s, 1.5 * s, 0, Math.PI * 2);
          if (this.tab) ctx.fill();
        }
      }
      if (beat.tremolo) {
        const marks = Math.max(1, Math.log2(beat.tremolo) - 2);
        for (let k = 0; k < marks; k++) {
          const ty = near + dir * (5 + k * 4) * s;
          this.line([[x - 4 * s, ty + 1.8 * s], [x + 4 * s, ty - 1.8 * s]], 1.9, c.stem);
        }
      }
    }

    // Beams join neighbours inside one beat of the bar.
    let run = [];
    const flush = () => {
      if (run.length === 1) {
        const { beat, x, far } = run[0];
        for (let k = 0; k < flags(beat.duration); k++) drawGlyph(ctx, dir > 0 ? 'flagDown' : 'flagUp', x, far - dir * k * step, 7.4 * s, c.stem);
      } else if (run.length > 1) {
        ctx.fillStyle = c.stem;
        const most = Math.max(...run.map((r) => flags(r.beat.duration)));
        for (let k = 0; k < most; k++) {
          run.forEach((r, i) => {
            if (flags(r.beat.duration) <= k) return;
            const next = run[i + 1];
            const previous = run[i - 1];
            const y = r.far - dir * k * step;
            const yTop = dir > 0 ? y - thick : y;
            if (next && flags(next.beat.duration) > k) ctx.fillRect(r.x - width / 2, yTop, next.x - r.x + width, thick);
            else if (!(previous && flags(previous.beat.duration) > k)) ctx.fillRect(next ? r.x : r.x - 7 * s, yTop, 7 * s, thick);
          });
        }
      }
      run = [];
    };
    let current = -1;
    for (const stem of stems) {
      const { beat } = stem;
      const g = Math.floor((beat.start + 1) / group);
      if (!beat.notes.length || flags(beat.duration) < 1) {
        flush();
        continue;
      }
      if (g !== current) flush();
      current = g;
      run.push(stem);
    }
    flush();
    this.tuplets(stems, dir);
  }

  tuplets(stems, dir) {
    const { s, c } = this;
    let run = [];
    const flush = () => {
      if (!run.length) return;
      const first = run[0];
      const last = run[run.length - 1];
      const n = first.beat.tuplet.n;
      const y = first.far + dir * 8 * s;
      const mid = (first.x + last.x) / 2;
      const beamed = run.length > 1 && run.every((r) => r.beat.notes.length && r.beat.duration >= 8);
      if (!beamed && run.length > 1) {
        const w = 7 * s;
        this.line([[first.x - 3 * s, y - dir * 3 * s], [first.x - 3 * s, y], [mid - w, y]], 1, c.stem);
        this.line([[mid + w, y], [last.x + 3 * s, y], [last.x + 3 * s, y - dir * 3 * s]], 1, c.stem);
      }
      this.text(String(n), mid, y + 0.5 * s, { size: 9.5, weight: 750, align: 'center', color: c.stem });
      run = [];
    };
    let ticks = 0;
    for (const stem of stems) {
      const { tuplet } = stem.beat;
      if (!tuplet) {
        flush();
        ticks = 0;
        continue;
      }
      if (run.length && run[0].beat.tuplet.n !== tuplet.n) {
        flush();
        ticks = 0;
      }
      run.push(stem);
      ticks += stem.beat.ticks;
      // A group is complete when its notes add up to a plain note value.
      const smallest = Math.min(...run.map((r) => 3840 / r.beat.duration)) * tuplet.d;
      if (ticks >= smallest - 2) {
        flush();
        ticks = 0;
      }
    }
    flush();
  }

  /* ---------------------------------------------------------------- *
   * Rests
   * ---------------------------------------------------------------- */

  emptyVoice(bar, voice) {
    if (voice.role === 'down') return;
    const x = (bar.columns[0].x + bar.x + bar.width) / 2 - 4 * this.s;
    this.restShape(1, x, 'main');
  }

  rest(beat, x, role) {
    this.restShape(beat.duration, x, role);
    if (beat.dots) {
      this.ctx.fillStyle = this.c.stem;
      this.ctx.beginPath();
      this.ctx.arc(x + 7 * this.s, this.restY(role) - 2 * this.s, 1.5 * this.s, 0, Math.PI * 2);
      this.ctx.fill();
    }
  }

  restY(role) {
    const { system } = this;
    const middle = system.staffTop + system.staffHeight / 2;
    if (role === 'up') return middle - system.staffHeight * 0.28;
    if (role === 'down') return middle + system.staffHeight * 0.3;
    return middle;
  }

  restShape(duration, x, role) {
    const { ctx, s, c, system, page } = this;
    const y = this.restY(role);
    const space = 9 * s;
    const color = c.stem;
    if (duration <= 2) {
      // A whole rest hangs from its line, a half rest sits on one.
      const nearest = Math.round((y - system.staffTop) / this.gap - (this.tab || duration === 1 ? 0.5 : 0));
      const line = system.staffTop + Math.max(0, Math.min(page.lines - 1, nearest)) * this.gap;
      ctx.fillStyle = color;
      ctx.fillRect(x - 6 * s, duration === 1 ? line : line - 4.6 * s, 12 * s, 4.6 * s);
      return;
    }
    if (duration === 4) {
      this.erase(x, y, 10 * s, 26 * s);
      drawGlyph(ctx, 'restQuarter', x, y, space * 0.95, color);
      return;
    }
    const hooks = Math.max(1, Math.log2(duration) - 2);
    const tall = (hooks - 1) * 7 * s;
    this.erase(x, y + 1 * s, 12 * s, 19 * s + tall);
    const top = y - 4 * s - tall / 2;
    for (let k = 0; k < hooks; k++) drawGlyph(ctx, 'restHook', x - k * 1.7 * s, top + k * 7 * s, space, color);
    this.line([[x + 3.4 * s, top - 4 * s], [x - 1.4 * s - (hooks - 1) * 1.7 * s, top + 13 * s + tall]], 1.3, color);
  }

  /* ---------------------------------------------------------------- *
   * Five lines: drums and pitched parts
   * ---------------------------------------------------------------- */

  position(note) {
    return this.page.mode === 'drums' ? drumInfo(note.drum).line : pitchPosition(note.pitch, this.page.clef).position;
  }

  staffVoice(bar, voice, master) {
    const { system, s, page } = this;
    // Which way the stems go: by voice, else up for drums, else away from
    // the middle line, decided once per bar so that beams stay together.
    let dir = voice.role === 'down' ? 1 : -1;
    if (voice.role === 'main' && page.mode === 'notation') {
      const all = voice.beats.flatMap((b) => b.notes.map((n) => this.position(n)));
      dir = all.reduce((a, b) => a + b, 0) / Math.max(1, all.length) < 4 ? 1 : -1;
    }
    const written = new Map(); // accidentals already shown in this bar
    const stems = voice.beats.map((beat) => {
      const x = xOfBeat(bar, beat);
      if (!beat.notes.length) return { beat, x, near: 0, far: 0 };
      const positions = this.heads(beat, x, dir, written);
      const high = this.posY(Math.min(...positions));
      const low = this.posY(Math.max(...positions));
      const side = dir < 0 ? this.gap * 0.58 : -this.gap * 0.58;
      const far = dir < 0 ? Math.min(system.beamsUp + 4 * s, high - 24 * s) : Math.max(system.beamsDown - 4 * s, low + 24 * s);
      return { beat, x: x + side, near: dir < 0 ? low - this.gap * 0.12 : high + this.gap * 0.12, far };
    });
    // Beamed notes share one beam height.
    this.rhythm(stems, master, dir);
  }

  heads(beat, x, dir, written, active = false) {
    const { ctx, s, c, gap, page } = this;
    const color = active ? c.paper : c.ink;
    const positions = beat.notes.map((n) => this.position(n));
    const order = beat.notes.map((note, i) => ({ note, position: positions[i] })).sort((a, b) => a.position - b.position);
    let shifted = false;
    let previous = -99;
    for (const { note, position } of order) {
      // Neighbours a step apart sit on both sides of the stem.
      shifted = position - previous === 1 ? !shifted : false;
      previous = position;
      const nx = shifted ? x + (dir < 0 ? 1 : -1) * gap * 1.16 : x;
      const y = this.posY(position);
      if (!active) {
        ctx.fillStyle = c.bar;
        const h = Math.max(1, Math.round(s));
        for (let p = -2; p >= position; p -= 2) ctx.fillRect(nx - gap * 0.95, Math.round(this.posY(p) - h / 2), gap * 1.9, h);
        for (let p = 10; p <= position; p += 2) ctx.fillRect(nx - gap * 0.95, Math.round(this.posY(p) - h / 2), gap * 1.9, h);
      } else {
        ctx.fillStyle = c.ink;
        ctx.beginPath();
        ctx.arc(nx, y, gap * 0.98, 0, Math.PI * 2);
        ctx.fill();
      }
      const kind = page.mode === 'drums' ? drumInfo(note.drum).head : 'o';
      this.head(kind, nx, y, beat.duration, color);
      if (page.mode === 'notation') {
        const { sharp } = pitchPosition(note.pitch, page.clef);
        const seen = written ? written.get(position) || false : sharp;
        if (written && sharp !== seen) {
          drawGlyph(ctx, sharp ? 'sharp' : 'natural', nx - gap * 1.35, y, gap * 0.92, color);
          written.set(position, sharp);
        }
      }
      if (note.ghost) {
        this.text('(', nx - gap * 0.95, y, { size: 12, weight: 500, align: 'center', color });
        this.text(')', nx + gap * 0.95, y, { size: 12, weight: 500, align: 'center', color });
      }
      if (beat.dots && !active) {
        ctx.fillStyle = c.ink;
        for (let d = 0; d < beat.dots; d++) {
          ctx.beginPath();
          ctx.arc(nx + gap * (1.15 + d * 0.45), y - (position % 2 ? 0 : gap * 0.25), 1.5 * s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    if (!active && beat.notes.some((n) => n.accent) && this.system.lanes.accent !== undefined) this.accent(x, this.system.lanes.accent + 4 * s);
    return positions;
  }

  /** o oval, x cross, X heavy cross, ox circled, half half-open, d diamond, t triangle. */
  head(kind, x, y, duration, color) {
    const { ctx, s, gap } = this;
    if (kind === 'o') return drawGlyph(ctx, duration === 1 ? 'headWhole' : duration === 2 ? 'headHalf' : 'head', x, y, gap, color);
    if (kind === 'd') return drawGlyph(ctx, 'diamond', x, y, gap, color);
    if (kind === 't') return drawGlyph(ctx, 'triangle', x, y, gap, color);
    drawGlyph(ctx, kind === 'X' ? 'crossHeavy' : 'cross', x, y, gap, color);
    if (kind === 'ox' || kind === 'half') {
      // Open and half-open hi-hat: a small circle over the note.
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(0.8, 1.1 * s);
      ctx.beginPath();
      ctx.arc(x, y - gap * 1.35, 2.7 * s, 0, Math.PI * 2);
      if (kind === 'half') {
        ctx.moveTo(x, y - gap * 1.35 - 4 * s);
        ctx.lineTo(x, y - gap * 1.35 + 4 * s);
      }
      ctx.stroke();
    }
    return undefined;
  }

  /* ---------------------------------------------------------------- *
   * The beat that sounds now
   * ---------------------------------------------------------------- */

  /** Draws the notes of the beats starting at a column inverted. */
  sounding(bar, beats) {
    for (const beat of beats) {
      if (!beat.notes.length) continue;
      const x = xOfBeat(bar, beat);
      if (this.tab) for (const note of beat.notes) this.fret(note, x, true);
      else this.heads(beat, x, -1, null, true);
    }
  }
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
