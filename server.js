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

// Admins approve songs, replace a tab that is already there and delete
// songs. A request is an admin's when it carries "Authorization: Bearer
// <token>" and the token's SHA-256 is listed in config/admin-tokens.json
// (one token per device, made by scripts/admin-token.mjs), or the token
// equals the ADMIN_TOKEN environment variable.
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

// GITARPLK_DATA_DIR lets the verify scripts run against a throwaway copy.
const dataDir = process.env.GITARPLK_DATA_DIR
    ? path.resolve(process.env.GITARPLK_DATA_DIR)
    : path.join(__dirname, 'data');
const dataPath = path.join(dataDir, 'songs.json');
const catalogPath = path.join(dataDir, 'rig-catalog.json');
const scoresDir = path.join(dataDir, 'scores');

// Uploaded Guitar Pro files live here and are served back at /scores/<file>.
fs.mkdirSync(scoresDir, { recursive: true });

app.use(express.json({ limit: '10mb' }));
// The app is ES modules loaded one by one. Cloudflare's browser TTL rewrites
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

// Sample packs and fonts never change in place (a new pack gets a new name),
// so browsers may keep them a week; code and data are revalidated each load.
app.use(express.static(publicDir, {
    index: false,
    setHeaders(res, filePath) {
        if (CODE_FILE.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
        else if (/\.(bin|woff2)$/.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=604800');
    },
}));

// Uploaded scores
app.use('/scores', express.static(scoresDir, { maxAge: '1h' }));

/* ------------------------------------------------------------------ *
 * Uploads
 * ------------------------------------------------------------------ */

// Guitar Pro 3-7. The browser parses these itself (public/engine/parser-gp.js).
const ALLOWED_SCORE_EXTENSIONS = new Set(['.gp', '.gp3', '.gp4', '.gp5', '.gpx']);

const upload = multer({
    storage: multer.diskStorage({
        destination: (req, file, done) => done(null, scoresDir),
        filename: (req, file, done) => {
            // Never trust the client's filename: keep only the extension and
            // generate the rest, so uploads cannot escape scoresDir.
            const ext = path.extname(file.originalname).toLowerCase();
            done(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
        },
    }),
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (req, file, done) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (!ALLOWED_SCORE_EXTENSIONS.has(ext)) {
            return done(new Error(`Unsupported score format: ${ext || 'none'}`));
        }
        done(null, true);
    },
});

/* ------------------------------------------------------------------ *
 * Song schema
 *
 * A song record is a score with every part of the band (guitars, bass,
 * drums, keys…) plus the guitar rig it is played through:
 *
 *   {
 *     id, title, artist, album, year, bpm, status, difficulty,
 *     tuning, tuningPitches[], capo,
 *     rig: { preset, guitar, amp: { model, settings{} }, cab,
 *            pedals: [{ model, type, settings{} }], notes },
 *     source: { format: 'gp'|'gplk'|'alphatex'|'ascii'|'none', file?, data? },
 *     tab                                   // ASCII only
 *   }
 *
 * Score formats:
 *   gp        an uploaded Guitar Pro file in data/scores (source.file)
 *   gplk      GITARPLK's own JSON score from the built-in editor (source.data,
 *             an object - see public/engine/model.js serializeSong)
 *   alphatex  legacy text notation (source.data, a string)
 *   ascii     legacy ASCII tab (song.tab)
 *   none      rig only, no score yet
 *
 * The parts live in the score itself (the Guitar Pro file or the gplk
 * JSON), not in the record. `tuning`, `capo` and `rig` describe the main
 * guitar part. Very old records with a `tracks[]` array of ASCII tabs are
 * migrated on read by `migrateLegacySong`.
 *
 * Starter songs (public/starter/) are public-domain arrangements served
 * from the code, read-only, with ids from 100001 up.
 * ------------------------------------------------------------------ */

const SCORE_FORMATS = new Set(['gp', 'gplk', 'alphatex', 'ascii', 'none']);

/** Kinds of part a score can hold (public/engine/instruments.js), for the song tiles. */
const PART_KINDS = new Set(['electric', 'acoustic', 'bass', 'drums', 'keys', 'strings', 'winds', 'synth', 'voice']);

function cleanKinds(raw) {
    let list = raw;
    if (typeof raw === 'string') {
        try {
            list = JSON.parse(raw);
        } catch {
            return undefined;
        }
    }
    if (!Array.isArray(list)) return undefined;
    const kinds = [...new Set(list.filter((k) => PART_KINDS.has(k)))];
    return kinds.length ? kinds : undefined;
}

/** Upper bound for an inline gplk score, serialised. */
const MAX_GPLK_BYTES = 2 * 1024 * 1024;

/**
 * Structural check of a gplk score. The browser does the full validation when
 * it loads one (deserializeSong); here we only refuse what is clearly not a
 * score, or too big to keep inline in songs.json.
 */
function validateGplk(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Editor score is empty');
    }
    if (!Array.isArray(data.masterBars) || !data.masterBars.length || data.masterBars.length > 4000) {
        throw new Error('Editor score needs 1-4000 measures (score data is empty or invalid)');
    }
    if (!Array.isArray(data.tracks) || !data.tracks.length || data.tracks.length > 24) {
        throw new Error('Editor score needs 1-24 tracks (score data is empty or invalid)');
    }
    for (const track of data.tracks) {
        const strings = Array.isArray(track && track.strings) ? track.strings.length : 0;
        // Drum kits and parts written as pitches have no strings; fretted
        // parts have 4-8 (bass to 8-string guitar).
        if (strings > 8 || (strings > 0 && strings < 4)) {
            throw new Error(`A fretted track needs 4-8 strings, got ${strings}.`);
        }
        if (!Array.isArray(track.measures)) throw new Error('Editor score data is empty or invalid');
    }
    const size = Buffer.byteLength(JSON.stringify(data));
    if (size > MAX_GPLK_BYTES) throw new Error('Editor score is too large (over 2 MB) - empty or invalid parts?');
    return data;
}
const DIFFICULTIES = new Set(['Beginner', 'Intermediate', 'Advanced', 'Expert']);
const DEFAULT_TUNING = 'Standard (E A D G B E)';
const DEFAULT_TUNING_PITCHES = ['E4', 'B3', 'G3', 'D3', 'A2', 'E2'];

/** Clamps an amp knob to the 0-10 range the UI renders. */
function knobValue(raw, fallback = 5) {
    const value = Number(raw);
    if (!Number.isFinite(value)) return fallback;
    return Math.min(10, Math.max(0, Math.round(value)));
}

/** Coerces a `{ knob: value }` map, dropping anything unusable. */
function cleanSettings(raw, asKnob) {
    if (!raw || typeof raw !== 'object') return {};
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
        const name = String(key).trim().slice(0, 40);
        if (!name) continue;
        out[name] = asKnob ? knobValue(value) : String(value).slice(0, 40);
    }
    return out;
}

/** Normalises the rig block, filling in sane defaults for missing pieces. */
function normalizeRig(raw) {
    const rig = raw && typeof raw === 'object' ? raw : {};
    const amp = rig.amp && typeof rig.amp === 'object' ? rig.amp : {};

    const pedals = Array.isArray(rig.pedals) ? rig.pedals : [];

    return {
        preset: String(rig.preset || 'Custom Preset').slice(0, 80),
        guitar: String(rig.guitar || '').slice(0, 80),
        amp: {
            model: String(amp.model || 'Custom Tube Amp').slice(0, 80),
            settings: Object.keys(cleanSettings(amp.settings, true)).length
                ? cleanSettings(amp.settings, true)
                : { Gain: 5, Bass: 5, Mid: 5, Treble: 5 },
        },
        cab: String(rig.cab || '').slice(0, 80),
        pedals: pedals
            .filter((p) => p && (p.model || typeof p === 'string'))
            .slice(0, 12) // a pedalboard, not a rack farm
            .map((p) => {
                const pedal = typeof p === 'string' ? { model: p } : p;
                return {
                    model: String(pedal.model || '').slice(0, 80),
                    type: String(pedal.type || 'Utility').slice(0, 30),
                    settings: cleanSettings(pedal.settings, false),
                };
            })
            .filter((p) => p.model),
        notes: String(rig.notes || '').slice(0, 500),
    };
}

/**
 * Validates and normalises an incoming song payload.
 * @throws {Error} with a user-facing message when the payload is unusable.
 */
function normalizeSong(incoming, id) {
    const title = String(incoming.title || '').trim();
    const artist = String(incoming.artist || '').trim();
    if (!title || !artist) throw new Error('Title and artist are required');

    const pitches = Array.isArray(incoming.tuningPitches)
        ? incoming.tuningPitches.map((p) => String(p).trim()).filter(Boolean)
        : [];

    // The record's tuning is the main part's: a guitar (6-8 strings) or,
    // for a bass-led song, a bass (4-5 strings).
    if (pitches.length && (pitches.length < 4 || pitches.length > 8)) {
        throw new Error(`A tuning needs 4-8 strings, got ${pitches.length}.`);
    }

    const difficulty = DIFFICULTIES.has(incoming.difficulty)
        ? incoming.difficulty
        : 'Intermediate';

    const rawFormat = incoming.source && incoming.source.format;
    const format = SCORE_FORMATS.has(rawFormat) ? rawFormat : 'none';

    const song = {
        id,
        title: title.slice(0, 120),
        artist: artist.slice(0, 120),
        album: String(incoming.album || '').slice(0, 120),
        year: Number.isFinite(Number(incoming.year)) ? Number(incoming.year) : null,
        bpm: Math.min(320, Math.max(20, Number(incoming.bpm) || 120)),
        status: incoming.status === 'approved' ? 'approved' : 'pending',
        difficulty,
        tuning: String(incoming.tuning || DEFAULT_TUNING).slice(0, 60),
        tuningPitches: pitches.length ? pitches : DEFAULT_TUNING_PITCHES,
        capo: Math.min(12, Math.max(0, Number(incoming.capo) || 0)),
        rig: normalizeRig(incoming.rig),
        source: { format },
    };
    const kinds = cleanKinds(incoming.kinds);
    if (kinds && format !== 'none') song.kinds = kinds;

    if (format === 'gplk') {
        song.source.data = validateGplk(incoming.source && incoming.source.data);
    } else if (format === 'alphatex') {
        const data = String((incoming.source && incoming.source.data) || '');
        if (!data.trim()) throw new Error('alphaTex source is empty');
        song.source.data = data;
    } else if (format === 'ascii') {
        const tab = String(incoming.tab || '');
        if (!tab.trim()) throw new Error('ASCII tablature is empty');
        song.tab = tab;
    }

    return song;
}

/**
 * Migrates a pre-guitar-only record.
 *
 * Old records carried a `tracks[]` array that could hold Bass and Drums
 * alongside the guitar. The guitar part is promoted to the top level and every
 * other part is dropped - permanently, on the next write.
 */
function migrateLegacySong(song) {
    if (!song || !Array.isArray(song.tracks)) return song;

    const guitar =
        song.tracks.find((t) => /guitar/i.test(t.instrument || '')) || song.tracks[0] || {};

    const migrated = {
        id: song.id,
        title: song.title,
        artist: song.artist,
        album: song.album || '',
        year: song.year ?? null,
        bpm: song.bpm || 120,
        status: song.status || 'approved',
        difficulty: song.difficulty || 'Intermediate',
        tuning: guitar.tuning || DEFAULT_TUNING,
        tuningPitches: song.tuningPitches || DEFAULT_TUNING_PITCHES,
        capo: song.capo || 0,
        rig: normalizeRig({
            preset: guitar.preset,
            guitar: guitar.guitarModel,
            amp: guitar.amp,
            cab: guitar.cab,
            pedals: guitar.pedals,
        }),
        source: song.source || { format: guitar.tab ? 'ascii' : 'none' },
    };

    if (guitar.tab) migrated.tab = guitar.tab;
    return migrated;
}

/* ------------------------------------------------------------------ *
 * Persistence
 * ------------------------------------------------------------------ */

function readSongs() {
    const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    return raw.map(migrateLegacySong);
}

/** Public-domain starter songs that ship with the code (read-only). */
const STARTER_SONGS = (() => {
    try {
        return JSON.parse(fs.readFileSync(path.join(publicDir, 'starter', 'index.json'), 'utf8'));
    } catch (err) {
        if (err.code !== 'ENOENT') console.warn('Could not read the starter songs', err.message);
        return [];
    }
})();
const isStarter = (id) => STARTER_SONGS.some((s) => s.id === id);

/** Starter songs first, then the catalogue in data/songs.json. */
function listSongs() {
    return [...STARTER_SONGS, ...readSongs()];
}

function writeSongs(songs) {
    // Trailing newline matches scripts/seed-songs.mjs, so a round trip through
    // the API (e.g. the verify scripts) leaves the file byte-identical.
    fs.writeFileSync(dataPath, `${JSON.stringify(songs, null, 2)}\n`);
}

function readCatalog() {
    return JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
}

/* ------------------------------------------------------------------ *
 * API
 * ------------------------------------------------------------------ */

/** Amps, cabs, pedals and tunings that populate the Add Song rig editor. */
app.get('/api/rig/catalog', (req, res) => {
    try {
        res.json(readCatalog());
    } catch (err) {
        res.status(500).json({ error: 'Failed to read rig catalog' });
    }
});

app.get('/api/songs', (req, res) => {
    try {
        res.set('Cache-Control', 'no-cache').json(listSongs());
    } catch (err) {
        res.status(500).json({ error: 'Failed to read data' });
    }
});

app.get('/api/songs/:id', (req, res) => {
    try {
        const song = listSongs().find((s) => s.id === Number(req.params.id));
        if (!song) return res.status(404).json({ error: 'Song not found' });
        res.json(song);
    } catch (err) {
        res.status(500).json({ error: 'Failed to read data' });
    }
});

/**
 * Accepts a new guitar song.
 *
 *  - Guitar Pro: multipart/form-data with a `score` file and a JSON `meta` field
 *  - alphaTex / ASCII / metadata-only: application/json
 *
 * `upload.single` is a no-op for JSON requests, so one handler covers both.
 */
app.post('/api/songs', upload.single('score'), (req, res) => {
    try {
        const songs = readSongs();

        // Multipart sends the metadata as a JSON string alongside the file.
        const incoming = req.file ? JSON.parse(req.body.meta || '{}') : req.body;

        const id = songs.length ? Math.max(...songs.map((s) => s.id)) + 1 : 1;

        // A file upload always wins over whatever `source` the client declared.
        if (req.file) {
            incoming.source = { format: 'gp' };
        }

        const song = normalizeSong(incoming, id);
        // Only an admin can publish a song as approved.
        if (song.status === 'approved' && !isAdmin(req)) song.status = 'pending';

        if (req.file) {
            song.source = { format: 'gp', file: req.file.filename };
        }

        // A song with no playable score is still a useful catalogue entry - the
        // rig is the point - but it is flagged so the UI can prompt for one.
        if (song.source.format === 'none') song.status = 'needs-score';

        songs.push(song);
        writeSongs(songs);
        res.status(201).json(song);
    } catch (err) {
        // Normalisation errors are the user's to fix; anything else is ours.
        const isValidation = /required|empty|strings|score|tuning|tracks/i.test(err.message);
        if (!isValidation) console.error(err);
        res.status(isValidation ? 400 : 500).json({
            error: isValidation ? err.message : 'Failed to save song',
        });
    }
});

/** Deletes an uploaded score file; basename() keeps a crafted name inside scoresDir. */
function removeScoreFile(file) {
    if (!file) return;
    fs.rm(path.join(scoresDir, path.basename(file)), { force: true }, () => {});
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

/** Tells a browser whether the token it keeps is an admin's (the /admin page asks). */
app.get('/api/admin', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ admin: isAdmin(req) });
});

/** Marks a song that waits for review as checked. Admin only. */
app.post('/api/songs/:id/approve', (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Approving songs needs the admin token' });
    const id = Number(req.params.id);
    if (isStarter(id)) return res.status(403).json({ error: 'Starter songs cannot be changed' });
    try {
        const songs = readSongs();
        const song = songs.find((s) => s.id === id);
        if (!song) return res.status(404).json({ error: 'Song not found' });
        if (song.status === 'needs-score') return res.status(409).json({ error: 'Add a tab before approving this song' });
        song.status = 'approved';
        writeSongs(songs);
        res.json(song);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to approve song' });
    }
});

/**
 * Attaches the Guitar Pro file of a song that has no score yet. Replacing a
 * score that is already there needs the admin token.
 *
 * multipart/form-data with a single `score` file - the same extension and
 * size limits as a new upload. The song becomes playable; a previously
 * uploaded file is removed so replacements don't pile up.
 */
app.post('/api/songs/:id/score', upload.single('score'), (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'No score file uploaded (field "score")' });

        const songs = readSongs();
        const song = songs.find((s) => s.id === Number(req.params.id));
        if (!song) {
            removeScoreFile(req.file.filename);
            return res.status(isStarter(Number(req.params.id)) ? 403 : 404).json({
                error: isStarter(Number(req.params.id)) ? 'Starter songs cannot be changed' : 'Song not found',
            });
        }
        const hasScore = song.source && song.source.format && song.source.format !== 'none';
        if (hasScore && !isAdmin(req)) {
            removeScoreFile(req.file.filename);
            return res.status(403).json({ error: 'This song already has a tab; only an admin can replace it' });
        }

        const previous = song.source && song.source.format === 'gp' ? song.source.file : null;

        song.source = { format: 'gp', file: req.file.filename };
        // A visitor's tab waits for review like a new song; an admin's is live.
        song.status = isAdmin(req) ? 'approved' : 'pending';
        const kinds = cleanKinds(req.body && req.body.kinds);
        if (kinds) song.kinds = kinds;
        else delete song.kinds;
        delete song.tab;
        writeSongs(songs);

        if (previous && previous !== req.file.filename) removeScoreFile(previous);

        res.json(song);
    } catch (err) {
        console.error(err);
        if (req.file) removeScoreFile(req.file.filename);
        res.status(500).json({ error: 'Failed to attach score' });
    }
});

/** Removes a song and, if it owned an uploaded score, that file too. Admin only. */
app.delete('/api/songs/:id', (req, res) => {
    if (!isAdmin(req)) {
        return res.status(403).json({ error: 'Deleting songs needs the admin token' });
    }
    if (isStarter(Number(req.params.id))) return res.status(403).json({ error: 'Starter songs cannot be changed' });
    try {
        const songs = readSongs();
        const index = songs.findIndex((s) => s.id === Number(req.params.id));
        if (index === -1) return res.status(404).json({ error: 'Song not found' });

        const [removed] = songs.splice(index, 1);
        writeSongs(songs);

        if (removed.source && removed.source.format === 'gp') {
            removeScoreFile(removed.source.file);
        }

        res.json({ deleted: removed.id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to delete song' });
    }
});

/* ------------------------------------------------------------------ *
 * Pages (server-rendered, see site/render.js)
 * ------------------------------------------------------------------ */

let site = null;

/** Wraps an async page handler: HTML, never cached by the browser as-is. */
function pageRoute(render) {
    return async (req, res, next) => {
        try {
            const html = await render(req, res);
            if (html === undefined) return; // the handler answered (redirect)
            if (html === null) return next();
            res.set('Cache-Control', 'no-cache').type('html').send(html);
        } catch (err) {
            next(err);
        }
    };
}

app.get('/index.html', (req, res) => res.redirect(301, '/'));
app.get('/', pageRoute((req) => site.renderHome(req)));

app.get('/tab/:slug', pageRoute((req, res) => {
    const id = site.slug.songIdFromPath(`/tab/${req.params.slug}`);
    const song = id !== null && listSongs().find((s) => s.id === id);
    if (!song) return null;
    // One address per song: old or mistyped words redirect to the real one.
    const canonical = site.slug.songPath(song);
    if (req.path !== canonical) {
        res.redirect(301, canonical);
        return undefined;
    }
    return site.renderSong(req, song);
}));

app.get('/artist/:slug', pageRoute((req) => site.renderHome(req, { artist: req.params.slug })));
app.get('/how-to-read-tabs', pageRoute((req) => site.renderGuide(req)));
app.get('/admin', pageRoute((req) => site.renderAdmin(req)));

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

// Multer rejections (bad extension, oversized file) arrive here.
app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError || /Unsupported score format/.test(err.message)) {
        return res.status(400).json({ error: err.message });
    }
    console.error(err);
    if (req.path.startsWith('/api/')) return res.status(500).json({ error: 'Server error' });
    res.status(500).type('text').send('Server error');
});

createSite({ publicDir, scoresDir, buildId, listSongs })
    .then((created) => {
        site = created;
        app.listen(PORT, () => {
            console.log(`GITARPLK is running on http://localhost:${PORT}`);
        });
    })
    .catch((err) => {
        console.error('Could not start GITARPLK', err);
        process.exit(1);
    });
