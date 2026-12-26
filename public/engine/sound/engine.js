/**
 * The page's side of the sound engine: opens the audio device, loads the
 * recorded material, passes commands to the band and answers "which moment
 * of the song is being heard right now".
 *
 * The band normally runs in an AudioWorklet. Browsers only offer that on
 * https:// and localhost; elsewhere (a phone opening the site over the local
 * network) the same code runs on the main thread.
 */

import { Band } from './band.js';
import { handle } from './protocol.js';
import { parsePlucks, parseSamples, drumKit } from './banks.js';
import { STRING_SOUNDS } from './strings.js';

const PACKS = { plucks: 'strings-1.bin', piano: 'piano.bin', drums: 'drums.bin' };

/** The recorded packs a list of sounds needs. */
export function packsFor(sounds) {
  const packs = new Set();
  for (const sound of sounds) {
    if (STRING_SOUNDS[sound]) packs.add('plucks');
    else if (PACKS[sound]) packs.add(sound);
  }
  return [...packs];
}

export class SoundEngine {
  /** @param {{ base?: string }} [options] where the packs are served */
  constructor({ base = '/samples/' } = {}) {
    this.base = base;
    this.context = null;
    this.node = null;
    this.loaded = new Map(); // pack → Promise of the decoded bank
    this.sent = new Set();
    this.pending = []; // commands given before the device was opened
    this.segments = [];
    this.listeners = new Map();
    this.level = 0;
    this.volume = 1;
  }

  on(name, handler) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name).add(handler);
    return () => this.listeners.get(name).delete(handler);
  }

  _emit(name, payload) {
    for (const handler of this.listeners.get(name) || []) handler(payload);
  }

  /* ---------------------------------------------------------------- *
   * Loading
   * ---------------------------------------------------------------- */

  /** Downloads and decodes packs ahead of time; needs no user gesture. */
  load(packs) {
    return Promise.all(packs.map((name) => this._bank(name)));
  }

  _bank(name) {
    if (!this.loaded.has(name)) {
      const promise = this._fetchBank(name);
      promise.catch(() => this.loaded.delete(name)); // try again next time
      this.loaded.set(name, promise);
    }
    return this.loaded.get(name);
  }

  async _fetchBank(name) {
    const response = await fetch(this.base + PACKS[name]);
    if (!response.ok) throw new Error(`Sounds could not be loaded (${PACKS[name]}: ${response.status})`);
    const data = await response.arrayBuffer();
    if (name === 'plucks') return parsePlucks(data);
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const decoder = new Offline(1, 1, 44100);
    const samples = await parseSamples(data, async (bytes) => {
      const buffer = await new Promise((resolve, reject) => {
        const result = decoder.decodeAudioData(bytes, resolve, reject);
        if (result && result.then) result.then(resolve, reject);
      });
      return { data: buffer.getChannelData(0).slice(), rate: buffer.sampleRate };
    });
    return name === 'drums' ? drumKit(samples) : samples;
  }

  /**
   * Opens the audio device. The first call must come straight from a tap,
   * click or key press, or phones keep it silent.
   */
  open() {
    if (this.context) {
      if (this.context.state !== 'running') this.context.resume().catch(() => {});
      return this.opening;
    }
    const Context = window.AudioContext || window.webkitAudioContext;
    const context = new Context({ latencyHint: 'interactive' });
    this.context = context;
    try {
      // Play through the silent switch on iPhones: this is music, not a beep.
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch {
      /* not supported */
    }
    context.resume().catch(() => {});
    // Starting any source inside the gesture unlocks sound on older iPhones.
    const source = context.createBufferSource();
    source.buffer = context.createBuffer(1, 1, context.sampleRate);
    source.connect(context.destination);
    source.start();
    context.addEventListener('statechange', () => this._emit('device', context.state));
    this.opening = this._connect(context);
    return this.opening;
  }

  async _connect(context) {
    const receive = (message) => this._receive(message);
    if (context.audioWorklet) {
      await context.audioWorklet.addModule(new URL('./worklet.js', import.meta.url).href);
      this.node = new AudioWorkletNode(context, 'gitarplk-band', { numberOfInputs: 0, outputChannelCount: [2] });
      this.node.port.onmessage = ({ data }) => receive(data);
      this.node.addEventListener('processorerror', () => this._emit('error', new Error('The sound engine stopped. Reload the page to continue.')));
      this.post = (message, transfer) => this.node.port.postMessage(message, transfer || []);
    } else {
      const band = new Band(context.sampleRate, { onMessage: receive });
      this.node = context.createScriptProcessor(2048, 0, 2);
      const lead = 2048 / context.sampleRate;
      this.node.onaudioprocess = ({ outputBuffer, playbackTime }) => {
        const left = outputBuffer.getChannelData(0);
        const right = outputBuffer.getChannelData(1);
        band.frame = Math.round((playbackTime || context.currentTime + lead) * context.sampleRate);
        for (let i = 0; i < left.length; i += 128) band.process(left.subarray(i, i + 128), right.subarray(i, i + 128), 128);
        this.level = band.meter;
      };
      this.post = (message) => handle(band, message);
    }
    this.node.connect(context.destination);
    for (const [message, transfer] of this.pending) this.post(message, transfer);
    this.pending = [];
  }

  _send(message, transfer) {
    if (this.post) {
      this.post(message, transfer);
      return;
    }
    // A song opened before the device replaces the one before it.
    if (message.type === 'song') this.pending = this.pending.filter(([m]) => ['bank', 'volume', 'metronome'].includes(m.type));
    this.pending.push([message, transfer]);
  }

  /** Makes sure the band has the packs it needs. */
  async supply(packs) {
    for (const name of packs) {
      if (this.sent.has(name)) continue;
      const bank = await this._bank(name);
      if (this.sent.has(name)) continue;
      this.sent.add(name);
      const list = name === 'piano' ? bank : Object.values(bank).flat();
      this._send({ type: 'bank', name, bank }, this.context && this.context.audioWorklet ? [...new Set(list.map((s) => s.data.buffer))] : undefined);
    }
  }

  /* ---------------------------------------------------------------- *
   * Commands
   * ---------------------------------------------------------------- */

  setSong(song) {
    this.segments = [];
    this._send({ type: 'song', song });
  }

  /** Starts at a song time. @returns once the command is on its way */
  play(at, countIn = null) {
    this.segments = [];
    this.waiting = at;
    this._send({ type: 'play', at, countIn });
  }

  stop() {
    this.segments = [];
    this.waiting = null;
    this._send({ type: 'stop' });
  }

  seek(at) {
    this.segments = [];
    this.waiting = at;
    this._send({ type: 'seek', at });
  }

  setSpeed(speed) {
    this._send({ type: 'speed', speed });
  }

  setLoop(loop) {
    this._send({ type: 'loop', loop });
  }

  setShift(semitones) {
    this._send({ type: 'shift', semitones });
  }

  setMetronome(on) {
    this._send({ type: 'metronome', on });
  }

  setTrack(index, change) {
    this._send({ type: 'track', index, change });
  }

  /** Plays one note now: { track, midi } or { track, drum, hit }. Silent until the device is open. */
  touch(note) {
    if (this.post) this.post({ type: 'touch', note });
  }

  setVolume(value) {
    this.volume = value;
    this._send({ type: 'volume', value });
  }

  /* ---------------------------------------------------------------- *
   * What is heard now
   * ---------------------------------------------------------------- */

  _receive(message) {
    if (message.type === 'segment') {
      this.segments.push({ time: message.frame / this.context.sampleRate, position: message.position, speed: message.speed });
      if (this.segments.length > 32) this.segments.shift();
    } else if (message.type === 'level') {
      this.level = message.value;
    } else {
      this._emit(message.type, message);
    }
  }

  /** Audio time at the listener's ear, smoothed: the device clock ticks in coarse steps. */
  _now() {
    const { context } = this;
    const clock = context.currentTime;
    const wall = performance.now() / 1000;
    let now = this._anchor ? this._anchor.clock + (wall - this._anchor.wall) : clock;
    const error = clock - now;
    now += Math.abs(error) > 0.06 ? error : error * 0.08;
    this._anchor = { clock: now, wall };
    return now - ((context.outputLatency || 0) + (context.baseLatency || 0));
  }

  /** Song time being heard, or null when the music has not started yet. */
  get position() {
    if (!this.segments.length || !this.context) return null;
    const now = this._now();
    let current = null;
    for (const segment of this.segments) if (segment.time <= now) current = segment;
    if (!current) return this.segments[0].position;
    while (this.segments[0] !== current) this.segments.shift();
    return current.position + (now - current.time) * current.speed;
  }
}
