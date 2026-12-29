/**
 * The words around a song: page title, meta description, the "About this tab"
 * block and the rows of the song list. Rendered by the server, so search
 * engines and screen readers get real text. No DOM access here.
 */

import { instrumentOf, describeTrack } from '../engine/instruments.js';
import { buildTimeline } from '../engine/model.js';
import { tuningName } from '../engine/tuning.js';
import { textTab } from '../engine/text-tab.js';
import { songPath, artistPath } from './slug.js';

export const SITE_NAME = 'GITARPLK';

export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

const e = escapeHtml;

/** 225 → "3:45" */
export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** What the site keeps about a score next to its title. `show` is the main part. */
export function factsOf(model, show = 0) {
  const main = model.tracks[show] || model.tracks[0];
  return {
    bpm: Math.round(model.tempo),
    bars: model.masterBars.length,
    seconds: Math.round(buildTimeline(model).duration),
    parts: model.tracks.length,
    kinds: partKinds(model),
    tuning: main.isPercussion ? '' : tuningName(main.strings),
  };
}

/** Kinds of instrument in a score, in order of first appearance. */
export function partKinds(model) {
  return [...new Set(((model && model.tracks) || []).map((track) => instrumentOf(track).kind))];
}

/** Lower case, no accents, "drop d" and "e♭ standard" as one word: what the search compares. */
export function searchable(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/♭/g, 'b')
    .replace(/♯/g, '#')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f’'`]/g, '')
    .replace(/\b(drop|open) ([a-g][#b]?)(?![\w#])/g, '$1$2')
    .replace(/(^|\s)([a-g][#b]?) standard\b/g, '$1$2standard');
}

const TUNING = /^(drop|open)[a-g][#b]?$|^[a-g][#b]?standard$/;

/** True when every word of the query is somewhere in the text; a tuning has to be that tuning. */
export function matches(text, query) {
  const words = searchable(query).split(/\s+/).filter(Boolean);
  return words.every((word) => (TUNING.test(word) ? text.split(' ').includes(word) : text.includes(word)));
}

/* ------------------------------------------------------------------ *
 * Titles and descriptions
 * ------------------------------------------------------------------ */

export function songTitle(song) {
  const base = `${song.title} Tab by ${song.artist}`;
  return `${base}${base.length < 34 ? ' with Playback' : ''} | ${SITE_NAME}`;
}

export const partsPhrase = (model) => kindsPhrase(partKinds(model));

/** "guitar, bass, drums and keys" */
export function kindsPhrase(kinds) {
  // "guitar" alone reads best, unless an acoustic part sits next to it.
  const electric = kinds.includes('acoustic') ? 'electric guitar' : 'guitar';
  const words = { electric, acoustic: 'acoustic guitar', bass: 'bass', drums: 'drums', keys: 'keys', strings: 'strings', winds: 'winds', synth: 'synth', voice: 'vocals' };
  const names = kinds.map((kind) => words[kind]);
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function songDescription(song, model) {
  const parts = partsPhrase(model);
  const text =
    `Interactive ${song.title} tab by ${song.artist}${parts ? ` with ${parts}` : ''}. ` +
    `${song.bpm || 120} BPM${song.tuning ? `, ${lowerFirst(song.tuning)}` : ''}. Hear every part, slow it down, loop the hard bits and learn it online.`;
  return text.length <= 165 ? text : `${text.slice(0, 164).replace(/\s+\S*$/, '')}…`;
}

const lowerFirst = (text) => (/^Standard/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);

/* ------------------------------------------------------------------ *
 * Blocks of HTML
 * ------------------------------------------------------------------ */

const sortName = (name) => searchable(name).replace(/^the /, '');

/** Songs grouped under their artists, both in alphabetical order. */
export function songListHtml(songs) {
  const artists = new Map();
  const order = (a, b) => sortName(a.artist).localeCompare(sortName(b.artist), 'en') || a.title.localeCompare(b.title, 'en', { sensitivity: 'base', numeric: true });
  for (const song of songs.slice().sort(order)) {
    const key = searchable(song.artist);
    if (!artists.has(key)) artists.set(key, []);
    artists.get(key).push(song);
  }
  return [...artists.values()]
    .map(
      (group) => `<li class="song-group">
  <h3><a href="${e(artistPath(group[0].artist))}">${e(group[0].artist)}</a></h3>
  <ul>${group.map(songRowHtml).join('')}</ul>
</li>`
    )
    .join('\n');
}

/**
 * One line of a list: a tab that plays here, or, with an `href` of its own,
 * the page of a song's sound.
 */
export function songRowHtml(song) {
  const { title, artist, tuning = '', href = songPath(song), here = true } = song;
  const find = song.find || searchable(`${tuning} ${title} ${artist}`);
  return `<li data-find="${e(find)}"><a class="song-row" href="${e(href)}"><b>${e(title)}</b>${here ? '<svg role="img" aria-label="Plays here"><use href="#i-play"/></svg>' : ''}<span>${e(tuning.replace(/ tuning$/, ''))}</span></a></li>`;
}

/** The block under the sheet. `show` picks the part written out as text. */
export function aboutHtml(song, model, show = 0) {
  if (!model) return `<h2>About this tab</h2><div><p>${e(song.title)} by ${e(song.artist)}.</p></div>`;
  const [num, den] = model.masterBars[0].timeSignature;
  const track = model.tracks[show] || model.tracks[0];
  const text = textTab(model, model.tracks.indexOf(track));
  const album = song.album ? ` from <em>${e(song.album)}</em>${song.year ? ` (${e(song.year)})` : ''}` : '';
  return [
    '<h2>About this tab</h2><div>',
    `<p>${e(song.title)} by ${e(song.artist)}${album}, written out for ${e(partsPhrase(model))}. ${model.masterBars.length} bars in ${num}/${den}, ${Math.round(model.tempo)} beats per minute${song.tuning ? `, ${e(lowerFirst(song.tuning))}` : ''}.</p>`,
    `<ul class="about-parts">${model.tracks.map((t, i) => `<li><svg aria-hidden="true"><use href="#i-${instrumentOf(t).kind}"/></svg><b>${e(t.name || `Part ${i + 1}`)}</b> <span>${e(describeTrack(t))}</span></li>`).join('')}</ul>`,
    text ? `<details class="text-tab"><summary>${e(track.name || 'This part')} as plain text</summary><pre>${e(text)}</pre></details>` : '',
    `<p class="about-links"><a href="${e(artistPath(song.artist))}">More by ${e(song.artist)}</a> <a href="/how-to-read-tabs">How to read tabs</a></p></div>`,
  ].join('\n');
}
