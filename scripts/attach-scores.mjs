/**
 * Bulk-attaches Guitar Pro files from a local folder to songs in
 * data/songs.json.
 *
 * Run with: npm run attach -- <folder> [--dry-run] [--force]
 *
 *   --dry-run   only print what would happen; nothing is copied or written
 *   --force     also replace scores on songs that already own an uploaded file
 *
 * Files are matched to songs by name. Two sources of a name are tried:
 *   1. the filename, expected as "Artist - Title.gp5" (a bare "Title.gp5" is
 *      matched on title alone)
 *   2. the title/artist stored inside the file, read with alphaTab's
 *      ScoreLoader - this also proves the file is parseable before it is
 *      attached
 * Comparison ignores case, punctuation, accents, extra spaces and the usual
 * download-site decorations: "(ver 2)", "by someone", "[tab]", "(live)".
 *
 * A matched file is copied into data/scores/ under a generated name (the same
 * scheme multer uses for browser uploads) and the song is set to
 * source = { format: 'gp', file }, status = 'approved'. The original files are
 * never modified or moved.
 *
 * No tablature ships with this repo: point this at files you have obtained
 * yourself.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as alphaTab from '@coderline/alphatab';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const songsPath = path.join(root, 'data', 'songs.json');
const scoresDir = path.join(root, 'data', 'scores');

const EXTENSIONS = new Set(['.gp', '.gp3', '.gp4', '.gp5', '.gpx']);

// An unreadable file is reported below; alphaTab's own stack trace is noise.
alphaTab.Logger.logLevel = alphaTab.LogLevel.None;

/* ------------------------------------------------------------------ *
 * Arguments
 * ------------------------------------------------------------------ */

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const force = args.includes('--force');
const folder = args.find((a) => !a.startsWith('--'));

if (!folder) {
  console.error('Usage: npm run attach -- <folder> [--dry-run] [--force]');
  process.exit(1);
}
const sourceDir = path.resolve(folder);
if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
  console.error(`Not a folder: ${sourceDir}`);
  process.exit(1);
}

/* ------------------------------------------------------------------ *
 * Name normalisation
 * ------------------------------------------------------------------ */

/** Reduces a title or artist to a comparable key. */
function normalize(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // accents
    .toLowerCase()
    .replace(/[‘’“”`]/g, "'")
    .replace(/\[[^\]]*\]/g, ' ') // [tab], [Guitar Pro]
    .replace(/\((?:ver(?:sion)?\.?\s*\d+[^)]*|live[^)]*|official[^)]*|guitar pro[^)]*|tab[^)]*|by [^)]*)\)/g, ' ')
    .replace(/\bver(?:sion)?\.?\s*\d+\b.*$/, ' ') // trailing "ver 2 ..."
    .replace(/\s+by\s+\S.*$/, ' ') // trailing "by someone"
    .replace(/&/g, ' and ')
    .replace(/'/g, '') // don't, i'm -> dont, im
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^the\s+/, '')
    .trim();
}

/** Same key with every parenthetical dropped: "Street Spirit (Fade Out)" -> "street spirit". */
function loose(text) {
  return normalize(String(text || '').replace(/\([^)]*\)/g, ' '));
}

/**
 * Name guesses from a filename, most likely first:
 * "Artist - Title (ver 2)", then "Artist-Title", then a bare title.
 */
function parseFilename(file) {
  const base = path.basename(file, path.extname(file)).replace(/_/g, ' ');
  const guesses = [];
  const spaced = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (spaced) guesses.push({ artist: spaced[1], title: spaced[2] });
  const tight = base.match(/^([^-]+)-(.+)$/);
  if (tight) guesses.push({ artist: tight[1], title: tight[2] });
  guesses.push({ artist: '', title: base });
  return guesses;
}

/** Title/artist from inside the file, or null if alphaTab cannot parse it. */
function readMetadata(buffer) {
  try {
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
      new Uint8Array(buffer),
      new alphaTab.Settings()
    );
    return { title: score.title || '', artist: score.artist || '' };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * Matching
 * ------------------------------------------------------------------ */

const songs = JSON.parse(fs.readFileSync(songsPath, 'utf8'));
const indexed = songs.map((song) => ({
  song,
  title: normalize(song.title),
  looseTitle: loose(song.title),
  artist: normalize(song.artist),
}));

/**
 * Songs matching a { title, artist } guess. The title must match after
 * normalisation (strictly, or with parentheticals dropped when `isLoose`);
 * the artist, when the guess has one, must match too.
 */
function candidatesFor(guess, isLoose) {
  const title = isLoose ? loose(guess.title) : normalize(guess.title);
  const artist = normalize(guess.artist);
  if (!title) return [];
  return indexed
    .filter((e) => (isLoose ? e.looseTitle : e.title) === title)
    .filter((e) => !artist || e.artist === artist)
    .map((e) => e.song);
}

/**
 * Tries the filename guesses, then the file's own metadata - strict pass
 * first, loose pass second. The first guess that names exactly one song wins.
 */
function match(file, meta) {
  const guesses = parseFilename(file);
  if (meta.title) {
    guesses.push(meta);
    // A bare-title filename may still carry its artist in the metadata.
    if (meta.artist) guesses.push({ artist: meta.artist, title: guesses.at(-2).title });
  }

  let ambiguous = null;
  for (const isLoose of [false, true]) {
    for (const guess of guesses) {
      const found = candidatesFor(guess, isLoose);
      if (found.length === 1) return { song: found[0] };
      if (found.length > 1 && !ambiguous) ambiguous = found;
    }
  }
  return ambiguous ? { ambiguous } : {};
}

/* ------------------------------------------------------------------ *
 * Run
 * ------------------------------------------------------------------ */

const ownsUploadedScore = (song) =>
  song.source && song.source.format === 'gp' && Boolean(song.source.file);

const generatedName = (ext) =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;

const report = { attached: [], replaced: [], unmatched: [], ambiguous: [], skipped: [], unreadable: [] };
const claimed = new Map(); // song id -> file that already claimed it this run

const files = fs
  .readdirSync(sourceDir)
  .filter((f) => EXTENSIONS.has(path.extname(f).toLowerCase()))
  .sort();

if (!dryRun) fs.mkdirSync(scoresDir, { recursive: true });

for (const file of files) {
  const buffer = fs.readFileSync(path.join(sourceDir, file));
  const meta = readMetadata(buffer);

  if (!meta) {
    report.unreadable.push(file);
    continue;
  }

  const result = match(file, meta);

  if (result.ambiguous) {
    report.ambiguous.push(
      `${file}  ->  ${result.ambiguous.map((s) => `#${s.id} ${s.artist} - ${s.title}`).join(' | ')}`
    );
    continue;
  }
  if (!result.song) {
    const inside = meta.title ? ` (file says: ${meta.artist || '?'} - ${meta.title})` : '';
    report.unmatched.push(`${file}${inside}`);
    continue;
  }

  const song = result.song;
  const label = `${file}  ->  #${song.id} ${song.artist} - ${song.title}`;

  if (claimed.has(song.id)) {
    report.skipped.push(`${label}  (already matched by ${claimed.get(song.id)})`);
    continue;
  }
  const hadScore = ownsUploadedScore(song);
  if (hadScore && !force) {
    report.skipped.push(`${label}  (already has ${song.source.file}; use --force to replace)`);
    continue;
  }
  claimed.set(song.id, file);

  if (!dryRun) {
    const name = generatedName(path.extname(file).toLowerCase());
    fs.copyFileSync(path.join(sourceDir, file), path.join(scoresDir, name));
    if (hadScore) {
      fs.rmSync(path.join(scoresDir, path.basename(song.source.file)), { force: true });
    }
    song.source = { format: 'gp', file: name };
    song.status = 'approved';
    delete song.tab;
  }

  (hadScore ? report.replaced : report.attached).push(label);
}

if (!dryRun && (report.attached.length || report.replaced.length)) {
  fs.writeFileSync(songsPath, `${JSON.stringify(songs, null, 2)}\n`);
}

/* ------------------------------------------------------------------ */

const section = (title, items) => {
  console.log(`\n${title} (${items.length})`);
  items.forEach((line) => console.log(`  ${line}`));
};

console.log(
  `${dryRun ? '[dry run] ' : ''}${files.length} Guitar Pro file(s) in ${sourceDir}`
);
section(dryRun ? 'Would attach' : 'Attached', report.attached);
if (report.replaced.length) section(dryRun ? 'Would replace' : 'Replaced', report.replaced);
section('No matching song', report.unmatched);
section('Several candidate songs', report.ambiguous);
section('Skipped', report.skipped);
if (report.unreadable.length) section('Unreadable (not a valid Guitar Pro file)', report.unreadable);
if (dryRun) console.log('\nDry run: nothing was copied and data/songs.json was not changed.');
