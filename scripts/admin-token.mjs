/**
 * Makes an admin token for one device and tells the server about it.
 *
 *   node scripts/admin-token.mjs "Owner's laptop"              prints the token once
 *   node scripts/admin-token.mjs "Owner's laptop" --clipboard  copies it instead (macOS)
 *
 * On macOS the token is also kept in the login keychain, so it can be read
 * back at any time:
 *
 *   security find-generic-password -s gitarplk-admin -a "Owner's laptop" -w
 *
 * Only the token's SHA-256 is written, to config/admin-tokens.json. A hash
 * of 256 random bits cannot be turned back into the token, so that file is
 * safe in a public repository. Commit and deploy it. The token then signs the
 * requests of scripts (see admin-login.mjs), and it is taken on the sign-in
 * page in place of the password. To take a device's rights away, delete its
 * entry and deploy.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'config', 'admin-tokens.json');
const SERVICE = 'gitarplk-admin';

const args = process.argv.slice(2);
const toClipboard = args.includes('--clipboard');
const device = args.filter((a) => !a.startsWith('--')).join(' ').trim();
if (!device) {
  console.error('Usage: node scripts/admin-token.mjs "<device name>" [--clipboard]');
  process.exit(1);
}

const list = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
list.about = 'SHA-256 of the admin token of each device; made by scripts/admin-token.mjs. The tokens themselves are never stored here.';
list.tokens = Array.isArray(list.tokens) ? list.tokens : [];
if (list.tokens.some((t) => t.device === device)) {
  console.error(`"${device}" already has a token. Delete its entry in config/admin-tokens.json to make a new one.`);
  process.exit(1);
}

const token = `gpk_${crypto.randomBytes(32).toString('base64url')}`;
const sha256 = crypto.createHash('sha256').update(token).digest('hex');

let kept = false;
if (process.platform === 'darwin') {
  try {
    execFileSync('security', ['add-generic-password', '-U', '-s', SERVICE, '-a', device, '-l', 'GITARPLK admin token', '-w', token], { stdio: 'ignore' });
    kept = true;
  } catch (err) {
    console.warn(`Could not save the token in the keychain: ${err.message}`);
  }
}

if (toClipboard && process.platform === 'darwin') {
  execFileSync('pbcopy', { input: token });
  console.log('The token is on the clipboard.');
} else {
  console.log(`Token for ${device} (shown once, keep it secret):\n\n  ${token}\n`);
}
if (kept) console.log(`Saved in the login keychain: security find-generic-password -s ${SERVICE} -a "${device}" -w`);

list.tokens.push({ device, sha256, created: new Date().toISOString().slice(0, 10) });
fs.mkdirSync(path.dirname(FILE), { recursive: true });
fs.writeFileSync(FILE, `${JSON.stringify({ about: list.about, tokens: list.tokens }, null, 2)}\n`);
console.log(`Added to config/admin-tokens.json. Deploy it, and the token of ${device} works.`);
