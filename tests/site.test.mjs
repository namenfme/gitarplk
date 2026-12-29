/** Readable addresses, the words of a song page, the plain text tab, names of tunings and instruments. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify, songPath, artistPath, songIdFromPath } from '../public/js/slug.js';
import { aboutHtml, clock, factsOf, matches, partsPhrase, searchable, songDescription, songListHtml, songTitle } from '../public/js/song-page.js';
import { readSong, BASS, DRUMS, ELECTRIC, GUITAR } from '../public/js/notation.js';
import { demoSong } from '../public/js/demo-song.js';
import { textTab } from '../public/engine/text-tab.js';
import { tuningName, stringNames } from '../public/engine/tuning.js';
import { defaultTrack, instrumentOf } from '../public/engine/instruments.js';
import { STANDARD_TUNING } from '../public/engine/model.js';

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

const ode = () =>
  readSong({
    title: 'Ode to Joy',
    tempo: 100,
    parts: [
      { name: 'Lead', ...ELECTRIC, bars: ['4 1.2 | 4 1.2 | 4 1.3 | 4 1.5', '4 1.5 | 4 1.3 | 4 1.2 | 4 1.0'] },
      { name: 'Chords', ...GUITAR, bars: ['1 5.0 4.0 3.2 2.3 1.2'] },
      { name: 'Bass', ...BASS, bars: ['1 2.0', '1 3.0'] },
      { name: 'Kit', ...DRUMS, bars: ['4 49 36 | 4 42 | 4 42 38 | 4 42'] },
    ],
  });
const record = { id: 5, title: 'Ode to Joy', artist: 'Ludwig van Beethoven', source: { format: 'gplk', file: 'x.json' } };

test('facts and words of a song page', () => {
  const model = ode();
  const facts = factsOf(model, defaultTrack(model));
  assert.deepEqual(facts, { bpm: 100, bars: 2, seconds: 5, parts: 4, kinds: ['electric', 'acoustic', 'bass', 'drums'], tuning: 'Standard tuning' });
  assert.equal(partsPhrase(model), 'electric guitar, acoustic guitar, bass and drums');
  const song = { ...record, ...facts };
  assert.match(songTitle(song), /^Ode to Joy Tab by Ludwig van Beethoven/);
  const description = songDescription(song, model);
  assert.ok(description.length <= 165, 'fits a search result snippet');
  assert.match(description, /Ode to Joy/);
  const about = aboutHtml(song, model, 0);
  assert.match(about, /<pre>/);
  assert.match(about, /href="\/artist\/ludwig-van-beethoven"/);
  assert.equal(clock(245), '4:05');
});

test('the list is grouped by artist, and search forgives accents and case', () => {
  const html = songListHtml([{ ...record, id: 1 }, { ...record, id: 2, title: 'Für Elise' }, { ...record, id: 3, title: 'Canon', artist: 'Johann Pachelbel' }]);
  assert.equal(html.match(/class="song-group"/g).length, 2);
  assert.ok(html.indexOf('Pachelbel') < html.indexOf('Beethoven'), 'in alphabetical order');
  assert.ok(matches(searchable('Für Elise Ludwig van Beethoven'), 'beethoven FUR'));
  assert.ok(!matches(searchable('Für Elise Ludwig van Beethoven'), 'elise bach'));
  const bands = songListHtml(['TOOL', 'The Smiths', 'Radiohead', 'julie'].map((artist, id) => ({ ...record, id, artist })));
  assert.deepEqual([...bands.matchAll(/<h3><a[^>]*>([^<]+)/g)].map(([, name]) => name), ['julie', 'Radiohead', 'The Smiths', 'TOOL'], 'a leading “The” does not count');
});

test('a tuning in the search is that tuning and no other', () => {
  const [low, flat, own] = [searchable('Drop D Hey Now'), searchable('E♭ standard Something'), searchable('D standard Drop of Rain')];
  assert.ok(matches(low, 'drop d') && matches(low, 'DROP D hey'));
  assert.ok(!matches(low, 'drop db') && !matches(own, 'drop d'));
  assert.ok(matches(flat, 'Eb standard') && matches(flat, 'e♭ standard') && !matches(flat, 'b standard'));
  assert.ok(matches(own, 'd standard') && matches(own, 'rain drop'));
});

test('plain text tab: strings for a guitar, lanes for drums', () => {
  const lines = textTab(ode(), 0, { maxBars: 8 }).split('\n');
  assert.deepEqual(lines.slice(0, 6).map((l) => l.slice(0, 2)), ['e|', 'B|', 'G|', 'D|', 'A|', 'E|']);
  assert.match(lines[0], /^e\|-2---2---3---5--/);
  const kit = textTab(ode(), 3, { maxBars: 4 });
  assert.match(kit, /^CC\|/m);
  assert.match(kit, /^BD\|/m);
});

test('tunings are called what players call them', () => {
  const tuned = (...change) => STANDARD_TUNING.map((midi, i) => midi + (change[i] || 0));
  assert.equal(tuningName(STANDARD_TUNING), 'Standard tuning');
  assert.equal(tuningName(tuned(-1, -1, -1, -1, -1, -1)), 'E♭ standard');
  assert.equal(tuningName(tuned(0, 0, 0, 0, 0, -2)), 'Drop D');
  assert.equal(tuningName(tuned(-2, -2, -2, -2, -2, -4)), 'Drop C');
  assert.equal(tuningName([62, 57, 55, 50, 45, 38]), 'DADGAD');
  assert.equal(tuningName([43, 38, 33, 28]), 'Standard tuning');
  assert.deepEqual(stringNames(STANDARD_TUNING), ['E', 'B', 'G', 'D', 'A', 'E']);
  assert.deepEqual(stringNames(tuned(-1, -1, -1, -1, -1, -1)), ['E♭', 'B♭', 'G♭', 'D♭', 'A♭', 'E♭']);
});

test('a part is what its name says, else what its sound says', () => {
  const kind = (name, program, strings = STANDARD_TUNING) => instrumentOf({ name, program, strings }).kind;
  assert.equal(kind('Guitar', 25), 'acoustic');
  assert.equal(kind('Guitar', 30), 'electric');
  assert.equal(kind('Distortion', 25), 'electric');
  assert.equal(kind('Acoustic', 30), 'acoustic');
  assert.equal(kind('Bass', 25), 'bass');
  assert.equal(kind('Track 4', 33, [43, 38, 33, 28]), 'bass');
  assert.equal(kind('Voice', 25), 'voice');
  assert.equal(kind('', 0, []), 'keys');
  assert.equal(instrumentOf({ name: 'Anything', isPercussion: true }).kind, 'drums');
});

test('the tune on the home page is whole: every bar of every part is full', () => {
  const song = demoSong();
  for (const track of song.tracks) {
    track.measures.forEach((measure, i) => {
      const beats = measure.voices[0] || [];
      if (!beats.length) return;
      assert.equal(beats.reduce((sum, beat) => sum + beat.ticks, 0), song.masterBars[i].ticks, `${track.name}, bar ${i + 1}`);
    });
  }
});
