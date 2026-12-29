/**
 * How to set the guitar, the pedals and the amp for a song.
 *
 * The files next to this one hold the songs, band by band:
 *
 *   { artist, songs: [{
 *       title,
 *       record: { album, year, gear, sources: [[name, url]] },  what is known about the recording
 *       tab,          number of the tab on Songsterr that the tuning is taken from
 *       parts,        instruments in that tab, 'electric bass drums' if not said
 *       tuning,       open strings from low to high: 'D A D G B E'
 *       tuningNote, capo,
 *       fact, sources,                                          about this song alone
 *       sounds: [{ name, pickup, amp, set, pedals, tip }],      in the order they are needed
 *   }] }
 *
 *   set   knob positions of the amp from 0 to 10, in the order of amp.knobs
 *
 * `gear` and `fact` say what a source says, and the source is linked. The
 * knob positions and the tips are this site's own advice: nobody has written
 * down where the bands had their knobs, and the page says so.
 */

import { tuningName } from '../../public/engine/tuning.js';
import { slugify } from '../../public/js/slug.js';
import { searchable } from '../../public/js/song-page.js';

import aliceInChains from './alice-in-chains.mjs';
import deftones from './deftones.mjs';
import newer from './newer.mjs';
import nineties from './nineties.mjs';
import nirvana from './nirvana.mjs';
import nuMetal from './nu-metal.mjs';
import pantera from './pantera.mjs';
import radiohead from './radiohead.mjs';

/* ---------------- Tunings ---------------- */

const STANDARD = { 6: [40, 45, 50, 55, 59, 64], 7: [35, 40, 45, 50, 55, 59, 64], 8: [30, 35, 40, 45, 50, 55, 59, 64] };
const STANDARD_NAMES = { 6: 'E A D G B E', 7: 'B E A D G B E', 8: 'F♯ B E A D G B E' };
const NOTES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const STEPS = ['', 'half a step', 'a whole step', 'one and a half steps', 'two whole steps', 'two and a half steps', 'three whole steps', 'three and a half steps', 'four whole steps'];
const GUITARS = { 6: '', 7: 'For a seven-string guitar. ', 8: 'For an eight-string guitar. ' };

const pretty = (note) => note.replace('#', '♯').replace(/(?<=[A-G])b/, '♭');

/** 'D A D G B E' → its name, its strings from low to high, and what to turn. */
export function readTuning(text) {
  const names = text.split(' ');
  const standard = STANDARD[names.length];
  const usual = STANDARD_NAMES[names.length].split(' ');
  const strings = names.map((name, i) => {
    const pitchClass = NOTES[name[0]] + (name.endsWith('#') ? 1 : name.length > 1 ? -1 : 0);
    // Strings go down as far as they stay playable, and hardly ever up.
    const change = ((((pitchClass - standard[i] + 8) % 12) + 12) % 12) - 8;
    return { name: pretty(name), usual: usual[i], midi: standard[i] + change, change };
  });
  const name = tuningName(strings.map((s) => s.midi).reverse());
  return { name, short: name.replace(/ tuning$/, ''), strings, hint: GUITARS[names.length] + hintFor(strings) };
}

function hintFor(strings) {
  const [low, ...others] = strings.map((s) => s.change);
  const same = others.every((change) => change === others[0]);
  const by = (change) => `${STEPS[Math.abs(change)]} ${change < 0 ? 'down' : 'up'}`;
  if (same && low === others[0]) return low ? `Every string ${by(low)}.` : 'Nothing to change.';
  if (same && !others[0]) return `Only the lowest string changes: ${by(low)}.`;
  if (same && low === others[0] - 2) return `Every string ${by(others[0])}, and the lowest one a whole step more.`;
  return `From standard, turn ${listed(strings.filter((s) => s.change).map((s) => `${s.usual} ${s.change < 0 ? 'down' : 'up'} to ${s.name}`))}.`;
}

const listed = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** Other words for a tuning that people may type into the search. */
const ALSO = {
  'Standard tuning': 'E standard',
  'E♭ standard': 'D# standard half step down',
  'D standard': 'whole step down full step down',
  'C♯ standard': 'Db standard',
  'F♯ standard': 'eight string 8 string',
  'A standard': 'seven string 7 string',
  'Drop C♯': 'Drop Db',
};

/* ---------------- Songs ---------------- */

/** Where Songsterr keeps a tab. The number decides, the words are for people. */
function songsterr({ artist, title, tab }) {
  const words = `${artist} ${title}`.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s/-]/g, '').split(/[\s/-]+/).filter(Boolean).join('-').replace(/^the-/, '');
  return `https://www.songsterr.com/a/wsa/${words}-tab-s${tab}`;
}

function finish(artist, song) {
  const { title, record = {}, parts = 'electric bass drums' } = song;
  const tuning = readTuning(song.tuning);
  const key = soundKey({ artist, title });
  return {
    artist,
    title,
    key,
    path: `/song/${key}`,
    album: record.album || '',
    year: record.year || null,
    tabUrl: songsterr({ artist, title, tab: song.tab }),
    tab: song.tab,
    kinds: parts.split(' '),
    tuning,
    tuningNote: song.tuningNote || '',
    capo: song.capo || 0,
    gear: record.gear || '',
    fact: song.fact || '',
    sources: [...new Map([...(song.sources || []), ...(record.sources || [])].map(([name, url]) => [url, { name, url }])).values()],
    sounds: song.sounds.map(({ name, pickup, amp, set, pedals = [], tip }) => {
      const values = set.split(' ').map(Number);
      return { name, pickup, amp: { ...amp, knobs: amp.knobs.map((knob, i) => [knob, values[i]]) }, pedals, tip };
    }),
    find: searchable(`${tuning.name} ${ALSO[tuning.name] || ''} ${title} ${artist}`),
  };
}

/** The same key for a song here and for a tab of it that somebody uploads. */
export const soundKey = ({ artist, title }) => slugify(`${artist} ${title}`);

export const sounds = [aliceInChains, deftones, newer, nineties, nirvana, nuMetal, pantera, radiohead]
  .flat()
  .flatMap(({ artist, songs }) => songs.map((song) => finish(artist, song)));
