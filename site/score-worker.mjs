/**
 * Reads one score in a thread of its own and answers with what the site needs
 * to know about it: facts for the song's record, words for its page. Started
 * and watched by scores.js.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';

const { publicDir, file, format, song } = workerData;
const load = (name) => import(pathToFileURL(path.join(publicDir, name)).href);

try {
    const [parser, model, instruments, page] = await Promise.all(['engine/parser-gp.js', 'engine/model.js', 'engine/instruments.js', 'js/song-page.js'].map(load));
    const bytes = await fs.readFile(file);
    const score = format === 'gplk' ? model.deserializeSong(JSON.parse(bytes.toString('utf8'))) : await parser.parseGuitarPro(new Uint8Array(bytes));
    if (!score.tracks.length || !score.masterBars.length) throw new Error('there are no notes in it');
    const show = instruments.defaultTrack(score);
    parentPort.postMessage({
        facts: { ...page.factsOf(score, show), album: String(score.album || '').trim().slice(0, 120) },
        words: song && { description: page.songDescription(song, score), about: page.aboutHtml(song, score, show) },
    });
} catch (error) {
    parentPort.postMessage({ error: String(error.message) });
}
