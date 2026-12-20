/**
 * Legacy score formats (alphaTex and ASCII records written before the
 * GITARPLK engine) must still load into the new model.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAlphaTex, parseAsciiSong } from '../public/engine/legacy.js';
import { buildTimeline, countNotes } from '../public/engine/model.js';

const SCALE = '\\title "Scale Exercise"\n\\tempo 120\n.\n0.6.4 2.6.4 3.6.4 5.6.4 | 0.5.4 2.5.4 3.5.4 5.5.4 |\n0.4.4 2.4.4 3.4.4 5.4.4 | 0.3.4 2.3.4 4.3.4 5.3.4 |';

test('alphaTex scale: metadata, bars, notes', () => {
  const song = parseAlphaTex(SCALE);
  assert.equal(song.title, 'Scale Exercise');
  assert.equal(song.tempo, 120);
  assert.equal(song.masterBars.length, 4);
  assert.equal(countNotes(song), 16);
  const first = song.tracks[0].measures[0].voices[0][0];
  assert.deepEqual([first.notes[0].string, first.notes[0].fret, first.duration], [6, 0, 4]);
  assert.equal(buildTimeline(song).duration, 8); // 16 quarters at 120 bpm
});

test('alphaTex chords, rests, duration carry-over and effects', () => {
  const song = parseAlphaTex('\\tuning D4 A3 F3 C3 G2 C2 . (3.5 3.4).8 r 5.5{h}.8 7.5.8 x.6 3.6{pm} | 3.3{sl}.2 5.3.2');
  const beats = song.tracks[0].measures[0].voices[0];
  assert.deepEqual(song.tracks[0].strings, [62, 57, 53, 48, 43, 36]);
  assert.equal(beats[0].notes.length, 2);
  assert.equal(beats[1].rest, true);
  assert.equal(beats[1].duration, 8);
  assert.equal(beats[2].notes[0].legato, true);
  assert.equal(beats[2].notes[0].legatoKind, 'H');
  assert.equal(beats[4].notes[0].dead, true);
  assert.equal(beats[5].notes[0].palmMute, true);
  assert.equal(song.tracks[0].measures[1].voices[0][0].notes[0].slide, 'legato');
});

test('ASCII record converts through the legacy converter', () => {
  const tab = [
    'e|-----------------|',
    'B|-----------------|',
    'G|-----------------|',
    'D|-----------------|',
    'A|-----3---5h7-----|',
    'E|-0-------------0-|',
  ].join('\n');
  const song = parseAsciiSong({ title: 'Riff', artist: 'Me', bpm: 100, tab, tuningPitches: ['E4', 'B3', 'G3', 'D3', 'A2', 'E2'] });
  assert.equal(song.tempo, 100);
  assert.equal(song.masterBars.length, 1);
  assert.equal(countNotes(song), 5);
  const notes = song.tracks[0].measures[0].voices[0].flatMap((b) => b.notes);
  assert.ok(notes.some((n) => n.fret === 5 && n.legato), 'hammer-on 5h7 kept');
});
