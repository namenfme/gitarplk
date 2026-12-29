/**
 * Low-level readers shared by the score parsers: a little-endian byte
 * reader, an MSB-first bit reader (GPX compression), a minimal ZIP reader
 * (GP7 .gp files) and a small XML parser (GPIF). No dependencies; works in
 * browsers and in Node 18+ (both have DecompressionStream and TextDecoder).
 */

export class ParseError extends Error {}

export class ByteReader {
  /** @param {Uint8Array} bytes */
  constructor(bytes) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = 0;
  }

  get remaining() {
    return this.bytes.length - this.pos;
  }

  _need(n) {
    if (this.pos + n > this.bytes.length) {
      throw new ParseError(`Unexpected end of file at byte ${this.pos} (needed ${n} more)`);
    }
  }

  skip(n) {
    this._need(n);
    this.pos += n;
  }

  u8() {
    this._need(1);
    return this.bytes[this.pos++];
  }

  i8() {
    this._need(1);
    return this.view.getInt8(this.pos++);
  }

  bool() {
    return this.u8() !== 0;
  }

  i16() {
    this._need(2);
    const v = this.view.getInt16(this.pos, true);
    this.pos += 2;
    return v;
  }

  i32() {
    this._need(4);
    const v = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }

  f64be() {
    this._need(8);
    const v = this.view.getFloat64(this.pos, false);
    this.pos += 8;
    return v;
  }

  raw(n) {
    this._need(n);
    const out = this.bytes.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }

  /** `n` bytes decoded as text, trailing NULs dropped. */
  text(n) {
    return decodeText(this.raw(n));
  }
}

/**
 * Guitar Pro files predate UTF-8 and store Windows-1252 text (or a local code
 * page). Valid UTF-8 is used when it decodes cleanly, else Latin-1.
 */
export function decodeText(bytes) {
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  const slice = bytes.subarray(0, end);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(slice);
  } catch {
    try {
      return new TextDecoder('windows-1252').decode(slice);
    } catch {
      return String.fromCharCode(...slice);
    }
  }
}

/** Reads bits most-significant first, as GPX's BCFZ compression needs. */
export class BitReader {
  constructor(bytes, pos = 0) {
    this.bytes = bytes;
    this.pos = pos; // byte position
    this.bit = 8; // bits consumed of current byte (8 = need next)
    this.current = 0;
  }

  readBit() {
    if (this.bit >= 8) {
      if (this.pos >= this.bytes.length) throw new ParseError('end of compressed stream');
      this.current = this.bytes[this.pos++];
      this.bit = 0;
    }
    const value = (this.current >> (7 - this.bit)) & 1;
    this.bit++;
    return value;
  }

  readBits(count) {
    let value = 0;
    for (let i = 0; i < count; i++) value = (value << 1) | this.readBit();
    return value;
  }

  readBitsReversed(count) {
    let value = 0;
    for (let i = 0; i < count; i++) value |= this.readBit() << i;
    return value;
  }
}

/* ------------------------------------------------------------------ *
 * ZIP
 * ------------------------------------------------------------------ */

/**
 * Lists and extracts entries of a ZIP archive via its central directory.
 * Supports stored (0) and deflated (8) entries.
 * @returns {Promise<Map<string, Uint8Array>>}
 */
export async function readZip(bytes, filter = () => true) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ParseError('Not a ZIP archive (no end-of-central-directory record)');

  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const files = new Map();

  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new ParseError('Corrupt ZIP central directory');
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = decodeText(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    if (!filter(name) || files.has(name)) continue; // the same name twice: unpack it once
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const data = bytes.subarray(start, start + compressedSize);

    if (method === 0) files.set(name, data);
    else if (method === 8) files.set(name, await inflateRaw(data));
    else throw new ParseError(`Unsupported ZIP compression method ${method}`);
  }
  return files;
}

/** Unpacks a deflate stream; refuses files that swell beyond any real score. */
export async function inflateRaw(data, limit = 64 * 1024 * 1024) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw new ParseError('The file is too large when unpacked');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * XML
 * ------------------------------------------------------------------ */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function unescapeXml(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

/**
 * Parses XML into { name, attrs, children, text } nodes. Enough for GPIF:
 * elements, attributes, text, CDATA; skips comments, PIs and doctype. One of
 * those without an end takes the rest of the file with it: were it skipped as
 * text, a file full of them would be read to its end once for each.
 */
export function parseXml(source) {
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<!--[\s\S]*?(?:-->|$)|<\?[\s\S]*?(?:\?>|$)|<!DOCTYPE[^>]*(?:>|$)|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  const attrRe = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(source))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) {
      top.text += m[1];
    } else if (m[2] !== undefined) {
      if (stack.length > 1) stack.pop();
    } else if (m[3] !== undefined) {
      const node = { name: m[3], attrs: {}, children: [], text: '' };
      let a;
      attrRe.lastIndex = 0;
      while ((a = attrRe.exec(m[4]))) node.attrs[a[1]] = unescapeXml(a[2] ?? a[3] ?? '');
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined) {
      if (m[6].trim()) top.text += unescapeXml(m[6]);
    }
  }
  return root;
}

/** First child element with this name. */
export function child(node, name) {
  return node && node.children ? node.children.find((c) => c.name === name) || null : null;
}

export function children(node, name) {
  return node && node.children ? node.children.filter((c) => c.name === name) : [];
}

/** Text of a descendant path like 'Properties/Property' (first match per step). */
export function textAt(node, path) {
  let cur = node;
  for (const part of path.split('/')) {
    cur = child(cur, part);
    if (!cur) return '';
  }
  return cur.text.trim();
}
