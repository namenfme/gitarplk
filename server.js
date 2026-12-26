const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createSite } = require('./site/render');

const app = express();
const PORT = process.env.PORT || 3000;

// Behind Cloudflare and a reverse proxy: take the scheme and host from
// X-Forwarded-* so canonical URLs and the sitemap name the public address.
app.set('trust proxy', true);
app.disable('x-powered-by');
app.set('query parser', 'simple'); // ?q=words is all this site needs

// Admins mark songs as checked, replace a tab and delete songs. A request is
// an admin's when it carries "Authorization: Bearer <token>" and the token's
// SHA-256 is listed in config/admin-tokens.json (one token per device, made
// by scripts/admin-token.mjs), or the token equals the ADMIN_TOKEN
// environment variable.
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const ADMIN_HASHES = readAdminHashes(process.env.GITARPLK_ADMIN_TOKENS || path.join(__dirname, 'config', 'admin-tokens.json'));

function readAdminHashes(file) {
    try {
        const { tokens = [] } = JSON.parse(fs.readFileSync(file, 'utf8'));
        return tokens
            .map((t) => String((t && t.sha256) || '').toLowerCase())
            .filter((hash) => /^[0-9a-f]{64}$/.test(hash))
            .map((hash) => Buffer.from(hash, 'hex'));
    } catch (err) {
        if (err.code !== 'ENOENT') console.warn('Could not read the admin token list:', err.message);
        return [];
    }
}

/** True when the request carries an admin token (constant-time compares). */
function isAdmin(req) {
    const match = /^Bearer\s+(\S{1,512})$/i.exec(String(req.get('authorization') || ''));
    if (!match) return false;
    const given = Buffer.from(match[1]);
    if (ADMIN_TOKEN) {
        const expected = Buffer.from(ADMIN_TOKEN);
        if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) return true;
    }
    const digest = crypto.createHash('sha256').update(given).digest();
    let known = false;
    for (const hash of ADMIN_HASHES) known = crypto.timingSafeEqual(digest, hash) || known;
    return known;
}

/* ------------------------------------------------------------------ *
 * Files
 * ------------------------------------------------------------------ */

// GITARPLK_DATA_DIR lets the tests run against a throwaway folder.
const dataDir = process.env.GITARPLK_DATA_DIR ? path.resolve(process.env.GITARPLK_DATA_DIR) : path.join(__dirname, 'data');
const songsPath = path.join(dataDir, 'songs.json');
const scoresDir = path.join(dataDir, 'scores');
fs.mkdirSync(scoresDir, { recursive: true });

app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    next();
});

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

/** A mistake the visitor can fix: shown to them as it is. */
class UserError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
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

function needAdmin(req) {
    if (!isAdmin(req)) throw new UserError('Only an admin can do this', 403);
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
        const { status = 200, body } = await handler(req);
        res.status(status).set('Cache-Control', 'no-store').json(body);
    } catch (err) {
        if (req.file) removeScore(req.file.filename);
        if (!(err instanceof UserError)) console.error(err);
        res.status(err.status || 500).json({ error: err instanceof UserError ? err.message : 'Something broke on the server. Try again.' });
    }
};

app.get('/api/songs', api(() => ({ body: listSongs() })));
app.get('/api/songs/:id', api((req) => ({ body: findSong(listSongs(), req.params.id) })));

/** Publishes a tab: multipart/form-data with title, artist and the file `score`. */
app.post('/api/songs', upload, api(async (req) => {
    const { title, artist } = { title: text(req.body.title), artist: text(req.body.artist) };
    if (!title || !artist) throw new UserError('Fill in the song title and the artist');
    if (!req.file) throw new UserError('Attach the tab as a file (field "score")');
    const facts = await readUpload(req.file);
    const songs = readSongs();
    const song = {
        id: songs.reduce((max, s) => Math.max(max, s.id), 0) + 1,
        title,
        artist,
        status: isAdmin(req) ? 'approved' : 'pending',
        added: new Date().toISOString().slice(0, 10),
        ...facts,
    };
    writeSongs([...songs, song]);
    return { status: 201, body: song };
}));

/** Tells a browser whether the token it keeps is an admin's. */
app.get('/api/admin', api((req) => ({ body: { admin: isAdmin(req) } })));

/** Marks a visitor's song as checked. */
app.post('/api/songs/:id/approve', api((req) => {
    needAdmin(req);
    const songs = readSongs();
    const song = findSong(songs, req.params.id);
    song.status = 'approved';
    writeSongs(songs);
    return { body: song };
}));

/** Puts another file in place of a song's tab. */
app.post('/api/songs/:id/score', upload, api(async (req) => {
    needAdmin(req);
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
app.delete('/api/songs/:id', api((req) => {
    needAdmin(req);
    const songs = readSongs();
    const song = findSong(songs, req.params.id);
    writeSongs(songs.filter((s) => s !== song));
    removeScore(song.source && song.source.file);
    return { body: { deleted: song.id } };
}));

/* ------------------------------------------------------------------ *
 * Pages (server-rendered, see site/render.js)
 * ------------------------------------------------------------------ */

let site = null;

/** Wraps a page handler: HTML, revalidated on every load. */
const page = (render) => async (req, res, next) => {
    try {
        const html = await render(req, res);
        if (html === undefined) return; // the handler answered (redirect)
        if (html === null) return next();
        res.set('Cache-Control', 'no-cache').type('html').send(html);
    } catch (err) {
        next(err);
    }
};

app.get('/index.html', (req, res) => res.redirect(301, '/'));
app.get('/', page((req) => site.renderHome(req)));
app.get('/new', page((req) => site.renderNew(req)));
app.get('/artist/:slug', page((req) => site.renderArtist(req, req.params.slug)));
app.get('/how-to-read-tabs', page((req) => site.renderGuide(req)));
app.get('/admin', page((req) => site.renderAdmin(req)));

app.get('/tab/:slug', page((req, res) => {
    const id = site.slug.songIdFromPath(`/tab/${req.params.slug}`);
    const song = id !== null && listSongs().find((s) => s.id === id);
    if (!song) return null;
    // One address per song: old or mistyped words redirect to the real one.
    const canonical = site.slug.songPath(song);
    if (req.path !== canonical) return res.redirect(301, canonical) && undefined;
    return site.renderSong(req, song);
}));

app.get('/sitemap.xml', async (req, res, next) => {
    try {
        res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(await site.sitemap(req));
    } catch (err) {
        next(err);
    }
});
app.get('/robots.txt', (req, res) => res.type('text/plain').send(site.robots(req)));

// Anything else: a real 404 (JSON for the API, a page for people).
app.use((req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
    res.status(404).set('Cache-Control', 'no-cache').type('html').send(site.renderNotFound(req));
});

// Refused uploads (wrong extension, too large) and unexpected errors.
app.use((err, req, res, next) => {
    if (err instanceof UserError) return res.status(err.status).json({ error: err.message });
    if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 15 MB' : 'The upload was not understood' });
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
