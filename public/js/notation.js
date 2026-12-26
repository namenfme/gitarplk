/**
 * Short pieces of music written as text: the tune on the home page and the
 * examples of the guide.
 *
 * A bar is a row of beats divided by |. A beat is its length and its notes,
 * '8. 6.0 5.2h' is a dotted eighth with two notes. A note is string.fret, or
 * a General MIDI drum, with a letter behind it for the way it is played. A
 * word after an apostrophe is written above the beat.
 */

import { createSong, createMasterBar, createTrack, createBeat, createNote, finishSong, STANDARD_TUNING } from '../engine/model.js';

const LETTERS = {
  a: { accent: true },
  b: { bend: { points: [{ position: 0, value: 0 }, { position: 0.5, value: 2 }, { position: 1, value: 2 }] } },
  h: { legato: true }, // hammer-on or pull-off to the next note
  n: { harmonic: 'natural' },
  p: { palmMute: true },
  s: { slide: 'shift' },
  t: { tie: true },
  v: { vibrato: true },
  x: { dead: true },
};

function readBeat(text) {
  const [length, ...words] = text.trim().split(/\s+/);
  const label = words.find((word) => word.startsWith("'"));
  return createBeat({
    duration: parseInt(length, 10),
    dots: length.endsWith('.') ? 1 : 0,
    ...(label ? { text: label.slice(1) } : {}),
    notes: words
      .filter((word) => word !== label)
      .map((word) => {
        const [, string, fret, letter] = word.match(/^(\d+)(?:\.(\d+)([a-z]?))?$/);
        return fret === undefined ? { drum: Number(string) } : createNote(Number(string), Number(fret), structuredClone(LETTERS[letter] || {}));
      }),
  });
}

export const GUITAR = { program: 25, strings: STANDARD_TUNING };
export const ELECTRIC = { program: 30, strings: STANDARD_TUNING };
export const BASS = { program: 33, strings: [43, 38, 33, 28] };
export const DRUMS = { program: 0, strings: [], isPercussion: true };

/**
 * @param {{ title?: string, tempo?: number, time?: number[], parts: Array<{ name: string, bars: string[], program: number, strings: number[], isPercussion?: boolean }> }} music
 */
export function readSong({ title = '', tempo = 100, time = [4, 4], parts }) {
  const count = Math.max(...parts.map((part) => part.bars.length));
  return finishSong(createSong({
    title,
    tempo,
    masterBars: Array.from({ length: count }, () => createMasterBar({ timeSignature: time.slice() })),
    tracks: parts.map(({ bars, strings, ...part }) => createTrack({ ...part, strings: strings.slice(), measures: bars.map((bar) => ({ voices: [bar.split('|').map(readBeat)] })) })),
  }));
}
