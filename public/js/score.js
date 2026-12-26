/** Reads a stored tab: { format: 'gp' | 'gplk', file } → song model. */

import { parseGuitarPro } from '../engine/parser-gp.js';
import { deserializeSong } from '../engine/model.js';

export async function loadScore({ format, file }) {
  const response = await fetch(`/scores/${encodeURIComponent(file)}`);
  if (!response.ok) throw new Error(response.status === 404 ? 'The file of this tab is missing on the server.' : `The server did not send the tab (${response.status}).`);
  return format === 'gplk' ? deserializeSong(await response.json()) : parseGuitarPro(await response.arrayBuffer());
}

export const SCORE_FILE = /\.(gp|gpx|gp3|gp4|gp5)$/i;

/** Opens a file from the visitor's disk. */
export async function readScoreFile(file) {
  if (!SCORE_FILE.test(file.name)) throw new Error('This is not a Guitar Pro file. Use .gp, .gpx, .gp5, .gp4 or .gp3.');
  const song = await parseGuitarPro(await file.arrayBuffer());
  if (!song.tracks.length) throw new Error('There are no parts in this file.');
  return song;
}
