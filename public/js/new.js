/** New tab: open a file or start from nothing, listen, edit, publish. */

import { initTheme } from './theme.js';
import { createStage } from './stage.js';
import { toast } from './toast.js';
import { readScoreFile } from './score.js';
import { EditorUi } from './editor-ui.js';
import { saveDraft, readDraft, dropDraft } from './draft.js';
import { bindDrop } from './drop.js';
import { adminHeaders } from './admin.js';
import { songPath } from './slug.js';
import { blankSong } from '../engine/editor.js';
import { defaultTrack } from '../engine/instruments.js';
import { countNotes, deserializeSong, serializeSong } from '../engine/model.js';

const $ = (id) => document.getElementById(id);
initTheme($('btn-theme'));

let ui = null;
let draft = null; // { name?, bytes?, edited, title, artist }
const stage = createStage({
  keys: () => !ui || !ui.on,
  onTap: (hit) => ui && ui.tap(hit),
  top: () => ($('tools').hidden ? 0 : $('tools').offsetHeight),
});
ui = new EditorUi(stage, {
  onChange: () => {
    draft.edited = true;
    keep();
  },
});

/* ---------------- Opening ---------------- */

function fail(message) {
  $('start-error').textContent = message;
  $('start-error').hidden = !message;
}

/** "Alice in Chains - Rooster (live).gp4" → artist and title. */
function namesFrom(file) {
  const words = file.replace(/\.\w+$/, '').replace(/_/g, ' ').trim();
  const [artist, ...title] = words.split(/\s+[-–]\s+/);
  return title.length ? { artist, title: title.join(' - ') } : { artist: '', title: words };
}

function show(song, next, { edit = false } = {}) {
  draft = next;
  fail('');
  $('start').hidden = true;
  $('draft').hidden = false;
  document.body.classList.add('has-draft');
  $('new-title').value = draft.title || '';
  $('new-artist').value = draft.artist || '';
  stage.player.load(song, { show: defaultTrack(song) });
  ui.edit(song);
  setEditing(edit);
  window.scrollTo(0, 0);
}

async function openFile(file) {
  fail('');
  try {
    const song = await readScoreFile(file);
    const guess = namesFrom(file.name);
    show(song, { name: file.name, bytes: await file.arrayBuffer(), edited: false, title: song.title.trim() || guess.title, artist: song.artist.trim() || guess.artist });
    keep();
  } catch (error) {
    fail(error.message);
  }
}

async function openDraft(saved) {
  const song = saved.score ? deserializeSong(saved.score) : await readScoreFile(new File([saved.bytes], saved.name));
  const guess = saved.name ? namesFrom(saved.name) : { title: '', artist: '' };
  show(song, { ...saved, title: saved.title ?? (song.title.trim() || guess.title), artist: saved.artist ?? (song.artist.trim() || guess.artist) }, { edit: Boolean(saved.edited) });
}

$('pick').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => {
  const [file] = $('file').files;
  if (file) openFile(file);
  $('file').value = '';
});
bindDrop($('drop'), openFile);
for (const button of document.querySelectorAll('[data-write]')) {
  button.addEventListener('click', () => {
    show(blankSong(button.dataset.write), { edited: true, title: '', artist: '' }, { edit: true });
  });
}

/* ---------------- Draft ---------------- */

let timer = 0;
/** Saves the draft a moment after the last change. */
function keep() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!draft) return;
    const names = { title: $('new-title').value, artist: $('new-artist').value };
    const { song } = stage.player;
    const data = draft.edited ? { ...names, edited: true, score: serializeSong(song) } : { ...names, name: draft.name, bytes: draft.bytes };
    saveDraft(data).catch(() => {}); // private mode: the tab lives as long as the page
  }, 700);
}
$('publish').addEventListener('input', keep);

async function offerDraft() {
  const saved = await readDraft().catch(() => null);
  if (!saved || draft) return;
  if (location.hash === '#draft') {
    history.replaceState(null, '', '/new');
    openDraft(saved).catch((error) => fail(error.message));
    return;
  }
  $('draft-name').textContent = saved.title || saved.name || 'without a name';
  $('start-draft').hidden = false;
  $('draft-open').addEventListener('click', () => openDraft(saved).catch((error) => fail(error.message)));
  $('draft-drop').addEventListener('click', () => {
    dropDraft().catch(() => {});
    $('start-draft').hidden = true;
  });
}
offerDraft();

$('btn-over').addEventListener('click', () => {
  if (draft.edited && !window.confirm('Throw this tab away and start over?')) return;
  clearTimeout(timer);
  dropDraft().catch(() => {}).finally(() => location.assign('/new'));
});

/* ---------------- Editing and publishing ---------------- */

function setEditing(on) {
  $('btn-edit').textContent = on ? 'Done editing' : 'Edit';
  ui.setOn(on);
}
$('btn-edit').addEventListener('click', () => {
  setEditing(!ui.on);
  $('btn-edit').blur();
});

function refuse(message, field) {
  $('publish-error').textContent = message;
  $('publish-error').hidden = !message;
  if (field) field.focus();
}

$('publish').addEventListener('submit', async (event) => {
  event.preventDefault();
  const [title, artist] = [$('new-title').value.trim(), $('new-artist').value.trim()];
  const { song } = stage.player;
  if (!title) return refuse('Fill in the name of the song.', $('new-title'));
  if (!artist) return refuse('Fill in the artist.', $('new-artist'));
  if (!countNotes(song)) return refuse('There are no notes in this tab yet.');
  refuse('');
  const button = $('btn-publish');
  button.disabled = true;
  button.textContent = 'Publishing…';
  try {
    const body = new FormData();
    body.append('title', title);
    body.append('artist', artist);
    if (draft.edited) body.append('score', new Blob([JSON.stringify(serializeSong({ ...song, title, artist }))]), 'tab.json');
    else body.append('score', new Blob([draft.bytes]), draft.name);
    const response = await fetch('/api/songs', { method: 'POST', body, headers: adminHeaders() });
    const saved = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(saved.error || `The server answered ${response.status}`);
    clearTimeout(timer);
    draft = null;
    await dropDraft().catch(() => {});
    location.assign(songPath(saved));
  } catch (error) {
    refuse(error instanceof TypeError ? 'The server cannot be reached. Your tab is kept here; try again.' : error.message);
    button.disabled = false;
    button.textContent = 'Publish';
  }
  return undefined;
});

if (location.hash === '#write') $('write').querySelector('button').focus();
window.addEventListener('error', (event) => {
  // Browsers also report harmless layout notices here; those carry no error.
  if (event.error) toast('Something went wrong on this page. Your tab is saved; reload to go on.');
});
