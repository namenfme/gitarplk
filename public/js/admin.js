/**
 * Admins in the browser. Nothing secret is here: the session is in a cookie
 * that scripts cannot read, the server tells a page whether its visitor is an
 * admin, and checks every request itself (site/auth.js).
 */

/** Goes with requests that change something. Other sites cannot add it, so they cannot use an admin's cookie. */
export const ownHeaders = { 'X-Gitarplk': '1' };

/** Asks the site's API; a refusal becomes an error with the server's words. */
export async function request(url, { headers, ...options } = {}) {
  const response = await fetch(url, { ...options, headers: { ...ownHeaders, ...headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `The server answered ${response.status}`);
  return body;
}

const $ = (id) => document.getElementById(id);

/** Sends the fields of a form as JSON. */
const submit = (url, method, form) => request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });

/** Wires the sign-in page: the form, or the buttons of an admin who is in. */
export function initSignInPage() {
  try {
    localStorage.removeItem('gitarplk.adminToken'); // where device tokens were kept before there were sessions
  } catch {
    /* private mode */
  }

  const on = (id, type, run) => {
    const element = $(id);
    if (!element) return;
    const button = element.querySelector('[type="submit"]') || element;
    element.addEventListener(type, async (event) => {
      event.preventDefault();
      $('sign-in-error').hidden = true;
      button.disabled = true;
      try {
        await run(element);
      } catch (error) {
        $('sign-in-error').textContent = error instanceof TypeError ? 'The server did not answer. Check your connection and try again.' : error.message;
        $('sign-in-error').hidden = false;
        button.disabled = false;
      }
    });
  };

  on('sign-in', 'submit', async (form) => {
    await submit('/api/admin/session', 'POST', form);
    location.reload();
  });
  on('sign-out', 'click', async () => {
    await request('/api/admin/session', { method: 'DELETE' });
    location.reload();
  });
  on('sign-out-all', 'click', async () => {
    await request('/api/admin/session?everywhere=1', { method: 'DELETE' });
    location.reload();
  });
  on('change-password', 'submit', async (form) => {
    await submit('/api/admin/login', 'PUT', form);
    form.reset();
    form.querySelector('[type="submit"]').disabled = false;
    const { toast } = await import('./toast.js');
    toast('The password is changed. Every other device is signed out.');
  });
}
