/**
 * Server-rendered pages, so search engines see real text and every song has
 * its own address:
 *
 *   /                         what the site is, the songs, search (?q=)
 *   /song/<words>             how to set guitar, pedals and amp for a song
 *   /tab/<id>-<words>         a tab that plays here, and the words around it
 *   /artist/<words>           an artist's songs
 *   /new                      open a Guitar Pro file or write a tab, publish it
 *   /how-to-read-tabs         a guide to reading tab and drum notation
 *   (kept secret)             sign-in of the site's admins, see auth.js
 *   /sitemap.xml, /robots.txt
 *
 * Every page is layout.html with something in the middle and one script from
 * public/js. The text helpers and the score readers are ES modules shared
 * with the browser; they are imported here once at start-up, like the songs'
 * sounds (sounds/index.mjs).
 */

const fs = require('fs');
const path = require('path');
const { createReader } = require('./scores');

const WORDS_KEPT = 300; // songs whose page text stays in memory
const MORE = 8; // songs offered at the end of a song's page

/**
 * @param {object} options
 * @param {string} options.publicDir
 * @param {string} options.scoresDir
 * @param {string} options.buildId  version segment of /v/<buildId>/ code URLs
 * @param {() => object[]} options.listSongs  the records of the tabs that play here
 */
async function createSite({ publicDir, scoresDir, buildId, listSongs }) {
  const load = (rel) => import(path.join(publicDir, rel));
  const [slug, page, sound, { sounds, soundKey }] = await Promise.all([load('js/slug.js'), load('js/song-page.js'), import('./sound-page.mjs'), import('./sounds/index.mjs')]);
  const { escapeHtml: e } = page;

  const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
  const icons = read('parts/icons.html');
  const dock = read('parts/dock.html');
  const templates = Object.fromEntries(
    ['layout', 'home', 'song', 'new', 'guide', 'parts/songs', 'parts/band', 'parts/invite'].map((name) => [name.replace('parts/', ''), read(`${name}.html`)])
  );

  /* ---------------- Scores ---------------- */

  // New files and pages wait in lines of their own: a bad upload holds up
  // other uploads for some seconds, but never the pages.
  const readNew = createReader({ publicDir, scoresDir });
  const readStored = createReader({ publicDir, scoresDir });

  const kept = new Map(); // stored file → Promise<{ description, about } | null>
  function songWords(song) {
    const { file } = song.source;
    if (!kept.has(file)) {
      if (kept.size >= WORDS_KEPT) kept.delete(kept.keys().next().value);
      kept.set(file, readStored(song.source, song).then(({ words }) => words, (error) => {
        console.warn(`Could not read the score of song ${song.id}: ${error.message}`);
        setTimeout(() => kept.delete(file), 60 * 1000).unref(); // perhaps the server was busy: try again later
        return null;
      }));
    }
    return kept.get(file);
  }

  /** What a new song's record says about its score. */
  const describeScore = async (source) => (await readNew(source)).facts;

  /* ---------------- Songs ---------------- */

  const soundsByKey = new Map(sounds.map((song) => [song.key, song]));

  /** The checked ones of the tabs that play here, by the song they are of. */
  const checkedTabs = (tabs) => new Map(tabs.filter((tab) => tab.status === 'approved').map((tab) => [soundKey(tab), tab]));

  /**
   * Every song as a line of a list. A song with settings leads to them, or to
   * its tab as soon as a checked one plays here: that page has both.
   */
  function catalogue() {
    const tabs = listSongs();
    const own = checkedTabs(tabs);
    const rows = sounds.map((song) => {
      const tab = own.get(song.key);
      return { artist: song.artist, title: song.title, tuning: song.tuning.name, find: song.find, href: tab ? slug.songPath(tab) : song.path, here: Boolean(tab) };
    });
    return [...rows, ...tabs.filter((tab) => !soundsByKey.has(soundKey(tab)) || own.get(soundKey(tab)) !== tab)];
  }

  /* ---------------- Shared pieces ---------------- */

  function baseUrl(req) {
    if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '');
    // A proxy that passes its own upstream as Host names the public one here.
    const host = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    return `${req.protocol}://${host}`;
  }

  const fill = (template, values) => template.replace(/\{\{(\w+)\}\}/g, (_, key) => (key in values ? String(values[key]) : ''));

  /** Puts a page together. `nav`: which header link is the current one. */
  function render(req, { path: pagePath, title, description, content, script = 'page', index = true, type = 'website', jsonLd = [], data = {}, bodyClass = '', nav = '', footer = true }) {
    const base = baseUrl(req);
    const url = base + pagePath;
    const tags = [
      `<link rel="canonical" href="${e(url)}">`,
      `<meta name="robots" content="${index ? 'index, follow, max-image-preview:large' : 'noindex, follow'}">`,
      '<meta property="og:site_name" content="GITARPLK">',
      `<meta property="og:type" content="${type}">`,
      `<meta property="og:title" content="${e(title)}">`,
      `<meta property="og:description" content="${e(description)}">`,
      `<meta property="og:url" content="${e(url)}">`,
      `<meta property="og:image" content="${e(base)}/og-image.png">`,
      '<meta name="twitter:card" content="summary_large_image">',
    ];
    const owner = { 'google-site-verification': 'GOOGLE_SITE_VERIFICATION', 'yandex-verification': 'YANDEX_VERIFICATION', 'msvalidate.01': 'BING_VERIFICATION' };
    for (const [name, variable] of Object.entries(owner)) if (process.env[variable]) tags.push(`<meta name="${name}" content="${e(process.env[variable])}">`);
    for (const item of jsonLd) tags.push(`<script type="application/ld+json">${jsonForScript(item)}</script>`);
    const current = (name) => (nav === name ? ' aria-current="page"' : '');
    return fill(templates.layout, {
      title: e(title),
      description: e(description),
      head: tags.map((tag) => `    ${tag}`).join('\n'),
      v: `/v/${buildId}`,
      script,
      data: jsonForScript(data),
      bodyClass,
      icons,
      navSongs: current('songs'),
      navGuide: current('guide'),
      navNew: current('new'),
      searchHidden: nav === 'songs' ? ' hidden' : '',
      content,
      footer: footer ? footerHtml() : '',
    });
  }

  function footerHtml() {
    return `    <footer class="foot">
        <nav aria-label="Footer"><a href="/">Songs</a><a href="/how-to-read-tabs">How to read tabs</a><a href="/new">New tab</a></nav>
        <p>The settings are starting points. Tabs open on Songsterr or come from people who use this site. The songs belong to their authors.</p>
    </footer>`;
  }

  const breadcrumbs = (req, items) => ({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: baseUrl(req) + href })),
  });

  const count = (n) => `${n} ${n === 1 ? 'song' : 'songs'}`;

  function songsSection(songs, query) {
    return fill(templates.songs, {
      listCount: count(songs.length),
      songRows: page.songListHtml(songs),
      noneHidden: songs.length ? ' hidden' : '',
      noneText: `Nothing found${query ? ` for “${e(query)}”` : ''}. Check the spelling, or add a tab of the song yourself.`,
    });
  }

  /* ---------------- Pages ---------------- */

  function renderHome(req) {
    const query = String(req.query.q || '').trim().slice(0, 100);
    const all = catalogue();
    const songs = query ? all.filter((song) => page.matches(song.find || page.searchable(`${song.tuning} ${song.title} ${song.artist}`), query)) : all;
    const description = `Tuning, pickup, amp settings and pedals for ${sounds.length} songs by Pantera, Nirvana, Alice in Chains, Radiohead, Deftones and more. Every song comes with a link to its tab.`;
    return render(req, {
      path: '/',
      title: 'GITARPLK: Guitar Tone, Amp Settings and Tunings for Songs',
      description,
      index: !query,
      script: 'home',
      nav: 'songs',
      bodyClass: 'is-home',
      data: { view: 'home' },
      jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebSite', name: 'GITARPLK', url: `${baseUrl(req)}/`, description }],
      content: fill(templates.home, {
        query: e(query),
        count: sounds.length,
        songs: songsSection(songs, query),
        band: templates.band,
        invite: templates.invite,
      }),
    });
  }

  function renderArtist(req, wanted) {
    const songs = catalogue().filter((s) => slug.slugify(s.artist, 'artist') === wanted);
    if (!songs.length) return null;
    const { artist } = songs[0];
    const pagePath = slug.artistPath(artist);
    const names = songs.slice(0, 4).map((s) => s.title).join(', ');
    return render(req, {
      path: pagePath,
      title: `${artist}: Guitar Tone and Tabs of ${count(songs.length)} | GITARPLK`,
      description: `Tuning, amp settings and pedals for songs by ${artist}: ${names}${songs.length > 4 ? ' and more' : ''}. With a tab for every song.`,
      jsonLd: [breadcrumbs(req, [['Songs', '/'], [artist, pagePath]])],
      content: `<main id="main" class="page artist"><h1>${e(artist)}</h1><p class="lead">${count(songs.length)}. Open one for its tuning, its settings and its tab.</p>
<ul class="song-list single">${songs.sort((a, b) => a.title.localeCompare(b.title)).map(page.songRowHtml).join('')}</ul></main>`,
    });
  }

  /** @returns the page, null for a song nobody described, or { redirect } to the song's tab */
  function renderSound(req, wanted) {
    const song = soundsByKey.get(slug.slugify(wanted));
    if (!song) return null;
    if (wanted !== song.key) return { redirect: song.path, status: 301 };
    const tab = checkedTabs(listSongs()).get(song.key);
    if (tab) return { redirect: slug.songPath(tab), status: 302 }; // for as long as the tab is here
    const description = sound.soundDescription(song);
    return render(req, {
      path: song.path,
      title: sound.soundTitle(song),
      description,
      type: 'music.song',
      script: 'sound',
      bodyClass: 'is-sound',
      jsonLd: [
        breadcrumbs(req, [['Songs', '/'], [song.artist, slug.artistPath(song.artist)], [song.title, song.path]]),
        {
          '@context': 'https://schema.org',
          '@type': 'MusicRecording',
          name: song.title,
          url: baseUrl(req) + song.path,
          byArtist: { '@type': 'MusicGroup', name: song.artist },
          ...(song.album ? { inAlbum: { '@type': 'MusicAlbum', name: song.album } } : {}),
        },
      ],
      content: sound.soundPageHtml(song, tuningMates(song)),
    });
  }

  /** Songs to go on with without touching the pegs: some by the same artist, then one each by others. */
  function tuningMates(song) {
    const [all, at] = [catalogue(), sounds.indexOf(song)]; // the catalogue starts with the sounds
    const next = [...all.slice(at + 1), ...all.slice(0, at)].filter((other) => other.tuning === song.tuning.name);
    const own = next.filter((other) => other.artist === song.artist);
    const others = next.filter((other) => other.artist !== song.artist);
    const each = others.filter((other, i) => others.findIndex(({ artist }) => artist === other.artist) === i);
    return [...new Set([...own.slice(0, MORE / 2), ...each, ...others, ...own])].slice(0, MORE);
  }

  async function renderSong(req, song, { admin = false } = {}) {
    const words = await songWords(song);
    const title = page.songTitle(song);
    const description = words ? words.description : page.songDescription(song, null);
    const pagePath = slug.songPath(song);
    return render(req, {
      path: pagePath,
      title,
      description,
      index: Boolean(words),
      type: 'music.song',
      script: 'song',
      bodyClass: 'has-dock',
      data: { view: 'song', admin, song: { id: song.id, title: song.title, artist: song.artist, status: song.status, source: song.source } },
      jsonLd: [
        breadcrumbs(req, [['Songs', '/'], [song.artist, slug.artistPath(song.artist)], [song.title, pagePath]]),
        {
          '@context': 'https://schema.org',
          '@type': 'MusicComposition',
          name: song.title,
          url: baseUrl(req) + pagePath,
          composer: { '@type': 'MusicGroup', name: song.artist },
          ...(song.album ? { isPartOf: { '@type': 'MusicAlbum', name: song.album } } : {}),
          musicArrangement: { '@type': 'MusicComposition', name: `${song.title} (tab)`, description },
        },
      ],
      content: fill(templates.song, {
        songTitle: e(song.title),
        songBy: `<a href="${e(slug.artistPath(song.artist))}">${e(song.artist)}</a>${song.album ? `, <em>${e(song.album)}</em>` : ''}`,
        pending: song.status === 'pending' ? '<p id="pending" class="pending">Added by a visitor and not checked yet.</p>' : '',
        settings: soundsByKey.has(soundKey(song)) ? sound.settingsHtml(soundsByKey.get(soundKey(song))) : '',
        about: words ? words.about : page.aboutHtml(song, null),
        dock,
      }),
    });
  }

  function renderNew(req) {
    const artists = [...new Set(catalogue().map((s) => s.artist))].sort((a, b) => a.localeCompare(b));
    return render(req, {
      path: '/new',
      title: 'New Tab: Open a Guitar Pro File or Write Your Own | GITARPLK',
      description: 'Open a Guitar Pro file and hear it right away, or write a guitar, bass or drum tab in your browser and publish it.',
      script: 'new',
      nav: 'new',
      bodyClass: 'has-dock is-new',
      data: { view: 'new' },
      content: fill(templates.new, { artists: artists.map((name) => `<option value="${e(name)}">`).join(''), dock }),
    });
  }

  function renderGuide(req) {
    const title = 'How to Read Guitar Tabs, Bass Tabs and Drum Notation | GITARPLK';
    const description = 'A clear guide to reading tablature: strings and frets, rhythm, chords, hammer-ons, slides, bends and other techniques, plus bass tabs and drum notation.';
    const pagePath = '/how-to-read-tabs';
    return render(req, {
      path: pagePath,
      title,
      description,
      type: 'article',
      script: 'guide',
      nav: 'guide',
      jsonLd: [
        breadcrumbs(req, [['Songs', '/'], ['How to read tabs', pagePath]]),
        { '@context': 'https://schema.org', '@type': 'Article', headline: 'How to read guitar tabs, bass tabs and drum notation', description, inLanguage: 'en', url: baseUrl(req) + pagePath, publisher: { '@type': 'Organization', name: 'GITARPLK' } },
      ],
      content: `<main id="main" class="page guide">${templates.guide}</main>`,
    });
  }

  /**
   * Sign-in of admins, or what an admin who is signed in can do about it.
   * Scripts send the forms. method="post" is for the moment before they have
   * loaded: a form without it would put the password into the address.
   */
  function renderSignIn(req, { admin, name }) {
    const signIn = `<h1>Sign in</h1>
  <form id="sign-in" class="admin-form" method="post">
    <label class="field"><span>Name</span><input name="name" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="60" required></label>
    <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" maxlength="200" required></label>
    <button class="button" type="submit">Sign in</button>
  </form>`;
    const signedIn = `<h1>You are signed in</h1>
  <p>Songs you add go live as checked, and song pages get buttons to check, replace and delete a song.</p>
  <p class="row"><a class="button" href="/">Go to the songs</a> <button id="sign-out" class="button quiet" type="button">Sign out</button> <button id="sign-out-all" class="button quiet" type="button">Sign out on every device</button></p>
  <h2>Change the password</h2>
  <form id="change-password" class="admin-form" method="post">
    <input name="name" autocomplete="username" value="${e(name)}" hidden>
    <label class="field"><span>Current password</span><input name="current" type="password" autocomplete="current-password" maxlength="200" required></label>
    <label class="field"><span>New password, 10 characters or more</span><input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" required></label>
    <button class="button" type="submit">Change it</button>
  </form>`;
    return render(req, {
      path: req.path,
      title: 'Sign in | GITARPLK',
      description: 'Sign in to GITARPLK.',
      index: false,
      content: `<main id="main" class="page">
  ${admin ? signedIn : signIn}
  <p id="sign-in-error" class="form-error" role="alert" hidden></p>
</main>`,
    });
  }

  function renderNotFound(req) {
    return render(req, {
      path: req.path,
      title: 'Page not found | GITARPLK',
      description: 'This page does not exist. Browse all songs on GITARPLK instead.',
      index: false,
      content: `<main id="main" class="page">
  <h1>This page is not here</h1>
  <p class="lead">The address may be mistyped, or the song was removed.</p>
  <p class="row"><a class="button" href="/">All songs</a></p>
</main>`,
    });
  }

  /* ---------------- Crawlers ---------------- */

  async function sitemap(req) {
    const base = baseUrl(req);
    const urls = [{ loc: '/', priority: '1.0' }, { loc: '/how-to-read-tabs', priority: '0.6' }, { loc: '/new', priority: '0.6' }];
    const tabs = listSongs();
    for (const tab of tabs) urls.push({ loc: slug.songPath(tab), priority: '0.8', lastmod: await scoreDate(tab) });
    const own = checkedTabs(tabs);
    for (const song of sounds) if (!own.has(song.key)) urls.push({ loc: song.path, priority: '0.8' });
    for (const artist of new Set(catalogue().map((s) => slug.artistPath(s.artist)))) urls.push({ loc: artist, priority: '0.5' });
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${e(base + u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`;
  }

  async function scoreDate(song) {
    try {
      return (await fs.promises.stat(path.join(scoresDir, path.basename(song.source.file)))).mtime.toISOString().slice(0, 10);
    } catch {
      return null;
    }
  }

  const robots = (req) => `User-agent: *\nAllow: /\n\nSitemap: ${baseUrl(req)}/sitemap.xml\n`;

  return { renderHome, renderArtist, renderSound, renderSong, renderNew, renderGuide, renderSignIn, renderNotFound, sitemap, robots, describeScore, slug };
}

/** JSON safe inside a <script> element. */
function jsonForScript(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

module.exports = { createSite };
