/**
 * Plain-text tablature, the kind people paste into forums:
 *
 *   e|-----0-----|-------3---|
 *   B|---1---1---|-----0-----|
 *   G|-2-------2-|---0-------|
 *
 * Drum parts become a drum tab (HH|x-x-x-x-|, SD|----o---|, BD|o-------|).
 * Parts written as pitches (keys, vocals) have no text form and give ''.
 *
 * Used for the text version under each song page (search engines read it)
 * and nothing else, so it favours readability over completeness: voice 1
 * only, techniques as the usual letters (h p / \ b ~ x <12>).
 */

import { drumInfo } from './instruments.js';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const DRUM_ORDER = ['CC', 'CH', 'SP', 'RD', 'RB', 'HH', 'T1', 'T2', 'T3', 'SD', 'SS', 'FT', 'BD', 'HF'];

/**
 * @param {object} song finished song
 * @param {number} trackIndex
 * @param {{ maxBars?: number, width?: number }} [options]
 * @returns {string} the tab, or '' when the part has no text form
 */
export function textTab(song, trackIndex, { maxBars = 64, width = 78 } = {}) {
  const track = song.tracks[trackIndex];
  if (!track) return '';
  // Start at the part's first note: an intro of empty bars says nothing.
  const total = song.masterBars.length;
  let first = track.measures.findIndex((m) => m && m.voices.some((v) => v.some((b) => !b.rest && b.notes.length)));
  if (first < 0) return '';
  const last = Math.min(total, first + maxBars);
  let text = '';
  if (track.isPercussion) text = drumTab(song, track, first, last, width);
  else if (track.strings && track.strings.length) text = fretTab(song, track, first, last, width);
  if (text && (first > 0 || last < total)) text += `\n(bars ${first + 1}–${last} of ${total})`;
  return text;
}

/* ---------------- Fretted parts ---------------- */

function fretTab(song, track, first, last, width) {
  const strings = track.strings.length;
  const names = track.strings.map((midi) => NOTE_NAMES[((midi % 12) + 12) % 12]);
  // The top string is written lower-case when another string has its name (e … E).
  if (names.slice(1).includes(names[0])) names[0] = names[0].toLowerCase();
  const labelWidth = Math.max(...names.map((n) => n.length));
  const labels = names.map((n) => n.padEnd(labelWidth));

  const bars = [];
  for (let mi = first; mi < last; mi++) {
    const voice = (track.measures[mi] && track.measures[mi].voices[0]) || [];
    const rows = Array.from({ length: strings }, () => '');
    voice.forEach((beat, bi) => {
      const tokens = new Array(strings).fill('');
      if (!beat.rest) {
        for (const note of beat.notes) {
          if (note.string < 1 || note.string > strings || note.tie) continue;
          tokens[note.string - 1] = noteToken(note, nextFret(track, mi, bi, note.string, last));
        }
      }
      const cell = Math.max(1, ...tokens.map((t) => t.length)) + spacing(beat);
      tokens.forEach((t, s) => {
        rows[s] += '-' + t.padEnd(cell - 1, '-');
      });
    });
    bars.push(rows.map((r) => r || '----'));
  }
  return layout(bars, labels, width);
}

function noteToken(note, next) {
  if (note.dead) return 'x';
  let t = note.harmonic ? `<${note.fret}>` : String(note.fret);
  if (note.bend && note.bend.points && note.bend.points.length) {
    const peak = Math.max(...note.bend.points.map((p) => p.value));
    if (peak > 0) t += `b${note.fret + Math.round(peak)}`;
  }
  if (note.slide) t += next !== null && next < note.fret ? '\\' : '/';
  else if (note.legato && next !== null) t += next >= note.fret ? 'h' : 'p';
  if (note.vibrato) t += '~';
  return t;
}

/** Fret of the next note on the same string (this bar or the next), for h/p and slide direction. */
function nextFret(track, mi, bi, string, count) {
  for (let m = mi; m < Math.min(count, mi + 2); m++) {
    const voice = (track.measures[m] && track.measures[m].voices[0]) || [];
    for (let b = m === mi ? bi + 1 : 0; b < voice.length; b++) {
      const note = voice[b].notes.find((n) => n.string === string);
      if (note) return note.fret;
    }
  }
  return null;
}

/* ---------------- Drums ---------------- */

function drumTab(song, track, first, last, width) {
  const rowKey = (id) => {
    const short = drumInfo(id).short;
    return short === 'OH' ? 'HH' : short;
  };
  const used = new Set();
  for (let mi = first; mi < last; mi++) {
    for (const beat of (track.measures[mi] && track.measures[mi].voices[0]) || []) {
      for (const note of beat.notes) used.add(rowKey(note.drum));
    }
  }
  if (!used.size) return '';
  const keys = [...used].sort((a, b) => order(a) - order(b));
  const labels = keys.map((k) => k.padEnd(2));

  const bars = [];
  for (let mi = first; mi < last; mi++) {
    const voices = (track.measures[mi] && track.measures[mi].voices) || [];
    // Merge all voices on a grid of the shortest note in the bar.
    const hits = [];
    let step = 960;
    for (const voice of voices) {
      for (const beat of voice) {
        step = Math.min(step, beat.ticks);
        if (!beat.rest) for (const note of beat.notes) hits.push({ start: beat.start, note });
      }
    }
    step = Math.max(240, step);
    const total = song.masterBars[mi] ? barTicks(song.masterBars[mi]) : 3840;
    const cells = Math.max(1, Math.round(total / step));
    const rows = keys.map(() => new Array(cells).fill('-'));
    for (const { start, note } of hits) {
      const cell = Math.min(cells - 1, Math.round(start / step));
      const row = keys.indexOf(rowKey(note.drum));
      rows[row][cell] = drumChar(note);
    }
    bars.push(rows.map((r) => r.join('')));
  }
  return layout(bars, labels, width);
}

function order(key) {
  const i = DRUM_ORDER.indexOf(key);
  return i < 0 ? DRUM_ORDER.length : i;
}

function drumChar(note) {
  const info = drumInfo(note.drum);
  if (note.ghost) return 'g';
  if (info.short === 'OH') return 'o';
  const ch = { o: 'o', x: 'x', X: 'X', ox: 'o', half: 'o', d: 'd', t: '^' }[info.head] || 'o';
  return note.accent && ch === 'o' ? 'O' : ch;
}

function barTicks(masterBar) {
  const [num, den] = masterBar.timeSignature;
  return (3840 / den) * num;
}

/* ---------------- Shared ---------------- */

/** Longer notes get more room, so rhythm can be read roughly from spacing. */
function spacing(beat) {
  if (beat.ticks >= 1920) return 5;
  if (beat.ticks >= 960) return 3;
  if (beat.ticks >= 480) return 2;
  return 1;
}

/** Joins bars into systems no wider than `width`, one block per system. */
function layout(bars, labels, width) {
  const blocks = [];
  let current = null;
  const labelWidth = labels[0].length + 1;
  for (const bar of bars) {
    const barWidth = bar[0].length + 1;
    if (!current || (current.width + barWidth > width - labelWidth && current.width > 0)) {
      current = { rows: labels.map((l) => `${l}|`), width: 0 };
      blocks.push(current);
    }
    bar.forEach((row, i) => {
      current.rows[i] += `${row}|`;
    });
    current.width += barWidth;
  }
  return blocks.map((b) => b.rows.join('\n')).join('\n\n');
}
