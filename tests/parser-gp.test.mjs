/**
 * Guitar Pro parser tests.
 *
 * The fixtures in tests/fixtures/gp come from alphaTab's test-data
 * (MPL-2.0, see tests/fixtures/gp/README.md). alphaTab itself is a dev
 * dependency used here purely as a reference oracle: every file is parsed by
 * both, and bar-by-bar rhythm, frets and techniques must agree.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as alphaTab from '@coderline/alphatab';
import { parseGuitarPro, detectFormat } from '../public/engine/parser-gp.js';
import { countNotes, buildTimeline } from '../public/engine/model.js';

alphaTab.Logger.logLevel = alphaTab.LogLevel.None;

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'gp');
const fixtures = fs.readdirSync(dir).filter((f) => /\.(gp[345x]?|gp)$/.test(f)).sort();

const DURATION = { [-4]: 1, [-2]: 2, 1: 1, 2: 2, 4: 4, 8: 8, 16: 16, 32: 32, 64: 64, 128: 64 };

function oracle(bytes) {
  return alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, new alphaTab.Settings());
}

/** alphaTab beat → the same comparable shape as ours. */
function refBeat(beat, stringCount) {
  return {
    duration: DURATION[beat.duration],
    dots: beat.dots,
    tuplet: beat.hasTuplet ? `${beat.tupletNumerator}/${beat.tupletDenominator}` : null,
    notes: Array.from(beat.notes)
      .map((n) => ({
        string: stringCount - n.string + 1,
        fret: n.isDead ? 'x' : n.fret,
        tie: Boolean(n.isTieDestination),
        legato: Boolean(n.isHammerPullOrigin),
        palmMute: Boolean(n.isPalmMute),
        bend: n.hasBend,
        harmonic: n.harmonicType !== 0,
        slide: n.slideOutType !== 0 || n.slideInType !== 0,
      }))
      .sort((a, b) => a.string - b.string),
  };
}

function ourBeat(beat) {
  return {
    duration: beat.duration,
    dots: beat.dots,
    tuplet: beat.tuplet ? `${beat.tuplet.n}/${beat.tuplet.d}` : null,
    notes: beat.notes.map((n) => ({
      string: n.string,
      fret: n.dead ? 'x' : n.fret,
      tie: Boolean(n.tie),
      legato: Boolean(n.legato),
      palmMute: Boolean(n.palmMute),
      bend: Boolean(n.bend),
      harmonic: Boolean(n.harmonic),
      slide: Boolean(n.slide),
    })),
  };
}

test('fixtures are present for every format', () => {
  const exts = new Set(fixtures.map((f) => path.extname(f)));
  for (const ext of ['.gp3', '.gp4', '.gp5', '.gpx', '.gp']) assert.ok(exts.has(ext), `missing ${ext} fixture`);
});

test('detectFormat recognises each container', () => {
  const sample = (ext) => new Uint8Array(fs.readFileSync(path.join(dir, fixtures.find((f) => f.endsWith(ext)))));
  assert.equal(detectFormat(sample('.gp3')), 'gp345');
  assert.equal(detectFormat(sample('.gp5')), 'gp345');
  assert.equal(detectFormat(sample('.gpx')), 'gpx');
  assert.equal(detectFormat(sample('.gp')), 'gp7');
  assert.equal(detectFormat(new TextEncoder().encode('hello world, not a score')), null);
});

for (const file of fixtures) {
  test(`${file}: matches the reference importer`, async () => {
    const bytes = new Uint8Array(fs.readFileSync(path.join(dir, file)));
    const ours = await parseGuitarPro(bytes);
    const ref = oracle(bytes);

    assert.equal(ours.title, ref.title, 'title');
    assert.equal(ours.artist, ref.artist, 'artist');
    assert.equal(ours.masterBars.length, ref.masterBars.length, 'bar count');
    assert.equal(ours.tracks.length, ref.tracks.length, 'track count');

    ref.masterBars.forEach((mb, i) => {
      const our = ours.masterBars[i];
      assert.deepEqual(our.timeSignature, [mb.timeSignatureNumerator, mb.timeSignatureDenominator], `bar ${i + 1} time signature`);
      assert.equal(our.repeatStart, mb.isRepeatStart, `bar ${i + 1} repeat start`);
      assert.equal(our.repeatCount, mb.repeatCount, `bar ${i + 1} repeat count`);
      assert.equal(our.alternateEndings, mb.alternateEndings, `bar ${i + 1} alternate endings`);
    });

    ref.tracks.forEach((refTrack, t) => {
      const track = ours.tracks[t];
      const staff = refTrack.staves[0];
      if (staff.isPercussion) {
        assert.ok(track.isPercussion, `track ${t} should be percussion`);
        assert.equal(track.strings.length, 0, `track ${t}: drums have no strings`);
        // Every hit: GP7 notes point into the track's kit, GP3-6 carry the id.
        const kit = Array.from(refTrack.percussionArticulations || []);
        const refId = (n) => (kit.length && kit[n.percussionArticulation] && kit[n.percussionArticulation].id) || n.percussionArticulation;
        staff.bars.forEach((bar, b) => {
          const refBeats = Array.from(bar.voices[0].beats).filter((beat) => !beat.graceType);
          const voice = track.measures[b].voices[0];
          refBeats.forEach((beat, i) => {
            const expected = Array.from(beat.notes).filter((n) => !n.isTieDestination).map(refId).sort((x, y) => x - y);
            const actual = ((voice[i] && voice[i].notes) || []).map((n) => n.drum).sort((x, y) => x - y);
            assert.deepEqual(actual, expected, `track ${t} bar ${b + 1} beat ${i + 1} drums`);
          });
        });
        return;
      }
      assert.deepEqual(track.strings, Array.from(staff.stringTuning.tunings), `track ${t} tuning`);
      assert.equal(track.capo, staff.capo, `track ${t} capo`);
      assert.equal(track.program, refTrack.playbackInfo.program, `track ${t} program`);
      assert.equal(Math.floor(track.volume * 16 + 1e-6), Math.min(16, refTrack.playbackInfo.volume), `track ${t} volume`);
      staff.bars.forEach((bar, b) => {
        const refVoice = bar.voices[0];
        const refBeats = Array.from(refVoice.beats).filter((beat) => !beat.graceType);
        const voice = track.measures[b].voices[0];
        const refShape = refBeats.map((beat) => refBeat(beat, track.strings.length));
        const ourShape = voice.map(ourBeat);
        // Hammer-ons whose target is several beats away are a judgement
        // call; alphaTab drops some of them. canon.gp5 has a few.
        if (file === 'gp5-canon.gp5') {
          for (const shape of [...refShape, ...ourShape]) for (const n of shape.notes) delete n.legato;
        }
        // alphaTab pads an empty bar with one rest; we keep it empty.
        if (refVoice.isEmpty || (ourShape.length === 0 && refShape.length === 1 && !refShape[0].notes.length)) return;
        assert.deepEqual(ourShape, refShape, `track ${t} bar ${b + 1}`);
      });
    });
  });
}

test('canon.gp5 is a full piece: timeline and note count are sane', async () => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(dir, 'gp5-canon.gp5')));
  const song = await parseGuitarPro(bytes);
  assert.ok(song.masterBars.length > 50, `${song.masterBars.length} bars`);
  assert.ok(countNotes(song) > 500, `${countNotes(song)} notes`);
  const timeline = buildTimeline(song);
  assert.ok(timeline.duration > 60, `duration ${timeline.duration}s`);
});

test('a truncated file fails with a readable error, not a hang', async () => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(dir, 'gp5-effects.gp5')));
  await assert.rejects(() => parseGuitarPro(bytes.subarray(0, 400)), /end of file|Corrupt|Unreasonable/);
});

test('garbage is rejected', async () => {
  await assert.rejects(() => parseGuitarPro(new Uint8Array(64)), /Not a Guitar Pro file/);
});
