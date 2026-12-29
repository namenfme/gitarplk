/** The songs with their settings: the data is whole and sound, and so are the pages made of it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sounds, readTuning, soundKey } from '../site/sounds/index.mjs';
import { settingsHtml, soundDescription, soundPageHtml, soundTitle } from '../site/sound-page.mjs';
import { matches } from '../public/js/song-page.js';

const folder = new URL('../site/sounds/', import.meta.url);
const inRange = (value, low, high) => typeof value === 'number' && value >= low && value <= high;
const where = (song, sound) => `${song.artist}, ${song.title}${sound ? `, ${sound.name}` : ''}`;

test('every song is there once, with an address, a tab and one to three sounds', () => {
  assert.ok(sounds.length > 100, `${sounds.length} songs`);
  assert.equal(new Set(sounds.map((song) => song.key)).size, sounds.length, 'two songs share an address');
  assert.equal(new Set(sounds.map((song) => song.tab)).size, sounds.length, 'two songs share a tab');
  for (const song of sounds) {
    assert.match(song.path, /^\/song\/[a-z0-9]+(-[a-z0-9]+)*$/, where(song));
    assert.equal(song.key, soundKey(song));
    assert.match(song.tabUrl, /^https:\/\/www\.songsterr\.com\/a\/wsa\/[a-z0-9-]+-tab-s\d+$/, where(song));
    assert.ok(song.kinds.includes('electric') || song.kinds.includes('acoustic'), `${where(song)}: no guitar in the tab`);
    assert.ok(inRange(song.sounds.length, 1, 3), where(song));
    if (song.album) assert.ok(inRange(song.year, 1960, 2030), where(song));
  }
});

test('knobs, sliders and words of every sound are filled in', () => {
  for (const song of sounds) {
    for (const sound of song.sounds) {
      const at = where(song, sound);
      assert.match(sound.pickup, /^(Neck|Bridge|Both|Bridge and middle) (humbucker|pickups?|single-coil)\b|^Steel-string acoustic$|^Acoustic, /, at);
      assert.ok(sound.tip && sound.tip.length <= 130 && /[.?!”]$/.test(sound.tip), `${at}: ${sound.tip}`);
      for (const [knob, value] of sound.amp.knobs) assert.ok(inRange(value, 0, 10) && Number.isInteger(value * 2), `${at}, amp ${knob}: ${value}`);
      for (const { name, like, knobs, bands, how } of sound.pedals) {
        assert.ok(name && like && [knobs, bands, how].filter(Boolean).length === 1, `${at}, ${name}`);
        for (const [knob, value] of knobs || []) assert.ok(knob === 'Time' ? inRange(value, 20, 1000) : inRange(value, 0, 10) && Number.isInteger(value * 2), `${at}, ${name} ${knob}: ${value}`);
        for (const [band, value] of bands || []) assert.ok(inRange(value, -12, 12), `${at}, ${band}: ${value}`);
      }
    }
  }
});

test('an amp gets as many numbers as it has knobs', async () => {
  for (const file of fs.readdirSync(folder).filter((name) => !['index.mjs', 'gear.mjs'].includes(name))) {
    const { default: artists } = await import(new URL(file, folder));
    for (const { artist, songs } of [artists].flat()) {
      for (const { title, sounds: list } of songs) {
        for (const { name, amp, set } of list) assert.equal(set.split(' ').length, amp.knobs.length, `${artist}, ${title}, ${name}`);
      }
    }
  }
});

test('whatever is said about a recording names its source', () => {
  for (const song of sounds) {
    if (song.gear || song.fact) assert.ok(song.sources.length, `${where(song)}: a claim without a source`);
    for (const { name, url } of song.sources) assert.ok(name && new URL(url).protocol === 'https:', where(song));
  }
});

test('tunings: the notes, the strings to turn, and how to say it', () => {
  const turned = (text) => readTuning(text).strings.map(({ change }) => change);
  assert.deepEqual(turned('E A D G B E'), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(turned('C G C F A D'), [-4, -2, -2, -2, -2, -2]);
  assert.deepEqual(turned('Eb Ab Db Gb Bb Eb'), [-1, -1, -1, -1, -1, -1]);
  assert.equal(readTuning('D A D G B E').hint, 'Only the lowest string changes: a whole step down.');
  assert.equal(readTuning('C# G# C# F# A# D#').hint, 'Every string half a step down, and the lowest one a whole step more.');
  assert.equal(readTuning('C F C G B E').hint, 'From standard, turn E down to C, A down to F and D down to C.');
  assert.match(readTuning('F# B E A D G B E').hint, /^For an eight-string guitar\. Nothing to change\.$/);
  for (const song of sounds) {
    const { strings } = song.tuning;
    assert.ok(inRange(strings.length, 6, 8), where(song));
    for (let i = 1; i < strings.length; i++) assert.ok(strings[i].midi > strings[i - 1].midi, `${where(song)}: string ${i + 1} is not above the one before`);
  }
});

test('titles and descriptions fit a search result, and no two are the same', () => {
  assert.equal(new Set(sounds.map(soundTitle)).size, sounds.length);
  assert.equal(new Set(sounds.map(soundDescription)).size, sounds.length);
  for (const song of sounds) {
    assert.ok(soundTitle(song).startsWith(`${song.title} by ${song.artist}`), soundTitle(song));
    assert.ok(soundDescription(song).length <= 165, soundDescription(song));
  }
});

test('pages say everything in words, and hold nothing the security policy forbids', () => {
  for (const song of sounds) {
    for (const html of [soundPageHtml(song, []), settingsHtml(song)]) {
      assert.doesNotMatch(html, /undefined|NaN|\bnull\b|\[object/, where(song));
      assert.doesNotMatch(html, /\sstyle=|\son\w+=|<script/, where(song));
      assert.equal(html.match(/class="peg[ "]/g).length, song.tuning.strings.length, where(song));
      assert.equal(html.match(/class="amp"/g).length, song.sounds.length, where(song));
      for (const [, turned] of html.matchAll(/<path class="k(\w+)"/g)) assert.ok(inRange(Number(turned), 0, 20), `${where(song)}: k${turned}`);
    }
  }
  const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  for (let i = 0; i <= 20; i++) assert.ok(css.includes(`.k${i} { --at: ${i / 2}; }`), `style.css turns a knob to ${i / 2}`);
});

test('search finds songs by name, artist and tuning', () => {
  const found = (query) => sounds.filter((song) => matches(song.find, query)).map((song) => song.tuning.name);
  assert.deepEqual([...new Set(found('drop d'))], ['Drop D']);
  assert.deepEqual([...new Set(found('Drop C♯'))], ['Drop C♯']);
  assert.deepEqual(found('drop db'), found('drop c#'));
  assert.deepEqual([...new Set(found('D standard'))], ['D standard']);
  assert.deepEqual([...new Set(found('half step down'))], ['E♭ standard']);
  assert.equal(found('nirvana').length, sounds.filter((song) => song.artist === 'Nirvana').length);
  assert.equal(sounds.filter((song) => matches(song.find, 'pantera walk')).length, 1);
  assert.ok(found('drop c deftones').length > 1);
});
