/** Writing tabs: a bar stays full whatever is done to it, and every step can be undone. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Editor, blankSong, fitBar, restsBetween } from '../public/engine/editor.js';
import { beatTicks, deserializeSong, masterBarTicks, serializeSong } from '../public/engine/model.js';

/** "8[6:12] 4.r" */
const show = (ed, mi = ed.caret.mi) =>
  ed.track.measures[mi].voices[0].map((b) => `${b.duration}${'.'.repeat(b.dots)}${b.tuplet ? 't' : ''}${b.notes.length ? `[${b.notes.map((n) => n.drum ?? `${n.string}:${n.dead ? 'x' : n.fret}`)}]` : 'r'}`).join(' ');

function open(kind = 'guitar') {
  const seen = { refused: 0, notes: [] };
  const ed = new Editor(blankSong(kind), { onRefuse: () => seen.refused++, onNote: (note) => seen.notes.push(note) });
  return { ed, seen };
}

function assertFull(ed) {
  for (const track of ed.song.tracks) {
    track.measures.forEach((measure, i) => {
      for (const voice of measure.voices) {
        if (!voice.length) continue;
        const total = voice.reduce((sum, b) => sum + beatTicks(b), 0);
        assert.ok(Math.abs(total - masterBarTicks(ed.song.masterBars[i])) < 40, `${track.name}, bar ${i + 1}: ${total}`);
      }
    });
  }
}

test('rests fill a bar the way it is counted', () => {
  assert.deepEqual(restsBetween(0, 3840).map((b) => b.duration), [1]);
  assert.deepEqual(restsBetween(480, 3840).map((b) => b.duration), [8, 4, 2]);
  assert.deepEqual(restsBetween(320, 960).map((b) => [b.duration, b.tuplet?.n]), [[8, 3], [8, 3]]);
  assert.equal(fitBar([], 2880).reduce((sum, b) => sum + beatTicks(b), 0), 2880);
});

test('typing: two quick digits make one fret, a pause makes a new one', () => {
  const { ed, seen } = open();
  ed.moveTo(0, 0, 6);
  ed.type(1, 0);
  ed.type(2, 300);
  assert.equal(show(ed), '8[6:12] 8r 4r 2r');
  ed.type(3, 5000);
  assert.equal(show(ed), '8[6:3] 8r 4r 2r');
  ed.type(9, 5200); // there is no fret 39
  assert.equal(show(ed), '8[6:9] 8r 4r 2r');
  assert.deepEqual(seen.notes.map((n) => n.fret), [1, 12, 3, 9]);
  assertFull(ed);
});

test('a longer note covers what follows, a shorter one leaves rests', () => {
  const { ed, seen } = open();
  ed.moveTo(0, 0, 6);
  ed.setFret(3);
  ed.step(1);
  ed.setFret(5);
  ed.setDuration(4);
  assert.equal(show(ed), '8[6:3] 4[6:5] 8r 2r');
  ed.toggleDot();
  assert.equal(show(ed), '8[6:3] 4.[6:5] 2r');
  ed.moveTo(0, 0);
  ed.setDuration(1);
  assert.equal(show(ed), '1[6:3]');
  ed.undo();
  ed.moveTo(0, 1);
  ed.setDuration(1); // does not fit behind the first note
  assert.equal(seen.refused, 1);
  assert.equal(show(ed), '8[6:3] 4.[6:5] 2r');
  assertFull(ed);
});

test('techniques go on the note under the caret, or on the whole chord', () => {
  const { ed, seen } = open();
  ed.moveTo(0, 0, 3);
  ed.setFret(7);
  ed.moveTo(0, 0, 2);
  ed.setFret(8);
  ed.toggle('vibrato');
  assert.deepEqual(ed.beat.notes.filter((n) => n.vibrato).map((n) => n.string), [2]);
  ed.moveTo(0, 0, 6);
  ed.toggle('palmMute');
  assert.ok(ed.beat.notes.every((n) => n.palmMute));
  ed.moveTo(0, 0, 2);
  const bend = () => (ed.toggle('bend'), ed.note.bend?.points.map((p) => p.value).join());
  assert.deepEqual([bend(), bend(), bend(), bend()], ['0,2,2', '0,1,1', '0,2,2,0', undefined]);
  ed.moveTo(1, 0, 2);
  ed.toggle('slide');
  assert.equal(seen.refused, 1);
  ed.toggle('dead');
  assert.equal(show(ed), '8[2:x] 8r 4r 2r');
});

test('undo and redo walk through everything, parts and bars too', () => {
  const { ed } = open();
  const states = [];
  const snap = () => JSON.stringify([serializeSong(ed.song), ed.trackIndex]);
  const steps = [() => ed.setFret(1), () => ed.step(1), () => ed.setFret(2), () => ed.addBar(), () => ed.setTimeSignature(3, 4), () => ed.addPart('drums'), () => ed.toggleDrum(36), () => ed.setSection('Chorus'), () => ed.setTempo(90), () => ed.setRepeatEnd(3), () => ed.deletePart(), () => ed.deleteBar()];
  for (const step of steps) {
    states.push(snap());
    step();
    assertFull(ed);
  }
  const last = snap();
  while (ed.past.length) ed.undo();
  assert.equal(snap(), states[0]);
  while (ed.future.length) ed.redo();
  assert.equal(snap(), last);
});

test('a new time signature holds until the next written change', () => {
  const { ed } = open();
  ed.moveTo(4);
  ed.setTimeSignature(6, 8);
  ed.moveTo(1);
  ed.setFret(0);
  ed.setTimeSignature(3, 4);
  assert.deepEqual(ed.song.masterBars.map((b) => b.timeSignature.join('/')), ['4/4', '3/4', '3/4', '3/4', '6/8', '6/8', '6/8', '6/8']);
  assertFull(ed);
});

test('bars are copied over other bars, and past the end new ones are made', () => {
  const { ed, seen } = open();
  ed.setFret(5);
  ed.moveTo(1);
  ed.setFret(7);
  assert.equal(ed.copy({ from: 0, to: 1 }), 2);
  ed.moveTo(7);
  ed.paste();
  assert.equal(ed.song.masterBars.length, 9);
  assert.deepEqual([show(ed, 7), show(ed, 8)], ['8[1:5] 8r 4r 2r', '8[1:7] 8r 4r 2r']);
  ed.addPart('drums');
  ed.paste();
  assert.equal(seen.refused, 1, 'guitar bars do not fit a drum part');
  assertFull(ed);
});

test('drums: pressing a drum again takes it away', () => {
  const { ed } = open('drums');
  ed.toggleDrum(36);
  ed.toggleDrum(42);
  assert.equal(show(ed), '8[36,42] 8r 4r 2r');
  ed.toggleDrum(36);
  assert.equal(show(ed), '8[42] 8r 4r 2r');
  ed.clear();
  assert.equal(show(ed), '8r 8r 4r 2r');
});

test('walking past the last bar adds one; the last bar and part cannot be deleted', () => {
  const { ed, seen } = open('bass');
  ed.moveTo(7);
  ed.step(1);
  assert.deepEqual([ed.song.masterBars.length, ed.caret.mi], [9, 8]);
  while (ed.song.masterBars.length > 1) ed.deleteBar();
  ed.deleteBar();
  ed.deletePart();
  assert.equal(seen.refused, 2);
  assert.deepEqual([ed.song.masterBars.length, ed.song.tracks.length], [1, 1]);
});

test('a written tab survives saving and opening', () => {
  const { ed } = open();
  ed.setFret(12);
  ed.toggle('bend');
  ed.setSection('Solo');
  ed.addPart('bass');
  ed.setFret(3);
  ed.addPart('drums');
  ed.toggleDrum(38);
  const again = deserializeSong(JSON.parse(JSON.stringify(serializeSong(ed.song))));
  assert.deepEqual(serializeSong(again), serializeSong(ed.song));
  assert.deepEqual(again.tracks.map((t) => t.name), ['Guitar', 'Bass', 'Drums']);
});
