/**
 * The words around a song: page title, meta description and the "About this
 * tab" block under the score (parts, tempo, tuning, rig and a plain-text
 * version of the tab).
 *
 * Shared by server.js, which renders them into the HTML so search engines
 * read real text, and by the browser, which redraws them when another song
 * is opened without a page load. No DOM access here.
 */

import { instrumentOf, describeTrack, kindInfo } from '../engine/instruments.js';
import { textTab } from '../engine/text-tab.js';
import { songPath, artistPath } from './slug.js';

export const SITE_NAME = 'GITARPLK';

export function escapeHtml(text) {
  return String(text ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
}

/** True when the record has a score the engine can play. */
export function hasPlayableScore(song) {
  const source = song.source || {};
  if (source.format === 'gp') return Boolean(source.file || source.url);
  if (source.format === 'gplk') return Boolean(source.data || source.url);
  if (source.format === 'alphatex') return Boolean(source.data);
  if (source.format === 'ascii') return Boolean(song.tab);
  return false;
}

/** "Ode to Joy Tab by Ludwig van Beethoven with Playback | GITARPLK" */
export function songTitle(song) {
  if (!hasPlayableScore(song)) return `${song.title} by ${song.artist}: Guitar Rig & Tone | ${SITE_NAME}`;
  const base = `${song.title} Tab by ${song.artist}`;
  return `${base}${base.length < 34 ? ' with Playback' : ''} | ${SITE_NAME}`;
}

/** "guitar, bass, drums and keys" */
export function partsPhrase(model) {
  if (!model || !model.tracks.length) return '';
  const names = [];
  const kinds = model.tracks.map((track) => instrumentOf(track).kind);
  // "guitar" alone reads best, unless an acoustic part sits next to it.
  const electric = kinds.includes('acoustic') ? 'electric guitar' : 'guitar';
  for (const kind of kinds) {
    const name = { electric, acoustic: 'acoustic guitar', bass: 'bass', drums: 'drums', keys: 'keys', strings: 'strings', winds: 'winds', synth: 'synth', voice: 'vocals' }[kind];
    if (name && !names.includes(name)) names.push(name);
  }
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function songDescription(song, model) {
  const tuning = song.tuning ? `, ${song.tuning} tuning` : '';
  if (!hasPlayableScore(song) || !model) {
    const amp = song.rig && song.rig.amp && song.rig.amp.model;
    return clip(`${song.title} by ${song.artist}: guitar rig and tone settings${amp ? ` (${amp}` : ''}${amp ? ', pedals and amp knobs)' : ''}${tuning}. No tab has been added for this song yet.`);
  }
  const parts = partsPhrase(model);
  return clip(
    `Interactive ${song.title} tab by ${song.artist}${parts ? ` with ${parts}` : ''}. ${Math.round(model.tempo || song.bpm || 120)} BPM${tuning}. ` +
      'Hear every part, slow it down, loop the hard bits and learn it online.'
  );
}

function clip(text, max = 165) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
}

/**
 * The "About this tab" block (HTML). `model` may be null for a song with no
 * tab yet; `trackIndex` picks the part written out as text.
 */
export function aboutHtml(song, model, trackIndex = 0) {
  const e = escapeHtml;
  const out = [];
  out.push(`<h2>About this ${model ? 'tab' : 'song'}</h2>`);

  if (model) {
    const facts = [`${Math.round(model.tempo || song.bpm || 120)} BPM`];
    const ts = model.masterBars[0] && model.masterBars[0].timeSignature;
    if (ts) facts.push(`${ts[0]}/${ts[1]} time`);
    if (song.tuning) facts.push(`${song.tuning} tuning`);
    if (song.capo) facts.push(`capo on fret ${song.capo}`);
    facts.push(`${model.masterBars.length} bars`);
    const parts = partsPhrase(model);
    out.push(
      `<p><strong>${e(song.title)}</strong> by ${e(song.artist)}${song.album ? ` (from <em>${e(song.album)}</em>${song.year ? `, ${e(song.year)}` : ''})` : ''}` +
        ` as an interactive tab${parts ? ` for ${e(parts)}` : ''}: ${e(facts.join(', '))}. Press play to hear every part together, ` +
        'mute or solo a track in the mixer, slow the tempo down to practise and loop a passage until it sticks.</p>'
    );
    out.push('<h3>Parts</h3><ul class="about-parts">');
    model.tracks.forEach((track, i) => {
      const info = instrumentOf(track);
      out.push(`<li style="--kind:${info.color}"><span class="about-dot"></span><b>${e(track.name || `Track ${i + 1}`)}</b> <span>${e(describeTrack(track, info))}</span></li>`);
    });
    out.push('</ul>');
  } else {
    out.push(
      `<p><strong>${e(song.title)}</strong> by ${e(song.artist)}: the guitar rig and tone settings are listed above. ` +
        'No tab has been added for this song yet. If you have a Guitar Pro file of it, upload it and the song becomes playable.</p>'
    );
  }

  const rig = song.rig || {};
  const amp = rig.amp && rig.amp.model;
  if (amp || (rig.pedals && rig.pedals.length)) {
    const knobs = Object.entries((rig.amp && rig.amp.settings) || {}).map(([k, v]) => `${k} ${v}`).join(', ');
    const pedals = (rig.pedals || []).map((p) => p.model).filter(Boolean);
    out.push(
      `<h3>Tone</h3><p>${rig.guitar ? `${e(rig.guitar)} into ` : ''}${amp ? `${e(amp)}${knobs ? ` (${e(knobs)})` : ''}` : 'the amp'}` +
        `${rig.cab ? `, ${e(rig.cab)}` : ''}${pedals.length ? `, with ${e(pedals.join(', '))}` : ''}.${rig.notes ? ` ${e(rig.notes)}` : ''}</p>`
    );
  }

  out.push(`<p class="about-links"><a class="btn-ghost" href="${e(artistPath(song.artist))}">More by ${e(song.artist)}</a><a class="btn-ghost" href="/how-to-read-tabs">How to read tabs</a></p>`);

  if (model) {
    const track = model.tracks[trackIndex] || model.tracks[0];
    const text = textTab(model, model.tracks.indexOf(track));
    if (text) {
      out.push(
        `<details class="text-tab"><summary>Text version: ${e(track.name || 'tab')} (${e(describeTrack(track))})</summary>` +
          `<pre>${e(text)}</pre></details>`
      );
    }
  }
  return out.join('\n');
}

/** Instrument kinds of a model's parts, in order of first appearance. */
export function partKinds(model) {
  const kinds = [];
  for (const track of (model && model.tracks) || []) {
    const { kind } = instrumentOf(track);
    if (!kinds.includes(kind)) kinds.push(kind);
  }
  return kinds;
}

/**
 * Tile for a song in the home page grid. A playable song shows one lit LED
 * per kind of part (guitar, bass, drums…) in that instrument's colour.
 */
export function songCardHtml(song, { kinds = song.kinds || [] } = {}) {
  const e = escapeHtml;
  const playable = hasPlayableScore(song);
  const leds = kinds
    .map((kind) => kindInfo(kind))
    .filter(Boolean)
    .map((info) => `<i class="led" style="--kind:${info.color}" title="${e(info.label)}"></i>`)
    .join('');
  return `<a class="song-card${playable ? ' playable' : ''}" href="${e(songPath(song))}" data-song-id="${e(song.id)}">
  <span class="song-card-title">${e(song.title)}</span>
  <span class="song-card-artist">${e(song.artist)}</span>
  <span class="song-card-foot">${playable ? `<span class="leds">${leds}</span>` : '<span class="song-card-rig">Rig only</span>'}${song.bpm ? `<span class="song-card-bpm">${e(song.bpm)} BPM</span>` : ''}</span>
</a>`;
}
