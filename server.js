const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createSite } = require('./site/render');
const { createAuth } = require('./site/auth');
const { Limiter, UserError, securityHeaders, visitorOf } = require('./site/guard');

const app = express();
const PORT = process.env.PORT || 3000;

// Behind Cloudflare and a reverse proxy: take the scheme and host from
// X-Forwarded-* so canonical URLs and the sitemap name the public address.
app.set('trust proxy', true);
app.disable('x-powered-by');
app.set('query parser', 'simple'); // ?q=words is all this site needs

/* ------------------------------------------------------------------ *
 * Files
 * ------------------------------------------------------------------ */

// GITARPLK_DATA_DIR lets the tests run against a throwaway folder.
const dataDir = process.env.GITARPLK_DATA_DIR ? path.resolve(process.env.GITARPLK_DATA_DIR) : path.join(__dirname, 'data');
const songsPath = path.join(dataDir, 'songs.json');
const scoresDir = path.join(dataDir, 'scores');
fs.mkdirSync(scoresDir, { recursive: true });

// Admins mark songs as checked, replace a tab and delete songs.
const auth = createAuth({
    file: path.join(dataDir, 'admin.json'),
    tokensFile: process.env.GITARPLK_ADMIN_TOKENS || path.join(__dirname, 'config', 'admin-tokens.json'),
    extraToken: process.env.ADMIN_TOKEN,
});

app.use(securityHeaders(fs.readFileSync(path.join(__dirname, 'site', 'layout.html'), 'utf8')));

// The code is ES modules loaded one by one. Cloudflare's browser TTL rewrites
// Cache-Control on .js/.css to 4 hours, so after a deploy a browser could mix
// old and new modules and the page would break. Instead the page loads its
// code from /v/<hash of public/>/..., and every relative import inherits that
// prefix: a deploy that changes any file gives every module a new URL.
const publicDir = path.join(__dirname, 'public');
const CODE_FILE = /\.(html|js|mjs|css|json)$/;

function hashPublicCode(dir, hash = crypto.createHash('sha1')) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) hashPublicCode(full, hash);
        else if (CODE_FILE.test(entry.name)) hash.update(entry.name).update(fs.readFileSync(full));
    }
    return hash;
}

const buildId = hashPublicCode(publicDir).digest('hex').slice(0, 12);

// Versioned code: the URL changes with the content, so it may be kept forever.
app.use(`/v/${buildId}`, express.static(publicDir, { maxAge: '1y', immutable: true, index: false }));

// Sounds, fonts and photos never change in place (a new one gets a new name),
// so browsers may keep them a week; code and data are revalidated each load.
app.use(express.static(publicDir, {
    index: false,
    setHeaders(res, filePath) {
        if (CODE_FILE.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
        else if (/\.(bin|woff2|webp)$/.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=604800');
    },
}));

app.use('/scores', express.static(scoresDir, { maxAge: '1h' }));

/* ------------------------------------------------------------------ *
 * Songs
 *
 * data/songs.json is a list of records, data/scores/ holds the tabs:
 *
 *   { id, title, artist, album, status, added,
 *     bpm, bars, seconds, parts, kinds[], tuning,   read from the score
 *     source: { format, file } }
 *
 *   format  gp     an uploaded Guitar Pro file, versions 3 to 8
 *           gplk   the site's own JSON score, written in the editor
 *                  (public/engine/model.js, serializeSong)
 *   status  approved   checked by an admin
 *           pending    added by a visitor; listed, but marked as unchecked
 * ------------------------------------------------------------------ */

const FORMATS = { '.gp': 'gp', '.gp3': 'gp', '.gp4': 'gp', '.gp5': 'gp', '.gpx': 'gp', '.json': 'gplk' };
const formatOf = (file) => FORMATS[path.extname(file).toLowerCase()];

const upload = multer({
    storage: multer.diskStorage({
        destination: (req, file, done) => done(null, scoresDir),
        // Never trust the client's file name: keep the extension, make up the rest.
        filename: (req, file, done) => done(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 10, fieldSize: 10 * 1024 },
    fileFilter: (req, file, done) => {
        if (formatOf(file.originalname)) return done(null, true);
        done(new UserError('This is not a Guitar Pro file. Use .gp, .gpx, .gp5, .gp4 or .gp3.'));
    },
}).single('score');

// What a visitor may add before an admin looks: enough for a person with a
// folder of tabs, not for a program that wants to fill the disk.
const uploads = { visitor: new Limiter({ max: 10, minutes: 60 }), all: new Limiter({ max: 60, minutes: 60 }) };
const MAX_UNCHECKED = 100;

/** Runs before an upload is taken in, so that a refused one is never written. */
function mayPublish(req, res, next) {
    if (auth.adminOf(req)) return next();
    const visitor = visitorOf(req);
    const wait = Math.max(uploads.visitor.wait(visitor), uploads.all.wait('all'));
    if (wait) return next(new UserError(`That is a lot of songs at once. Try again in ${Math.ceil(wait / 60)} min.`, 429, wait));
    if (readSongs().filter((s) => s.status === 'pending').length >= MAX_UNCHECKED) return next(new UserError('Too many new songs are waiting to be checked. Try again in a few days.', 503));
    uploads.visitor.add(visitor);
    uploads.all.add('all');
    return next();
}

/** Songs with a tab. Very old records had none; they are not shown. */
function listSongs() {
    return readSongs().filter((s) => s.source && formatOf(String(s.source.file || '')));
}

function readSongs() {
    try {
        return JSON.parse(fs.readFileSync(songsPath, 'utf8'));
    } catch (err) {
        if (err.code === 'ENOENT') return [];
        throw err;
    }
}

function writeSongs(songs) {
    // Through a second file, so a crash cannot leave half a list behind.
    fs.writeFileSync(`${songsPath}.new`, `${JSON.stringify(songs, null, 2)}\n`);
    fs.renameSync(`${songsPath}.new`, songsPath);
}

/** Deletes a score file; basename() keeps a crafted name inside scoresDir. */
function removeScore(file) {
    if (file) fs.rm(path.join(scoresDir, path.basename(file)), { force: true }, () => {});
}

const text = (value, max = 120) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function findSong(songs, id) {
    const song = songs.find((s) => s.id === Number(id));
    if (!song) throw new UserError('This song does not exist', 404);
    return song;
}

function needAdmin(req, res, next) {
    next(auth.adminOf(req) ? undefined : new UserError('Only an admin can do this', 403));
}

/** Reads the uploaded score, so that nothing unplayable gets published. */
async function readUpload(file) {
    const source = { format: formatOf(file.filename), file: file.filename };
    try {
        return { source, ...(await site.describeScore(source)) };
    } catch (err) {
        throw new UserError(`This file could not be read: ${err.message}`);
    }
}

/** JSON route: UserErrors go to the visitor, an unused upload is removed. */
const api = (handler) => async (req, res) => {
    try {
        const { status = 200, body } = await handler(req, res);
        res.status(status).set('Cache-Control', 'no-store').json(body);
    } catch (err) {
        if (req.file) removeScore(req.file.filename);
        if (err instanceof UserError) return refuse(res, err);
        console.error(err);
        res.status(500).json({ error: 'Something broke on the server. Try again.' });
    }
    return undefined;
};

function refuse(res, err) {
    if (err.retryAfter) res.set('Retry-After', String(err.retryAfter));
    res.status(err.status).set('Cache-Control', 'no-store').json({ error: err.message });
}

app.get('/api/songs', api(() => ({ body: listSongs() })));
app.get('/api/songs/:id', api((req) => ({ body: findSong(listSongs(), req.params.id) })));

/** Publishes a tab: multipart/form-data with title, artist and the file `score`. */
app.post('/api/songs', mayPublish, upload, api(async (req) => {
    const { title, artist } = { title: text(req.body.title), artist: text(req.body.artist) };
    if (!title || !artist) throw new UserError('Fill in the song title and the artist');
    if (!req.file) throw new UserError('Attach the tab as a file (field "score")');
    const facts = await readUpload(req.file);
    const songs = readSongs();
    const song = {
        id: songs.reduce((max, s) => Math.max(max, s.id), 0) + 1,
        title,
        artist,
        status: auth.adminOf(req) ? 'approved' : 'pending',
        added: new Date().toISOString().slice(0, 10),
        ...facts,
    };
    writeSongs([...songs, song]);
    return { status: 201, body: song };
}));

/** Marks a visitor's song as checked. */
app.post('/api/songs/:id/approve', needAdmin, api((req) => {
    const songs = readSongs();
    const song = findSong(songs, req.params.id);
    song.status = 'approved';
    writeSongs(songs);
    return { body: song };
}));

/** Puts another file in place of a song's tab. */
app.post('/api/songs/:id/score', needAdmin, upload, api(async (req) => {
    if (!req.file) throw new UserError('Attach the tab as a file (field "score")');
    const facts = await readUpload(req.file);
    const songs = readSongs();
    const song = findSong(songs, req.params.id);
    const old = song.source && song.source.file;
    Object.assign(song, facts, { status: 'approved' });
    writeSongs(songs);
    removeScore(old);
    return { body: song };
}));

/** Deletes a song and its file. */
app.delete('/api/songs/:id', needAdmin, api((req) => {
    const songs = readSongs();
    const song = findSong(songs, req.params.id);
    writeSongs(songs.filter((s) => s !== song));
    removeScore(song.source && song.source.file);
    return { body: { deleted: song.id } };
}));

/* ------------------------------------------------------------------ *
 * Admins (see site/auth.js)
 * ------------------------------------------------------------------ */

const json = express.json({ limit: '4kb' });

app.get('/api/admin', api((req) => ({ body: { admin: Boolean(auth.adminOf(req)) } })));

/** Signs in with { name, password }. */
app.post('/api/admin/session', json, api(async (req, res) => {
    await auth.signIn(req, res, visitorOf(req));
    return { status: 201, body: { admin: true } };
}));

/** Signs out here, or with ?everywhere=1 on every device. */
app.delete('/api/admin/session', needAdmin, api((req, res) => {
    auth.signOut(req, res, { everywhere: req.query.everywhere === '1' });
    return { body: { admin: false } };
}));

/** Sets { name, password, page }; a browser also has to send the `current` password. */
app.put('/api/admin/login', needAdmin, json, api(async (req, res) => ({ body: await auth.setLogin(req, res, visitorOf(req)) })));

/* ------------------------------------------------------------------ *
 * Pages (server-rendered, see site/render.js)
 * ------------------------------------------------------------------ */

let site = null;

/** Wraps a page handler: HTML, revalidated on every load; an admin's is not kept at all. */
const page = (render) => async (req, res, next) => {
    try {
        const html = await render(req, res);
        if (html === undefined) return; // the handler answered (redirect)
        if (html === null) return next();
        res.set('Cache-Control', auth.adminOf(req) ? 'private, no-store' : 'no-cache').type('html').send(html);
    } catch (err) {
        next(err);
    }
};

app.get('/index.html', (req, res) => res.redirect(301, '/'));
app.get('/', page((req) => site.renderHome(req)));
app.get('/new', page((req) => site.renderNew(req)));
app.get('/artist/:slug', page((req) => site.renderArtist(req, req.params.slug)));
app.get('/how-to-read-tabs', page((req) => site.renderGuide(req)));

/** How a song is set up, or its tab if one plays here. */
app.get('/song/:slug', page((req, res) => {
    const answer = site.renderSound(req, req.params.slug);
    if (answer && answer.redirect) return res.redirect(answer.status, answer.redirect) && undefined;
    return answer;
}));

app.get('/tab/:slug', page((req, res) => {
    const id = site.slug.songIdFromPath(`/tab/${req.params.slug}`);
    const song = id !== null && listSongs().find((s) => s.id === id);
    if (!song) return null;
    // One address per song: old or mistyped words redirect to the real one.
    const canonical = site.slug.songPath(song);
    if (req.path !== canonical) return res.redirect(301, canonical) && undefined;
    return site.renderSong(req, song, { admin: Boolean(auth.adminOf(req)) });
}));

app.get('/sitemap.xml', async (req, res, next) => {
    try {
        res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(await site.sitemap(req));
    } catch (err) {
        next(err);
    }
});
app.get('/robots.txt', (req, res) => res.type('text/plain').send(site.robots(req)));

// The sign-in page. Nothing links to it, robots.txt does not name it, and any
// other word gets the same 404 as every address that is not there.
app.get('/:word', page((req, res) => {
    if (!auth.isSignInPage(req.params.word)) return null;
    res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
    return site.renderSignIn(req, { admin: Boolean(auth.adminOf(req)), name: auth.name() });
}));

// Anything else: a real 404 (JSON for the API, a page for people).
app.use((req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
    res.status(404).set('Cache-Control', 'no-cache').type('html').send(site.renderNotFound(req));
});

// Refused requests (not an admin, wrong extension, too large) and unexpected errors.
app.use((err, req, res, next) => {
    if (err instanceof UserError) return refuse(res, err);
    if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 15 MB' : 'The upload was not understood' });
    // Express itself refuses broken addresses and bodies: not our failure.
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'The request was not understood' });
    console.error(err);
    if (res.headersSent) return next(err);
    if (req.path.startsWith('/api/')) return res.status(500).json({ error: 'Something broke on the server. Try again.' });
    res.status(500).type('text').send('Something broke on the server. Try again.');
});

createSite({ publicDir, scoresDir, buildId, listSongs })
    .then((created) => {
        site = created;
        app.listen(PORT, () => console.log(`GITARPLK is running on http://localhost:${PORT}`));
    })
    .catch((err) => {
        console.error('Could not start GITARPLK', err);
        process.exit(1);
    });
