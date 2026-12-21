/**
 * Readable URLs for songs and artists. Shared by the browser (links in the
 * song list, history.pushState) and server.js (routing, canonical URLs,
 * sitemap), so both always agree.
 *
 *   /tab/12-alice-in-chains-would     a song: id first, words for people
 *   /artist/alice-in-chains           an artist's songs
 */

const CYRILLIC = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', є: 'ye', і: 'i', ї: 'yi', ґ: 'g',
};

/** "Für Elise (Ludwig van Beethoven)" → "fur-elise-ludwig-van-beethoven" */
export function slugify(text, fallback = 'song') {
  const latin = String(text ?? '')
    .toLowerCase()
    .replace(/[а-яёєіїґ]/g, (ch) => CYRILLIC[ch] ?? '')
    .replace(/ß/g, 'ss')
    .replace(/[æ]/g, 'ae')
    .replace(/[ø]/g, 'o')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return latin.slice(0, 80).replace(/-+$/, '') || fallback;
}

export function songPath(song) {
  return `/tab/${song.id}-${slugify(`${song.artist} ${song.title}`)}`;
}

export function artistPath(artist) {
  return `/artist/${slugify(artist, 'artist')}`;
}

/** The song id in a /tab/<id>-<words> path, or null. */
export function songIdFromPath(pathname) {
  const match = /^\/tab\/(\d+)(?:-[a-z0-9-]*)?\/?$/.exec(pathname);
  return match ? Number(match[1]) : null;
}
