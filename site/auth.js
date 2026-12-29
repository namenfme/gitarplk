/**
 * Who may check, replace and delete songs. There are two ways to be an admin:
 *
 *   a person   signs in with a name and a password on a page whose address is
 *              not written anywhere on the site or in this repository, and
 *              gets a cookie for 30 days (a session);
 *   a device   sends its own token with every request, as "Authorization:
 *              Bearer <token>" (made by scripts/admin-token.mjs). The token
 *              is also taken on the sign-in page in place of the password.
 *
 * The name, the scrypt hash of the password, the address of the page and the
 * sessions live in data/admin.json, which exists only on the server. This
 * repository is public: from a hash in it, a password could be guessed at
 * leisure. scripts/admin-login.mjs sets all of them over HTTPS.
 */

const crypto = require('crypto');
const fs = require('fs');
const { promisify } = require('util');
const { Limiter, UserError } = require('./guard');

const scrypt = promisify(crypto.scrypt);
const COST = { N: 2 ** 15, r: 8, p: 3 }; // 32 MB and about 0.2 s for every guess
const SESSION_DAYS = 30;
const MAX_SESSIONS = 20;
const MIN_PASSWORD = 10;
const TAKEN = new Set(['how-to-read-tabs', 'scores', 'engine', 'samples']); // addresses the site uses itself

const sha256 = (value) => crypto.createHash('sha256').update(value).digest();
const same = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));
const plain = (password) => String(password).normalize('NFKC');

/**
 * @param {object} options
 * @param {string} options.file        data/admin.json
 * @param {string} options.tokensFile  config/admin-tokens.json: hashes of device tokens
 * @param {string} [options.extraToken]  one more device token (ADMIN_TOKEN)
 */
function createAuth({ file, tokensFile, extraToken = '' }) {
    const devices = readDeviceHashes(tokensFile);
    if (extraToken) devices.push(sha256(extraToken));
    const state = { login: null, page: '', sessions: [], ...readJson(file) };

    // Only failures count. Five guesses for one visitor; and for everybody
    // together a number that no list of passwords gets through.
    const guesses = { visitor: new Limiter({ max: 5, minutes: 15 }), all: new Limiter({ max: 40, minutes: 15 }) };

    function save() {
        // Through a second file, so a crash cannot leave half of it behind.
        fs.writeFileSync(`${file}.new`, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
        fs.renameSync(`${file}.new`, file);
    }

    /* ---------------- Devices ---------------- */

    function isDeviceToken(token) {
        const digest = sha256(token);
        let known = false;
        for (const hash of devices) known = crypto.timingSafeEqual(digest, hash) || known;
        return known;
    }

    /* ---------------- Sessions ---------------- */

    // The __Host- prefix makes browsers refuse the cookie unless it is Secure
    // and ours alone. Without HTTPS (on a laptop) it would not be stored.
    const cookieName = (req) => (req.secure ? '__Host-gitarplk' : 'gitarplk');

    function setCookie(req, res, value, seconds) {
        res.append('Set-Cookie', `${cookieName(req)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${req.secure ? '; Secure' : ''}`);
    }

    function sessionOf(req) {
        const name = `${cookieName(req)}=`;
        const cookie = String(req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(name));
        if (!cookie) return null;
        const id = sha256(cookie.slice(name.length)).toString('hex');
        return state.sessions.find((s) => s.id === id && s.expires > Date.now()) || null;
    }

    function openSession(req, res) {
        const token = crypto.randomBytes(32).toString('base64url');
        const expires = Date.now() + SESSION_DAYS * 24 * 3600 * 1000;
        const alive = state.sessions.filter((s) => s.expires > Date.now()).slice(1 - MAX_SESSIONS);
        state.sessions = [...alive, { id: sha256(token).toString('hex'), expires }];
        save();
        setCookie(req, res, token, SESSION_DAYS * 24 * 3600);
    }

    /** Ends the session of this browser, or every session there is. */
    function signOut(req, res, { everywhere = false } = {}) {
        const session = sessionOf(req);
        state.sessions = everywhere ? [] : state.sessions.filter((s) => s !== session);
        save();
        setCookie(req, res, '', 0);
    }

    /**
     * 'device', 'session' or '' for everybody else. A cookie travels with
     * every request a browser makes, whichever site asked for it, so on its
     * own it may only read; to change something the request also needs a
     * header that other sites cannot add.
     */
    function adminOf(req) {
        const bearer = /^Bearer\s+(\S{1,512})$/i.exec(String(req.get('authorization') || ''));
        if (bearer) return isDeviceToken(bearer[1]) ? 'device' : '';
        const reads = req.method === 'GET' || req.method === 'HEAD';
        return (reads || req.get('x-gitarplk')) && sessionOf(req) ? 'session' : '';
    }

    /* ---------------- Name and password ---------------- */

    let turn = Promise.resolve();
    /** One at a time: a burst of guesses must not take all the memory. */
    function hash(password, salt, cost) {
        const run = () => scrypt(plain(password), Buffer.from(salt, 'base64'), 32, { ...cost, maxmem: 64 * 1024 * 1024 });
        const result = turn.then(run);
        turn = result.catch(() => {});
        return result;
    }

    async function matches(name, password) {
        const { login } = state;
        if (!login) return false;
        // The name is compared only after the slow part: a wrong name and a
        // wrong password take the same time and get the same answer.
        const given = await hash(password, login.salt, login.cost);
        return crypto.timingSafeEqual(given, Buffer.from(login.hash, 'base64')) && same(name.toLowerCase(), login.name.toLowerCase());
    }

    /** Runs `check` unless there were too many wrong guesses; counts this one if it is wrong. */
    async function guarded(visitor, check) {
        const wait = Math.max(guesses.visitor.wait(visitor), guesses.all.wait('all'));
        if (wait) throw new UserError(`Too many attempts. Try again in ${Math.ceil(wait / 60)} min.`, 429, wait);
        // Counted before the answer is known, or many could be tried at once.
        guesses.visitor.add(visitor);
        guesses.all.add('all');
        const right = await check();
        if (!right) return false;
        guesses.visitor.undo(visitor, true);
        guesses.all.undo('all');
        return true;
    }

    async function signIn(req, res, visitor) {
        const { name, password } = req.body || {};
        if (typeof name !== 'string' || typeof password !== 'string' || password.length > 512) throw new UserError('Fill in the name and the password');
        // A device token has 256 random bits: nobody guesses it, so it works
        // even while somebody else's guesses keep the password locked.
        const right = isDeviceToken(password.trim()) || (await guarded(visitor, () => matches(name.trim(), password)));
        if (!right) throw new UserError('The name or the password is wrong', 401);
        openSession(req, res);
    }

    /** Sets the name, the password and the address of the page; ends all sessions. */
    async function setLogin(req, res, visitor) {
        const by = adminOf(req);
        if (!by) throw new UserError('Only an admin can do this', 403);
        const { name = state.login && state.login.name, password, current, page = state.page || `door-${randomWord(6)}` } = req.body || {};
        if (typeof name !== 'string' || !name.trim() || name.length > 60) throw new UserError('Fill in the name');
        if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > 200) throw new UserError(`The password needs at least ${MIN_PASSWORD} characters`);
        if (typeof page !== 'string' || !/^[a-z0-9][a-z0-9-]{5,59}$/.test(page) || TAKEN.has(page)) throw new UserError('The address of the page needs 6 to 60 small letters, digits and hyphens');
        // Somebody at an unlocked computer must not be able to take the site over.
        if (by === 'session' && !(await guarded(visitor, () => matches(state.login.name, String(current || ''))))) throw new UserError('The current password is wrong', 401);
        const salt = crypto.randomBytes(16).toString('base64');
        const login = { name: name.trim(), salt, cost: COST, hash: (await hash(password, salt, COST)).toString('base64') };
        Object.assign(state, { login, page, sessions: [] });
        save();
        if (by === 'session') openSession(req, res);
        return { name: login.name, page };
    }

    return {
        adminOf,
        signIn,
        signOut,
        setLogin,
        name: () => (state.login ? state.login.name : ''),
        isSignInPage: (word) => Boolean(state.login && state.page) && same(word, state.page),
    };
}

/** Without letters that look like others: easy to copy by hand. */
function randomWord(length) {
    const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
    return Array.from({ length }, () => letters[crypto.randomInt(letters.length)]).join('');
}

function readJson(file) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
        if (err.code !== 'ENOENT') console.warn(`Could not read ${file}: ${err.message}`);
        return {};
    }
}

function readDeviceHashes(file) {
    const { tokens = [] } = readJson(file);
    return tokens
        .map((t) => String((t && t.sha256) || '').toLowerCase())
        .filter((hash) => /^[0-9a-f]{64}$/.test(hash))
        .map((hash) => Buffer.from(hash, 'hex'));
}

module.exports = { createAuth };
