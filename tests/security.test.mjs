/**
 * What keeps the site in its owner's hands: the sign-in, sessions, limits,
 * the headers of pages, and files made to break the server.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { startServer, setLogin, publish, visitor, fixture } from '../scripts/lib/harness.mjs';

const require = createRequire(import.meta.url);
const { Limiter, visitorOf } = require('../site/guard.js');
const { createReader } = require('../site/scores.js');

delete process.env.BASE;
let server;
let login;
test.before(async () => {
  server = await startServer();
  login = await setLogin(server);
});
test.after(() => server.stop());

const OWN = { 'X-Gitarplk': '1' };
const call = async (method, url, { headers = {}, body, at = server } = {}) => {
  const json = body && !(body instanceof FormData);
  const res = await fetch(at.base + url, { method, headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: json ? JSON.stringify(body) : body, redirect: 'manual' });
  const text = await res.text();
  let answer = {};
  try { answer = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, headers: res.headers, text, body: answer };
};
/** Signs in and returns the cookie as a browser would send it back. */
async function signIn({ name = login.name, password = login.password, headers = visitor() } = {}) {
  const res = await call('POST', '/api/admin/session', { headers, body: { name, password } });
  const set = res.headers.get('set-cookie') || '';
  return { ...res, set, cookie: { Cookie: set.split(';')[0] } };
}
const isAdmin = async (headers) => (await call('GET', '/api/admin', { headers })).body.admin;

/* ---------------- Sign-in ---------------- */

test('the name and the password open a session, anything else does not', async () => {
  for (const wrong of [{ password: 'wrong-password' }, { name: 'root' }, { password: '' }, { password: login.password.toUpperCase() }]) {
    const { status, body, set } = await signIn(wrong);
    assert.deepEqual([status, body.error, set], [401, 'The name or the password is wrong', '']);
  }
  const { status, cookie, set } = await signIn({ name: ' Admin ' }); // phones write a capital letter
  assert.equal(status, 201);
  assert.match(set, /; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
  assert.equal(await isAdmin(cookie), true);
  assert.equal(await isAdmin({ Cookie: 'gitarplk=made-up' }), false);
  assert.equal(await isAdmin({}), false);
});

test('over https the cookie is only for https and only for this site', async () => {
  const { set, cookie } = await signIn({ headers: { ...visitor(), 'X-Forwarded-Proto': 'https' } });
  assert.match(set, /^__Host-gitarplk=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
  assert.equal(await isAdmin({ ...cookie, 'X-Forwarded-Proto': 'https' }), true);
  assert.equal(await isAdmin(cookie), false);
});

test('nothing on the server gives the password or a session away', async () => {
  const { cookie } = await signIn();
  const file = path.join(server.dataDir, 'admin.json');
  const kept = fs.readFileSync(file, 'utf8');
  assert.ok(!kept.includes(login.password));
  assert.ok(!kept.includes(cookie.Cookie.split('=')[1]));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  for (const url of ['/admin.json', '/data/admin.json', '/scores/../admin.json', '/scores/%2e%2e/admin.json', '/scores/..%2fadmin.json']) {
    assert.ok([400, 403, 404].includes((await call('GET', url)).status), url);
  }
});

test('a cookie alone changes nothing: other sites can make a browser send it', async () => {
  const { cookie } = await signIn();
  const { body: song } = await publish(server.base, { title: 'Cookie Song' });
  const approve = (headers) => call('POST', `/api/songs/${song.id}/approve`, { headers });
  assert.equal((await approve(cookie)).status, 403);
  assert.equal((await approve(OWN)).status, 403);
  assert.equal((await approve({ ...cookie, ...OWN })).status, 200);
  assert.equal((await publish(server.base, { title: 'From Elsewhere' }, cookie)).body.status, 'pending');
  assert.equal((await publish(server.base, { title: 'From Our Page' }, { ...cookie, ...OWN })).body.status, 'approved');
});

test('signing out ends the session on the server, here or everywhere', async () => {
  const [one, two] = [await signIn(), await signIn()];
  assert.equal((await call('DELETE', '/api/admin/session', { headers: { ...one.cookie, ...OWN } })).status, 200);
  assert.deepEqual([await isAdmin(one.cookie), await isAdmin(two.cookie)], [false, true]);
  const three = await signIn();
  await call('DELETE', '/api/admin/session?everywhere=1', { headers: { ...three.cookie, ...OWN } });
  assert.deepEqual([await isAdmin(two.cookie), await isAdmin(three.cookie)], [false, false]);
});

test('a new password needs the current one and ends every other session', async () => {
  const [mine, other] = [await signIn(), await signIn()];
  const change = (body, headers = { ...mine.cookie, ...OWN, ...visitor() }) => call('PUT', '/api/admin/login', { headers, body });
  const next = 'another long password';
  assert.equal((await change({ password: next }, visitor())).status, 403);
  assert.equal((await change({ password: next })).status, 401);
  assert.equal((await change({ password: next, current: 'not this one' })).status, 401);
  assert.match((await change({ password: 'short', current: login.password })).body.error, /at least 10/);
  const changed = await change({ password: next, current: login.password });
  assert.deepEqual([changed.status, changed.body], [200, { name: 'admin', page: 'stage-door' }]);
  assert.equal(await isAdmin({ Cookie: changed.headers.get('set-cookie').split(';')[0] }), true);
  assert.deepEqual([await isAdmin(mine.cookie), await isAdmin(other.cookie)], [false, false]);
  assert.equal((await signIn()).status, 401);
  login.password = next;
  assert.equal((await signIn()).status, 201);
});

test('the sign-in page is where only its owner looks', async () => {
  const door = await call('GET', '/stage-door');
  assert.equal(door.status, 200);
  assert.match(door.text, /<form id="sign-in"[^>]* method="post"/);
  assert.match(door.headers.get('x-robots-tag'), /noindex/);
  assert.equal(door.headers.get('referrer-policy'), 'no-referrer');
  const [admin, nothing] = [await call('GET', '/admin'), await call('GET', '/nothing')];
  assert.deepEqual([admin.status, nothing.status], [404, 404]);
  assert.equal(admin.text.replaceAll('/admin', ''), nothing.text.replaceAll('/nothing', ''));
  for (const url of ['/', '/new', '/how-to-read-tabs', '/robots.txt', '/sitemap.xml', '/nothing']) {
    assert.doesNotMatch((await call('GET', url)).text, /stage-door|\/admin|sign-in/i, url);
  }
  const { cookie } = await signIn();
  const inside = await call('GET', '/stage-door', { headers: cookie });
  assert.match(inside.text, /<form id="change-password"[^>]* method="post"/);
  assert.equal(inside.headers.get('cache-control'), 'private, no-store');
});

test('a server without a login has no sign-in page, and the address is made up if none is given', async () => {
  const fresh = await startServer();
  try {
    assert.equal((await call('GET', '/stage-door', { at: fresh })).status, 404);
    const { page } = await setLogin(fresh, { page: undefined });
    assert.equal(page, undefined);
    const again = await call('PUT', '/api/admin/login', { at: fresh, headers: fresh.admin, body: { password: 'long enough' } });
    assert.match(again.body.page, /^door-[a-z2-9]{6}$/);
    assert.equal((await call('GET', `/${again.body.page}`, { at: fresh })).status, 200);
    for (const taken of ['engine', 'new', 'How-To', '../../x', 'how-to-read-tabs']) {
      assert.equal((await call('PUT', '/api/admin/login', { at: fresh, headers: fresh.admin, body: { password: 'long enough', page: taken } })).status, 400, taken);
    }
  } finally {
    await fresh.stop();
  }
});

/* ---------------- Limits ---------------- */

test('five wrong guesses lock the password for that visitor, not for the owner', async () => {
  const guesser = visitor();
  for (let i = 0; i < 5; i++) assert.equal((await signIn({ password: `guess-${i}-guess`, headers: guesser })).status, 401);
  const locked = await signIn({ headers: guesser }); // even the right one
  assert.equal(locked.status, 429);
  assert.match(locked.body.error, /Try again in 1[45] min/);
  assert.ok(Number(locked.headers.get('retry-after')) > 800);
  assert.equal((await signIn()).status, 201);
  assert.equal((await signIn({ password: server.token, headers: guesser })).status, 201, 'a device token still works');
});

test('guesses from many addresses are counted together', async () => {
  const fresh = await startServer(); // without a login every answer is a quick no
  try {
    const guess = () => call('POST', '/api/admin/session', { at: fresh, headers: visitor(), body: { name: 'admin', password: 'x' } });
    const answers = (await Promise.all(Array.from({ length: 45 }, guess))).map((r) => r.status);
    assert.deepEqual([answers.filter((s) => s === 401).length, answers.filter((s) => s === 429).length], [40, 5]);
  } finally {
    await fresh.stop();
  }
});

test('one visitor adds ten songs an hour, an admin any number', async () => {
  const eager = visitor();
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await publish(server.base, { title: `Song ${i}` }, eager)).status);
  assert.deepEqual(statuses, [...new Array(10).fill(201), 429]);
  assert.equal((await publish(server.base, { title: 'Song of Somebody Else' })).status, 201);
  assert.equal((await publish(server.base, { title: 'Song of the Owner' }, { ...eager, ...server.admin })).status, 201);
});

test('a visitor is told from others by the address our own proxies saw', () => {
  const from = (headers, remoteAddress = '172.18.0.1') => visitorOf({ get: (name) => headers[name], socket: { remoteAddress } });
  assert.equal(from({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '1.1.1.1, 2.2.2.2' }), '203.0.113.7');
  assert.equal(from({ 'x-forwarded-for': 'claimed by the visitor, 9.9.9.9, 203.0.113.8' }), '203.0.113.8');
  assert.equal(from({ 'x-forwarded-for': '<script>' }), '172.18.0.1');
  assert.equal(from({}, '::ffff:127.0.0.1'), '127.0.0.1');
  assert.equal(from({ 'cf-connecting-ip': '2001:db8:0:1:aaaa::1' }), from({ 'cf-connecting-ip': '2001:db8:0:1:bbbb:2:3:4' }));
  assert.notEqual(from({ 'cf-connecting-ip': '2001:db8:0:1::1' }), from({ 'cf-connecting-ip': '2001:db8:0:2::1' }));
});

test('a limit opens again when its time has passed', () => {
  const limit = new Limiter({ max: 2, minutes: 1 });
  limit.add('a', 0);
  limit.add('a', 30000);
  assert.deepEqual([limit.wait('a', 31000), limit.wait('b', 31000), limit.wait('a', 60001)], [29, 0, 0]);
});

/* ---------------- Pages ---------------- */

test('pages run our own scripts and nothing else', async () => {
  const { headers, text } = await call('GET', '/');
  const policy = headers.get('content-security-policy');
  assert.doesNotMatch(policy, /unsafe|\*|https?:/);
  assert.match(policy, /frame-ancestors 'none'/);
  const inline = [...text.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(inline.length, 1);
  assert.ok(policy.includes(`'sha256-${crypto.createHash('sha256').update(inline[0][1]).digest('base64')}'`));
  assert.doesNotMatch(text, /\sstyle="|\son\w+="/);
  assert.equal(headers.get('x-powered-by'), null);
  for (const url of ['/api/songs', '/scores/x.gp5']) assert.match((await call('GET', url)).headers.get('content-security-policy'), /default-src 'none'.*sandbox/, url);
});

test('links name the address of the site, not what a request claims', async () => {
  const live = await startServer({ env: { SITE_URL: 'https://tabs.example.org' } });
  try {
    for (const url of ['/robots.txt', '/sitemap.xml', '/how-to-read-tabs']) {
      const { text } = await call('GET', url, { at: live, headers: { 'X-Forwarded-Host': 'evil.example' } });
      assert.match(text, /https:\/\/tabs\.example\.org\//, url);
      assert.doesNotMatch(text, /evil/, url);
    }
  } finally {
    await live.stop();
  }
});

test('broken requests are refused, not failures of the server', async () => {
  assert.equal((await call('GET', '/%E0%A4%A')).status, 400);
  const res = await fetch(`${server.base}/api/admin/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":' });
  assert.equal(res.status, 400);
});

/* ---------------- Files made to break the server ---------------- */

const zip = (...entries) => {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, text] of entries) {
    const [data, n] = [zlib.deflateRawSync(Buffer.from(text), { level: 9 }), Buffer.from(name)];
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, n, data);
    list.push(entry, n);
    at += 30 + n.length + data.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
};

/** A Guitar Pro 7 score whose bars, beats and notes are one and the same, asked for again and again. */
const gpif = ({ bars = 1, beats = 1, notes = 1, tracks = 1, time = '4/4', extra = '' }) =>
  zip(['Content/score.gpif', `<GPIF>${extra}<Score><Title>x</Title></Score><Tracks>${'<Track><Name>a</Name></Track>'.repeat(tracks)}</Tracks>
<MasterBars>${`<MasterBar><Time>${time}</Time><Bars>${'0 '.repeat(tracks)}</Bars></MasterBar>`.repeat(bars)}</MasterBars>
<Bars><Bar id="0"><Voices>0 0 0 0 0 0</Voices></Bar></Bars><Voices><Voice id="0"><Beats>${'0 '.repeat(beats)}</Beats></Voice></Voices>
<Beats><Beat id="0"><Notes>${'0 '.repeat(notes)}</Notes></Beat></Beats>
<Notes><Note id="0"><Properties><Property name="Octave"><Number>4</Number></Property><Property name="Tone"><Step>1</Step></Property></Properties></Note></Notes></GPIF>`]);

/** A Guitar Pro 6 container whose file entry points back to a sector before it. */
function loopingGpx() {
  const sector = 0x1000;
  const bytes = Buffer.alloc(4 + sector * 4);
  bytes.write('BCFS', 0, 'latin1');
  const entry = 4 + 2 * sector;
  bytes.writeInt32LE(2, entry);
  bytes.write('x', entry + 4, 'latin1');
  bytes.writeInt32LE(10, entry + 140);
  bytes.writeInt32LE(1, entry + 148);
  return bytes;
}

test('crafted files are refused at once, and nobody else waits', async () => {
  const files = {
    'loop.gpx': loopingGpx(),
    'billions-of-notes.gp': gpif({ bars: 3000, beats: 5000, notes: 50 }),
    'million-bars.gp': gpif({ bars: 200000 }),
    'thousands-of-tracks.gp': gpif({ tracks: 5000 }),
    'unpacks-to-100-megabytes.gp': zip(['Content/score.gpif', ' '.repeat(100 * 1024 * 1024)]),
    'comments-without-end.gp': gpif({ extra: '<!--'.repeat(2000000) }),
    'same-file-many-times.gp': zip(...new Array(300).fill(['Content/score.gpif', '<x>'.repeat(300000)])),
    'deep.json': Buffer.from('['.repeat(200000)),
    'many-beats.json': Buffer.from(JSON.stringify({ masterBars: new Array(4000).fill({}), tracks: new Array(24).fill({ measures: new Array(60).fill({ voices: [new Array(256).fill({})] }) }) })),
  };
  const started = Date.now();
  const uploads = Object.entries(files).map(async ([name, score]) => [name, await publish(server.base, { title: name, score, name })]);
  const pages = [];
  for (let i = 0; i < 10; i++) {
    const at = Date.now();
    assert.equal((await call('GET', '/')).status, 200);
    pages.push(Date.now() - at);
    await new Promise((r) => setTimeout(r, 40));
  }
  for (const [name, { status, body }] of await Promise.all(uploads)) {
    assert.equal(status, 400, name);
    assert.match(body.error, /could not be read/, name);
  }
  assert.ok(Math.max(...pages) < 1000, `a page took ${Math.max(...pages)} ms`);
  assert.ok(Date.now() - started < 20000, `${Date.now() - started} ms for all files`);
});

test('a bar of a billion beats becomes an ordinary one', async () => {
  const { status, body } = await publish(server.base, { title: 'Long Bar', score: gpif({ time: '999999999/4' }), name: 'x.gp' });
  assert.deepEqual([status, body.seconds], [201, 2]);
  assert.equal((await call('GET', `/tab/${body.id}-gitarplk-test-harness-long-bar`)).status, 200);
});

test('whatever a file does, its reader is stopped in time', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitarplk-reader-'));
  try {
    // The reader with a parser that has a hole nobody knows of yet.
    const publicDir = path.join(dir, 'public');
    fs.cpSync(new URL('../public/engine', import.meta.url), path.join(publicDir, 'engine'), { recursive: true });
    fs.cpSync(new URL('../public/js', import.meta.url), path.join(publicDir, 'js'), { recursive: true });
    fs.writeFileSync(path.join(publicDir, 'package.json'), '{"type":"module"}');
    fs.writeFileSync(path.join(dir, 'song.gp5'), fixture('gp5-canon.gp5'));
    const readWith = async (parser, seconds) => {
      fs.writeFileSync(path.join(publicDir, 'engine', 'parser-gp.js'), `export async function parseGuitarPro() { ${parser} }`);
      const at = Date.now();
      const refusal = await createReader({ publicDir, scoresDir: dir, seconds })({ format: 'gp', file: 'song.gp5' }).then(() => null, (error) => error.message);
      return [refusal, Date.now() - at];
    };
    const [endless, time] = await readWith('for (;;);', 1);
    assert.match(endless, /damaged or far too large/);
    assert.ok(time < 2500, `${time} ms`);
    const [greedy] = await readWith('const all = []; for (;;) all.push(new Array(100000).fill({}));', 30);
    assert.match(greedy, /damaged or far too large/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
