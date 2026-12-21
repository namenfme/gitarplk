/**
 * Turns a song into timed playback data. Pure functions, no Web Audio, so
 * they are unit-tested in Node.
 *
 *   buildNoteEvents   one event per sounding note (ties merged) or drum hit,
 *                     in song seconds at 100% speed, with everything the
 *                     synth needs to articulate it (bend curve, slide
 *                     target, legato, strum delay…)
 *   buildClickEvents  metronome clicks on every beat of every played bar
 *   locate            song time → which bar / beat is playing (for the cursor)
 */

import { buildTimeline, tickToTime, timeToTick, barAtTick, notePitch, noteVelocity, laneOf, QUARTER } from './model.js';
import { instrumentOf } from './instruments.js';

/** Seconds between strings of a strummed chord: written strokes, and a light natural spread. */
const STROKE_STEP = 0.012;
const STRUM_STEP = 0.004;

/**
 * @param {object} song finished song
 * @param {object} timeline from buildTimeline(song)
 * @param {number[]} trackIndexes tracks to include
 */
export function buildNoteEvents(song, timeline, trackIndexes) {
  const events = [];
  for (const t of trackIndexes) {
    const track = song.tracks[t];
    if (!track) continue;
    const kind = instrumentOf(track).kind;
    const strums = kind === 'electric' || kind === 'acoustic';
    for (let v = 0; v < 4; v++) {
      const open = new Map(); // lane → last event (for ties and slides)
      timeline.bars.forEach((bar, barIndex) => {
        const measure = track.measures[bar.masterIndex];
        const voice = measure && measure.voices[v];
        if (!voice) return;
        voice.forEach((beat, bi) => {
          const startTick = bar.tick + beat.start;
          const endTick = startTick + beat.ticks;
          const time = tickToTime(timeline, startTick);
          const end = tickToTime(timeline, endTick);
          if (beat.rest) {
            open.clear();
            return;
          }
          const place = { track: t, voice: v, barIndex, masterIndex: bar.masterIndex, beatIndex: bi };
          if (track.isPercussion) {
            for (const note of beat.notes) {
              for (const at of repeats(beat, time, end, timeline, startTick)) {
                events.push({ type: 'drum', time: at, duration: 0, drum: note.drum, lane: laneOf(note), velocity: noteVelocity(note), ...place });
              }
            }
            return;
          }
          const fresh = beat.notes.filter((n) => !n.tie || !open.get(laneOf(n)));
          const strum = strumDelays(beat, fresh, strums, startTick);
          for (const note of beat.notes) {
            const lane = laneOf(note);
            const prev = open.get(lane);
            if (note.tie && prev) {
              prev.duration = end - prev.time;
              prev.tiedBeats++;
              continue;
            }
            const event = {
              type: 'note',
              time,
              duration: end - time,
              ...place,
              string: note.string,
              lane,
              midi: notePitch(track, note),
              velocity: noteVelocity(note),
              tiedBeats: 0,
            };
            const delay = strum.get(note);
            if (delay) event.delay = delay;
            if (note.dead) event.dead = true;
            if (note.palmMute) event.palmMute = true;
            if (note.harmonic) event.harmonic = note.harmonic;
            if (note.vibrato || beat.vibrato) event.vibrato = true;
            if (note.letRing) event.letRing = true;
            if (note.staccato) event.duration *= 0.5;
            if (note.bend) event.bend = note.bend.points.map((p) => ({ position: p.position, value: p.value }));
            if (note.slide) event.slide = note.slide;
            if (note.grace && note.string !== undefined) event.grace = { midi: notePitch(track, { ...note, fret: note.grace.fret, harmonic: undefined }), legato: Boolean(note.grace.legato || note.grace.slide) };
            // Reached by a hammer-on / pull-off / legato slide: not re-picked.
            if (prev && prev.note && (prev.note.legato || prev.note.slide === 'legato')) event.legatoIn = true;
            if (prev && prev.note && (prev.note.slide === 'shift' || prev.note.slide === 'legato')) prev.slideTo = event.midi;
            Object.defineProperty(event, 'note', { value: note, enumerable: false });
            if (beat.tremolo) {
              // Tremolo picking: the note re-picked at the written rate.
              const times = repeats(beat, time, end, timeline, startTick);
              times.forEach((at, i) => {
                const copy = { ...event, time: at, duration: (times[i + 1] ?? end) - at, tremolo: true };
                if (i) delete copy.grace;
                if (i < times.length - 1) delete copy.slide;
                Object.defineProperty(copy, 'note', { value: note, enumerable: false });
                events.push(copy);
                open.set(lane, copy);
              });
              continue;
            }
            events.push(event);
            open.set(lane, event);
          }
        });
      });
    }
  }
  events.sort((a, b) => a.time - b.time || a.lane - b.lane);
  return events;
}

/** Hit times of a beat: once, or every tremolo subdivision. */
function repeats(beat, time, end, timeline, startTick) {
  if (!beat.tremolo) return [time];
  const step = (QUARTER * 4) / beat.tremolo;
  const times = [];
  for (let tick = 0; tick < beat.ticks - 1; tick += step) times.push(tickToTime(timeline, startTick + tick));
  return times.length ? times : [time];
}

/**
 * Strings of a chord are not hit at once. Written strokes (brush up/down)
 * spread clearly; other chords of three or more notes get a light natural
 * spread, down on the beat and up on the off-beat eighth.
 */
function strumDelays(beat, notes, enabled, startTick) {
  const delays = new Map();
  const fretted = notes.filter((n) => n.string !== undefined);
  if (!enabled || fretted.length < (beat.stroke ? 2 : 3)) return delays;
  const up = beat.stroke ? beat.stroke === 'up' : Math.round(startTick / (QUARTER / 2)) % 2 === 1 && startTick % (QUARTER / 2) === 0;
  const order = fretted.slice().sort((a, b) => (up ? a.string - b.string : b.string - a.string));
  const step = beat.stroke ? STROKE_STEP : STRUM_STEP;
  order.forEach((note, i) => {
    if (i) delays.set(note, i * step);
  });
  return delays;
}

/** Metronome: one click per beat (dotted quarter in compound 6/8, 9/8, 12/8). */
export function buildClickEvents(song, timeline) {
  const events = [];
  for (const bar of timeline.bars) {
    const [num, den] = song.masterBars[bar.masterIndex].timeSignature;
    const compound = den === 8 && num % 3 === 0 && num > 3;
    const step = compound ? 1440 : 3840 / den;
    const count = Math.round(bar.ticks / step);
    for (let i = 0; i < count; i++) {
      events.push({ type: 'click', time: tickToTime(timeline, bar.tick + i * step), accent: i === 0 });
    }
  }
  return events;
}

/**
 * Where playback is at `time`.
 * @returns {{ barIndex, masterIndex, beatIndex, fraction, tick }}
 * fraction runs 0..1 through the current beat (or bar, if it has no beats).
 */
export function locate(song, timeline, trackIndex, time) {
  if (!timeline.bars.length) return null;
  const clamped = Math.max(0, Math.min(time, timeline.duration - 1e-6));
  const tick = timeToTick(timeline, clamped);
  const barIndex = barAtTick(timeline, tick);
  const bar = timeline.bars[barIndex];
  const local = tick - bar.tick;
  const track = song.tracks[trackIndex];
  const voice = (track && track.measures[bar.masterIndex] && track.measures[bar.masterIndex].voices[0]) || [];
  let beatIndex = -1;
  for (let i = 0; i < voice.length; i++) {
    if (voice[i].start <= local) beatIndex = i;
    else break;
  }
  let fraction;
  if (beatIndex >= 0) {
    const beat = voice[beatIndex];
    fraction = beat.ticks ? (local - beat.start) / beat.ticks : 0;
  } else {
    fraction = bar.ticks ? local / bar.ticks : 0;
  }
  return { barIndex, masterIndex: bar.masterIndex, beatIndex, fraction: Math.min(1, Math.max(0, fraction)), tick };
}

/** First time a master bar is played at or after `afterTime` (else its first play). */
export function timeOfMasterBar(timeline, masterIndex, afterTime = 0) {
  let first = null;
  for (const bar of timeline.bars) {
    if (bar.masterIndex !== masterIndex) continue;
    if (first === null) first = bar;
    if (bar.time >= afterTime - 1e-6) return bar.time;
  }
  return first ? first.time : 0;
}

/** Song-time span covering master bars from..to (inclusive), for looping. */
export function loopSpan(timeline, from, to, nearTime = 0) {
  const start = timeOfMasterBar(timeline, from, Math.min(nearTime, timeOfMasterBar(timeline, from)));
  const startIndex = timeline.bars.findIndex((b) => Math.abs(b.time - start) < 1e-6);
  for (let i = Math.max(0, startIndex); i < timeline.bars.length; i++) {
    if (timeline.bars[i].masterIndex === to) return { start, end: timeline.bars[i].time + timeline.bars[i].duration };
  }
  const last = timeline.bars[timeline.bars.length - 1];
  return { start, end: last.time + last.duration };
}

export { buildTimeline };
