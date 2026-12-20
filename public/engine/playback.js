/**
 * Turns a song into timed playback data. Pure functions, no Web Audio, so
 * they are unit-tested in Node.
 *
 *   buildNoteEvents   one event per sounding note (ties merged), in song
 *                     seconds at 100% speed, with everything the synth needs
 *                     to articulate it (bend curve, slide target, legato…)
 *   buildClickEvents  metronome clicks on every beat of every played bar
 *   locate            song time → which bar / beat is playing (for the cursor)
 */

import { buildTimeline, tickToTime, timeToTick, barAtTick, notePitch } from './model.js';

/**
 * @param {object} song finished song
 * @param {object} timeline from buildTimeline(song)
 * @param {number[]} trackIndexes tracks to include
 */
export function buildNoteEvents(song, timeline, trackIndexes) {
  const events = [];
  for (const t of trackIndexes) {
    const track = song.tracks[t];
    if (!track || track.isPercussion) continue;
    for (let v = 0; v < 4; v++) {
      const open = new Map(); // string → last event (for ties and slides)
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
          for (const note of beat.notes) {
            const prev = open.get(note.string);
            if (note.tie && prev) {
              prev.duration = end - prev.time;
              prev.tiedBeats++;
              continue;
            }
            const event = {
              type: 'note',
              time,
              duration: end - time,
              track: t,
              voice: v,
              string: note.string,
              midi: notePitch(track, note),
              barIndex,
              masterIndex: bar.masterIndex,
              beatIndex: bi,
              velocity: note.ghost ? 0.45 : note.accent ? 1 : 0.8,
              tiedBeats: 0,
            };
            if (note.dead) event.dead = true;
            if (note.palmMute) event.palmMute = true;
            if (note.harmonic) event.harmonic = note.harmonic;
            if (note.vibrato || beat.vibrato) event.vibrato = true;
            if (note.letRing) event.letRing = true;
            if (note.staccato) event.duration *= 0.5;
            if (note.bend) event.bend = note.bend.points.map((p) => ({ position: p.position, value: p.value }));
            if (note.slide) event.slide = note.slide;
            if (note.grace) event.grace = { midi: notePitch(track, { ...note, fret: note.grace.fret, harmonic: undefined }), legato: Boolean(note.grace.legato || note.grace.slide) };
            // Reached by a hammer-on / pull-off / legato slide: not re-picked.
            if (prev && prev.note && (prev.note.legato || prev.note.slide === 'legato')) event.legatoIn = true;
            if (prev && prev.note && (prev.note.slide === 'shift' || prev.note.slide === 'legato')) prev.slideTo = event.midi;
            Object.defineProperty(event, 'note', { value: note, enumerable: false });
            events.push(event);
            open.set(note.string, event);
          }
        });
      });
    }
  }
  events.sort((a, b) => a.time - b.time || a.string - b.string);
  return events;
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
