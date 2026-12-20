/**
 * Turns a song record from /api/songs into an engine model, whatever format
 * its score was stored in, and picks the guitar parts and an amp tone.
 *
 *   gp        Guitar Pro file under /scores/<file>, parsed in the browser
 *   gplk      GITARPLK's own JSON score, stored inline in source.data
 *   alphatex  legacy text notation, stored inline
 *   ascii     legacy ASCII tab in song.tab
 */

import { parseGuitarPro } from '../engine/parser-gp.js';
import { deserializeSong } from '../engine/model.js';
import { parseAlphaTex, parseAsciiSong } from '../engine/legacy.js';
import { partitionTracks, describeRejected } from './guitar-tracks.js';

/** @returns {Promise<{ model, guitars: number[], notice: string|null, tone: string }>} */
export async function loadScore(record) {
  const source = record.source || {};
  let model;
  switch (source.format) {
    case 'gp': {
      const response = await fetch(`/scores/${encodeURIComponent(source.file)}`);
      if (!response.ok) throw new Error(`Score file missing on the server (${response.status})`);
      model = await parseGuitarPro(await response.arrayBuffer());
      break;
    }
    case 'gplk':
      model = deserializeSong(source.data);
      break;
    case 'alphatex':
      model = parseAlphaTex(source.data);
      break;
    case 'ascii':
      model = parseAsciiSong(record);
      break;
    default:
      throw new Error('This song has no tab yet');
  }

  const { guitars, rejected } = partitionTracks(model);
  const guitarIndexes = guitars.map((track) => model.tracks.indexOf(track)).filter((i) => i >= 0);
  if (!guitarIndexes.length) throw new Error('No guitar part found in this file');
  return {
    model,
    guitars: guitarIndexes,
    notice: describeRejected(rejected),
    tone: pickTone(record, model.tracks[guitarIndexes[0]]),
  };
}

/**
 * Amp tone from the rig's gain knob when there is one, else from the
 * part's General MIDI program (29/30 overdrive/distortion, 27/28 muted/jazz…).
 */
export function pickTone(record, track) {
  const gain = record && record.rig && record.rig.amp && record.rig.amp.settings && Number(record.rig.amp.settings.Gain);
  if (Number.isFinite(gain)) return gain >= 7 ? 'drive' : gain >= 5 ? 'crunch' : 'clean';
  const program = track && track.program;
  if (program === 30) return 'drive';
  if (program === 29 || program === 31) return 'crunch';
  if (/dist|drive|lead|metal|heavy/i.test((track && track.name) || '')) return 'drive';
  return 'clean';
}
