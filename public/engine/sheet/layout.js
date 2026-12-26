/**
 * Where everything goes on the page. Pure arithmetic over the model: no
 * canvas and no DOM, so it is tested in Node.
 *
 *   layoutTrack(song, track, { width, zoom }) → {
 *     mode      'tab' | 'drums' | 'notation'
 *     systems   [{ first, last, y, height, staffTop, staffHeight, lanes … }]
 *     bars      [{ system, x, width, columns: [{ tick, x }], voices }]
 *   }
 *
 * A bar is a row of columns, one per moment at which something starts in any
 * voice. Columns get room by note length and by what has to fit between
 * them. Lines are broken so that all of them come out about equally dense
 * (the way a book is set, not greedily), with a preference for starting a
 * new section on a new line.
 */

import { drumInfo } from '../instruments.js';

const QUARTER = 960;

/** `bare`: only the notes, without bar numbers, tempo and time (short examples). */
export function layoutTrack(song, track, { width, zoom = 1, bare = false } = {}) {
  const mode = track.isPercussion ? 'drums' : track.strings && track.strings.length ? 'tab' : 'notation';
  const s = zoom;
  const lines = mode === 'tab' ? track.strings.length : 5;
  const gap = (mode === 'tab' ? 13 : 9.5) * s;
  const gutter = (mode === 'tab' ? 20 : 30) * s; // string names or the clef
  const usable = Math.max(140, width - gutter);
  const page = { mode, bare, s, lines, gap, gutter, width, clef: mode === 'notation' ? clefFor(track) : null, systems: [], bars: [], height: 0 };

  const count = song.masterBars.length;
  const natural = [];
  for (let mi = 0; mi < count; mi++) natural.push(measureBar(song, track, mi, page));

  for (const [first, last] of breakLines(natural, usable, song.masterBars)) {
    const system = { index: page.systems.length, first, last };
    const fixed = sum(natural, first, last, (b) => b.lead + b.tail);
    const flexible = sum(natural, first, last, (b) => b.inner);
    const isLast = last === count - 1;
    let stretch = (usable - fixed) / flexible;
    // A short last line keeps its natural width instead of being torn apart.
    if (isLast && stretch > 1.45 && !bare) stretch = 1.12;
    stretch = Math.max(stretch, 0.45);
    let x = gutter;
    for (let mi = first; mi <= last; mi++) {
      const bar = natural[mi];
      let cx = x + bar.lead;
      const columns = bar.columns.map((column) => {
        const placed = { tick: column.tick, x: cx, ticks: column.ticks };
        cx += column.room * stretch;
        return placed;
      });
      page.bars.push({ index: mi, system: system.index, x, width: bar.lead + bar.inner * stretch + bar.tail, ticks: bar.ticks, end: cx, columns, voices: bar.voices, lead: bar.lead });
      x = page.bars[mi].x + page.bars[mi].width;
    }
    system.x = gutter;
    system.right = x;
    page.systems.push(system);
  }

  let y = 0;
  for (const system of page.systems) {
    Object.assign(system, stack(song, track, page, system));
    system.y = y;
    y += system.height;
  }
  page.height = y;
  return page;
}

function sum(list, from, to, value) {
  let total = 0;
  for (let i = from; i <= to; i++) total += value(list[i]);
  return total;
}

/* ------------------------------------------------------------------ *
 * One bar
 * ------------------------------------------------------------------ */

/** The voices worth drawing, with the side their stems go to. */
export function shownVoices(measure) {
  const written = measure.voices.map((beats, index) => ({ beats, index })).filter((v) => v.beats.some((b) => b.notes.length));
  if (!written.length) return [{ beats: measure.voices[0] || [], index: 0, role: 'main' }];
  if (written.length === 1) return [{ ...written[0], role: 'main' }];
  return written.map((v, i) => ({ ...v, role: i === 0 ? 'up' : 'down' }));
}

function measureBar(song, track, mi, page) {
  const { s, mode } = page;
  const master = song.masterBars[mi];
  const previous = song.masterBars[mi - 1];
  const voices = shownVoices(track.measures[mi]);
  const ticks = master.ticks || 3840;

  let lead = 13 * s;
  const newTime = page.bare ? false : !previous || previous.timeSignature[0] !== master.timeSignature[0] || previous.timeSignature[1] !== master.timeSignature[1];
  if (newTime) lead += (9 + 13 * Math.max(...master.timeSignature.map((n) => String(n).length))) * s;
  if (master.repeatStart) lead += 11 * s;
  const tail = (master.repeatCount > 1 ? 13 : 3) * s;

  // One column per distinct starting moment.
  const starts = new Map();
  for (const voice of voices) {
    for (const beat of voice.beats) {
      const tick = Math.min(beat.start, ticks);
      if (!starts.has(tick)) starts.set(tick, []);
      starts.get(tick).push(beat);
    }
  }
  const columns = [...starts.keys()].sort((a, b) => a - b).map((tick) => ({ tick, beats: starts.get(tick) }));
  const restOnly = columns.every((c) => c.beats.every((b) => !b.notes.length));
  if (!columns.length || restOnly) {
    const room = Math.max(70, 26 * (ticks / QUARTER)) * s;
    return { lead, tail, inner: room, ticks, voices, columns: columns.length ? columns.map((c, i) => ({ tick: c.tick, ticks: (columns[i + 1]?.tick ?? ticks) - c.tick, room: room / columns.length })) : [{ tick: 0, ticks, room }] };
  }

  const reach = columns.map((c) => extent(c.beats, page));
  let inner = 0;
  const placed = columns.map((c, i) => {
    const next = columns[i + 1];
    const span = Math.max(30, (next ? next.tick : ticks) - c.tick);
    const ideal = (13 + 23 * Math.sqrt(span / QUARTER)) * s;
    const needed = reach[i].after + (next ? reach[i + 1].before : 2 * s) + 5 * s;
    const room = Math.max(ideal, needed);
    inner += room;
    return { tick: c.tick, ticks: span, room };
  });
  const push = Math.max(0, reach[0].before - 10 * s);
  return { lead: lead + push, tail, inner, ticks, voices, columns: placed, mode };
}

/** Space a column takes to the left and right of its centre line. */
function extent(beats, page) {
  const { s, mode } = page;
  let before = 6 * s;
  let after = 6 * s;
  for (const beat of beats) {
    if (beat.stroke) before = Math.max(before, (beat.notes.some((n) => n.grace) ? 27 : 15) * s);
    if (beat.dots) after = Math.max(after, 11 * s);
    for (const note of beat.notes) {
      let half = 5;
      if (note.fret >= 10) half = 8;
      if (note.harmonic === 'natural') half += 5;
      if (note.ghost || note.tie) half += 4;
      before = Math.max(before, half * s);
      after = Math.max(after, half * s);
      if (note.grace) before = Math.max(before, 22 * s);
      if (note.slide === 'in-below' || note.slide === 'in-above') before = Math.max(before, 17 * s);
      if (note.slide === 'out-down' || note.slide === 'out-up') after = Math.max(after, 18 * s);
      if (note.bend) after = Math.max(after, (note.bend.points.some((p, i, all) => i && p.value < all[i - 1].value) ? 28 : 19) * s);
      if (mode === 'notation' && pitchPosition(note.pitch, page.clef).sharp) before = Math.max(before, 16 * s);
    }
  }
  return { before, after };
}

/* ------------------------------------------------------------------ *
 * Lines
 * ------------------------------------------------------------------ */

/**
 * Splits bars into lines with the least unevenness overall.
 * @returns {Array<[number, number]>} first and last bar of every line
 */
export function breakLines(bars, usable, masterBars = []) {
  const n = bars.length;
  const best = new Array(n + 1).fill(Infinity);
  const from = new Array(n + 1).fill(0);
  best[0] = 0;
  for (let end = 1; end <= n; end++) {
    let fixed = 0;
    let flexible = 0;
    for (let start = end - 1; start >= 0; start--) {
      fixed += bars[start].lead + bars[start].tail;
      flexible += bars[start].inner;
      const stretch = (usable - fixed) / flexible;
      const alone = start === end - 1;
      if (stretch < 0.86 && !alone) break;
      let cost;
      if (stretch < 1) cost = alone ? 0.4 : 2.2 * (1 - stretch) ** 2 * 20;
      else cost = (stretch - 1) ** 2;
      // The last line may be short, but one lonely bar looks like a mistake.
      if (end === n && stretch > 1) cost = Math.min(cost, 0.02 + 0.6 * Math.max(0, 0.45 - 1 / stretch));
      if (masterBars[start] && masterBars[start].section && start > 0) cost -= 0.06;
      if (best[start] + cost < best[end]) {
        best[end] = best[start] + cost;
        from[end] = start;
      }
    }
  }
  const lines = [];
  for (let end = n; end > 0; end = from[end]) lines.unshift([from[end], end - 1]);
  return lines;
}

/* ------------------------------------------------------------------ *
 * Heights
 * ------------------------------------------------------------------ */

/** Lanes above the staff, from the top down, and their heights at zoom 1. */
const LANES = [
  ['heading', 24], // section names and tempo
  ['ending', 17],
  ['text', 15],
  ['harmonic', 13],
  ['letRing', 13],
  ['palm', 13],
  ['vibrato', 11],
  ['bend', 25],
  ['accent', 9],
];

/** Vertical plan of one line: only the lanes it needs. */
function stack(song, track, page, system) {
  const { s, mode, gap, lines } = page;
  const after = (page.bare ? 6 : 24) * s; // to the next line
  const need = new Set();
  let top = 0;
  let bottom = (lines - 1) * 2;
  let split = false;
  let tuplets = false;
  for (let mi = system.first; mi <= system.last; mi++) {
    const master = song.masterBars[mi];
    if (master.section || (mi === 0 && !page.bare) || (master.tempoChanges && master.tempoChanges.length)) need.add('heading');
    if (master.alternateEndings) need.add('ending');
    for (const voice of page.bars[mi].voices) {
      if (voice.role !== 'main') split = true;
      for (const beat of voice.beats) {
        if (beat.text) need.add('text');
        if (beat.tuplet) tuplets = true;
        if (beat.vibrato) need.add('vibrato');
        for (const note of beat.notes) {
          if (note.bend) need.add('bend');
          if (note.harmonic && note.harmonic !== 'natural') need.add('harmonic');
          if (note.palmMute) need.add('palm');
          if (note.letRing) need.add('letRing');
          if (note.vibrato) need.add('vibrato');
          if (note.accent) need.add('accent');
          if (mode !== 'tab') {
            const position = mode === 'drums' ? drumInfo(note.drum).line : pitchPosition(note.pitch, page.clef).position;
            top = Math.min(top, position);
            bottom = Math.max(bottom, position);
          }
        }
      }
    }
  }

  const lanes = {};
  let y = 6 * s;
  for (const [name, height] of LANES) {
    if (!need.has(name)) continue;
    lanes[name] = y;
    y += height * s;
  }
  if (!page.bare) y += 14 * s; // bar numbers
  else if (need.size) y += 5 * s;

  const half = gap / 2;
  const staffHeight = (lines - 1) * gap;
  const plan = { lanes, staffHeight, split };
  if (mode === 'tab') {
    // Rhythm hangs under the staff; a second voice gets its own above it.
    if (split) {
      plan.stemsUp = y + (tuplets ? 9 : 0) * s;
      y = plan.stemsUp + 26 * s;
    }
    plan.staffTop = y + 3 * s;
    plan.numbers = plan.staffTop - 12 * s;
    plan.stemsDown = plan.staffTop + staffHeight + 9 * s;
    plan.height = plan.stemsDown + (24 + (tuplets ? 11 : 0)) * s + after;
    return plan;
  }
  // Five-line staff: stems grow out of the noteheads, beams lie above.
  // Bar numbers stand above the beams, clear of cymbals and high notes.
  plan.numbers = y - 6 * s;
  y += (tuplets ? 10 : 0) * s;
  plan.beamsUp = y + 4 * s;
  plan.staffTop = plan.beamsUp + Math.max(26 * s, (3.2 - Math.min(0, top) / 2) * gap);
  plan.beamsDown = plan.staffTop + Math.max(staffHeight, bottom * half) + 26 * s;
  const lowest = split || mode === 'notation' ? plan.beamsDown + (tuplets ? 10 : 0) * s : plan.staffTop + Math.max(staffHeight, bottom * half) + 8 * s;
  plan.height = lowest + 2 * s + after;
  return plan;
}

/* ------------------------------------------------------------------ *
 * Pitches on five lines
 * ------------------------------------------------------------------ */

const LETTERS = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]; // C C# D D# E F F# G G# A A# B
const SHARPS = [false, true, false, true, false, false, true, false, true, false, true, false];

/**
 * Where a MIDI pitch sits, spelled with sharps.
 * @returns {{ position: number, sharp: boolean }} half spaces below the top line
 */
export function pitchPosition(pitch, clef = 'treble') {
  if (pitch === undefined || pitch === null) return { position: 4, sharp: false };
  const pc = ((pitch % 12) + 12) % 12;
  const step = (Math.floor(pitch / 12) - 1) * 7 + LETTERS[pc];
  return { position: (clef === 'bass' ? 26 : 38) - step, sharp: SHARPS[pc] };
}

function clefFor(track) {
  const pitches = [];
  for (const m of track.measures) for (const v of m.voices) for (const b of v) for (const n of b.notes) if (n.pitch !== undefined) pitches.push(n.pitch);
  pitches.sort((a, b) => a - b);
  return pitches.length && pitches[pitches.length >> 1] < 57 ? 'bass' : 'treble';
}

/* ------------------------------------------------------------------ *
 * Reading a layout
 * ------------------------------------------------------------------ */

/** x of a moment inside a bar: exact on columns, in between by time. */
export function xAtTick(bar, tick) {
  const { columns } = bar;
  if (tick <= columns[0].tick) return columns[0].x;
  let i = columns.length - 1;
  while (i > 0 && columns[i].tick > tick) i--;
  const next = columns[i + 1];
  const x1 = next ? next.x : bar.x + bar.width;
  const t1 = next ? next.tick : Math.max(bar.ticks, columns[i].tick + 1);
  return columns[i].x + (x1 - columns[i].x) * Math.min(1, (tick - columns[i].tick) / (t1 - columns[i].tick));
}

/** x of the column a beat starts in. */
export function xOfBeat(bar, beat) {
  const tick = Math.min(beat.start, bar.ticks);
  let found = bar.columns[0];
  for (const column of bar.columns) if (column.tick <= tick) found = column;
  return found.x;
}
