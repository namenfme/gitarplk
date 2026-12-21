/**
 * Server-rendered pages, so search engines see real text and every song has
 * its own address:
 *
 *   /                         home: what the site is, songs ready to play, artists
 *   /tab/<id>-<words>         a song: title, parts, rig and a text version of the tab
 *   /artist/<words>           an artist's songs
 *   /how-to-read-tabs         a guide to reading tab and drum notation
 *   /sitemap.xml, /robots.txt
 *
 * The same page then boots the player (public/app.js), which takes over the
 * song list and score without reloading. Text helpers (titles, descriptions,
 * the "About this tab" block, slugs) are ES modules in public/js shared with
 * the browser; they are imported here once at start-up.
 */

const fs = require('fs');
const path = require('path');

const TEMPLATE_DIR = __dirname;
const MODEL_CACHE_SIZE = 40;

/**
 * @param {object} options
 * @param {string} options.publicDir
 * @param {string} options.scoresDir
 * @param {string} options.buildId  version segment of /v/<buildId>/ code URLs
 * @param {() => object[]} options.listSongs  every song record, starter songs included
 */
async function createSite({ publicDir, scoresDir, buildId, listSongs }) {
  const load = (rel) => import(path.join(publicDir, rel));
  const [slug, page, model, parser, instruments] = await Promise.all([
    load('js/slug.js'),
    load('js/song-page.js'),
    load('engine/model.js'),
    load('engine/parser-gp.js'),
    load('engine/instruments.js'),
  ]);
  const { escapeHtml: e, hasPlayableScore } = page;
  const { defaultTrack } = await load('engine/player.js');

  const templates = {
    app: versioned(fs.readFileSync(path.join(TEMPLATE_DIR, 'app.html'), 'utf8'), buildId),
    page: versioned(fs.readFileSync(path.join(TEMPLATE_DIR, 'page.html'), 'utf8'), buildId),
    guide: fs.readFileSync(path.join(TEMPLATE_DIR, 'guide.html'), 'utf8'),
  };

  /* ---------------- Song models (for the text tab and descriptions) ---------------- */

  const models = new Map(); // cache key → Promise<model|null>
  function songModel(song) {
    const source = song.source || {};
    let key = null;
    let read = null;
    if (source.format === 'gp' && source.file) {
      key = `gp:${source.file}`;
      read = async () => parser.parseGuitarPro(new Uint8Array(await fs.promises.readFile(path.join(scoresDir, path.basename(source.file)))));
    } else if (source.format === 'gplk' && source.url) {
      key = `url:${source.url}`;
      read = async () => model.deserializeSong(JSON.parse(await fs.promises.readFile(path.join(publicDir, source.url.replace(/^\/+/, '')), 'utf8')));
    } else if (source.format === 'gplk' && source.data) {
      key = `gplk:${song.id}:${JSON.stringify(source.data).length}`;
      read = async () => model.deserializeSong(source.data);
    }
    if (!key) return Promise.resolve(null);
    if (!models.has(key)) {
      if (models.size >= MODEL_CACHE_SIZE) models.delete(models.keys().next().value);
      models.set(
        key,
        read().catch((error) => {
          console.warn(`Could not read the score of song ${song.id}: ${error.message}`);
          return null;
        })
      );
    }
    return models.get(key);
  }

  /* ---------------- Shared pieces ---------------- */

  function baseUrl(req) {
    if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '');
    // A proxy that passes its own upstream as Host names the public one here.
    const host = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    return `${req.protocol}://${host}`;
  }

  function headTags(req, { path: pagePath, title, description, index = true, type = 'website', jsonLd = [] }) {
    const base = baseUrl(req);
    const url = base + pagePath;
    const tags = [
      `<link rel="canonical" href="${e(url)}">`,
      `<meta name="robots" content="${index ? 'index, follow, max-image-preview:large' : 'noindex, follow'}">`,
      `<meta property="og:site_name" content="GITARPLK">`,
      `<meta property="og:type" content="${type}">`,
      `<meta property="og:title" content="${e(title)}">`,
      `<meta property="og:description" content="${e(description)}">`,
      `<meta property="og:url" content="${e(url)}">`,
      `<meta property="og:image" content="${e(base)}/og-image.png">`,
      `<meta name="twitter:card" content="summary_large_image">`,
    ];
    if (process.env.GOOGLE_SITE_VERIFICATION) tags.push(`<meta name="google-site-verification" content="${e(process.env.GOOGLE_SITE_VERIFICATION)}">`);
    if (process.env.YANDEX_VERIFICATION) tags.push(`<meta name="yandex-verification" content="${e(process.env.YANDEX_VERIFICATION)}">`);
    if (process.env.BING_VERIFICATION) tags.push(`<meta name="msvalidate.01" content="${e(process.env.BING_VERIFICATION)}">`);
    for (const data of jsonLd) tags.push(`<script type="application/ld+json">${jsonForScript(data)}</script>`);
    return tags.map((t) => `    ${t}`).join('\n');
  }

  function footerHtml() {
    const year = new Date().getFullYear();
    return `<footer class="site-footer">
  <div class="site-footer-inner">
    <a class="logo small" href="/"><span class="logo-mark" aria-hidden="true"><svg><use href="#i-pick"/></svg></span><span class="logo-word">GITAR<b>PLK</b></span></a>
    <nav aria-label="Footer">
      <a href="/">All tabs</a>
      <a href="/how-to-read-tabs">How to read tabs</a>
      <a href="/#add">Add a song</a>
      <a href="/sitemap.xml">Sitemap</a>
    </nav>
    <p>Interactive guitar, bass and drum tabs with playback. Tabs are added by users; songs and their rights belong to their authors. © ${year} GITARPLK.</p>
  </div>
</footer>`;
  }

  function songListHtml(songs, activeId = null) {
    return songs.map((song) => listItemHtml(song, song.id === activeId)).join('\n');
  }

  function listItemHtml(song, active) {
    const playable = hasPlayableScore(song);
    return `<li data-song-id="${e(song.id)}"${active ? ' class="active"' : ''}><a class="s-link" href="${e(slug.songPath(song))}">
  <span class="s-info"><span class="s-title">${e(song.title)}</span><span class="s-artist">${e(song.artist)}</span><span class="s-tuning">${e(song.tuning || '')}</span></span>
  <span class="s-tags">${playable ? '<span class="badge-play">Play</span>' : '<span class="badge-needs-score">Needs score</span>'}</span>
</a></li>`;
  }

  function artistsOf(songs) {
    const counts = new Map();
    for (const song of songs) counts.set(song.artist, (counts.get(song.artist) || 0) + 1);
    return [...counts].sort((a, b) => a[0].localeCompare(b[0]));
  }

  function sortSongs(songs) {
    // Playable songs first, then alphabetical by artist and title.
    return songs.slice().sort((a, b) =>
      Number(hasPlayableScore(b)) - Number(hasPlayableScore(a)) ||
      a.artist.localeCompare(b.artist) ||
      a.title.localeCompare(b.title)
    );
  }

  function fill(template, values) {
    return template.replace(/\{\{(\w+)\}\}/g, (_, key) => (key in values ? String(values[key]) : ''));
  }

  const hide = (hidden) => (hidden ? ' hidden' : '');

  /* ---------------- Pages ---------------- */

  async function renderHome(req, { artist = null } = {}) {
    const all = sortSongs(listSongs());
    const songs = artist ? all.filter((s) => slug.slugify(s.artist, 'artist') === artist) : all;
    if (artist && !songs.length) return null;
    const artistName = artist ? songs[0].artist : null;
    const playable = songs.filter(hasPlayableScore);
    const featured = (playable.length ? playable : songs).slice(0, artist ? 60 : 24);
    const artists = artistsOf(all);
    const pagePath = artist ? slug.artistPath(artistName) : '/';

    const title = artist
      ? `${artistName} Tabs: ${songs.length} Song${songs.length === 1 ? '' : 's'} with Playback | GITARPLK`
      : 'GITARPLK: Guitar, Bass & Drum Tabs with Playback';
    const description = artist
      ? `Interactive tabs by ${artistName} on GITARPLK: ${songs.slice(0, 4).map((s) => s.title).join(', ')}${songs.length > 4 ? ' and more' : ''}. Hear every part, slow it down and loop it.`
      : 'Interactive guitar, bass and drum tabs that play back with real instrument sounds. Slow down, loop and practise any part, open Guitar Pro files in your browser and add your own tabs.';
    const index = artist ? playable.length > 0 : true;
    const jsonLd = artist
      ? [breadcrumbs(req, [['Tabs', '/'], [artistName, pagePath]])]
      : [{ '@context': 'https://schema.org', '@type': 'WebSite', name: 'GITARPLK', url: `${baseUrl(req)}/`, description }];

    const kinds = await Promise.all(featured.map(async (song) => song.kinds || page.partKinds(await songModel(song))));
    return fill(templates.app, {
      title: e(title),
      description: e(description),
      head: headTags(req, { path: pagePath, title, description, index, jsonLd }),
      data: jsonForScript({ view: artist ? 'artist' : 'home', artist: artistName }),
      view: artist ? 'artist' : 'home',
      songList: songListHtml(songs),
      homeHidden: '',
      heroTitle: artist ? `${e(artistName)} tabs` : 'Tabs that play back',
      heroLead: artist
        ? `${songs.length} song${songs.length === 1 ? '' : 's'} by ${e(artistName)}${playable.length ? `, ${playable.length} with a playable tab` : ''}. Open one to hear every part, slow it down and loop the hard bits.`
        : 'Guitar, bass and drum tabs with real instrument sounds. Every track plays, the cursor follows the notes, and you can slow down or loop any passage. Open Guitar Pro files right in your browser or write your own part.',
      featuredTitle: playable.length ? (artist ? 'Songs' : 'Ready to play') : 'Songs',
      featuredCount: `${featured.length}${featured.length < songs.length ? ` of ${songs.length}` : ''}`,
      featured: featured.map((song, i) => page.songCardHtml(song, { kinds: kinds[i] })).join('\n'),
      artistCount: `${artists.length}`,
      artistLinks: artists.map(([name, count]) => `<a href="${e(slug.artistPath(name))}"${artist === slug.slugify(name, 'artist') ? ' aria-current="page"' : ''}>${e(name)} <span>${count}</span></a>`).join('\n'),
      footer: footerHtml(),
      songHidden: ' hidden',
      viewportHidden: ' hidden',
      aboutHidden: ' hidden',
      noScoreHidden: ' hidden',
      albumHidden: ' hidden',
      difficultyHidden: ' hidden',
      bpmHidden: ' hidden',
      tuningHidden: ' hidden',
      songTitle: 'Select a song',
      artistUrl: '/',
    });
  }

  async function renderSong(req, song) {
    const songs = sortSongs(listSongs());
    const playable = hasPlayableScore(song);
    const songModelValue = playable ? await songModel(song) : null;
    const title = page.songTitle(song);
    const description = page.songDescription(song, songModelValue);
    const pagePath = slug.songPath(song);
    const show = songModelValue ? defaultTrack(songModelValue) : 0;
    const about = page.aboutHtml(song, songModelValue, show);
    const jsonLd = [
      breadcrumbs(req, [['Tabs', '/'], [song.artist, slug.artistPath(song.artist)], [song.title, pagePath]]),
      {
        '@context': 'https://schema.org',
        '@type': 'MusicComposition',
        name: song.title,
        url: baseUrl(req) + pagePath,
        composer: { '@type': 'MusicGroup', name: song.artist },
        ...(song.album ? { isPartOf: { '@type': 'MusicAlbum', name: song.album } } : {}),
        ...(song.year ? { dateCreated: String(song.year) } : {}),
        ...(songModelValue ? { musicArrangement: { '@type': 'MusicComposition', name: `${song.title} (tab)`, description } } : {}),
      },
    ];
    return fill(templates.app, {
      title: e(title),
      description: e(description),
      head: headTags(req, { path: pagePath, title, description, index: playable && Boolean(songModelValue), type: 'music.song', jsonLd }),
      data: jsonForScript({ view: 'song', songId: song.id }),
      view: 'song',
      songList: songListHtml(songs, song.id),
      homeHidden: ' hidden',
      footer: footerHtml(),
      songHidden: '',
      songTitle: e(song.title),
      songArtist: e(song.artist),
      artistUrl: e(slug.artistPath(song.artist)),
      songAlbum: e(song.album && song.year ? `${song.album}, ${song.year}` : song.album || ''),
      albumHidden: hide(!song.album),
      songDifficulty: e(song.difficulty || ''),
      difficultyHidden: hide(!song.difficulty),
      songBpm: e(song.bpm ? `${song.bpm} BPM` : ''),
      bpmHidden: hide(!song.bpm),
      songTuning: e(song.tuning || ''),
      tuningHidden: hide(!song.tuning),
      viewportHidden: hide(!playable),
      about: playable ? about : '',
      aboutHidden: hide(!playable),
      noScoreHidden: hide(playable),
      noScoreAbout: playable ? '' : about,
      featured: '',
      artistLinks: '',
    });
  }

  function renderGuide(req) {
    const title = 'How to Read Guitar Tabs, Bass Tabs and Drum Notation | GITARPLK';
    const description = 'A clear guide to reading tablature: strings and frets, rhythm, chords, hammer-ons, slides, bends and other techniques, plus bass tabs and drum notation.';
    const pagePath = '/how-to-read-tabs';
    return fill(templates.page, {
      title: e(title),
      description: e(description),
      head: headTags(req, {
        path: pagePath,
        title,
        description,
        type: 'article',
        jsonLd: [
          breadcrumbs(req, [['Tabs', '/'], ['How to read tabs', pagePath]]),
          { '@context': 'https://schema.org', '@type': 'Article', headline: 'How to read guitar tabs, bass tabs and drum notation', description, inLanguage: 'en', url: baseUrl(req) + pagePath, publisher: { '@type': 'Organization', name: 'GITARPLK' } },
        ],
      }),
      content: templates.guide,
      footer: footerHtml(),
    });
  }

  /** Admin sign-in for one device; the token stays in that browser. */
  function renderAdmin(req) {
    const title = 'Admin sign-in | GITARPLK';
    const description = 'Sign in as an admin on this device.';
    return fill(templates.page, {
      title: e(title),
      description: e(description),
      head: headTags(req, { path: '/admin', title, description, index: false }),
      content: `<article class="article narrow">
  <h1>Admin on this device</h1>
  <p id="admin-intro">Paste the admin token made for this device. It stays in this browser and goes with every change you make here: adding songs that go live at once, approving songs, replacing a tab and deleting a song.</p>
  <form id="admin-form" class="admin-form" autocomplete="off">
    <label for="admin-token">Admin token</label>
    <input id="admin-token" name="token" type="password" spellcheck="false" autocapitalize="off" placeholder="gpk_…" required>
    <button class="btn-accent" type="submit">Sign in</button>
  </form>
  <div id="admin-signed-in" class="admin-signed-in hidden">
    <p>This device is signed in as an admin. Open a song to see the admin buttons.</p>
    <p class="admin-actions"><a class="btn-accent" href="/">Go to the tabs</a> <button id="admin-sign-out" class="btn-ghost" type="button">Sign out on this device</button></p>
  </div>
  <p id="admin-error" class="form-error hidden" role="alert"></p>
</article>`,
      footer: footerHtml(),
    });
  }

  function renderNotFound(req) {
    const title = 'Page not found | GITARPLK';
    const description = 'This page does not exist. Browse all tabs on GITARPLK instead.';
    const songs = sortSongs(listSongs()).filter(hasPlayableScore).slice(0, 8);
    return fill(templates.page, {
      title: e(title),
      description: e(description),
      head: headTags(req, { path: req.path, title, description, index: false }),
      content: `<article class="article narrow">
  <p class="hero-kicker">404</p>
  <h1>This page is not here</h1>
  <p>The address may be mistyped, or the song was removed. Here are some tabs that play right away:</p>
  <ul class="link-list">${songs.map((s) => `<li><a href="${e(slug.songPath(s))}">${e(s.title)}</a> <span>${e(s.artist)}</span></li>`).join('')}</ul>
  <p><a class="btn-accent" href="/">All tabs</a></p>
</article>`,
      footer: footerHtml(),
    });
  }

  function breadcrumbs(req, items) {
    const base = baseUrl(req);
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: items.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: base + href })),
    };
  }

  /* ---------------- Crawlers ---------------- */

  async function sitemap(req) {
    const base = baseUrl(req);
    const songs = listSongs();
    const urls = [
      { loc: '/', priority: '1.0' },
      { loc: '/how-to-read-tabs', priority: '0.6' },
    ];
    const artists = new Map();
    for (const song of songs) {
      if (!hasPlayableScore(song)) continue;
      artists.set(song.artist, true);
      const lastmod = await scoreDate(song);
      urls.push({ loc: slug.songPath(song), priority: '0.8', lastmod });
    }
    for (const artist of artists.keys()) urls.push({ loc: slug.artistPath(artist), priority: '0.5' });
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${e(base + u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`;
  }

  async function scoreDate(song) {
    const source = song.source || {};
    const file = source.format === 'gp' && source.file ? path.join(scoresDir, path.basename(source.file)) : source.url ? path.join(publicDir, source.url.replace(/^\/+/, '')) : null;
    if (!file) return null;
    try {
      return (await fs.promises.stat(file)).mtime.toISOString().slice(0, 10);
    } catch {
      return null;
    }
  }

  function robots(req) {
    return `User-agent: *\nAllow: /\nDisallow: /admin\n\nSitemap: ${baseUrl(req)}/sitemap.xml\n`;
  }

  return { renderHome, renderSong, renderGuide, renderAdmin, renderNotFound, sitemap, robots, slug, songModel, instruments };
}

/** Points the page's own code at the versioned /v/<buildId>/ URLs. */
function versioned(html, buildId) {
  return html
    .replace('href="style.css"', `href="/v/${buildId}/style.css"`)
    .replace('src="app.js"', `src="/v/${buildId}/app.js"`)
    .replace('src="page.js"', `src="/v/${buildId}/page.js"`);
}

/** JSON safe inside a <script> element. */
function jsonForScript(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

module.exports = { createSite };
