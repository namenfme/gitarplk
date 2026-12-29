/** Song page: loads the tab into the player; buttons for admins. */

import { initTheme } from './theme.js';
import { createStage } from './stage.js';
import { toast } from './toast.js';
import { loadScore, readScoreFile } from './score.js';
import { request } from './admin.js';
import { initPegs } from './pegs.js';

initTheme(document.getElementById('btn-theme'));
const { song, admin } = JSON.parse(document.getElementById('page-data').textContent);
const status = document.getElementById('song-status');
const { player } = createStage();
initPegs();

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

function showAdminTools() {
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
if (admin) showAdminTools();
