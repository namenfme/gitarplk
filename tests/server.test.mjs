/**
 * The server over HTTP, with an empty catalogue in a temp folder: publishing
 * a tab, admin rights, pages, and the public address behind a proxy.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, setLogin, publish, timingScore, fixture } from '../scripts/lib/harness.mjs';
import { sounds } from '../site/sounds/index.mjs';

delete process.env.BASE;
let server;
test.before(async () => {
  server = await startServer();
});
test.after(() => server.stop());

const get = async (url, headers = {}) => {
  const res = await fetch(server.base + url, { headers, redirect: 'manual' });
  return { status: res.status, headers: res.headers, text: await res.text() };
};
const call = async (method, url, headers = {}, body) => {
  const res = await fetch(server.base + url, { method, headers, body });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
const scoreFiles = () => fs.readdirSync(path.join(server.dataDir, 'scores'));

test('a new site has no tabs of its own yet, but songs with their settings', async () => {
  assert.deepEqual((await call('GET', '/api/songs')).body, []);
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /id="search"/);
  assert.equal(home.text.match(/class="song-row"/g).length, sounds.length);
  assert.match(home.text, /href="\/song\/pantera-walk"/);
  assert.doesNotMatch(home.text, /Plays here/);
  assert.equal((await get('/?q=pantera%20walk')).text.match(/class="song-row"/g).length, 1);
  assert.match((await get('/?q=%3Cb%3E')).text, /Nothing found for “&lt;b&gt;”/);
});

test('the page of a song: settings, a link to the tab, one address', async () => {
  const page = await get('/song/pantera-walk');
  assert.equal(page.status, 200);
  assert.match(page.text, /<h1>Walk<\/h1>/);
  assert.match(page.text, /Tune to D.standard/);
  assert.match(page.text, /href="https:\/\/www\.songsterr\.com\/a\/wsa\/pantera-walk-tab-s\d+" target="_blank" rel="noopener"/);
  assert.match(page.text, /href="\/artist\/pantera"/);
  const spelled = await get('/song/Pantera%20Walk');
  assert.deepEqual([spelled.status, spelled.headers.get('location')], [301, '/song/pantera-walk']);
  assert.equal((await get('/song/pantera-nothing')).status, 404);
  assert.equal((await get('/song/__proto__')).status, 404);
  const artist = await get('/artist/pantera');
  assert.equal(artist.text.match(/class="song-row"/g).length, sounds.filter((song) => song.artist === 'Pantera').length);
});

test('a checked tab takes over the row and the address of its song, for as long as it is here', async () => {
  const rows = async () => [...(await get('/?q=pantera%20walk')).text.matchAll(/class="song-row" href="([^"]+)"/g)].map(([, href]) => href);
  const { body } = await publish(server.base, { title: 'Walk', artist: 'PANTERA' });
  assert.deepEqual(await rows(), ['/song/pantera-walk', `/tab/${body.id}-pantera-walk`], 'an unchecked one stands next to it');
  assert.equal((await get('/song/pantera-walk')).status, 200);

  await call('POST', `/api/songs/${body.id}/approve`, server.admin);
  assert.deepEqual(await rows(), [`/tab/${body.id}-pantera-walk`]);
  const moved = await get('/song/pantera-walk');
  assert.deepEqual([moved.status, moved.headers.get('location')], [302, `/tab/${body.id}-pantera-walk`]);
  const tab = await get(`/tab/${body.id}-pantera-walk`);
  assert.match(tab.text, /<summary><b>Guitar settings<\/b>/);
  assert.match(tab.text, /Randall Century 200/);
  const map = (await get('/sitemap.xml')).text;
  assert.ok(map.includes(`/tab/${body.id}-pantera-walk<`) && !map.includes('/song/pantera-walk<') && map.includes('/song/nirvana-breed<'));

  await call('DELETE', `/api/songs/${body.id}`, server.admin);
  assert.deepEqual(await rows(), ['/song/pantera-walk']);
  assert.equal((await get('/song/pantera-walk')).status, 200);
});

test('publishing a Guitar Pro file: the server reads the facts from the file', async () => {
  const { status, body } = await publish(server.base, { title: '  Canon  in D ', artist: 'Pachelbel', score: fixture('gp5-canon.gp5'), name: 'canon.gp5' });
  assert.equal(status, 201);
  assert.equal(body.title, 'Canon in D');
  assert.equal(body.status, 'pending');
  assert.equal(body.source.format, 'gp');
  assert.ok(body.bars > 10 && body.seconds > 30 && body.parts >= 1 && body.kinds.length >= 1, JSON.stringify(body));
  const stored = await fetch(`${server.base}/scores/${body.source.file}`);
  assert.deepEqual(Buffer.from(await stored.arrayBuffer()), fixture('gp5-canon.gp5'));

  const page = await get(`/tab/${body.id}-pachelbel-canon-in-d`);
  assert.equal(page.status, 200);
  assert.match(page.text, /<h1[^>]*>\s*Canon in D/);
  assert.match(page.text, /not checked yet/);
  assert.match(page.text, /href="\/artist\/pachelbel"/);
});

test('publishing a tab written on the site', async () => {
  const { status, body } = await publish(server.base, { title: 'Exercise', score: timingScore({ bpm: 120, bars: 8 }) });
  assert.equal(status, 201);
  assert.deepEqual([body.source.format, body.bpm, body.bars, body.seconds, body.parts], ['gplk', 120, 8, 16, 3]);
  assert.deepEqual(body.kinds, ['electric', 'bass', 'drums']);
});

test('what cannot be played is refused, and leaves no file behind', async () => {
  const before = scoreFiles().length;
  const cases = [
    [{ title: 'No file', score: null }, /Attach the tab/],
    [{ title: '', score: timingScore() }, /title and the artist/],
    [{ title: 'Text', score: Buffer.from('hello'), name: 'notes.txt' }, /not a Guitar Pro file/],
    [{ title: 'Broken', score: Buffer.from('this is not a tab'), name: 'x.gp5' }, /could not be read/],
    [{ title: 'Cut', score: fixture('gp5-canon.gp5').subarray(0, 4000), name: 'cut.gp5' }, /could not be read/],
    [{ title: 'Empty', score: { version: 2, tracks: [] } }, /could not be read/],
  ];
  for (const [song, message] of cases) {
    const { status, body } = await publish(server.base, song);
    assert.equal(status, 400, song.title);
    assert.match(body.error, message, song.title);
  }
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(scoreFiles().length, before);
});

test('only a listed token is an admin token', async () => {
  const ask = async (headers) => (await call('GET', '/api/admin', headers)).body.admin;
  assert.equal(await ask({}), false);
  assert.equal(await ask({ Authorization: 'Bearer gpk_wrong' }), false);
  assert.equal(await ask({ Authorization: `Bearer ${server.token}x` }), false);
  assert.equal(await ask({ Authorization: server.token }), false); // no "Bearer"
  assert.equal(await ask(server.admin), true);
});

test("a visitor's song waits for a check; an admin's goes live as checked", async () => {
  const visitor = await publish(server.base, { title: 'Visitor Song' });
  assert.equal(visitor.body.status, 'pending');
  assert.equal((await publish(server.base, { title: 'Admin Song' }, server.admin)).body.status, 'approved');

  const url = `/api/songs/${visitor.body.id}/approve`;
  assert.equal((await call('POST', url)).status, 403);
  const approved = await call('POST', url, server.admin);
  assert.deepEqual([approved.status, approved.body.status], [200, 'approved']);
});

test('replacing a tab needs the admin token and drops the old file', async () => {
  const { body } = await publish(server.base, { title: 'Replace Me' });
  const form = () => {
    const data = new FormData();
    data.append('score', new Blob([fixture('gp5-effects.gp5')]), 'effects.gp5');
    return data;
  };
  assert.equal((await call('POST', `/api/songs/${body.id}/score`, {}, form())).status, 403);
  const replaced = await call('POST', `/api/songs/${body.id}/score`, server.admin, form());
  assert.equal(replaced.status, 200);
  assert.equal(replaced.body.source.format, 'gp');
  assert.equal(replaced.body.title, 'Replace Me');
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(!scoreFiles().includes(body.source.file));
  assert.ok(scoreFiles().includes(replaced.body.source.file));
});

test('deleting needs the admin token and removes the file', async () => {
  const { body } = await publish(server.base, { title: 'Delete Me' });
  assert.equal((await call('DELETE', `/api/songs/${body.id}`)).status, 403);
  assert.equal((await call('DELETE', `/api/songs/${body.id}`, server.admin)).status, 200);
  assert.equal((await call('GET', `/api/songs/${body.id}`)).status, 404);
  assert.equal((await call('DELETE', `/api/songs/${body.id}`, server.admin)).status, 404);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(!scoreFiles().includes(body.source.file));
});

test('old records without a tab are not shown', async () => {
  const file = path.join(server.dataDir, 'songs.json');
  const songs = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify([...songs, { id: 900, title: 'Rig Only', artist: 'Somebody', source: { format: 'none' } }, { id: 901, title: 'Ancient', artist: 'Somebody' }]));
  assert.ok((await call('GET', '/api/songs')).body.every((s) => s.id < 900));
  assert.equal((await get('/tab/900')).status, 404);
  fs.writeFileSync(file, JSON.stringify(songs));
});

test('search, artist pages and one address per song', async () => {
  const { body } = await publish(server.base, { title: 'Für Elise', artist: 'Ludwig van Beethoven' });
  const found = await get('/?q=fur+elise');
  assert.match(found.text, /Für Elise/);
  assert.doesNotMatch(found.text, /Canon in D/);
  assert.match(found.text, /content="noindex/);
  assert.match((await get('/?q=%3Cscript%3Ealert(1)%3C/script%3E')).text, /Nothing found for “&lt;script&gt;/);

  assert.match((await get('/artist/ludwig-van-beethoven')).text, /1 song\./);
  assert.equal((await get('/artist/nobody')).status, 404);
  const wrong = await get(`/tab/${body.id}-old-words`);
  assert.deepEqual([wrong.status, wrong.headers.get('location')], [301, `/tab/${body.id}-ludwig-van-beethoven-fur-elise`]);
});

test('names of songs cannot break out of the page', async () => {
  const { body } = await publish(server.base, { title: '</script><img src=x onerror=alert(1)>', artist: '"><b>x</b>' });
  for (const url of ['/', `/tab/${body.id}-x`]) {
    let page = await get(url);
    if (page.status === 301) page = await get(page.headers.get('location'));
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.text, /<img src=x|"><b>x/);
  }
});

test('the pages work', async () => {
  for (const url of ['/new', '/how-to-read-tabs']) assert.equal((await get(url)).status, 200, url);
  assert.equal((await get('/no-such-page')).status, 404);
  assert.equal((await call('GET', '/api/nothing')).status, 404);
});

test('every template placeholder is filled, and every file a page asks for exists', async () => {
  const song = (await call('GET', '/api/songs')).body[0];
  const { page: door } = await setLogin(server);
  const pages = await Promise.all(['/', '/new', '/how-to-read-tabs', `/${door}`, '/no-such-page', `/tab/${song.id}`].map(async (url) => {
    const page = await get(url);
    return page.status === 301 ? get(page.headers.get('location')) : page;
  }));
  const files = new Set();
  for (const { text } of pages) {
    assert.doesNotMatch(text, /\{\{|undefined|\[object/);
    for (const [, url] of text.matchAll(/(?:src|href)="(\/[^"#?]*\.[a-z0-9]+)"/g)) files.add(url);
    for (const [, set] of text.matchAll(/srcset="([^"]+)"/g)) for (const part of set.split(',')) files.add(part.trim().split(' ')[0]);
    for (const [, id] of text.matchAll(/href="#(i-[\w-]+)"/g)) assert.ok(text.includes(`id="${id}"`), `icon ${id}`);
  }
  assert.ok(files.size > 10);
  for (const url of files) assert.equal((await fetch(server.base + url, { method: 'HEAD' })).status, 200, url);
});

test('behind a proxy, links name the public address', async () => {
  const headers = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'tabs.example.org' };
  const locs = [...(await get('/sitemap.xml', headers)).text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.length > 6);
  assert.deepEqual(locs.filter((url) => !url.startsWith('https://tabs.example.org/')), []);
  assert.match((await get('/how-to-read-tabs', headers)).text, /<link rel="canonical" href="https:\/\/tabs\.example\.org\/how-to-read-tabs">/);
});
