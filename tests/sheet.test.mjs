/** Where notes go on the page: complete, in order, inside the page. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FIXTURES } from '../scripts/lib/harness.mjs';
import { layoutTrack, xAtTick, xOfBeat } from '../public/engine/sheet/layout.js';
import { GLYPHS } from '../public/engine/sheet/glyphs.js';
import { parseGuitarPro } from '../public/engine/parser-gp.js';
import { readSong, BASS, DRUMS, GUITAR } from '../public/js/notation.js';

function assertSound(song, track, width, zoom) {
  const page = layoutTrack(song, track, { width, zoom });
  const at = `${track.name} at ${width} px`;
  assert.equal(page.bars.length, song.masterBars.length, at);
  let y = 0;
  let bar = 0;
  for (const system of page.systems) {
    assert.equal(system.first, bar, `${at}: lines follow each other`);
    assert.ok(Math.abs(system.y - y) < 0.01 && system.height > 0);
    assert.ok(system.staffTop > 0 && system.staffTop + system.staffHeight < system.height);
    let x = system.x;
    for (; bar <= system.last; bar++) {
      const b = page.bars[bar];
      assert.ok(Math.abs(b.x - x) < 0.01, `${at}: bar ${bar + 1} starts where the last one ends`);
      let left = b.x;
      for (const column of b.columns) {
        assert.ok(column.x > left && column.x < b.x + b.width, `${at}: bar ${bar + 1} holds its notes in order`);
        left = column.x;
      }
      x += b.width;
    }
    assert.ok(system.right <= width + 0.5 || system.first === system.last, `${at}: line ${system.index + 1} fits (${system.right})`);
    y += system.height;
  }
  assert.ok(Math.abs(page.height - y) < 0.01);
  return page;
}

test('every part of every test file can be laid out, on a phone and on a wide screen', async () => {
  let parts = 0;
  for (const file of fs.readdirSync(FIXTURES).filter((f) => /\.gp/.test(f))) {
    const song = await parseGuitarPro(new Uint8Array(fs.readFileSync(`${FIXTURES}/${file}`)));
    for (const track of song.tracks) {
      for (const [width, zoom] of [[340, 0.9], [1328, 1.1]]) assertSound(song, track, width, zoom);
      parts++;
    }
  }
  assert.ok(parts > 60);
});

const bars = Array.from({ length: 24 }, (_, i) => (i % 3 ? '8 1.0 | 8 2.1 | 8 3.2 | 8 4.2 | 2 5.3' : '1 6.3'));
const song = readSong({ parts: [{ name: 'Guitar', ...GUITAR, bars }, { name: 'Bass', ...BASS, bars: ['1 4.0'] }, { name: 'Drums', ...DRUMS, bars: ['4 36 42 | 4 38 42 | 4 36 42 | 4 38 46'] }] });

test('strings, drums and pitches get their own kind of staff', () => {
  const [guitar, bass, drums] = song.tracks;
  assert.deepEqual([guitar, bass, drums].map((t) => layoutTrack(song, t, { width: 900 })).map((p) => [p.mode, p.lines]), [['tab', 6], ['tab', 4], ['drums', 5]]);
  assert.equal(layoutTrack(song, { ...guitar, strings: [] }, { width: 900 }).mode, 'notation');
});

test('lines are filled evenly, and zoom puts fewer bars on a line', () => {
  const counts = (zoom) => layoutTrack(song, song.tracks[0], { width: 1200, zoom }).systems.map((s) => s.last - s.first + 1);
  const normal = counts(1);
  const full = normal.slice(0, -1);
  assert.ok(Math.max(...full) - Math.min(...full) <= 1, normal.join());
  assert.ok(normal.at(-1) >= 3, `no lonely bar at the end: ${normal}`);
  assert.ok(counts(1.8).length > normal.length);
  const page = layoutTrack(song, song.tracks[0], { width: 1200 });
  for (const system of page.systems.slice(0, -1)) assert.ok(Math.abs(system.right - 1200) < 0.5, 'full lines end at the right edge');
});

test('the cursor stands on a beat when it sounds and moves evenly between beats', () => {
  const page = layoutTrack(song, song.tracks[0], { width: 1200 });
  const bar = page.bars[1];
  const beats = song.tracks[0].measures[1].voices[0];
  for (const beat of beats) assert.ok(Math.abs(xAtTick(bar, beat.start) - xOfBeat(bar, beat)) < 0.01);
  const [a, b] = [xOfBeat(bar, beats[0]), xOfBeat(bar, beats[1])];
  assert.ok(Math.abs(xAtTick(bar, beats[1].start / 2) - (a + b) / 2) < 0.01);
});

test('short examples carry no bar numbers, tempo or time signature', () => {
  const full = layoutTrack(song, song.tracks[0], { width: 400 });
  const bare = layoutTrack(song, song.tracks[0], { width: 400, bare: true });
  assert.ok(bare.bars[0].lead < full.bars[0].lead);
  assert.equal(bare.systems[0].lanes.heading, undefined);
  assert.ok(bare.height < full.height);
});

test('every sign is a path a canvas can draw', () => {
  for (const [name, glyph] of Object.entries(GLYPHS)) assert.ok(glyph, name);
  assert.ok(Object.keys(GLYPHS).length > 12);
});
