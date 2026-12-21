/**
 * Turns a song record from /api/songs into an engine model, whatever format
 * its score was stored in, and picks the part to show first and the amp tone
 * of the main guitar.
 *
 *   gp        Guitar Pro file under /scores/<file>, parsed in the browser
 *   gplk      GITARPLK's own JSON score, inline in source.data or, for the
 *             starter songs, a file at source.url
 *   alphatex  legacy text notation, stored inline
 *   ascii     legacy ASCII tab in song.tab
 *
 * Every track is kept: guitars, bass, drums, keys and the rest all play.
 */

import { parseGuitarPro } from '../engine/parser-gp.js';
import { deserializeSong } from '../engine/model.js';
import { parseAlphaTex, parseAsciiSong } from '../engine/legacy.js';
import { instrumentOf, toneOf } from '../engine/instruments.js';
import { defaultTrack } from '../engine/player.js';

/** @returns {Promise<{ model, show: number, tones: Object<number,string> }>} */
export async function loadScore(record) {
  const source = record.source || {};
  let model;
  switch (source.format) {
    case 'gp': {
      const url = source.url || `/scores/${encodeURIComponent(source.file)}`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Score file missing on the server (${response.status})`);
      model = await parseGuitarPro(await response.arrayBuffer());
      break;
    }
    case 'gplk': {
      let data = source.data;
      if (!data && source.url) {
        const response = await fetch(source.url);
        if (!response.ok) throw new Error(`Score file missing on the server (${response.status})`);
        data = await response.json();
      }
      model = deserializeSong(data);
      break;
    }
    case 'alphatex':
      model = parseAlphaTex(source.data);
      break;
    case 'ascii':
      model = parseAsciiSong(record);
      break;
    default:
      throw new Error('This song has no tab yet');
  }
  if (!model.tracks.length) throw new Error('This file has no tracks');

  const show = defaultTrack(model);
  // The rig on the record describes the main guitar part; the other
  // electric parts get a tone from their own name and MIDI program.
  const tones = {};
  model.tracks.forEach((track, index) => {
    if (instrumentOf(track).sound === 'electric') tones[index] = toneOf(track);
  });
  if (instrumentOf(model.tracks[show]).sound === 'electric') tones[show] = pickTone(record, model.tracks[show]);
  return { model, show, tones };
}

/**
 * Amp tone from the rig's gain knob when there is one, else from the
 * part's name and General MIDI program (29/30 overdrive/distortion…).
 */
export function pickTone(record, track) {
  const gain = record && record.rig && record.rig.amp && record.rig.amp.settings && Number(record.rig.amp.settings.Gain);
  if (Number.isFinite(gain)) return gain >= 7 ? 'drive' : gain >= 5 ? 'crunch' : 'clean';
  return toneOf(track || {});
}
