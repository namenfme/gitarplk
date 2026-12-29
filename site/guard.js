/**
 * What stands between the open internet and the rest of the server: what a
 * browser may do with our pages, who a request comes from, and how often one
 * visitor may ask for something that costs us.
 */

const crypto = require('crypto');
const net = require('net');

/** A refusal the visitor can do something about: shown to them as it is. */
class UserError extends Error {
    constructor(message, status = 400, retryAfter = 0) {
        super(message);
        this.status = status;
        this.retryAfter = retryAfter; // seconds
    }
}

/* ------------------------------------------------------------------ *
 * Content Security Policy
 * ------------------------------------------------------------------ */

/**
 * Pages run only the site's own files and the inline script of the layout,
 * which is allowed by its hash. Even if somebody's song name got into a page
 * as HTML, a script in it would not start, and no other site can show our
 * pages in a frame.
 */
function pagePolicy(layout) {
    const inline = [...layout.matchAll(/<script>([\s\S]*?)<\/script>/g)]
        .map(([, code]) => `'sha256-${crypto.createHash('sha256').update(code).digest('base64')}'`);
    return [
        "default-src 'self'",
        `script-src 'self' ${inline.join(' ')}`.trim(),
        "img-src 'self' data:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ');
}

/** For what is not a page: data and other people's files. */
const FILE_POLICY = "default-src 'none'; frame-ancestors 'none'; sandbox";

function securityHeaders(layout) {
    const headers = {
        'Content-Security-Policy': pagePolicy(layout),
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
        'Cross-Origin-Opener-Policy': 'same-origin',
    };
    return (req, res, next) => {
        res.set(headers);
        if (/^\/(api|scores)\//.test(req.path)) res.set('Content-Security-Policy', FILE_POLICY);
        next();
    };
}

/* ------------------------------------------------------------------ *
 * Limits
 * ------------------------------------------------------------------ */

/**
 * The address a request comes from, as the key of its limits. Cloudflare
 * names the visitor in CF-Connecting-IP; without it the last address in
 * X-Forwarded-For is the one our own proxy saw. The addresses before it are
 * whatever the visitor claims. Somebody who finds a way around Cloudflare can
 * claim any address, so everything that matters also has a limit for all
 * visitors together.
 */
function visitorOf(req) {
    const forwarded = String(req.get('x-forwarded-for') || '').split(',').pop().trim();
    const address = [req.get('cf-connecting-ip'), forwarded, req.socket.remoteAddress].find((a) => a && net.isIP(a)) || 'unknown';
    if (!net.isIPv6(address)) return address;
    const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    return v4 ? v4[1] : network(address);
}

/** One home or server owns a whole /64 of IPv6 addresses: 2001:db8:0:1::/64. */
function network(address) {
    const [head, tail = ''] = address.split('%')[0].split('::');
    const groups = (part) => part.split(':').filter(Boolean);
    const [left, right] = [groups(head), groups(tail)];
    const zeros = address.includes('::') ? new Array(Math.max(0, 8 - left.length - right.length)).fill('0') : [];
    return `${[...left, ...zeros, ...right].slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

/** Counts events per key in a sliding window. */
class Limiter {
    constructor({ max, minutes }) {
        this.max = max;
        this.window = minutes * 60 * 1000;
        this.events = new Map();
    }

    /** Seconds until `key` may do it again; 0 when it may now. */
    wait(key, now = Date.now()) {
        const times = (this.events.get(key) || []).filter((t) => t > now - this.window);
        if (times.length) this.events.set(key, times);
        else this.events.delete(key);
        return times.length < this.max ? 0 : Math.ceil((times[0] + this.window - now) / 1000);
    }

    add(key, now = Date.now()) {
        if (this.events.size > 10000) for (const old of this.events.keys()) this.wait(old, now);
        this.events.set(key, [...(this.events.get(key) || []), now]);
    }

    /** Takes back the last event of `key`, or all of them. */
    undo(key, all = false) {
        const times = all ? [] : (this.events.get(key) || []).slice(0, -1);
        if (times.length) this.events.set(key, times);
        else this.events.delete(key);
    }
}

module.exports = { Limiter, UserError, securityHeaders, visitorOf };
