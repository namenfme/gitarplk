/** Song page: loads the tab into the player; buttons for admins. */

import { initTheme } from './theme.js';
import { createStage } from './stage.js';
import { toast } from './toast.js';
import { loadScore, readScoreFile } from './score.js';
import { adminToken, adminHeaders, checkAdminToken } from './admin.js';

initTheme(document.getElementById('btn-theme'));
const { song } = JSON.parse(document.getElementById('page-data').textContent);
const status = document.getElementById('song-status');
const { player } = createStage();

async function open(source) {
  try {
    player.load(await loadScore(source));
    status.hidden = true;
  } catch (error) {
    status.hidden = false;
    status.textContent = `This tab could not be opened. ${error.message}`;
    console.error(error);
  }
}
open(song.source);

/* ---------------- Admin ---------------- */

const $ = (id) => document.getElementById(id);

async function request(url, options) {
  const response = await fetch(url, { ...options, headers: adminHeaders() });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `The server answered ${response.status}`);
  return body;
}

/** Runs an admin action from a button; a refusal shows next to the buttons. */
function action(button, run) {
  return async () => {
    $('admin-error').hidden = true;
    button.disabled = true;
    try {
      await run();
    } catch (error) {
      $('admin-error').textContent = error.message;
      $('admin-error').hidden = false;
    } finally {
      button.disabled = false;
    }
  };
}

async function showAdminTools() {
  if (!adminToken() || !(await checkAdminToken().catch(() => false))) return;
  $('admin-tools').hidden = false;
  $('btn-approve').hidden = song.status === 'approved';
  $('btn-approve').addEventListener('click', action($('btn-approve'), async () => {
    await request(`/api/songs/${song.id}/approve`, { method: 'POST' });
    $('btn-approve').hidden = true;
    $('pending')?.remove();
    toast('Marked as checked');
  }));
  $('btn-replace').addEventListener('click', () => $('replace-file').click());
  $('replace-file').addEventListener('change', action($('btn-replace'), async () => {
    const [file] = $('replace-file').files;
    if (!file) return;
    await readScoreFile(file); // a clear error beats a broken upload
    const body = new FormData();
    body.append('score', file);
    await request(`/api/songs/${song.id}/score`, { method: 'POST', body });
    location.reload();
  }));
  $('btn-delete').addEventListener('click', action($('btn-delete'), async () => {
    if (!window.confirm(`Delete “${song.title}” by ${song.artist}? This cannot be undone.`)) return;
    await request(`/api/songs/${song.id}`, { method: 'DELETE' });
    location.href = '/';
  }));
}
showAdminTools();
