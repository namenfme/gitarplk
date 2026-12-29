/**
 * Guitar Pro importer → GITARPLK model.
 *
 *   .gp3 .gp4 .gp5   binary "FICHIER GUITAR PRO v3/4/5" streams
 *   .gpx             GP6: BCFZ-compressed container holding score.gpif (XML)
 *   .gp              GP7+: ZIP archive holding Content/score.gpif (XML)
 *
 * The format is detected from the bytes, not the file name. Everything is
 * plain JS (no DOM), so the same parser runs in the browser and in Node.
 */

import { ByteReader, BitReader, ParseError, decodeText, readZip, parseXml, child, children, textAt } from './io.js';
import {
  createSong, createMasterBar, createTrack, createMeasure, createBeat, createNote,
  createBudget, finishSong, STANDARD_TUNING,
} from './model.js';

export { ParseError };

/**
 * @param {ArrayBuffer|Uint8Array} input
 * @returns {Promise<object>} a finished song (see model.js)
 */
export async function parseGuitarPro(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const format = detectFormat(bytes);
  let song;
  if (format === 'gpx') song = parseGpif(gpxToGpif(bytes));
  else if (format === 'gp7') song = parseGpif(await gp7ToGpif(bytes));
  else if (format === 'gp345') song = parseGp345(bytes);
  else throw new ParseError('Not a Guitar Pro file');
  song.sourceFormat = format;
  return song;
}

export function detectFormat(bytes) {
  const head = String.fromCharCode(...bytes.subarray(0, 4));
  if (head === 'BCFZ' || head === 'BCFS') return 'gpx';
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'gp7';
  const sig = String.fromCharCode(...bytes.subarray(1, 1 + 18));
  if (sig === 'FICHIER GUITAR PRO') return 'gp345';
  return null;
}

/* ================================================================== *
 * GP3 / GP4 / GP5
 * ================================================================== */

const MAX_BARS = 4000;
const MAX_TRACKS = 64;
const MAX_BEATS = 512; // of one voice in one bar
const MAX_VOICES = 4;
const MAX_CHORD = 16;
const MAX_STRINGS = 12;

function checkSize(bars, tracks) {
  if (!(bars >= 0 && bars <= MAX_BARS)) throw new ParseError(`Unreasonable bar count ${bars}`);
  if (!(tracks >= 1 && tracks <= MAX_TRACKS)) throw new ParseError(`Unreasonable track count ${tracks}`);
}

/** Guitar Pro itself goes up to 32 beats in a bar. */
const beatsInBar = (value) => (value >= 1 && value <= 32 ? value : 4);

function readStringByteLength(r, size) {
  const len = r.u8();
  const field = r.raw(size);
  return decodeText(field.subarray(0, Math.min(len, size)));
}

function readStringIntUnused(r) {
  r.skip(4);
  return r.text(r.u8());
}

function readStringInt(r) {
  const len = r.i32();
  if (len < 0 || len > r.remaining) throw new ParseError('Corrupt string length');
  return r.text(len);
}

function readStringIntByte(r) {
  const len = r.i32() - 1;
  r.u8();
  if (len < 0) return '';
  if (len > r.remaining) throw new ParseError('Corrupt string length');
  return r.text(len);
}

const TUPLET_DEN = { 1: 1, 3: 2, 5: 4, 6: 4, 7: 4, 9: 8, 10: 8, 11: 8, 12: 8, 13: 8 };

/**
 * Drums in GP3-5 are notes whose fret is the General MIDI key; a few low
 * numbers are Guitar Pro's own and map to an articulation id.
 */
const GP5_DRUMS = { 27: 42, 28: 60, 32: 31 };

/** GP6 stores a drum as Element (instrument) + Variation (how it is hit). */
const GP6_DRUMS = [
  [35, 35, 35], [38, 91, 37], [99, 100, 99], [56, 100, 56], [102, 103, 102], [43, 43, 43], [45, 45, 45],
  [47, 47, 47], [48, 48, 48], [50, 50, 50], [42, 92, 46], [44, 44, 44], [57, 98, 57], [49, 97, 49],
  [55, 95, 55], [51, 93, 127], [52, 96, 52],
];

const GPIF_DYNAMICS = { PPP: 1, PP: 2, P: 3, MP: 4, MF: 5, F: 6, FF: 7, FFF: 8 };

/** Guitar Pro mixer values run 0..16 (volume) and 0..16 with 8 centred (balance). */
function mixerVolume(value) {
  return Number.isFinite(value) && value >= 0 ? Math.min(1, value / 16) : 0.8;
}

function mixerPan(value) {
  return Number.isFinite(value) && value >= 0 ? Math.max(-1, Math.min(1, (value - 8) / 8)) : 0;
}

export function parseGp345(bytes) {
  const r = new ByteReader(bytes);
  const versionText = readStringByteLength(r, 30);
  const m = /FICHIER GUITAR PRO v(\d+)\.(\d+)/.exec(versionText);
  if (!m) throw new ParseError(`Unsupported Guitar Pro version "${versionText}"`);
  const version = Number(m[1]) * 100 + Number(m[2]);
  if (version < 300 || version >= 600) throw new ParseError(`Unsupported Guitar Pro version ${m[1]}.${m[2]}`);

  const song = createSong();
  song.title = readStringIntUnused(r);
  readStringIntUnused(r); // subtitle
  song.artist = readStringIntUnused(r);
  song.album = readStringIntUnused(r);
  readStringIntUnused(r); // words
  if (version >= 500) readStringIntUnused(r); // music
  readStringIntUnused(r); // copyright
  readStringIntUnused(r); // tab author
  readStringIntUnused(r); // instructions
  const noticeLines = r.i32();
  if (noticeLines < 0 || noticeLines > 1000) throw new ParseError('Corrupt notice block');
  for (let i = 0; i < noticeLines; i++) readStringIntUnused(r);

  if (version < 500) r.bool(); // global triplet feel
  if (version >= 400) {
    r.i32(); // lyrics track
    for (let i = 0; i < 5; i++) {
      r.i32();
      readStringInt(r);
    }
  }
  if (version >= 510) r.skip(19); // RSE master effect
  if (version >= 500) {
    r.skip(28); // page size and margins
    r.i16(); // header/footer flags
    for (let i = 0; i < 10; i++) readStringIntByte(r);
    readStringIntByte(r); // tempo name
  }
  song.tempo = r.i32() || 120;
  if (version >= 510) r.bool(); // hide tempo
  r.i32(); // key signature
  if (version >= 400) r.u8(); // octave

  const channels = [];
  for (let i = 0; i < 64; i++) {
    channels.push({ program: r.i32(), volume: r.u8(), balance: r.u8() });
    r.skip(6);
  }

  if (version >= 500) r.skip(19 * 2 + 4); // musical directions + reverb

  const barCount = r.i32();
  const trackCount = r.i32();
  checkSize(barCount, trackCount);

  // Master bars
  for (let i = 0; i < barCount; i++) {
    const prev = song.masterBars[i - 1];
    const mb = createMasterBar({ timeSignature: prev ? prev.timeSignature.slice() : [4, 4] });
    const flags = r.u8();
    if (flags & 0x01) mb.timeSignature[0] = r.u8();
    if (flags & 0x02) mb.timeSignature[1] = r.u8();
    mb.repeatStart = (flags & 0x04) !== 0;
    if (flags & 0x08) mb.repeatCount = r.u8() + (version >= 500 ? 0 : 1);
    if (flags & 0x10 && version < 500) {
      // GP3/4 store the ending number; turn it into a bitmask that excludes
      // endings already used since the last repeat boundary.
      let used = 0;
      for (let k = i - 1; k >= 0; k--) {
        const p = song.masterBars[k];
        if ((p.repeatCount > 0 && k !== i - 1) || p.repeatStart) break;
        used |= p.alternateEndings;
      }
      const n = r.u8();
      let mask = 0;
      for (let b = 0; b < 8; b++) if (n > b && !(used & (1 << b))) mask |= 1 << b;
      mb.alternateEndings = mask;
    }
    if (flags & 0x20) {
      mb.section = readStringIntByte(r);
      r.skip(4); // colour
    }
    if (flags & 0x40) r.skip(2); // key signature
    if (version >= 500 && flags & 0x03) r.skip(4); // beaming
    if (version >= 500) {
      const endings = r.u8();
      if (flags & 0x10) mb.alternateEndings = endings;
      r.u8(); // triplet feel
      r.u8();
    }
    mb.timeSignature[0] = beatsInBar(mb.timeSignature[0]);
    if (![1, 2, 4, 8, 16, 32].includes(mb.timeSignature[1])) mb.timeSignature[1] = 4;
    song.masterBars.push(mb);
  }

  // Tracks
  for (let t = 0; t < trackCount; t++) {
    const flags = r.u8();
    const name = readStringByteLength(r, 40);
    const stringCount = r.i32();
    const tuning = [];
    for (let i = 0; i < 7; i++) {
      const pitch = r.i32();
      if (i < stringCount) tuning.push(pitch);
    }
    r.i32(); // port
    const channelIndex = r.i32() - 1;
    r.i32(); // effect channel
    r.i32(); // fret count
    const capo = r.i32();
    r.skip(4); // colour
    if (version >= 500) {
      r.skip(5); // staff flags, misc bytes, bank
      r.i32(); r.i32(); r.i32();
      r.skip(10);
      r.u8(); r.u8();
      r.skip(16); // RSE bank
      if (version >= 510) {
        r.skip(4);
        readStringIntByte(r);
        readStringIntByte(r);
      }
    }
    const info = channels[channelIndex] || { program: 25 };
    const isPercussion = (flags & 0x01) !== 0 || channelIndex === 9;
    song.tracks.push(
      createTrack({
        name: name || `Track ${t + 1}`,
        strings: isPercussion ? [] : tuning.length ? tuning : STANDARD_TUNING.slice(),
        capo: Math.max(0, capo),
        program: isPercussion ? 0 : info.program,
        channel: channelIndex,
        isPercussion,
        volume: mixerVolume(info.volume),
        pan: mixerPan(info.balance),
      })
    );
  }

  // Bars: for each master bar, one bar per track
  const spend = createBudget();
  for (let b = 0; b < barCount; b++) {
    for (let t = 0; t < trackCount; t++) {
      spend(1);
      const track = song.tracks[t];
      const measure = { voices: [] };
      if (version >= 500) r.u8(); // padding / line-break flag
      const voiceCount = version >= 500 ? 2 : 1;
      for (let v = 0; v < voiceCount; v++) {
        const beatCount = r.i32();
        if (beatCount < 0 || beatCount > MAX_BEATS) throw new ParseError(`Corrupt beat count ${beatCount}`);
        const voice = [];
        for (let i = 0; i < beatCount; i++) {
          const beat = readGpBeat(r, version, track, voice);
          spend(1 + beat.notes.length);
          voice.push(beat);
        }
        if (v === 0 || voice.some((beat) => beat.notes.length)) measure.voices.push(voice);
      }
      track.measures.push(measure);
    }
  }

  collectTempoChanges(song);
  return finishSong(song);
}

function readGpBeat(r, version, track, voice) {
  const flags = r.u8();
  if (flags & 0x40) r.u8(); // empty / rest status: a beat without notes is a rest either way
  const durationCode = r.i8();
  const duration = { [-2]: 1, [-1]: 2, 0: 4, 1: 8, 2: 16, 3: 32, 4: 64 }[durationCode] || 4;
  const beat = createBeat({ duration, dots: flags & 0x01 ? 1 : 0 });

  if (flags & 0x20) {
    const n = r.i32();
    if (TUPLET_DEN[n] && n !== 1) beat.tuplet = { n, d: TUPLET_DEN[n] };
  }
  if (flags & 0x02) readGpChord(r, version);
  if (flags & 0x04) beat.text = readStringIntUnused(r);

  let beatHarmonic = null;
  if (flags & 0x08) beatHarmonic = readGpBeatEffects(r, version, beat);
  if (flags & 0x10) readGpMixTable(r, version, beat);

  const stringFlags = r.u8();
  for (let i = 6; i >= 0; i--) {
    if (!(stringFlags & (1 << i))) continue;
    const string = 7 - i; // bit 6 → string 1 (highest)
    const note = readGpNote(r, version, string);
    if (note.tremolo) {
      beat.tremolo = note.tremolo;
      delete note.tremolo;
    }
    if (track.isPercussion) {
      // A tied drum note does not sound again.
      if (!note.tie) beat.notes.push(drumNote(GP5_DRUMS[note.fret] ?? note.fret, note));
      continue;
    }
    if (string > track.strings.length) continue;
    if (beatHarmonic && !note.harmonic) note.harmonic = beatHarmonic;
    if (beat.vibrato) note.vibrato = true;
    beat.notes.push(note);
  }

  if (version >= 500) {
    const flags2 = r.i16();
    if (flags2 & 0x800) r.u8();
  }
  beat.rest = beat.notes.length === 0;
  return beat;
}

/** A drum hit keeps only what matters for drums: accent, ghost, dynamic. */
function drumNote(drum, from) {
  const note = { drum };
  if (from.accent) note.accent = true;
  if (from.ghost) note.ghost = true;
  if (from.dynamic) note.dynamic = from.dynamic;
  return note;
}

function readGpChord(r, version) {
  if (version >= 500) {
    r.skip(17);
    readStringByteLength(r, 21);
    r.skip(4);
    r.i32();
    for (let i = 0; i < 7; i++) r.i32();
    r.u8();
    r.skip(5);
    r.skip(26);
    return;
  }
  if (r.u8() !== 0) {
    if (version >= 400) {
      r.skip(16);
      readStringByteLength(r, 21);
      r.skip(4);
      r.i32();
      for (let i = 0; i < 7; i++) r.i32();
      r.u8();
      r.skip(5);
      r.skip(26);
    } else {
      r.skip(25);
      readStringByteLength(r, 34);
      r.i32();
      for (let i = 0; i < 6; i++) r.i32();
      r.skip(36);
    }
  } else {
    const strings = version >= 406 ? 7 : 6;
    readStringIntByte(r);
    const firstFret = r.i32();
    if (firstFret > 0) for (let i = 0; i < strings; i++) r.i32();
  }
}

function readBendPoints(r, positionMax) {
  r.u8(); // type
  r.i32(); // value
  const count = r.i32();
  if (count < 0 || count > 240) throw new ParseError('Corrupt bend');
  const points = [];
  for (let i = 0; i < count; i++) {
    const position = r.i32() / positionMax;
    const value = r.i32() / 50; // 100 = one tone = two semitones
    r.bool();
    points.push({ position: Math.min(1, Math.max(0, position)), value });
  }
  return points;
}

function readGpBeatEffects(r, version, beat) {
  const flags = r.u8();
  const flags2 = version >= 400 ? r.u8() : 0;
  if ((version < 400 && flags & 0x01) || flags & 0x02) beat.vibrato = true;
  if (flags & 0x20) {
    r.i8(); // tap / slap / pop
    if (version < 400) r.skip(4);
  }
  if (flags2 & 0x04) readBendPoints(r, 60); // whammy bar: not played
  if (flags & 0x40) {
    const up = r.i8();
    const down = r.i8();
    if (up > 0) beat.stroke = 'up';
    else if (down > 0) beat.stroke = 'down';
  }
  if (flags2 & 0x02) r.i8(); // pick stroke
  if (version < 400) {
    if (flags & 0x04) return 'natural';
    if (flags & 0x08) return 'artificial';
  }
  return null;
}

function readGpMixTable(r, version, beat) {
  r.i8(); // instrument
  if (version >= 500) r.skip(16);
  const volume = r.i8();
  const balance = r.i8();
  const chorus = r.i8();
  const reverb = r.i8();
  const phaser = r.i8();
  const tremolo = r.i8();
  if (version >= 500) readStringIntByte(r); // tempo name
  const tempo = r.i32();
  for (const v of [volume, balance, chorus, reverb, phaser, tremolo]) if (v >= 0) r.u8();
  if (tempo >= 0) {
    r.i8();
    if (version >= 510) r.u8();
  }
  if (version >= 400) r.u8();
  if (version >= 500) r.i8(); // wah
  if (version >= 510) {
    readStringIntByte(r);
    readStringIntByte(r);
  }
  if (tempo > 0) beat.tempo = tempo;
}

function readGpNote(r, version, string) {
  const note = createNote(string, 0);
  const flags = r.u8();
  if (flags & 0x02 || flags & 0x40) note.accent = true;
  if (flags & 0x04) note.ghost = true;
  if (flags & 0x20) {
    const type = r.u8();
    if (type === 2) note.tie = true;
    else if (type === 3) note.dead = true;
  }
  if (flags & 0x01 && version < 500) r.skip(2);
  if (flags & 0x10) {
    const dynamic = r.i8();
    if (dynamic >= 1 && dynamic <= 8 && dynamic !== 6) note.dynamic = dynamic;
  }
  if (flags & 0x20) note.fret = Math.max(0, r.i8());
  if (flags & 0x80) r.skip(2); // fingering
  if (version >= 500) {
    if (flags & 0x01) r.f64be();
    r.u8();
  }
  if (flags & 0x08) readGpNoteEffects(r, version, note);
  return note;
}

function readGpNoteEffects(r, version, note) {
  const flags = r.u8();
  const flags2 = version >= 400 ? r.u8() : 0;
  if (flags & 0x01) {
    const points = readBendPoints(r, 60);
    if (points.some((p) => p.value !== 0)) note.bend = { points };
  }
  if (flags & 0x10) {
    const fret = r.i8();
    r.i8(); // dynamic
    const transition = r.i8();
    r.skip(1); // duration
    if (version >= 500) r.u8();
    note.grace = { fret: Math.max(0, fret) };
    if (transition === 1) note.grace.slide = true;
    if (transition === 3) note.grace.legato = true;
  }
  if (flags2 & 0x04) note.tremolo = { 1: 8, 2: 16, 3: 32 }[r.u8()] || 16;
  if (flags2 & 0x08) {
    const type = r.i8();
    if (version >= 500) {
      if (type & 1) note.slide = 'shift';
      else if (type & 2) note.slide = 'legato';
      else if (type & 4) note.slide = 'out-down';
      else if (type & 8) note.slide = 'out-up';
      else if (type & 16) note.slide = 'in-below';
      else if (type & 32) note.slide = 'in-above';
    } else {
      note.slide = { 1: 'shift', 2: 'legato', 3: 'out-down', 4: 'out-up', [-1]: 'in-below', [-2]: 'in-above' }[type];
      if (!note.slide) delete note.slide;
    }
  } else if (version < 400 && flags & 0x04) {
    note.slide = 'shift';
  }
  if (flags2 & 0x10) {
    const type = r.u8();
    if (version >= 500) {
      if (type === 1) note.harmonic = 'natural';
      else if (type === 2) {
        r.skip(3);
        note.harmonic = 'artificial';
      } else if (type === 3) {
        note.harmonic = 'tap';
        note.harmonicFret = r.u8();
      } else if (type === 4) note.harmonic = 'pinch';
      else if (type === 5) note.harmonic = 'semi';
    } else {
      note.harmonic = { 1: 'natural', 3: 'tap', 4: 'pinch', 5: 'semi', 15: 'artificial', 17: 'artificial', 22: 'artificial' }[type];
      if (!note.harmonic) delete note.harmonic;
    }
  }
  if (flags2 & 0x20) r.skip(2); // trill
  if (flags & 0x08) note.letRing = true;
  if (flags & 0x02) note.legato = true;
  if (flags2 & 0x40) note.vibrato = true;
  if (flags2 & 0x02) note.palmMute = true;
  if (flags2 & 0x01) note.staccato = true;
}

/** Mix-table tempo changes on beats become master-bar tempo changes. */
function collectTempoChanges(song) {
  song.masterBars.forEach((mb, index) => {
    const seen = new Map();
    for (const track of song.tracks) {
      const measure = track.measures[index];
      if (!measure) continue;
      let tick = 0;
      for (const beat of measure.voices[0] || []) {
        if (beat.tempo) seen.set(tick, beat.tempo);
        tick += beatTicksQuick(beat);
      }
    }
    const barTicks = (mb.timeSignature[0] * 3840) / mb.timeSignature[1];
    mb.tempoChanges = [...seen.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([tick, bpm]) => ({ position: Math.min(1, tick / barTicks), bpm }))
      .filter((change, i) => !(index === 0 && i === 0 && change.position === 0 && change.bpm === song.tempo));
  });
}

function beatTicksQuick(beat) {
  let t = 3840 / beat.duration;
  if (beat.dots === 1) t *= 1.5;
  if (beat.tuplet) t = (t * beat.tuplet.d) / beat.tuplet.n;
  return t;
}

/* ================================================================== *
 * GPX (Guitar Pro 6) container
 * ================================================================== */

export function gpxToGpif(bytes) {
  const header = String.fromCharCode(...bytes.subarray(0, 4));
  let fs;
  if (header === 'BCFZ') fs = decompressBcfz(bytes);
  else if (header === 'BCFS') fs = bytes.subarray(4);
  else throw new ParseError('Not a GPX file');
  const files = readBcfs(fs);
  const gpif = files.get('score.gpif');
  if (!gpif) throw new ParseError('GPX file has no score.gpif');
  return decodeText(gpif);
}

/** BCFZ: an LZ77 variant over a bit stream. Returns data after the 'BCFS' tag. */
function decompressBcfz(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const expected = view.getInt32(4, true);
  if (expected <= 0 || expected > 64 * 1024 * 1024) throw new ParseError('Corrupt GPX header');
  const out = new Uint8Array(expected);
  let len = 0;
  const bits = new BitReader(bytes, 8);
  try {
    while (len < expected) {
      if (bits.readBit() === 1) {
        const wordSize = bits.readBits(4);
        const offset = bits.readBitsReversed(wordSize);
        const size = bits.readBitsReversed(wordSize);
        const src = len - offset;
        const toRead = Math.min(offset, size);
        if (src < 0) throw new ParseError('Corrupt GPX data');
        for (let i = 0; i < toRead && len < expected; i++) out[len++] = out[src + i];
      } else {
        const size = bits.readBitsReversed(2);
        for (let i = 0; i < size && len < expected; i++) out[len++] = bits.readBits(8);
      }
    }
  } catch (error) {
    if (!(error instanceof ParseError) || !/end of compressed/.test(error.message)) throw error;
  }
  return out.subarray(4, len);
}

function readBcfs(data) {
  const SECTOR = 0x1000;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const int = (o) => (o + 4 <= data.length ? view.getInt32(o, true) : 0);
  const files = new Map();
  let offset = SECTOR;
  let unused = Math.ceil(data.length / SECTOR); // a sector belongs to one file
  while (offset + 3 < data.length) {
    let last = offset;
    if (int(offset) === 2) {
      const nameField = data.subarray(offset + 4, offset + 131);
      const nul = nameField.indexOf(0);
      const name = decodeText(nul >= 0 ? nameField.subarray(0, nul) : nameField);
      const size = int(offset + 140);
      const pointers = offset + 148;
      const chunks = [];
      let total = 0;
      for (let k = 0; ; k++) {
        const sector = int(pointers + 4 * k);
        if (!sector) break;
        if (sector < 0 || --unused < 0) throw new ParseError('Corrupt GPX container');
        last = sector * SECTOR;
        const chunk = data.subarray(last, last + SECTOR);
        chunks.push(chunk);
        total += chunk.length;
      }
      const file = new Uint8Array(Math.max(0, Math.min(size, total)));
      let p = 0;
      for (const chunk of chunks) {
        const n = Math.min(chunk.length, file.length - p);
        file.set(chunk.subarray(0, n), p);
        p += n;
        if (p >= file.length) break;
      }
      files.set(name, file);
    }
    // Only ever forward: a file that points back would be read for ever.
    offset = Math.max(offset, last) + SECTOR;
  }
  return files;
}

/* ================================================================== *
 * GP7 (.gp) container
 * ================================================================== */

export async function gp7ToGpif(bytes) {
  const files = await readZip(bytes, (name) => name === 'Content/score.gpif');
  const gpif = files.get('Content/score.gpif');
  if (!gpif) throw new ParseError('.gp archive has no Content/score.gpif');
  return decodeText(gpif);
}

/* ================================================================== *
 * GPIF (XML used by GP6 and GP7)
 * ================================================================== */

const NOTE_VALUES = { Whole: 1, Half: 2, Quarter: 4, Eighth: 8, '16th': 16, '32nd': 32, '64th': 64, '128th': 64 };

function prop(node, name) {
  const props = child(node, 'Properties');
  return props ? props.children.find((p) => p.name === 'Property' && p.attrs.name === name) || null : null;
}

function ids(text) {
  return text.trim() ? text.trim().split(/\s+/).map(Number) : [];
}

export function parseGpif(xml) {
  const root = child(parseXml(xml), 'GPIF');
  if (!root) throw new ParseError('score.gpif is not a GPIF document');

  const byId = (section, name) => {
    const map = new Map();
    for (const node of children(child(root, section), name)) map.set(Number(node.attrs.id), node);
    return map;
  };
  const rhythms = byId('Rhythms', 'Rhythm');
  const notesById = byId('Notes', 'Note');
  const beatsById = byId('Beats', 'Beat');
  const voicesById = byId('Voices', 'Voice');
  const barsById = byId('Bars', 'Bar');

  const score = child(root, 'Score');
  const words = (node, path, max) => textAt(node, path).slice(0, max);
  const song = createSong({
    title: words(score, 'Title', 200),
    artist: words(score, 'Artist', 200),
    album: words(score, 'Album', 200),
  });

  // Tempo automations live on the master track.
  const tempoByBar = new Map();
  for (const auto of children(child(child(root, 'MasterTrack'), 'Automations'), 'Automation')) {
    if (textAt(auto, 'Type') !== 'Tempo') continue;
    const bar = Number(textAt(auto, 'Bar')) || 0;
    const position = Math.min(1, Math.max(0, Number(textAt(auto, 'Position')) || 0));
    const bpm = parseFloat(textAt(auto, 'Value'));
    if (!(bpm > 0)) continue;
    if (!tempoByBar.has(bar)) tempoByBar.set(bar, []);
    tempoByBar.get(bar).push({ position, bpm });
  }
  const first = (tempoByBar.get(0) || []).find((t) => t.position === 0);
  song.tempo = first ? first.bpm : 120;

  // Tracks
  const trackNodes = children(child(root, 'Tracks'), 'Track');
  const masterBarNodes = children(child(root, 'MasterBars'), 'MasterBar');
  checkSize(masterBarNodes.length, trackNodes.length);
  const staffCounts = [];
  const articulations = []; // per track: GP7 drum kit, indexed by <InstrumentArticulation>
  for (const node of trackNodes) {
    const staves = children(child(node, 'Staves'), 'Staff');
    staffCounts.push(Math.max(1, staves.length));
    const staffNode = staves[0] || node;
    const pitches = ids(textAt(prop(staffNode, 'Tuning') || {}, 'Pitches') || textAt(prop(node, 'Tuning') || {}, 'Pitches'));
    const capo = Number(textAt(prop(staffNode, 'CapoFret') || prop(node, 'CapoFret') || {}, 'Fret')) || 0;
    const programText = textAt(node, 'GeneralMidi/Program') || textAt(child(child(node, 'Sounds'), 'Sound') || {}, 'MIDI/Program');
    const channelText = textAt(node, 'GeneralMidi/PrimaryChannel') || textAt(node, 'MidiConnection/PrimaryChannel');
    const instrument = child(node, 'Instrument');
    const generalMidi = child(node, 'GeneralMidi');
    const kitType = textAt(node, 'InstrumentSet/Type');
    const isPercussion =
      kitType === 'drumKit' ||
      Boolean(generalMidi && generalMidi.attrs.table === 'Percussion') ||
      /drmkt|drums|perc/i.test((instrument && instrument.attrs.ref) || '') ||
      Number(channelText) === 9;
    const kit = [];
    for (const element of children(child(child(node, 'InstrumentSet'), 'Elements'), 'Element')) {
      for (const art of children(child(element, 'Articulations'), 'Articulation')) {
        const input = ids(textAt(art, 'InputMidiNumbers'))[0];
        const output = Number(textAt(art, 'OutputMidiNumber'));
        kit.push(Number.isFinite(input) && input > 0 ? input : Number.isFinite(output) ? output : 38);
      }
    }
    articulations.push(kit);
    const strip = child(node, 'ChannelStrip') || child(child(node, 'RSE'), 'ChannelStrip');
    const params = strip ? textAt(strip, 'Parameters').trim().split(/\s+/).map(Number) : [];
    song.tracks.push(
      createTrack({
        name: words(node, 'Name', 80) || `Track ${song.tracks.length + 1}`,
        strings: !isPercussion && pitches.length ? pitches.slice(0, MAX_STRINGS).reverse() : [],
        capo,
        program: isPercussion ? 0 : programText ? Number(programText) : 25,
        channel: channelText ? Number(channelText) : song.tracks.length,
        isPercussion,
        volume: params.length > 12 && Number.isFinite(params[12]) ? Math.min(1, Math.max(0, params[12])) : 0.8,
        pan: params.length > 12 && Number.isFinite(params[11]) ? Math.min(1, Math.max(-1, params[11] * 2 - 1)) : 0,
      })
    );
  }
  const staffOffset = [];
  staffCounts.reduce((acc, n, i) => ((staffOffset[i] = acc), acc + n), 0);

  // Master bars
  const spend = createBudget();
  masterBarNodes.forEach((node, index) => {
    const [num, den] = (textAt(node, 'Time') || '4/4').split('/').map(Number);
    const repeat = child(node, 'Repeat');
    const mb = createMasterBar({
      timeSignature: [beatsInBar(num), [1, 2, 4, 8, 16, 32].includes(den) ? den : 4],
      repeatStart: repeat ? repeat.attrs.start === 'true' : false,
      repeatCount: repeat && repeat.attrs.end === 'true' ? Number(repeat.attrs.count) || 2 : 0,
      section: words(node, 'Section/Text', 80),
      tempoChanges: (tempoByBar.get(index) || []).filter((t) => !(index === 0 && t.position === 0)),
    });
    for (const n of ids(textAt(node, 'AlternateEndings'))) if (n >= 1 && n <= 8) mb.alternateEndings |= 1 << (n - 1);
    song.masterBars.push(mb);

    const barIds = ids(textAt(node, 'Bars'));
    song.tracks.forEach((track, t) => {
      const barNode = barsById.get(barIds[staffOffset[t]]);
      track.measures.push(readGpifBar(barNode, track, articulations[t]));
    });
  });

  function readGpifBar(barNode, track, kit) {
    spend(1);
    const measure = createMeasure([]);
    measure.voices = [];
    if (!barNode) return createMeasure([]);
    const voiceIds = ids(textAt(barNode, 'Voices')).filter((id) => id >= 0).slice(0, MAX_VOICES);
    for (const voiceId of voiceIds) {
      const voiceNode = voicesById.get(voiceId);
      if (!voiceNode) continue;
      const voice = [];
      let pendingGrace = null;
      for (const beatId of ids(textAt(voiceNode, 'Beats')).slice(0, MAX_BEATS)) {
        const beatNode = beatsById.get(beatId);
        if (!beatNode) continue;
        const beat = readGpifBeat(beatNode, track, kit);
        spend(1 + beat.notes.length);
        if (child(beatNode, 'GraceNotes')) {
          pendingGrace = beat.notes;
          continue;
        }
        if (pendingGrace) {
          for (const g of pendingGrace) {
            const target = beat.notes.find((n) => n.string === g.string);
            if (target) target.grace = { fret: g.fret, ...(g.legato ? { legato: true } : {}), ...(g.slide ? { slide: true } : {}) };
          }
          pendingGrace = null;
        }
        voice.push(beat);
      }
      if (!measure.voices.length || voice.some((b) => b.notes.length)) measure.voices.push(voice);
    }
    if (!measure.voices.length) measure.voices.push([]);
    return measure;
  }

  function readGpifBeat(node, track, kit) {
    const rhythm = rhythms.get(Number((child(node, 'Rhythm') || { attrs: {} }).attrs.ref));
    const beat = createBeat({ duration: 4 });
    if (rhythm) {
      beat.duration = NOTE_VALUES[textAt(rhythm, 'NoteValue')] || 4;
      const dot = child(rhythm, 'AugmentationDot');
      if (dot) beat.dots = Math.min(2, Number(dot.attrs.count) || 0);
      const tuplet = child(rhythm, 'PrimaryTuplet');
      if (tuplet) {
        const n = Number(tuplet.attrs.num);
        const d = Number(tuplet.attrs.den);
        if (n > 0 && d > 0 && n !== d) beat.tuplet = { n, d };
      }
    }
    const text = words(node, 'FreeText', 200);
    if (text) beat.text = text;
    const dynamic = GPIF_DYNAMICS[textAt(node, 'Dynamic').trim().toUpperCase()];
    const tremolo = { '1/2': 8, '1/4': 16, '1/8': 32 }[textAt(node, 'Tremolo')];
    if (tremolo) beat.tremolo = tremolo;
    const brush = prop(node, 'Brush');
    if (brush) {
      const direction = textAt(brush, 'Direction').toLowerCase();
      if (direction === 'up' || direction === 'down') beat.stroke = direction;
    }

    for (const noteId of ids(textAt(node, 'Notes')).slice(0, MAX_CHORD)) {
      const noteNode = notesById.get(noteId);
      if (!noteNode) continue;
      const note = track.isPercussion ? readGpifDrum(noteNode, kit) : track.strings.length ? readGpifNote(noteNode, track) : readGpifPitched(noteNode);
      if (!note) continue;
      if (dynamic && dynamic !== 6 && !note.dynamic) note.dynamic = dynamic;
      beat.notes.push(note);
    }
    beat.rest = beat.notes.length === 0;
    return beat;
  }

  /** Shared by every kind of note: accents and ghost notes. */
  function readGpifAccents(node, note) {
    if (child(node, 'AntiAccent')) note.ghost = true;
    const accent = Number(textAt(node, 'Accent')) || 0;
    if (accent & (4 | 8)) note.accent = true;
    return accent;
  }

  function readGpifDrum(node, kit) {
    const tie = child(node, 'Tie');
    if (tie && tie.attrs.destination === 'true') return null;
    let drum = 38;
    const index = child(node, 'InstrumentArticulation');
    const element = prop(node, 'Element');
    const variation = prop(node, 'Variation');
    if (element && variation) {
      const row = GP6_DRUMS[Number(textAt(element, 'Element'))];
      if (row) drum = row[Number(textAt(variation, 'Variation'))] ?? row[0];
    } else if (index) {
      const i = Number(index.text);
      drum = kit && kit[i] !== undefined ? kit[i] : i;
    }
    const note = { drum };
    readGpifAccents(node, note);
    return note;
  }

  /** A note of a part without strings (keys, voice): Octave + Tone. */
  function readGpifPitched(node) {
    const octave = prop(node, 'Octave');
    const tone = prop(node, 'Tone');
    if (!octave || !tone) return null;
    const pitch = Number(textAt(octave, 'Number')) * 12 + Number(textAt(tone, 'Step'));
    if (!(pitch >= 0 && pitch <= 127)) return null;
    const note = { pitch };
    const tie = child(node, 'Tie');
    if (tie && tie.attrs.destination === 'true') note.tie = true;
    if (child(node, 'Vibrato')) note.vibrato = true;
    const accent = readGpifAccents(node, note);
    if (accent & 1) note.staccato = true;
    return note;
  }

  function readGpifNote(node, track) {
    const stringProp = prop(node, 'String');
    const fretProp = prop(node, 'Fret');
    if (!stringProp) return null;
    const gpString = Number(textAt(stringProp, 'String'));
    const string = track.strings.length - gpString;
    if (!(string >= 1 && string <= track.strings.length)) return null;
    const note = createNote(string, Math.max(0, Number(textAt(fretProp || {}, 'Fret')) || 0));

    const tie = child(node, 'Tie');
    if (tie && tie.attrs.destination === 'true') note.tie = true;
    if (child(node, 'Vibrato')) note.vibrato = true;
    if (child(node, 'LetRing')) note.letRing = true;
    const accent = readGpifAccents(node, note);
    if (accent & 1) note.staccato = true;

    if (prop(node, 'Muted')) note.dead = true;
    if (prop(node, 'PalmMuted')) note.palmMute = true;
    if (prop(node, 'HopoOrigin')) note.legato = true;

    const slide = prop(node, 'Slide');
    if (slide) {
      const f = Number(textAt(slide, 'Flags')) || 0;
      if (f & 1) note.slide = 'shift';
      else if (f & 2) note.slide = 'legato';
      else if (f & 4) note.slide = 'out-down';
      else if (f & 8) note.slide = 'out-up';
      else if (f & 16) note.slide = 'in-below';
      else if (f & 32) note.slide = 'in-above';
    }

    const htype = prop(node, 'HarmonicType');
    if (htype) {
      const kind = textAt(htype, 'HType').toLowerCase();
      if (kind && kind !== 'noharmonic') note.harmonic = kind;
      const hfret = prop(node, 'HarmonicFret');
      if (hfret) note.harmonicFret = parseFloat(textAt(hfret, 'HFret')) || undefined;
      if (note.harmonicFret === undefined) delete note.harmonicFret;
    }

    if (prop(node, 'Bended')) {
      const f = (name, d) => {
        const p = prop(node, name);
        return p ? parseFloat(textAt(p, 'Float')) : d;
      };
      const points = [{ position: f('BendOriginOffset', 0) / 100, value: f('BendOriginValue', 0) / 50 }];
      const middle = f('BendMiddleValue', null);
      if (middle !== null) {
        const m1 = f('BendMiddleOffset1', null);
        const m2 = f('BendMiddleOffset2', null);
        if (m1 !== null) points.push({ position: m1 / 100, value: middle / 50 });
        if (m2 !== null) points.push({ position: m2 / 100, value: middle / 50 });
        if (m1 === null && m2 === null) points.push({ position: 0.5, value: middle / 50 });
      }
      points.push({ position: f('BendDestinationOffset', 100) / 100, value: f('BendDestinationValue', 0) / 50 });
      if (points.some((p) => p.value !== 0)) note.bend = { points };
    }
    return note;
  }

  return finishSong(song);
}
