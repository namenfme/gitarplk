/**
 * From written music to timed events. Pure functions, no audio, so they are
 * tested in Node.
 *
 *   buildTape(song, timeline)  everything the band needs: one event per
 *                              sounding note or drum hit, metronome beats,
 *                              and the sound of every track
 *   locate                     song time → which bar and beat is playing
 *   loopSpan …                 bar numbers → song time
 *
 * Times are song seconds at 100 % speed. A note event:
 *   { time, end, track, lane, midi, velocity,
 *     link       'hammer' | 'pull' | 'slide': reached without a new pick
 *     palm, dead, harmonic
 *     bend       [time, semitones, time, semitones …]
 *     slides     [from, to, semitones at from, semitones at to, …]
 *     fretted    slides step from fret to fret
 *     vibrato    time from which the note is shaken; wide: with the bar }
 * A drum event: { time, track, drum, velocity, hit }.
 */

import { buildTimeline, tickToTime, timeToTick, barAtTick, notePitch, noteVelocity, laneOf, QUARTER } from './model.js';
import { instrumentOf, drumInfo, soundOf, toneOf } from './instruments.js';

/** Seconds between the strings of a chord: a written brush stroke, and the natural spread of a pick. */
const BRUSH = 0.013;
const SPREAD = 0.0035;
const GRACE = 0.075;

export function buildTape(song, timeline = buildTimeline(song), { tones = {} } = {}) {
  const events = [];
  song.tracks.forEach((track, index) => trackEvents(song, timeline, track, index, events));
  events.sort((a, b) => a.time - b.time || a.track - b.track || a.lane - b.lane);
  return {
    events,
    clicks: buildClicks(song, timeline),
    duration: timeline.duration,
    tracks: song.tracks.map((track, i) => ({
      sound: soundOf(track),
      tone: tones[i] || toneOf(track),
      gain: fileGain(track),
      pan: track.pan || 0,
    })),
  };
}

/** The file's mixer setting as a gain; Guitar Pro's usual 13 of 16 is 1. */
export function fileGain(track) {
  return Math.min(1.5, Math.pow((track.volume ?? 0.8) / 0.8125, 1.6));
}

function trackEvents(song, timeline, track, index, out) {
  const { kind } = instrumentOf(track);
  const strummed = kind === 'electric' || kind === 'acoustic';
  const fretted = Boolean(track.strings && track.strings.length);
  for (let v = 0; v < 4; v++) {
    if (!track.measures.some((m) => m.voices[v] && m.voices[v].length)) continue;
    const open = new Map(); // lane → { event, note } still sounding
    const ringing = []; // let-ring notes of the current run
    const endRun = (time) => {
      for (const r of ringing) r.event.end = Math.max(r.event.end, Math.min(time, r.event.time + r.bar));
      ringing.length = 0;
    };

    timeline.bars.forEach((bar) => {
      const measure = track.measures[bar.masterIndex];
      const voice = measure && measure.voices[v];
      if (!voice || !voice.length) return;
      for (const beat of voice) {
        const startTick = bar.tick + beat.start;
        const time = tickToTime(timeline, startTick);
        const end = tickToTime(timeline, startTick + beat.ticks);
        if (ringing.length && !beat.notes.some((n) => n.letRing)) endRun(time);
        if (!beat.notes.length) {
          open.clear();
          continue;
        }
        const feel = groove(startTick, beat);

        if (track.isPercussion) {
          for (const note of beat.notes) {
            const hit = drumInfo(note.drum);
            const accent = hit.group === 'hat' || hit.sound === 'ride' ? feel : 1;
            strokes(beat, timeline, startTick).forEach((at, i) => {
              out.push({ time: at, track: index, lane: laneOf(note), drum: note.drum, velocity: noteVelocity(note) * accent * (i % 2 ? 0.86 : 1), hit });
            });
          }
          continue;
        }

        const fresh = beat.notes.filter((n) => !(n.tie && open.has(laneOf(n))));
        const delays = spread(beat, fresh, strummed, startTick);
        for (const note of beat.notes) {
          const lane = laneOf(note);
          const before = open.get(lane);
          if (note.tie && before) {
            before.event.end = end;
            if (note.bend) addBend(before.event, note.bend.points, time, end);
            if ((note.vibrato || beat.vibrato) && before.event.vibrato === undefined) before.event.vibrato = time;
            continue;
          }
          const midi = notePitch(track, note);
          const event = { time: time + (delays.get(note) || 0), end, track: index, lane, midi, velocity: noteVelocity(note) * feel };
          if (note.dead) event.dead = true;
          if (note.palmMute) event.palm = true;
          if (note.harmonic) event.harmonic = note.harmonic;
          if (note.staccato) event.end = time + (end - time) * 0.5;
          if (note.vibrato || beat.vibrato) {
            event.vibrato = time + Math.min(0.12, (end - time) * 0.25);
            if (beat.vibrato && !note.vibrato) event.wide = true;
          }
          if (note.bend) addBend(event, note.bend.points, time, end);
          if (note.slide) addSlide(event, note, fretted);

          const from = before && before.note;
          if (from && (from.legato || from.slide === 'legato')) {
            event.link = from.slide === 'legato' ? 'slide' : midi >= before.event.midi ? 'hammer' : 'pull';
            event.time = time;
          }
          if (from && (from.slide === 'shift' || from.slide === 'legato')) glide(before.event, before.event.end, midi - before.event.midi, fretted);

          if (note.grace && note.string !== undefined) {
            const small = { ...event, time: Math.max(0, time - GRACE), end: time, midi: notePitch(track, { ...note, fret: note.grace.fret, harmonic: undefined }), velocity: event.velocity * 0.85 };
            for (const key of ['bend', 'slides', 'vibrato', 'wide', 'harmonic']) delete small[key];
            if (note.grace.slide) glide(small, time, midi - small.midi, fretted);
            out.push(small);
            if (note.grace.slide) event.link = 'slide';
            else if (note.grace.legato) event.link = midi >= small.midi ? 'hammer' : 'pull';
            else delete event.link;
            event.time = time;
          }

          if (beat.tremolo) {
            const times = strokes(beat, timeline, startTick);
            let last = event;
            times.forEach((at, i) => {
              const stroke = { ...event, time: i ? at : event.time, end: times[i + 1] ?? end, velocity: event.velocity * (i % 2 ? 0.84 : 0.96) };
              if (i) delete stroke.link;
              if (i < times.length - 1) delete stroke.slides;
              out.push(stroke);
              last = stroke;
            });
            open.set(lane, { event: last, note });
            continue;
          }
          out.push(event);
          open.set(lane, { event, note });
          if (note.letRing) ringing.push({ event, bar: bar.duration });
        }
        // A string that is not played in this beat is no longer held.
        for (const lane of open.keys()) if (!beat.notes.some((n) => laneOf(n) === lane)) open.delete(lane);
      }
    });
    endRun(timeline.duration);
  }
}

/** Off-beats a shade lighter than beats, the way hands play them. */
function groove(tick, beat) {
  if (beat.duration < 8) return 1;
  const inBeat = tick % QUARTER;
  if (inBeat === 0) return 1;
  return inBeat === QUARTER / 2 ? 0.95 : 0.91;
}

/** Hit times of a beat: one, or every stroke of a tremolo. */
function strokes(beat, timeline, startTick) {
  const times = [tickToTime(timeline, startTick)];
  if (beat.tremolo) {
    const step = (QUARTER * 4) / beat.tremolo;
    for (let tick = step; tick < beat.ticks - 1; tick += step) times.push(tickToTime(timeline, startTick + tick));
  }
  return times;
}

/** Delay of every string of a strummed chord: down strokes on the beat, up strokes off it. */
function spread(beat, notes, enabled, startTick) {
  const delays = new Map();
  const played = notes.filter((n) => n.string !== undefined);
  if (!enabled || played.length < (beat.stroke ? 2 : 3)) return delays;
  const up = beat.stroke ? beat.stroke === 'up' : startTick % QUARTER === QUARTER / 2;
  const order = played.slice().sort((a, b) => (up ? a.string - b.string : b.string - a.string));
  order.forEach((note, i) => delays.set(note, i * (beat.stroke ? BRUSH : SPREAD)));
  return delays;
}

function addBend(event, points, from, to) {
  event.bend ||= [];
  for (const p of points) event.bend.push(from + p.position * (to - from), p.value);
}

/** The last part of a note travels to another pitch. */
function glide(event, end, semitones, fretted) {
  if (!semitones) return;
  const length = Math.min(0.05 + 0.022 * Math.abs(semitones), (end - event.time) * 0.6);
  (event.slides ||= []).push(end - length, end, 0, semitones);
  event.fretted = fretted;
}

/** Slides into and out of a note from nowhere in particular. */
function addSlide(event, note, fretted) {
  const reach = Math.max(2, Math.min(5, note.fret ?? 5));
  const length = event.end - event.time;
  if (note.slide === 'in-below' || note.slide === 'in-above') {
    const from = note.slide === 'in-below' ? -reach : 4;
    event.slides = [event.time, event.time + Math.min(0.11, length * 0.5), from, 0];
    event.fretted = fretted;
  } else if (note.slide === 'out-down') glide(event, event.end, -Math.max(3, Math.min(9, note.fret ?? 7)), fretted);
  else if (note.slide === 'out-up') glide(event, event.end, 7, fretted);
}

/** Metronome: one click per beat, three eighths in compound time. */
export function buildClicks(song, timeline) {
  const clicks = [];
  for (const bar of timeline.bars) {
    const [count, unit] = pulse(song.masterBars[bar.masterIndex].timeSignature);
    for (let i = 0; i < count && i * unit < bar.ticks - 1; i++) {
      clicks.push({ time: tickToTime(timeline, bar.tick + i * unit), accent: i === 0 });
    }
  }
  return clicks;
}

/** How a time signature is counted: [clicks per bar, ticks per click]. */
export function pulse([num, den]) {
  if (den >= 8 && num % 3 === 0 && num > 3) return [num / 3, (3 * QUARTER * 4) / den];
  return [num, (QUARTER * 4) / den];
}

/* ------------------------------------------------------------------ *
 * Song time ↔ bars and beats
 * ------------------------------------------------------------------ */

/**
 * Where playback is at `time`: bar in playing order, bar as written, beat of
 * the leading voice (-1 in an empty bar), how far through that beat (0..1)
 * and through the bar (ticks).
 */
export function locate(song, timeline, trackIndex, time) {
  if (!timeline.bars.length) return null;
  const clamped = Math.max(0, Math.min(time, timeline.duration - 1e-6));
  const tick = timeToTick(timeline, clamped);
  const barIndex = barAtTick(timeline, tick);
  const bar = timeline.bars[barIndex];
  const local = tick - bar.tick;
  const track = song.tracks[trackIndex];
  const measure = track && track.measures[bar.masterIndex];
  const voice = measure ? leadVoice(measure) : [];
  let beatIndex = -1;
  for (let i = 0; i < voice.length; i++) {
    if (voice[i].start <= local + 0.5) beatIndex = i;
    else break;
  }
  const beat = voice[beatIndex];
  const fraction = beat ? (beat.ticks ? (local - beat.start) / beat.ticks : 0) : bar.ticks ? local / bar.ticks : 0;
  return { barIndex, masterIndex: bar.masterIndex, beatIndex, fraction: Math.min(1, Math.max(0, fraction)), tick, local };
}

/** The voice the cursor follows: the first one with notes, else the first. */
export function leadVoice(measure) {
  return measure.voices.find((voice) => voice.some((beat) => beat.notes.length)) || measure.voices[0] || [];
}

/** First time a bar is played at or after `afterTime` (else its first time). */
export function timeOfMasterBar(timeline, masterIndex, afterTime = 0) {
  let first = null;
  for (const bar of timeline.bars) {
    if (bar.masterIndex !== masterIndex) continue;
    if (first === null) first = bar;
    if (bar.time >= afterTime - 1e-6) return bar.time;
  }
  return first ? first.time : 0;
}

/**
 * Song time covered by bars from..to, for looping. A bar inside a repeat is
 * played more than once; the pass nearest to `nearTime` is used.
 */
export function loopSpan(timeline, from, to, nearTime = 0) {
  let best = null;
  timeline.bars.forEach((bar, i) => {
    if (bar.masterIndex !== from) return;
    if (!best || Math.abs(bar.time - nearTime) < Math.abs(timeline.bars[best].time - nearTime)) best = i;
  });
  const startIndex = best ?? 0;
  const start = timeline.bars[startIndex].time;
  for (let i = startIndex; i < timeline.bars.length; i++) {
    const bar = timeline.bars[i];
    if (bar.masterIndex === to) return { start, end: bar.time + bar.duration };
  }
  const last = timeline.bars[timeline.bars.length - 1];
  return { start, end: last.time + last.duration };
}

export { buildTimeline };
