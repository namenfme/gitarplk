/**
 * Site tests: readable URLs, the page words around a song, the text tab and
 * the starter songs that ship with the code.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { slugify, songPath, artistPath, songIdFromPath } from '../public/js/slug.js';
import { songTitle, songDescription, partsPhrase, partKinds, hasPlayableScore, aboutHtml } from '../public/js/song-page.js';
import { deserializeSong } from '../public/engine/model.js';
import { textTab } from '../public/engine/text-tab.js';
import { instrumentOf, hasTablature } from '../public/engine/instruments.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STARTER = path.join(ROOT, 'public', 'starter');
const starters = JSON.parse(fs.readFileSync(path.join(STARTER, 'index.json'), 'utf8'));
const loadStarter = (record) => deserializeSong(JSON.parse(fs.readFileSync(path.join(ROOT, 'public', record.source.url), 'utf8')));

test('slugify makes readable ASCII words', () => {
  assert.equal(slugify('Für Elise'), 'fur-elise');
  assert.equal(slugify('Guns N’ Roses & Friends'), 'guns-n-roses-and-friends');
  assert.equal(slugify('Кино — Группа крови'), 'kino-gruppa-krovi');
  assert.equal(slugify('Motörhead: Ace of Spades!'), 'motorhead-ace-of-spades');
  assert.equal(slugify('???'), 'song');
  assert.equal(slugify('x'.repeat(200)).length, 80);
});

test('song paths carry the id and round-trip', () => {
  const song = { id: 42, artist: 'Alice in Chains', title: 'Would?' };
  assert.equal(songPath(song), '/tab/42-alice-in-chains-would');
  assert.equal(songIdFromPath(songPath(song)), 42);
  assert.equal(songIdFromPath('/tab/42'), 42);
  assert.equal(songIdFromPath('/tab/abc'), null);
  assert.equal(artistPath('Alice in Chains'), '/artist/alice-in-chains');
});

test('starter songs are complete, playable and public domain arrangements', () => {
  assert.ok(starters.length >= 6);
  const ids = new Set();
  for (const record of starters) {
    assert.ok(record.id >= 100001, `${record.title}: starter ids start at 100001`);
    assert.ok(!ids.has(record.id), `${record.title}: unique id`);
    ids.add(record.id);
    assert.equal(record.status, 'approved');
    assert.equal(record.source.format, 'gplk');
    assert.ok(hasPlayableScore(record));
    assert.equal(record.tuningPitches.length, 6);

    const model = loadStarter(record);
    assert.ok(model.tracks.length >= 2, `${record.title}: a band, not a solo line`);
    assert.deepEqual(record.kinds, partKinds(model), `${record.title}: kinds match the score`);
    assert.ok(model.tracks.some(hasTablature), `${record.title}: has a part drawn as tab`);
    assert.equal(model.tempo, record.bpm);
    // Every measure of every track is full: no beat runs over or stops short.
    for (const track of model.tracks) {
      track.measures.forEach((measure, i) => {
        const used = measure.voices[0].reduce((sum, beat) => sum + beat.ticks, 0);
        assert.equal(used, model.masterBars[i].ticks, `${record.title} / ${track.name}: bar ${i + 1}`);
      });
    }
  }
});

test('starter lead parts are fretted within reach', () => {
  for (const record of starters) {
    const model = loadStarter(record);
    const lead = model.tracks[0];
    assert.ok(hasTablature(lead));
    for (const measure of lead.measures) {
      for (const beat of measure.voices[0]) {
        const frets = beat.notes.map((n) => n.fret);
        assert.ok(frets.every((f) => f >= 0 && f <= 17), `${record.title}: fret in range`);
        const fretted = frets.filter((f) => f > 0);
        if (fretted.length > 1) assert.ok(Math.max(...fretted) - Math.min(...fretted) <= 4, `${record.title}: chord spans at most 4 frets`);
        assert.equal(new Set(beat.notes.map((n) => n.string)).size, beat.notes.length, `${record.title}: one note per string`);
      }
    }
  }
});

test('page words for a starter song', () => {
  const record = starters.find((s) => s.title === 'Ode to Joy');
  const model = loadStarter(record);
  assert.equal(partsPhrase(model), 'electric guitar, acoustic guitar, bass and drums');
  assert.match(songTitle(record), /^Ode to Joy Tab by Ludwig van Beethoven/);
  const description = songDescription(record, model);
  assert.ok(description.length <= 165, 'fits a search result snippet');
  assert.match(description, /Interactive Ode to Joy tab/);
  const about = aboutHtml(record, model, 0);
  assert.match(about, /<pre>/);
  assert.match(about, /href="\/artist\/ludwig-van-beethoven"/);
});

test('text tab: six strings for a guitar part, nothing for notation', () => {
  const ode = loadStarter(starters.find((s) => s.title === 'Ode to Joy'));
  const lines = textTab(ode, 0, { maxBars: 8 }).split('\n');
  assert.deepEqual(lines.slice(0, 6).map((l) => l.slice(0, 2)), ['e|', 'B|', 'G|', 'D|', 'A|', 'E|']);
  // The tab starts where the music does (after the two-bar intro): F# on the 2nd fret.
  assert.match(lines[0], /^e\|-2---2---3---5--\|/);

  const elise = loadStarter(starters.find((s) => s.title === 'Für Elise'));
  const piano = elise.tracks.findIndex((t) => instrumentOf(t).kind === 'keys');
  assert.ok(piano > 0);
  assert.equal(textTab(elise, piano), '');

  const drums = ode.tracks.findIndex((t) => t.isPercussion);
  const kit = textTab(ode, drums, { maxBars: 4 });
  assert.match(kit, /^CC\|/m);
  assert.match(kit, /^BD\|/m);
});
