/**
 * Verifies the legacy text formats still open in the engine:
 *
 *   - every ASCII tab in data/songs.json (song.tab), and every inline
 *     alphaTex score (source.format 'alphatex'), parses into the GITARPLK
 *     model as exactly one guitar track with 6-8 strings and some notes;
 *   - a built-in ASCII sample keeps its hammer-on and slide marks
 *     on the right notes, so the converter's technique mapping is checked
 *     even when the catalogue has no ASCII songs.
 *
 * Most catalogue entries carry a rig but no score (status "needs-score"), so
 * they have nothing to convert and are reported as skipped rather than failed.
 *
 * Run with: npm run verify:converter
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAsciiSong, parseAlphaTex } from '../public/engine/legacy.js';
import { countNotes } from '../public/engine/model.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const songs = JSON.parse(fs.readFileSync(path.join(root, '..', 'data', 'songs.json'), 'utf8'));

// A guitar staff has 6-8 strings. Anything else means a bass or another
// instrument has crept back into the converter.
const MIN_STRINGS = 6;
const MAX_STRINGS = 8;

let failures = 0;
let converted = 0;
let skipped = 0;

function check(label, parse) {
  process.stdout.write(`\n=== ${label} ===\n`);
  try {
    const song = parse();
    converted++;
    if (song.tracks.length !== 1) {
      failures++;
      console.log(`  FAIL expected exactly 1 guitar track, got ${song.tracks.length}`);
      return null;
    }
    const track = song.tracks[0];
    const strings = track.strings.length;
    const notes = countNotes(song);
    if (strings < MIN_STRINGS || strings > MAX_STRINGS) {
      failures++;
      console.log(`  FAIL "${track.name}" has ${strings} strings - not a guitar`);
      return null;
    }
    if (notes === 0) {
      failures++;
      console.log('  FAIL no notes');
      return null;
    }
    console.log(`  OK  "${track.name}" strings=${strings} bars=${song.masterBars.length} notes=${notes}`);
    return song;
  } catch (error) {
    failures++;
    console.log(`  FAIL ${error.message}`);
    return null;
  }
}

for (const song of songs) {
  const format = song.source && song.source.format;
  if (song.tab && song.tab.trim()) {
    check(`${song.artist} - ${song.title} (ASCII)`, () => parseAsciiSong(song));
  } else if (format === 'alphatex' && song.source.data) {
    check(`${song.artist} - ${song.title} (alphaTex)`, () => parseAlphaTex(song.source.data));
  } else {
    skipped++;
  }
}

// Built-in sample: techniques must land on the notes they belong to.
const sample = {
  title: 'Converter sample',
  artist: 'GITARPLK',
  bpm: 100,
  tuningPitches: ['E4', 'B3', 'G3', 'D3', 'A2', 'E2'],
  tab: [
    'e|-------------------|',
    'B|-------------------|',
    'G|--5h7--7/9--9~~----|',
    'D|-------------------|',
    'A|-------------------|',
    'E|-0-----------------|',
  ].join('\n'),
};
const parsed = check('Built-in ASCII sample', () => parseAsciiSong(sample));
if (parsed) {
  const notes = [];
  for (const measure of parsed.tracks[0].measures) {
    for (const beat of measure.voices[0]) for (const note of beat.notes) notes.push(note);
  }
  const g = notes.filter((n) => n.string === 3).map((n) => n.fret);
  const expectations = [
    ['G string frets 5 7 7 9 9', g.join(' ') === '5 7 7 9 9'],
    ['5 hammers on to 7', notes.some((n) => n.string === 3 && n.fret === 5 && n.legato)],
    ['7 slides to 9', notes.some((n) => n.string === 3 && n.fret === 7 && n.slide)],
    // The ASCII converter has no vibrato; the ~~ tail must not invent notes.
    ['~~ adds no notes', notes.length === 6],
    ['low E open', notes.some((n) => n.string === 6 && n.fret === 0)],
  ];
  for (const [label, ok] of expectations) {
    if (!ok) failures++;
    console.log(`  ${ok ? 'OK ' : 'FAIL'} ${label}`);
  }
}

console.log(`\n${converted} converted, ${skipped} skipped (no text score), ${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);
