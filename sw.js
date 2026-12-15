/* ===== GymQuest service worker =====
   Versioned precache with an explicit, user-driven update.

   IMPORTANT: bump CACHE_VERSION on every deployment. Changing script.js/style.css
   without changing this file leaves the old worker installed and the cache intact,
   so no update would ever be offered.
   Bump it and the new worker installs, re-fetches everything and deletes the old cache. */

const CACHE_VERSION = 'v153';
const CACHE_PREFIX = 'gymquest-';
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

/* Ukážky cvikov (media/*) žijú v samostatnej, dlhodobej cache: stiahnu sa pri prvom
   zobrazení a aktualizácia appky ich nikdy nesťahuje znova. Súbor sa nikdy nemení
   na mieste – nová verzia ukážky dostane nový názov (-v2). */
const MEDIA_CACHE = CACHE_PREFIX + 'media';
function isMediaUrl(url) {
  return url.origin === self.location.origin && /\/media\/[^/]+\.(webm|mp4|jpe?g|png|webp)$/i.test(url.pathname);
}
const mediaKey = (url) => url.origin + url.pathname;

/* Presne tie URL, ktoré odkazuje index.html – vrátane "?v=".
   Cache kľúč je celá URL, takže "style.css" a "style.css?v=27" sú dve rôzne položky. */
const PRECACHE = [
  'index.html',
  'style.css?v=153',
  'script.js?v=153',
  'community-config.js?v=153',
  'vendor/supabase-js.js?v=153',
  'body-anatomy.webp',
  'body-anatomy-rear.jpg',
  'manifest.json',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  /* písmo Bento (Space Grotesk) – aby vzhľad fungoval aj offline */
  'fonts/space-grotesk-latin.woff2',
  'fonts/space-grotesk-latin-ext.woff2',
];

/* Zoznam precache URL sa počíta až pri prvej požiadavke – na najvyššej úrovni
   skriptu by akákoľvek chyba zhodila celý worker ešte pred registráciou listenerov. */
let precacheUrls = null;
function isPrecached(href) {
  if (!precacheUrls) {
    precacheUrls = new Set(PRECACHE.map((url) => new URL(url, self.location.href).href));
  }
  return precacheUrls.has(href);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      // cache: 'reload' obchádza HTTP cache prehliadača, aby sa počas inštalácie
      // neuložili staré bajty. addAll je atomické – pri chybe sa neuloží nič.
      await cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })));
    } catch (err) {
      console.error('GymQuest SW: precache zlyhal:', err);
      throw err;   // inštalácia musí zlyhať, aby sa neuložila polovičná appka
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const stale = names.filter((name) => name.indexOf(CACHE_PREFIX) === 0 && name !== CACHE_NAME && name !== MEDIA_CACHE);
    // Migrácia: ukážky zo starších verzií sa presunú do dlhodobej cache, aby sa nesťahovali znova.
    try {
      const media = await caches.open(MEDIA_CACHE);
      for (const name of stale) {
        const old = await caches.open(name);
        for (const req of await old.keys()) {
          const url = new URL(req.url);
          if (!isMediaUrl(url) || await media.match(mediaKey(url))) continue;
          const res = await old.match(req);
          if (res && res.status === 200) await media.put(mediaKey(url), res);
        }
      }
    } catch (e) { /* migrácia je len úspora dát – pri chybe sa ukážky stiahnu pri ďalšom zobrazení */ }
    // Zmažú sa len staršie cache s naším prefixom (nikdy cache ukážok), nikdy nie všetko na doméne.
    await Promise.all(stale.map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

/* Aktivácia na požiadanie z tlačidla "Aktualizovať". */
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  // Verzia pre Nastavenia → Aktualizácie aplikácie
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) event.ports[0].postMessage({ version: CACHE_VERSION });
});

/* Má sa upozornenie zobraziť? Nie, keď je práve pred očami ten istý chat (okno v popredí, viditeľné,
   adresa #chat=<id>) – správu už človek vidí. Výnimka iOS/iPadOS: Safari vyžaduje, aby každý push
   zobrazil upozornenie, inak odber zruší, preto sa tam zobrazí vždy. Service worker nemá dotyk
   (iPadOS v režime „desktop“ sa hlási ako Macintosh), preto sa každé „Macintosh“ + Safari bez Chrome
   berie ako možný iPad a upozornenie sa zobrazí vždy (na Macu navyše – bezpečnejšia chyba).
   clientInfos = [{ url, focused, visibilityState }]. */
function shouldShowPush(clientInfos, data, ua) {
  const u = String(ua || '');
  const apple = /iPhone|iPad|iPod/.test(u) || (/Macintosh/.test(u) && /Safari/.test(u) && !/Chrome|Chromium|Edg|Firefox/.test(u));
  if (apple) return true;
  const conv = data && data.conv ? String(data.conv) : '';
  if (!conv) return true;
  return !(clientInfos || []).some((c) => {
    if (!c || !c.focused || c.visibilityState !== 'visible') return false;
    try { return new URL(c.url).hash === '#chat=' + conv; } catch (e) { return false; }
  });
}

/* Upozornenie na novú správu (Web Push, migrácia 0010). Obsah je šifrovaný pre toto zariadenie
   a nesie len meno odosielateľa a id chatu. Upozornenie sa zobrazí vždy, okrem chatu, ktorý je práve otvorený (shouldShowPush; iOS vždy);
   ďalšie správy z toho istého chatu nahradia predchádzajúce (rovnaký tag). */
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = {}; }
  const icon = new URL('icon-192.png', self.registration.scope).href;
  event.waitUntil((async () => {
    let infos = [];
    try {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      infos = wins.map((c) => ({ url: c.url, focused: !!c.focused, visibilityState: c.visibilityState }));
    } catch (e) { infos = []; }
    // Moderátorské upozornenie: otvorená appka si hneď obnoví počítadlo (bez čakania na 60 s časovač).
    if (d.type === 'moderation') {
      try {
        const wins2 = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        wins2.forEach((c) => { try { c.postMessage({ type: 'MOD_REFRESH' }); } catch (e) { /* okno medzitým zaniklo */ } });
      } catch (e) { /* bez okien niet komu oznámiť */ }
    }
    if (!shouldShowPush(infos, d, self.navigator && self.navigator.userAgent)) return;
    await self.registration.showNotification(String(d.title || 'Gym-Lift'), {
      body: String(d.body || ''),
      tag: d.tag ? String(d.tag) : 'gq',
      renotify: !!d.tag,
      icon,
      badge: icon,
      data: { conv: d.conv ? String(d.conv) : null, type: d.type ? String(d.type) : null },
    });
  })());
});

/* Ťuknutie na upozornenie: otvorená appka sa vytiahne dopredu a otvorí chat, inak sa spustí s ?chat=. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const nd = event.notification.data || {};
  const conv = nd.conv;
  const moderation = nd.type === 'moderation';
  const url = new URL(moderation ? './?moderate=1' : conv ? './?chat=' + encodeURIComponent(conv) : './', self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of wins) {
      if (new URL(c.url).origin !== self.location.origin) continue;
      try { await c.focus(); } catch (e) { /* niektoré prehliadače focus odmietnu – správa aj tak príde */ }
      c.postMessage(moderation ? { type: 'OPEN_MODERATE' } : { type: 'OPEN_CHAT', conv });
      return;
    }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;   // žiadne cudzie zdroje

  // Návrhy dizajnu (design-concepts/) sú samostatné stránky, nie appka: idú priamo na sieť.
  if (url.pathname.includes('/design-concepts/')) return;
  // Zásady ochrany súkromia sú samostatná stránka (odkaz z Google Play a z Health Connect), nie appka.
  if (url.pathname.endsWith('/privacy.html')) return;
  // Stránka pre testerov (odkaz z príspevkov a z README) je tiež samostatná, nie appka.
  if (url.pathname.endsWith('/testers.html')) return;

  // Navigácia (otvorenie appky, obnovenie stránky): z cache, aby fungovala aj offline.
  if (request.mode === 'navigate') {
    event.respondWith(serveFromCacheThenNetwork('index.html', request));
    return;
  }

  // Ukážky cvikov: dlhodobá cache, pri prvom zobrazení zo siete; Range (Safari) → 206.
  if (isMediaUrl(url)) {
    event.respondWith(serveMedia(request, url));
    return;
  }

  // Ostatné požiadavky sa riešia len ak patria medzi precache súbory;
  // všetko iné ide priamo na sieť a nikdy sa neukladá, aby cache nerástla.
  if (!isPrecached(url.href)) return;
  event.respondWith(serveFromCacheThenNetwork(request, request));
});

async function serveFromCacheThenNetwork(cacheKey, request) {
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  try {
    return await fetch(request);
  } catch (e) {
    return Response.error();
  }
}

/* Ukážky, ktoré sa nepodarilo uložiť (plné úložisko, Safari ich zmazal): ďalšie kúsky (Range)
   idú priamo na sieť ako kúsky, nie znova celý súbor pri každej požiadavke. */
const mediaNoStore = new Set();

async function serveMedia(request, url) {
  const key = mediaKey(url);
  const range = request.headers.get('range');
  let res = null;
  try {
    const cache = await caches.open(MEDIA_CACHE);
    res = await cache.match(key);
    if (!res && range && mediaNoStore.has(key)) return fetch(request);
    if (!res) {
      // Vždy celý súbor (bez Range), aby sa do cache nikdy neuložil len kúsok.
      const net = await fetch(key, { cache: 'no-store' });
      if (net.status !== 200) return net;            // 404 a pod. sa neukladá
      try {
        await cache.put(key, net.clone());
        mediaNoStore.delete(key);
      } catch (e) {
        mediaNoStore.add(key);                       // plná kvóta: ukážka sa neuloží, ďalšie kúsky zo siete
      }
      res = net;
    }
  } catch (e) {
    return Response.error();                         // offline a ešte nestiahnuté
  }
  return range ? rangeResponse(res, range) : res;
}

/* Safari načítava video po kúskoch (Range) a celú odpoveď 200 neprehrá. */
async function rangeResponse(res, header) {
  // Blob.slice nekopíruje dáta – celé video sa pri každom kúsku nenačíta do pamäte (iPhone).
  const blob = await res.blob();
  const size = blob.size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  let start = -1, end = -1;
  if (m && m[1] !== '') {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  } else if (m && m[2] !== '') {
    start = Math.max(0, size - Number(m[2]));        // posledných N bajtov
    end = size - 1;
  }
  if (start < 0 || start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  }
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}
