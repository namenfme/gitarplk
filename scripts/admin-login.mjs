/**
 * Sets the name and the password of the site's admin and the address of the
 * sign-in page.
 *
 *   node scripts/admin-login.mjs                    asks for a name and a password
 *   node scripts/admin-login.mjs --name admin       asks for the password only
 *     --page stage-door        the address of the page: https://…/stage-door
 *                              (left out: it stays, or a random one is made)
 *     --site http://localhost:3000   another server than the live one
 *
 * They go straight to the server, which keeps a hash in its data/admin.json.
 * Nothing is written on this side, because this repository is public. The
 * request is signed with this device's token (scripts/admin-token.mjs) from
 * the macOS keychain or from GITARPLK_TOKEN. Everybody who was signed in has
 * to sign in again.
 */
import { execFileSync } from 'node:child_process';
import readline from 'node:readline';
import { Writable } from 'node:stream';

const args = process.argv.slice(2);
const option = (name, otherwise = '') => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] || '' : otherwise;
};
const stop = (message) => {
  console.error(message);
  process.exit(1);
};

const site = new URL(option('site', 'https://gitarplk.forfog.com'));
if (site.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(site.hostname)) stop('A password is only sent over https.');

function deviceToken() {
  if (process.env.GITARPLK_TOKEN) return process.env.GITARPLK_TOKEN;
  try {
    return execFileSync('security', ['find-generic-password', '-s', 'gitarplk-admin', '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return stop('This device has no admin token. Make one with scripts/admin-token.mjs, or set GITARPLK_TOKEN.');
  }
}

/** Asks in the terminal; a hidden answer is not shown while it is typed. */
function ask(question, { hidden = false } = {}) {
  let mute = false;
  const output = new Writable({ write: (chunk, encoding, done) => (mute ? done() : process.stdout.write(chunk, encoding, done)) });
  const terminal = readline.createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    terminal.question(question, (answer) => {
      terminal.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
    mute = hidden;
  });
}

async function readPassword() {
  if (process.stdin.isTTY) return ask('Password: ', { hidden: true });
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text.replace(/\r?\n$/, '');
}

const token = deviceToken();
const name = option('name') || (process.stdin.isTTY ? await ask('Name: ') : 'admin');
const password = await readPassword();
const page = option('page').replace(/^\//, '');
const response = await fetch(new URL('/api/admin/login', site), {
  method: 'PUT',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ name, password, ...(page ? { page } : {}) }),
});
const answer = await response.json().catch(() => ({}));
if (!response.ok) stop(answer.error || `The server answered ${response.status}`);
console.log(`Done. Sign in as "${answer.name}" at ${new URL(answer.page, site)}`);
