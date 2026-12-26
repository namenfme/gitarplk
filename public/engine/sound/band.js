/**
 * The band: sequencer, voices, mixer. Plain JavaScript with no Web Audio in
 * it, so the same code runs in the audio thread (worklet.js), on the main
 * thread where worklets are not available, and in Node for the tests.
 *
 * The sequencer lives next to the instruments. Song time advances with the
 * samples that are produced, so a loop, a jump or a change of speed happens
 * on an exact sample and nothing the page does can make the music stumble.
 *
 * Times in the tape are song seconds at 100 % speed (see tape.js).
 */

import { Chain, Random } from './filters.js';
import { StringVoice, STRING_SOUNDS, stiffnessTable, choosePluck } from './strings.js';
import { SynthVoice, SampleVoice, PATCHES, VOWELS, wavesFor, pitchStep } from './synth.js';
import { GuitarAmp, BassAmp, BODIES } from './amp.js';
import { Room, Limiter } from './space.js';
import { midiToHz } from './string-math.js';

export const BLOCK = 128;
const STEP = 32; // samples between two looks at the score and the bends

/**
 * Balance: every sound plays the same phrase at about -20 LUFS, the rhythm
 * section a little above, pads and strings a little below. Measured.
 */
const LEVELS = {
  clean: 0.63, crunch: 0.3, drive: 0.24, steel: 0.52, nylon: 0.63, harp: 0.68, banjo: 0.6, bass: 0.66, synthbass: 0.85, drums: 0.62,
  piano: 1.05, epiano: 0.53, organ: 0.56, strings: 0.7, brass: 0.8, reed: 0.6, flute: 0.47, voice: 0.45, choir: 0.32, lead: 0.89, pad: 0.7, bells: 0.7, mallet: 0.67,
};
/** How much of each sound goes to the room. */
const SENDS = { clean: 0.16, crunch: 0.1, drive: 0.09, steel: 0.15, nylon: 0.2, harp: 0.3, banjo: 0.12, bass: 0.02, piano: 0.2, drums: 0.1, organ: 0.18, strings: 0.32, brass: 0.22, reed: 0.2, flute: 0.28, voice: 0.24, choir: 0.36, lead: 0.18, pad: 0.36, synthbass: 0.02, epiano: 0.2, bells: 0.32, mallet: 0.24 };

const MAX_STRINGS = 64;
const MAX_SYNTHS = 40;
const MAX_SAMPLES = 56;

export class Band {
  /**
   * @param {number} rate samples per second
   * @param {object} [options]
   * @param {(message: object) => void} [options.onMessage] segment, count, loop, ended
   */
  constructor(rate, { onMessage = () => {} } = {}) {
    this.rate = rate;
    this.onMessage = onMessage;
    this.frame = 0;
    this.random = new Random(20241);
    this.tables = stiffnessTable(rate);
    this.strings = Array.from({ length: MAX_STRINGS }, () => ({ v: new StringVoice(rate), note: null, track: -1, lane: -1, at: 0 }));
    this.synths = Array.from({ length: MAX_SYNTHS }, () => ({ v: new SynthVoice(rate), note: null, track: -1, lane: -1, at: 0 }));
    this.samples = Array.from({ length: MAX_SAMPLES }, () => ({ v: new SampleVoice(rate), note: null, track: -1, lane: -1, at: 0 }));
    this.room = new Room(rate);
    this.limiter = new Limiter(rate);
    this.send = new Float32Array(BLOCK);
    this.clicks = [];
    this.touches = []; // notes played by hand: { note, until }
    this.banks = { plucks: null, piano: null, drums: null };
    this.tracks = [];
    this.tape = [];
    this.next = 0;
    this.position = 0;
    this.speed = 1;
    this.shift = 0;
    this.loop = null;
    this.duration = 0;
    this.playing = false;
    this.metronome = false;
    this.countdown = null;
    this.volume = 1;
    this.masterGain = 1;
    this.turn = 0;
    this.stats = { notes: 0, drums: 0, clicks: 0 };
    this.meter = 0;
    this.idle = 0;
  }

  /* ---------------------------------------------------------------- *
   * What to play
   * ---------------------------------------------------------------- */

  /** Hands over instrument recordings: 'plucks' | 'piano' | 'drums'. */
  setBank(name, bank) {
    this.banks[name] = bank;
  }

  /**
   * @param {object} song from tape.js: { events, clicks, duration, tracks }
   */
  setSong(song) {
    this.stop();
    this.tape = song.events;
    this.beats = song.clicks;
    this.duration = song.duration;
    this.position = 0;
    this.next = 0;
    this.nextBeat = 0;
    this.loop = null;
    for (const pool of [this.strings, this.synths, this.samples]) for (const slot of pool) slot.v.active = false;
    this.room.clear();
    this.tracks = song.tracks.map((t) => this._makeTrack(t));
  }

  _makeTrack({ sound, tone, gain, pan }) {
    const track = {
      sound,
      left: new Float32Array(BLOCK),
      right: sound === 'drums' ? new Float32Array(BLOCK) : null,
      gain,
      pan,
      on: 1,
      level: 0, // smoothed gain
      quiet: 1 << 30,
      chain: null,
      hats: null,
    };
    if (sound === 'electric') {
      track.chain = new GuitarAmp(this.rate, tone, BLOCK);
      track.key = tone;
    } else if (sound === 'bass' || sound === 'synthbass') {
      track.chain = new BassAmp(this.rate);
      track.key = sound;
    } else {
      if (BODIES[sound]) track.chain = new Chain(this.rate, BODIES[sound]);
      else if (sound === 'voice' || sound === 'choir') track.chain = new Chain(this.rate, VOWELS);
      track.key = sound;
      if (PATCHES[sound]) wavesFor(PATCHES[sound], this.rate);
    }
    return track;
  }

  /** Changes one part live: { gain, pan, on (0|1), tone }. */
  setTrack(index, change) {
    const track = this.tracks[index];
    if (!track) return;
    if (change.gain !== undefined) track.gain = change.gain;
    if (change.pan !== undefined) track.pan = change.pan;
    if (change.on !== undefined) track.on = change.on;
    if (change.tone && track.sound === 'electric') {
      track.chain.setTone(change.tone);
      track.key = change.tone;
    }
  }

  /* ---------------------------------------------------------------- *
   * Transport
   * ---------------------------------------------------------------- */

  /**
   * Starts at a song time, after an optional count-in.
   * @param {number} at song seconds
   * @param {{ beats: number, seconds: number } | null} [countIn] clicks and their spacing in real seconds
   */
  play(at, countIn = null) {
    this._hush(0.012);
    this._moveTo(at);
    this.playing = true;
    this.countdown = countIn && countIn.beats > 0 ? { left: countIn.beats, total: countIn.beats, every: Math.round(countIn.seconds * this.rate), wait: 0 } : null;
    if (!this.countdown) {
      this._chase();
      this._announce();
    }
  }

  stop() {
    this.playing = false;
    this.countdown = null;
    this._hush(0.03);
  }

  seek(at) {
    this._hush(0.012);
    this._moveTo(at);
    if (this.playing && !this.countdown) {
      this._chase();
      this._announce();
    }
  }

  setSpeed(speed) {
    this.speed = speed;
    if (this.playing && !this.countdown) this._announce();
  }

  /** @param {{ start: number, end: number } | null} loop song seconds */
  setLoop(loop) {
    this.loop = loop && loop.end > loop.start + 0.02 ? loop : null;
  }

  /** Transposes everything but the drums, in semitones. */
  setShift(semitones) {
    this.shift = semitones;
  }

  /**
   * Plays one note right now, outside the song: the editor's typing and the
   * strings on the home page.
   * @param {{ track: number, midi?: number, drum?: number, hit?: object, lane?: number, velocity?: number, seconds?: number }} touch
   */
  touch({ track, midi, drum, hit, lane = 0, velocity = 0.8, seconds = 0.6 }) {
    const note = { track, midi, drum, hit, velocity, lane: `touch ${lane}`, time: this.position, end: Infinity };
    if (hit) return this._drum(note, 0);
    this._note(note, 0);
    this.touches.push({ note, until: this.frame + seconds * this.rate });
    return undefined;
  }

  _liftFingers() {
    this.touches = this.touches.filter(({ note, until }) => {
      if (this.frame < until) return true;
      for (const slot of this.strings) if (slot.note === note) this._endString(slot, slot.config.release[0], slot.config.release[1]);
      for (const slot of this.synths) if (slot.note === note) slot.v.release();
      for (const slot of this.samples) if (slot.note === note) slot.v.release(0.1);
      return false;
    });
  }

  /** Tells the page which song time belongs to which moment of audio time. */
  _announce(offset = 0) {
    this.onMessage({ type: 'segment', frame: this.frame + offset, position: this.position, speed: this.speed });
  }

  _moveTo(at) {
    this.position = Math.max(0, at);
    this.next = lowerBound(this.tape, this.position - 1e-6);
    this.nextBeat = lowerBound(this.beats || [], this.position - 1e-6);
  }

  /** After a jump, picks up long notes that should already be sounding. */
  _chase() {
    const from = lowerBound(this.tape, this.position - 8);
    for (let i = from; i < this.next; i++) {
      const e = this.tape[i];
      if (e.drum === undefined && e.end - this.position > 0.12 && this.position - e.time > 0.01) this._note({ ...e, link: undefined, grace: undefined }, 0);
    }
  }

  /** Damps everything that sounds. */
  _hush(seconds) {
    for (const slot of this.strings) if (slot.v.active) this._endString(slot, 6 / seconds, 12 / seconds);
    for (const slot of this.synths) if (slot.v.active) slot.v.damp();
    for (const slot of this.samples) if (slot.v.active) slot.v.release(seconds);
  }

  /** The song is over: the last chord fades within a couple of seconds. */
  _ringOut() {
    for (const slot of this.strings) if (slot.v.active && slot.note) this._endString(slot, 34, 130);
    for (const slot of this.synths) if (slot.v.active) slot.v.release();
    for (const slot of this.samples) if (slot.v.active && slot.note) slot.v.release(0.9);
  }

  _endString(slot, D0, D1) {
    slot.v.released = false;
    slot.v.release(D0, D1);
    slot.note = null;
  }

  /* ---------------------------------------------------------------- *
   * Sound
   * ---------------------------------------------------------------- */

  /** Fills one block (at most BLOCK samples). */
  process(left, right, n) {
    const { tracks } = this;
    left.fill(0, 0, n);
    right.fill(0, 0, n);
    for (const track of tracks) {
      track.left.fill(0, 0, n);
      if (track.right) track.right.fill(0, 0, n);
    }

    if (this.touches.length) this._liftFingers();
    for (let from = 0; from < n; from += STEP) {
      const to = Math.min(n, from + STEP);
      if (this.playing) this._advance(from, to);
      this._control();
      this._render(from, to);
    }
    this._mix(left, right, n);
    this.frame += n;
  }

  /** Moves the song on by one step and starts what falls into it. */
  _advance(from, to) {
    let at = from;
    while (at < to) {
      if (this.countdown) {
        const c = this.countdown;
        if (c.wait <= 0) {
          if (c.left === 0) {
            this.countdown = null;
            this._chase();
            this._announce(at);
            continue;
          }
          this._click(c.left === c.total, at);
          this.onMessage({ type: 'count', beat: c.total - c.left + 1, of: c.total });
          c.left--;
          c.wait = c.every;
        }
        const take = Math.min(to - at, c.wait);
        c.wait -= take;
        at += take;
        continue;
      }

      const perSample = this.speed / this.rate;
      const limit = this.loop ? this.loop.end : this.duration;
      const left = Math.max(0, Math.ceil((limit - this.position) / perSample));
      const count = Math.min(to - at, left);
      const until = count === left ? limit : this.position + count * perSample;
      const { tape } = this;
      while (this.next < tape.length && tape[this.next].time < until - 1e-9) {
        const e = tape[this.next++];
        const offset = Math.max(at, Math.min(to - 1, at + Math.round((e.time - this.position) / perSample)));
        if (e.drum !== undefined) this._drum(e, offset);
        else this._note(e, offset);
      }
      const { beats } = this;
      while (this.nextBeat < beats.length && beats[this.nextBeat].time < until - 1e-9) {
        const b = beats[this.nextBeat++];
        if (this.metronome) this._click(b.accent, Math.max(at, Math.min(to - 1, at + Math.round((b.time - this.position) / perSample))));
      }
      this.position = until;
      at += count;
      if (this.position < limit - 1e-9) continue;
      if (this.loop) {
        this._hush(0.02);
        this._moveTo(this.loop.start);
        this._announce(at);
        this.onMessage({ type: 'loop' });
        if (count === 0 && this.loop.end - this.loop.start < perSample * 2) return;
      } else {
        this.playing = false;
        this._ringOut();
        this.onMessage({ type: 'ended' });
        return;
      }
    }
  }

  _free(pool) {
    let best = pool[0];
    let bestScore = Infinity;
    for (const slot of pool) {
      if (!slot.v.active) return slot;
      const score = slot.v.level * (slot.v.released ? 0.01 : 1) + slot.at * 1e-9;
      if (score < bestScore) {
        bestScore = score;
        best = slot;
      }
    }
    return best;
  }

  _sounding(pool, track, lane) {
    let found = null;
    for (const slot of pool) if (slot.v.active && slot.note && slot.track === track && slot.lane === lane && (!found || slot.at > found.at)) found = slot;
    return found;
  }

  _note(e, offset) {
    const track = this.tracks[e.track];
    if (!track) return;
    this.stats.notes++;
    const config = STRING_SOUNDS[track.sound];
    if (config) this._pluck(e, offset, track, config);
    else if (track.sound === 'piano') this._piano(e, offset);
    else this._synth(e, offset, track);
  }

  _pluck(e, offset, track, config) {
    const plucks = this.banks.plucks;
    if (!plucks) return;
    const prev = this._sounding(this.strings, e.track, e.lane);
    const midi = e.midi + this.shift;
    const velocity = Math.min(1.15, e.velocity);
    const human = 1 + 0.05 * this.random.signed();
    const hard = e.link || e.harmonic ? 0.5 : 1;
    let gain = Math.pow(velocity, 1.35) * human;
    let bright = config.tone * (0.28 + 0.9 * velocity * velocity) * (1 + 0.12 * this.random.signed());

    if (prev && e.link) {
      // Hammer-on, pull-off or legato slide: the string keeps ringing and
      // only the finger adds something.
      prev.note = e;
      prev.at = this.frame + offset;
      prev.glide = 1;
      const touch = e.link === 'slide' ? 0.05 : e.link === 'pull' ? 0.42 : 0.3;
      const hz = midiToHz(midi);
      prev.v.excite({ pluck: choosePluck(plucks[config.set], midi, 0), hz, gain: gain * touch, bright: e.link === 'pull' ? 3200 : 1700 });
      return;
    }
    if (prev) this._endString(prev, 900, 2400); // the pick lands on the string and stops it

    const slot = this._free(this.strings);
    let set = config.set;
    let { D0, D1, corner } = config.decay;
    if (e.dead) {
      if (set === 'electric') set = 'mute';
      D0 = 420;
      D1 = 900;
      corner = 900;
      gain *= 0.95;
      bright = Math.min(bright, 2600);
    } else if (e.palm) {
      if (set === 'electric' && track.sound === 'electric') set = 'mute';
      ({ D0, D1, corner } = STRING_MUTE);
      if (config.set === 'bass') D0 = 45;
    } else if (e.harmonic) {
      D0 *= 0.7;
      gain *= e.harmonic === 'natural' ? 0.85 : 1;
      bright = e.harmonic === 'natural' ? 4200 : 12000;
    }
    const pluck = choosePluck(plucks[set], midi, this.turn++);
    const kit = track.kit || (track.kit = { table: this.tables[config.set] });
    const start = this._pitch(e, this.position);
    slot.v.start(kit, { pluck, hz: midiToHz(start), gain: gain * (hard < 1 ? 0.9 : 1), bright, noise: e.dead ? 0 : config.noise, D0, D1, corner, drift: 0.0003 + 0.0007 * this.random.next() });
    slot.track = e.track;
    slot.lane = e.lane;
    slot.note = e;
    slot.config = config;
    slot.from = offset;
    slot.at = this.frame + offset;
    slot.glide = 0;
  }

  _synth(e, offset, track) {
    const patch = PATCHES[track.sound] || PATCHES.lead;
    const prev = this._sounding(this.synths, e.track, e.lane);
    if (prev) prev.v.damp();
    const slot = this._free(this.synths);
    slot.v.start(patch, { hz: midiToHz(this._pitch(e, this.position)), gain: Math.pow(Math.min(1.1, e.velocity), 1.2) * 0.4 });
    slot.v.fast = false;
    slot.track = e.track;
    slot.lane = e.lane;
    slot.note = e;
    slot.from = offset;
    slot.at = this.frame + offset;
  }

  _piano(e, offset) {
    const bank = this.banks.piano;
    if (!bank) return;
    const prev = this._sounding(this.samples, e.track, e.lane);
    if (prev) prev.v.release(0.03);
    const midi = e.midi + this.shift;
    let sample = bank[0];
    for (const s of bank) if (Math.abs(s.midi - midi) < Math.abs(sample.midi - midi)) sample = s;
    const slot = this._free(this.samples);
    slot.v.start(sample, { rate: pitchStep(sample, midiToHz(midi)), gain: sample.gain * Math.pow(Math.min(1.1, e.velocity), 1.5) * 0.5 });
    slot.track = e.track;
    slot.lane = e.lane;
    slot.note = e;
    slot.sample = sample;
    slot.from = offset;
    slot.at = this.frame + offset;
  }

  _drum(e, offset) {
    const bank = this.banks.drums;
    const track = this.tracks[e.track];
    if (!bank || !track) return;
    this.stats.drums++;
    const { hit } = e;
    const takes = bank[e.velocity < 0.45 && bank[`${hit.sound}Soft`] ? `${hit.sound}Soft` : hit.sound];
    if (!takes) return;
    const sample = takes[this.turn++ % takes.length];
    // Closing the hi-hat stops the open one.
    if (hit.group) {
      if (track.hats && track.hats.v.active && track.hats.group === hit.group) track.hats.v.release(0.02);
    }
    const slot = this._free(this.samples);
    const angle = ((hit.pan * 0.8 + 1) * Math.PI) / 4;
    const gain = sample.gain * hit.gain * Math.pow(Math.min(1.1, e.velocity), 1.4) * (1 + 0.04 * this.random.signed());
    slot.v.start(sample, { rate: hit.rate * (1 + 0.006 * this.random.signed()), gain, left: Math.cos(angle) * 1.414, right: Math.sin(angle) * 1.414 });
    slot.track = e.track;
    slot.lane = -1;
    slot.note = null;
    slot.group = hit.group;
    slot.from = offset;
    slot.at = this.frame + offset;
    slot.choke = hit.choke ? slot.at + hit.choke * this.rate : 0;
    if (hit.group) track.hats = slot;
  }

  _click(accent, offset) {
    this.stats.clicks++;
    this.clicks.push({ from: offset, t: 0, hz: accent ? 1960 : 1310, gain: accent ? 0.34 : 0.22 });
  }

  /** The pitch a note has at a song time: written pitch, bend, slide, vibrato. */
  _pitch(e, t) {
    let midi = e.midi + this.shift;
    const { bend } = e;
    if (bend) {
      if (t <= bend[0]) midi += bend[1];
      else {
        let i = 2;
        while (i < bend.length && bend[i] < t) i += 2;
        if (i >= bend.length) midi += bend[bend.length - 1];
        else {
          const x = (t - bend[i - 2]) / (bend[i] - bend[i - 2] || 1);
          midi += bend[i - 1] + (bend[i + 1] - bend[i - 1]) * x;
        }
      }
    }
    if (e.slides) {
      for (let i = 0; i < e.slides.length; i += 4) {
        const [t0, t1, a, b] = [e.slides[i], e.slides[i + 1], e.slides[i + 2], e.slides[i + 3]];
        if (t < t0) {
          if (i === 0) midi += a;
          break;
        }
        if (t < t1) {
          const x = a + ((b - a) * (t - t0)) / (t1 - t0);
          // The finger crosses frets: mostly steps, slightly blurred.
          midi += e.fretted ? 0.3 * x + 0.7 * Math.round(x) : x;
          break;
        }
        if (i + 4 >= e.slides.length || t < e.slides[i + 4]) {
          midi += b;
          break;
        }
      }
    }
    if (e.vibrato !== undefined && t > e.vibrato) {
      const age = (t - e.vibrato) / this.speed;
      const depth = (e.wide ? 0.55 : 0.3) * Math.min(1, age / 0.18);
      // A guitarist's vibrato pushes the string: the pitch only goes up.
      midi += depth * (0.5 - 0.5 * Math.cos(2 * Math.PI * (e.wide ? 5 : 5.6) * age));
    }
    return midi;
  }

  /** Bends, slides and note ends, once per step. */
  _control() {
    const t = this.position;
    for (const slot of this.strings) {
      const { v, note } = slot;
      if (!v.active || !note) continue;
      if (this.playing && !this.countdown && t >= note.end) {
        const [D0, D1] = slot.config.release;
        this._endString(slot, D0, D1);
        continue;
      }
      const goal = midiToHz(this._pitch(note, t));
      if (Math.abs(goal - v.hz) > v.hz * 2e-5) {
        // Hammer-ons and fret steps take about 3 ms, as a finger does.
        const near = Math.abs(goal / v.hz - 1) < 0.004;
        v.tune(near ? goal : v.hz + (goal - v.hz) * 0.42);
      }
    }
    for (const slot of this.synths) {
      const { v, note } = slot;
      if (!v.active || !note) continue;
      if (this.playing && !this.countdown && t >= note.end) {
        v.release();
        slot.note = null;
        continue;
      }
      v.tune(v.hz + (midiToHz(this._pitch(note, t)) - v.hz) * 0.5);
    }
    for (const slot of this.samples) {
      const { v, note } = slot;
      if (!v.active) continue;
      if (slot.choke && this.frame >= slot.choke) {
        v.release(0.03);
        slot.choke = 0;
      }
      if (note && this.playing && t >= note.end) {
        v.release(0.1);
        slot.note = null;
      }
    }
  }

  _render(from, to) {
    const { random, tracks } = this;
    for (const slot of this.strings) {
      if (!slot.v.active) continue;
      const track = tracks[slot.track];
      if (!track) {
        slot.v.active = false;
        continue;
      }
      slot.v.render(track.left, Math.max(from, slot.from), to, random);
      slot.from = 0;
      track.quiet = 0;
    }
    for (const slot of this.synths) {
      if (!slot.v.active) continue;
      const track = tracks[slot.track];
      if (!track) {
        slot.v.active = false;
        continue;
      }
      slot.v.render(track.left, Math.max(from, slot.from), to, random);
      slot.from = 0;
      track.quiet = 0;
    }
    for (const slot of this.samples) {
      if (!slot.v.active) continue;
      const track = tracks[slot.track];
      if (!track) {
        slot.v.active = false;
        continue;
      }
      slot.v.render(track.left, track.right, Math.max(from, slot.from), to);
      slot.from = 0;
      track.quiet = 0;
    }
  }

  _mix(left, right, n) {
    const { send, rate } = this;
    send.fill(0, 0, n);
    const glide = 1 - Math.exp(-n / (0.012 * rate));
    for (const track of this.tracks) {
      const want = track.gain * track.on;
      const before = track.level;
      track.level += (want - before) * glide;
      if (Math.abs(track.level - want) < 1e-4) track.level = want;
      // Amps and bodies ring on a little after the last string has stopped.
      if (track.quiet > rate * 0.3) continue;
      track.quiet += n;
      const { left: a, right: b, chain, key } = track;
      if (chain) chain.process(a, n);
      if (track.level < 1e-5 && before < 1e-5) continue;
      const level = LEVELS[key] ?? 1;
      const reverb = SENDS[key] ?? 0.15;
      const angle = ((track.pan + 1) * Math.PI) / 4;
      const gl = Math.cos(angle) * 1.414 * level;
      const gr = Math.sin(angle) * 1.414 * level;
      const slope = (track.level - before) / n;
      let g = before;
      if (b) {
        for (let i = 0; i < n; i++) {
          g += slope;
          left[i] += a[i] * gl * g;
          right[i] += b[i] * gr * g;
          send[i] += (a[i] + b[i]) * 0.5 * level * g * reverb;
        }
      } else {
        for (let i = 0; i < n; i++) {
          g += slope;
          const v = a[i] * g;
          left[i] += v * gl;
          right[i] += v * gr;
          send[i] += v * level * reverb;
        }
      }
    }
    this.room.process(send, left, right, n, 0.5);
    if (this.clicks.length) this._renderClicks(left, right, n);

    let peak = 0;
    const slope = (this.volume - this.masterGain) / n;
    let g = this.masterGain;
    for (let i = 0; i < n; i++) {
      g += slope;
      left[i] *= g;
      right[i] *= g;
      const p = Math.abs(left[i] + right[i]) * 0.5;
      if (p > peak) peak = p;
    }
    this.masterGain = this.volume;
    this.limiter.process(left, right, n);
    this.meter = Math.max(peak, this.meter * 0.94);
  }

  /** A short wooden tick, made of two quickly fading tones. */
  _renderClicks(left, right, n) {
    const { rate } = this;
    this.clicks = this.clicks.filter((c) => {
      for (let i = c.from; i < n; i++) {
        const s = c.t / rate;
        const env = Math.min(1, s / 0.0006) * Math.exp(-s / 0.011);
        const v = c.gain * env * (Math.sin(2 * Math.PI * c.hz * s) + 0.35 * Math.sin(2 * Math.PI * c.hz * 2.42 * s) * Math.exp(-s / 0.004));
        left[i] += v;
        right[i] += v;
        c.t++;
      }
      c.from = 0;
      return c.t < rate * 0.09;
    });
  }

  /** True when nothing sounds any more (used to let the audio thread rest). */
  get silent() {
    return !this.playing && this.meter < 1e-5 && !this.strings.some((s) => s.v.active) && !this.synths.some((s) => s.v.active) && !this.samples.some((s) => s.v.active);
  }
}

const STRING_MUTE = { D0: 60, D1: 260, corner: 620 };

/** Index of the first item with time >= at. */
export function lowerBound(items, at) {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].time < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
