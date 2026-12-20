/**
 * Scheduler and playback-event tests, with a fake audio clock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scheduler } from '../public/engine/scheduler.js';
import { buildNoteEvents, buildClickEvents, locate, loopSpan } from '../public/engine/playback.js';
import { buildTimeline } from '../public/engine/model.js';
import { parseAlphaTex } from '../public/engine/legacy.js';

/** Drives a scheduler like the real ticker would: wake every `step` seconds. */
function harness({ events, lookahead = 0.15, endTime = Infinity }) {
  let now = 10; // audio clocks rarely start at 0
  const scheduled = [];
  const loops = [];
  const s = new Scheduler({
    clock: () => now,
    lookahead,
    onEvent: (event, when, speed) => scheduled.push({ event, when, speed, queuedAt: now }),
    onLoop: (at) => loops.push(at),
  });
  s.setEvents(events, endTime);
  return {
    s,
    scheduled,
    loops,
    get now() {
      return now;
    },
    run(seconds, step = 0.025, jitter = 0) {
      const end = now + seconds;
      let i = 0;
      while (now < end) {
        now += step + (jitter ? ((i++ * 7919) % 13) / 13 * jitter : 0);
        s.pump();
      }
    },
  };
}

const grid = (count, spacing) => Array.from({ length: count }, (_, i) => ({ id: i, time: i * spacing }));

test('every event is scheduled once, at its exact audio time, ahead of time', () => {
  const h = harness({ events: grid(40, 0.25) });
  h.s.start(0, { delay: 0.05 });
  const t0 = 10.05;
  h.run(11, 0.025, 0.02); // jittery wake-ups must not matter
  assert.equal(h.scheduled.length, 40);
  h.scheduled.forEach(({ event, when, queuedAt }, i) => {
    assert.equal(event.id, i);
    assert.ok(Math.abs(when - (t0 + event.time)) < 1e-9, `event ${i} at ${when}`);
    assert.ok(queuedAt <= when + 1e-9, `event ${i} queued after it was due`);
    assert.ok(when - queuedAt <= 0.15 + 1e-9, `event ${i} queued too early`);
  });
});

test('starting mid-song skips earlier events and includes one exactly at the start', () => {
  const h = harness({ events: grid(10, 0.5) });
  h.s.start(2, { delay: 0 });
  h.run(4);
  assert.deepEqual(h.scheduled.map((x) => x.event.id), [4, 5, 6, 7, 8, 9]);
  assert.ok(Math.abs(h.scheduled[0].when - 10) < 1e-9);
});

test('speed scales audio times and the song clock', () => {
  const h = harness({ events: grid(8, 0.5) });
  h.s.start(0, { speed: 0.5, delay: 0 });
  h.run(8);
  h.scheduled.forEach(({ event, when, speed }) => {
    assert.equal(speed, 0.5);
    assert.ok(Math.abs(when - (10 + event.time / 0.5)) < 1e-9);
  });
  assert.ok(Math.abs(h.s.songTimeAt(12) - 1) < 1e-9);
});

test('changing speed mid-play keeps queued notes and continues seamlessly', () => {
  const h = harness({ events: grid(20, 0.25) });
  h.s.start(0, { delay: 0 });
  h.run(1.0);
  const before = h.scheduled.length;
  h.s.setSpeed(2);
  h.run(2.0);
  const times = h.scheduled.map((x) => x.when);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] > times[i - 1], 'monotonic');
  // After the change, consecutive notes are 0.125 s apart (0.25 s at 2x).
  const after = h.scheduled.slice(before + 1);
  for (let i = 1; i < after.length; i++) assert.ok(Math.abs(after[i].when - after[i - 1].when - 0.125) < 1e-9);
  assert.equal(h.scheduled.length, 20);
});

test('loop region repeats seamlessly and maps audio time back to song time', () => {
  const h = harness({ events: grid(16, 0.25) }); // 0 .. 3.75
  h.s.setLoop({ start: 1, end: 2 });
  h.s.start(1, { delay: 0 });
  h.run(3.2);
  const ids = h.scheduled.map((x) => x.event.id);
  // Three full passes over ids 4..7 (1.0, 1.25, 1.5, 1.75), never id 8 (2.0).
  assert.deepEqual(ids.slice(0, 12), [4, 5, 6, 7, 4, 5, 6, 7, 4, 5, 6, 7]);
  assert.ok(!ids.includes(8));
  const whens = h.scheduled.map((x) => x.when);
  for (let i = 1; i < whens.length; i++) assert.ok(Math.abs(whens[i] - whens[i - 1] - 0.25) < 1e-9, 'evenly spaced across the wrap');
  assert.ok(h.loops.length >= 3);
  assert.ok(Math.abs(h.s.songTimeAt(10.5) - 1.5) < 1e-9);
  assert.ok(Math.abs(h.s.songTimeAt(11.25) - 1.25) < 1e-9, 'second pass');
});

test('setting a loop behind the playhead jumps to the loop start', () => {
  const h = harness({ events: grid(16, 0.25) });
  h.s.start(2.5, { delay: 0 });
  h.run(0.1);
  h.s.setLoop({ start: 0.5, end: 1 });
  h.run(1.2);
  const ids = h.scheduled.map((x) => x.event.id);
  // Event 10 (2.5 s) was queued before the loop was set; after that only
  // the loop's events (0.5 s and 0.75 s) play.
  assert.equal(ids[0], 10);
  assert.ok(ids.slice(1).every((id) => id >= 2 && id <= 3), ids.join(','));
});

test('finished becomes true after the end time', () => {
  const h = harness({ events: grid(4, 0.25), endTime: 1 });
  h.s.start(0, { delay: 0 });
  h.run(0.5);
  assert.equal(h.s.finished, false);
  h.run(0.6);
  assert.equal(h.s.finished, true);
});

/* ------------------------------------------------------------------ */

test('note events: ties merge, repeats replay, legato and slides are linked', () => {
  // 120 bpm: a quarter is 0.5 s.
  const song = parseAlphaTex('\\tempo 120 . \\ro 5.3{h}.4 7.3.4 -.3.2 | \\rc 2 3.2{ss}.4 5.2.4 r.2');
  const timeline = buildTimeline(song);
  assert.equal(timeline.bars.length, 4);
  assert.equal(timeline.duration, 8);
  const events = buildNoteEvents(song, timeline, [0]);
  assert.equal(events.length, 8); // 4 notes per pass, the tie merged
  const [a, b, c, d] = events;
  assert.equal(a.time, 0);
  assert.equal(b.legatoIn, true);
  assert.ok(Math.abs(b.duration - 1.5) < 1e-9, 'tied quarter + half');
  assert.equal(c.slideTo, d.midi);
  assert.equal(events[4].time, 4);
});

test('click events land on every beat, accented on the downbeat', () => {
  const song = parseAlphaTex('\\tempo 60 . \\ts 3 4 1.1.2 1.1.4 | 1.1.2 1.1.4');
  const clicks = buildClickEvents(song, buildTimeline(song));
  assert.deepEqual(clicks.map((c) => c.time), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(clicks.map((c) => c.accent), [true, false, false, true, false, false]);
});

test('locate maps time to bar, beat and fraction', () => {
  const song = parseAlphaTex('\\tempo 120 . 1.1.4 1.1.4 1.1.2 | 1.1.1');
  const timeline = buildTimeline(song);
  assert.deepEqual(
    (({ masterIndex, beatIndex }) => ({ masterIndex, beatIndex }))(locate(song, timeline, 0, 0.75)),
    { masterIndex: 0, beatIndex: 1 }
  );
  const p = locate(song, timeline, 0, 1.5);
  assert.equal(p.beatIndex, 2);
  assert.ok(Math.abs(p.fraction - 0.5) < 1e-9);
  assert.equal(locate(song, timeline, 0, 3).masterIndex, 1);
  assert.deepEqual(loopSpan(timeline, 1, 1), { start: 2, end: 4 });
});
