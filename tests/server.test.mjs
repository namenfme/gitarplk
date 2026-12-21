/**
 * The server over HTTP, on a temp copy of data/: admin rights (it knows the
 * hash of one device token through GITARPLK_ADMIN_TOKENS, the way production
 * reads config/admin-tokens.json) and the public address behind a proxy.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, timingScore, RIG, FIXTURES } from '../scripts/lib/harness.mjs';

const TOKEN = `gpk_${crypto.randomBytes(32).toString('base64url')}`;
const tokenDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitarplk-admin-'));
process.env.GITARPLK_ADMIN_TOKENS = path.join(tokenDir, 'admin-tokens.json');
process.env.ADMIN_TOKEN = '';
delete process.env.SITE_URL;
delete process.env.BASE;
fs.writeFileSync(process.env.GITARPLK_ADMIN_TOKENS, JSON.stringify({
  tokens: [{ device: 'Test laptop', sha256: crypto.createHash('sha256').update(TOKEN).digest('hex') }],
}));

const ADMIN = { Authorization: `Bearer ${TOKEN}` };
let server;

test.before(async () => {
  server = await startServer();
});
test.after(async () => {
  await server.stop();
  fs.rmSync(tokenDir, { recursive: true, force: true });
});

async function call(method, url, { headers = {}, json } = {}) {
  const res = await fetch(server.base + url, {
    method,
    headers: json ? { 'Content-Type': 'application/json', ...headers } : headers,
    body: json ? JSON.stringify(json) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const song = (title, extra = {}) => ({
  title, artist: 'GITARPLK Test Harness', bpm: 120, rig: RIG,
  source: { format: 'gplk', data: timingScore({ bpm: 120, bars: 2 }) },
  ...extra,
});

test('only a listed token is an admin token', async () => {
  const ask = async (headers) => (await call('GET', '/api/admin', { headers })).body.admin;
  assert.equal(await ask({}), false);
  assert.equal(await ask({ Authorization: 'Bearer gpk_wrong' }), false);
  assert.equal(await ask({ Authorization: `Bearer ${TOKEN}x` }), false);
  assert.equal(await ask({ Authorization: TOKEN }), false); // no "Bearer"
  assert.equal(await ask(ADMIN), true);
});

test("a visitor's song waits for review; an admin's goes live approved", async () => {
  assert.equal((await call('POST', '/api/songs', { json: song('Visitor Song', { status: 'approved' }) })).body.status, 'pending');
  assert.equal((await call('POST', '/api/songs', { headers: ADMIN, json: song('Admin Song', { status: 'approved' }) })).body.status, 'approved');
});

test('approving a song needs the admin token', async () => {
  const { body } = await call('POST', '/api/songs', { json: song('Needs Review') });
  assert.equal(body.status, 'pending');
  assert.equal((await call('POST', `/api/songs/${body.id}/approve`)).status, 403);
  const approved = await call('POST', `/api/songs/${body.id}/approve`, { headers: ADMIN });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.status, 'approved');
});

test('deleting needs the admin token, and starter songs stay', async () => {
  const { body } = await call('POST', '/api/songs', { json: song('Delete Me') });
  assert.equal((await call('DELETE', `/api/songs/${body.id}`)).status, 403);
  assert.equal((await call('DELETE', `/api/songs/${body.id}`, { headers: ADMIN })).status, 200);
  assert.equal((await call('GET', `/api/songs/${body.id}`)).status, 404);
  assert.equal((await call('DELETE', '/api/songs/100001', { headers: ADMIN })).status, 403);
  assert.equal((await call('GET', '/api/songs/100001')).status, 200);
});

test('anyone can add a tab to a rig-only song; only an admin can replace it', async () => {
  const { body } = await call('POST', '/api/songs', {
    json: { title: 'Rig Only', artist: 'GITARPLK Test Harness', bpm: 100, rig: RIG, source: { format: 'none' } },
  });
  assert.equal(body.status, 'needs-score');
  const file = fs.readFileSync(path.join(FIXTURES, 'gp5-effects.gp5'));
  const upload = async (headers) => {
    const form = new FormData();
    form.append('score', new Blob([file]), 'effects.gp5');
    const res = await fetch(`${server.base}/api/songs/${body.id}/score`, { method: 'POST', body: form, headers });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const first = await upload({});
  assert.equal(first.status, 200);
  assert.equal(first.body.status, 'pending');
  assert.equal((await upload({})).status, 403);
  const replaced = await upload(ADMIN);
  assert.equal(replaced.status, 200);
  assert.equal(replaced.body.status, 'approved');
});

test('the sign-in page stays out of search', async () => {
  const page = await fetch(`${server.base}/admin`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<meta name="robots" content="noindex/);
  assert.match(await fetch(`${server.base}/robots.txt`).then((r) => r.text()), /^Disallow: \/admin$/m);
  const sitemap = await fetch(`${server.base}/sitemap.xml`).then((r) => r.text());
  assert.doesNotMatch(sitemap, /\/admin/);
});

test('behind a proxy, links name the public address', async () => {
  const headers = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'tabs.example.org' };
  const sitemap = await fetch(`${server.base}/sitemap.xml`, { headers }).then((r) => r.text());
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.length > 6);
  assert.ok(locs.every((url) => url.startsWith('https://tabs.example.org/')), locs.find((url) => !url.startsWith('https://tabs.example.org/')));
  const guide = await fetch(`${server.base}/how-to-read-tabs`, { headers }).then((r) => r.text());
  assert.match(guide, /<link rel="canonical" href="https:\/\/tabs\.example\.org\/how-to-read-tabs">/);
});
