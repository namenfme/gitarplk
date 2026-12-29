/**
 * The page of a song's sound, block by block: the strings to tune, then each
 * sound as a strip in the order of the signal (guitar, pedals, amp), then
 * what is known about the recording. Songs come from sounds/index.mjs.
 *
 * Knobs are drawn turned to their value. The value is a class (k15 is 7.5)
 * and not a style attribute, which the site's security policy forbids.
 */

import { SITE_NAME, escapeHtml as e, kindsPhrase, songRowHtml } from '../public/js/song-page.js';
import { artistPath } from '../public/js/slug.js';

const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);
const listed = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;

/* ---------------- Title and description ---------------- */

export function soundTitle({ title, artist }) {
  const endings = [': Guitar Tone, Amp Settings and Tuning', ': Guitar Tone and Tuning', ': Guitar Tone', ''];
  const titles = endings.map((ending) => `${title} by ${artist}${ending} | ${SITE_NAME}`);
  return titles.find((text) => text.length <= 68) || titles[titles.length - 1];
}

/** "bridge humbucker, British combo, gain 3, bass 5, with fuzz and delay" */
function inWords({ pickup, amp, pedals }) {
  const parts = [lower(pickup)];
  if (amp.kind !== 'No amp') parts.push(/^(American|British)/.test(amp.kind) ? amp.kind : lower(amp.kind));
  parts.push(...amp.knobs.slice(0, 4).map(([name, value]) => `${lower(name)} ${value}`));
  if (pedals.length) parts.push(`with ${listed(pedals.map((pedal) => (pedal.name === 'EBow' ? pedal.name : lower(pedal.name))))}`);
  return parts.join(', ');
}

export function soundDescription(song) {
  const [first] = song.sounds;
  const text = `Guitar settings for ${song.title} by ${song.artist}. Tuning: ${song.tuning.short}. ${first.name}: ${inWords(first)}.`;
  return text.length <= 165 ? text : `${text.slice(0, 164).replace(/[\s,]+\S*$/, '')}…`;
}

/* ---------------- Tuning ---------------- */

const hasName = ({ short }) => /^Drop |standard$/.test(short);
/** A tuning in the middle of a sentence; "D standard" and "drop C" stay on one line. */
const tuningWords = (tuning) => (/^Standard/.test(tuning.name) ? 'standard tuning' : hasName(tuning) ? tuning.short.replace('Drop', 'drop').replace(' ', '\u00a0') : tuning.short);
const tuneTo = (tuning) => (/^Standard/.test(tuning.name) ? 'Standard tuning' : hasName(tuning) ? `Tune to ${tuningWords(tuning)}` : 'Tune like this');

/** Round pegs from the lowest string to the highest; the ones to turn are filled. */
function pegsHtml({ strings }) {
  const pegs = strings.map(({ name, usual, midi, change }, i) => {
    const say = `String ${strings.length - i}, ${name}${change ? `, ${change < 0 ? 'down' : 'up'} from ${usual}` : ''}. Hear it`;
    return `<li><button type="button" class="peg${change ? ' is-changed' : ''}" data-midi="${midi}" aria-label="${e(say)}"><span>${e(name)}</span></button></li>`;
  });
  return `<ol class="pegs" aria-label="Strings from the lowest to the highest">${pegs.join('')}</ol>`;
}

function tuningHtml(song) {
  const { tuning, capo, tuningNote } = song;
  return `<section class="tune">
  <h2>${e(tuneTo(tuning))}${capo ? `, capo on fret ${capo}` : ''}</h2>
  <div>${pegsHtml(tuning)}
    <p>${e(tuning.hint)} <span class="hear">Press a string to hear it.</span></p>${tuningNote ? `\n    <p>${e(tuningNote)}</p>` : ''}
  </div>
</section>`;
}

/* ---------------- Sounds ---------------- */

/** A knob, turned. The time of a delay is in ms, and its knob goes up to a second. */
function knobHtml([name, value], place = '') {
  const [at, unit] = name === 'Time' ? [value / 100, '<small>ms</small>'] : [value, ''];
  const turned = Math.round(Math.min(10, Math.max(0, at)) * 2);
  return `<div class="knob${place}"><dt>${e(name)}</dt><dd><svg viewBox="-24 -24 48 48" aria-hidden="true"><use href="#knob" x="-24" y="-24" width="48" height="48"/><path class="k${turned}" d="M0-4V-15"/></svg>${e(value)}${unit}</dd></div>`;
}

/** A slider of an equalizer, from -12 to +12 dB. */
function sliderHtml([name, value]) {
  return `<div class="slider"><dt>${e(name)}</dt><dd><svg viewBox="0 0 14 56" aria-hidden="true"><path d="M7 2V54"/><rect x="0" y="${(24.5 - value * 2).toFixed(1)}" width="14" height="7"/></svg>${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}</dd></div>`;
}

function pedalHtml({ name, like, knobs, bands, how, foot }) {
  const face = knobs ? `<dl class="knobs">${knobs.map((knob) => knobHtml(knob)).join('')}</dl>`
    : bands ? `<dl class="sliders">${bands.map(sliderHtml).join('')}</dl>`
      : `<div class="played">${foot ? '<svg viewBox="0 0 64 30" aria-hidden="true"><use href="#treadle"/></svg>' : ''}<p>${e(how)}</p></div>`;
  return `<li class="pedal"><h3>${e(name)}</h3><p>${e(like)}</p>${face}</li>`;
}

/** The end of the neck, the pickups with the chosen ones filled, the bridge. */
function pickupsSvg(pickup) {
  if (!/neck|bridge|both/i.test(pickup)) return ''; // an acoustic guitar
  const width = /humbucker/i.test(pickup) ? 14 : 8;
  const place = (x, chosen) => `<rect${chosen.test(pickup) ? ' class="on"' : ''} x="${x - width / 2}" y="1" width="${width}" height="22"/>`;
  return `<svg class="pickups" viewBox="0 0 96 24" aria-hidden="true"><path d="M0 4H92M0 9.3H92M0 14.7H92M0 20H92M6 2V22M17 2V22M27 2V22"/>${place(41, /neck|both/i)}${/middle/i.test(pickup) ? place(58, /middle/i) : ''}${place(76, /bridge|both/i)}<rect class="on" x="91" y="1" width="3" height="22"/></svg>`;
}

function soundHtml({ name, pickup, amp, pedals, tip }) {
  return `<section class="sound">
  <div><h2>${e(name)}</h2><p class="pickup">${pickupsSvg(pickup)}${e(pickup)}</p><p class="tip">${e(tip)}</p></div>
  <div class="chain">
    ${pedals.length ? `<ol class="pedals">${pedals.map(pedalHtml).join('')}</ol>` : `<p class="straight">No pedals</p>`}<i class="cable" aria-hidden="true"></i>
    <div class="amp"><h3>${e(amp.kind)}</h3><p>${e(amp.note)}</p><dl class="knobs of-${amp.knobs.length}">${amp.knobs.map((knob) => knobHtml(knob, ` at-${lower(knob[0])}`)).join('')}</dl></div>
  </div>
</section>`;
}

const SCALE = 'Knobs go from 0 to 10. These are our starting points, not the band’s own numbers: set your amp, pedals or app like this, then trim by ear.';

/* ---------------- The recording ---------------- */

const UNKNOWN = 'No reliable source names the gear on this record. The settings follow the style of the song and the parts in its tab.';

function recordHtml({ gear, fact, sources }) {
  return `<section class="record">
  <h2>On the record</h2>
  <div>${fact ? `<p>${e(fact)}</p>` : ''}<p>${e(gear || UNKNOWN)}</p>${sources.length ? `
    <ul class="sources">${sources.map(({ name, url }) => `<li><a href="${e(url)}" rel="noopener">${e(name)}</a></li>`).join('')}</ul>` : ''}</div>
</section>`;
}

/* ---------------- Pages ---------------- */

/** What the page of a song and the page of its tab have in common. */
function rigHtml(song) {
  const longest = Math.max(...song.sounds.map(({ pedals }) => pedals.length));
  return `${tuningHtml(song)}
<p class="scale">${SCALE}</p>
<div class="sounds chains-${longest}">
${song.sounds.map(soundHtml).join('\n')}
</div>
${recordHtml(song)}`;
}

/** Where to go with the guitar still in this tuning. `mates`: rows of other songs. */
function moreHtml(song, mates) {
  const same = tuningWords(song.tuning);
  const rows = mates.length ? `<ul class="song-list single">${mates.map((mate) => songRowHtml({ ...mate, tuning: mate.artist })).join('')}</ul>` : '';
  return `<section class="more">
  <h2>${mates.length ? `More in ${e(same)}` : `More by ${e(song.artist)}`}</h2>
  <div>${rows}
    <p class="about-links">${mates.length ? `<a href="/?q=${encodeURIComponent(same.replace('\u00a0', ' ').replace(/♯/g, '#').replace(/♭/g, 'b'))}#songs">All songs in this tuning</a>` : ''}<a href="${e(artistPath(song.artist))}">All songs by ${e(song.artist)}</a></p></div>
</section>`;
}

export function soundPageHtml(song, mates) {
  const record = [song.album && `<em>${e(song.album)}</em>`, song.year].filter(Boolean).join(', ');
  return `<main id="main" class="sound-page">
<div class="song-head">
  <div class="song-names"><h1>${e(song.title)}</h1><p class="song-by"><a href="${e(artistPath(song.artist))}">${e(song.artist)}</a>${record ? `, ${record}` : ''}</p></div>
  <div class="song-go"><a class="button" href="${e(song.tabUrl)}" target="_blank" rel="noopener">Open the tab on Songsterr${icon('out')}</a><p>${e(upper(kindsPhrase(song.kinds)))}</p></div>
</div>
<div class="rig">
${rigHtml(song)}
${moreHtml(song, mates)}
</div>
</main>`;
}

const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** The same settings on the page of a tab that plays here, folded away above the sheet. */
export function settingsHtml(song) {
  const [first] = song.sounds;
  const short = [song.tuning.short, lower(first.pickup), first.amp.kind === 'No amp' ? '' : lower(first.amp.kind)].filter(Boolean).join(', ');
  return `<details class="fold"><summary><b>Guitar settings</b> <span>${e(short)}</span></summary>
<div class="rig">
${rigHtml(song)}
</div>
</details>`;
}
