/**
 * The admin token of this device.
 *
 * scripts/admin-token.mjs makes one token per device; it is pasted once at
 * /admin and kept in this browser's localStorage. Admin requests send it as
 * "Authorization: Bearer <token>", and the server checks it on every request,
 * so a token taken off the server's list stops working at the next deploy.
 */
const KEY = 'gitarplk.adminToken';

export function adminToken() {
  try {
    return localStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
}

/** Headers for a request that needs admin rights (empty without a token). */
export function adminHeaders() {
  const token = adminToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** True when the server takes `token` as an admin token of this site. */
export async function checkAdminToken(token = adminToken()) {
  if (!token) return false;
  const response = await fetch('/api/admin', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (!response.ok) throw new Error(`Admin check failed (${response.status})`);
  return (await response.json()).admin === true;
}

/** Wires the sign-in form on /admin. */
export async function initAdminPage() {
  const form = document.getElementById('admin-form');
  const input = document.getElementById('admin-token');
  const submit = form.querySelector('button[type="submit"]');
  const intro = document.getElementById('admin-intro');
  const signedIn = document.getElementById('admin-signed-in');
  const error = document.getElementById('admin-error');

  const show = (admin) => {
    intro.classList.toggle('hidden', admin);
    form.classList.toggle('hidden', admin);
    signedIn.classList.toggle('hidden', !admin);
  };
  const fail = (message) => {
    error.textContent = message;
    error.classList.toggle('hidden', !message);
  };

  if (adminToken()) {
    const admin = await checkAdminToken().catch(() => null);
    if (admin === false) {
      localStorage.removeItem(KEY);
      fail('The token saved on this device is no longer accepted. Paste a new one.');
    }
    show(admin === true);
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const token = input.value.trim();
    fail('');
    submit.disabled = true;
    try {
      if (!(await checkAdminToken(token))) {
        fail('This is not an admin token for this site. Check that you pasted all of it.');
        return;
      }
      localStorage.setItem(KEY, token);
      input.value = '';
      show(true);
    } catch {
      fail('The server did not answer. Check your connection and try again.');
    } finally {
      submit.disabled = false;
    }
  });

  document.getElementById('admin-sign-out').addEventListener('click', () => {
    localStorage.removeItem(KEY);
    show(false);
    input.focus();
  });
}
