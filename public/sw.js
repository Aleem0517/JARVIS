/*
 * JARVIS service worker
 * =====================
 * Two jobs, deliberately kept small and honest:
 *
 * 1. PWA app-shell caching, so an installed JARVIS opens without a network and
 *    keeps working with the data already stored on the device.
 * 2. Stage 5 notification taps, focusing an existing window and opening the
 *    relevant JARVIS screen.
 *
 * Privacy rules baked in:
 * - Nothing under /api/ is ever cached. Those responses can contain chat text,
 *   provider status and (on the server) credentials. They stay network-only.
 * - Only GET requests from this origin are considered, so form posts and
 *   third-party calls pass straight through.
 * - There is no push server: this worker never claims to receive background
 *   messages while JARVIS is closed.
 */

const VERSION = 'v1';
const CACHE_PREFIX = 'jarvis-';
const SHELL_CACHE = `${CACHE_PREFIX}shell-${VERSION}`;
const ASSET_CACHE = `${CACHE_PREFIX}assets-${VERSION}`;

/* The shell itself. Hashed build assets are cached at runtime on first use. */
const SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/jarvis-icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-512-maskable.png',
  '/apple-touch-icon.png',
];

const OFFLINE_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#04060d" />
<title>JARVIS — offline</title>
<style>
  html,body{height:100%;margin:0;background:#04060d;color:#dcefff;
    font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  main{min-height:100%;display:flex;flex-direction:column;align-items:center;
    justify-content:center;gap:14px;padding:32px;text-align:center}
  h1{font-size:1.1rem;letter-spacing:.22em;color:#22e6ff;margin:0}
  p{margin:0;max-width:26rem;line-height:1.55;color:#9fb6d4;font-size:.95rem}
</style></head>
<body><main>
  <h1>JARVIS</h1>
  <p>JARVIS could not reach the network and this page is not cached yet.
  Reconnect and reload — your notes, tasks, reminders and chats are stored on
  this device and have not been affected.</p>
</main></body></html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // Cache each shell file separately: one missing file must not block install.
      await Promise.all(
        SHELL_URLS.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: 'reload' }));
          } catch {
            /* ignore — the runtime handlers will retry this URL later */
          }
        }),
      );
      await precacheBuildAssets(cache);
      await self.skipWaiting();
    })(),
  );
});

/**
 * Hashed /assets/ filenames only exist after a build, so read them out of the
 * freshly fetched shell instead of hard-coding them. Without this a first visit
 * can install a worker whose cached shell references JavaScript that is not in
 * the cache yet, and an offline start would render an empty page.
 */
async function precacheBuildAssets(cache) {
  try {
    const response = await fetch('/', { cache: 'reload' });
    if (!response.ok) return;
    const html = await response.clone().text();
    await cache.put('/', response);

    const urls = new Set();
    const pattern = /(?:src|href)="(\/assets\/[^"]+)"/g;
    let match;
    while ((match = pattern.exec(html)) !== null) urls.add(match[1]);

    await Promise.all(
      [...urls].map(async (url) => {
        try {
          await cache.add(new Request(url, { cache: 'reload' }));
        } catch {
          /* a missing asset must not block worker install */
        }
      }),
    );
  } catch {
    /* first install while offline: runtime caching still applies later */
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== SHELL_CACHE && name !== ASSET_CACHE)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isCacheableAsset(url) {
  if (url.pathname.startsWith('/assets/')) return true;
  return /\.(?:css|js|mjs|png|jpe?g|svg|webp|gif|ico|woff2?|ttf|otf|webmanifest)$/i.test(url.pathname);
}

async function handleNavigate(request) {
  try {
    const response = await fetch(request);
    const type = response.headers.get('content-type') || '';
    if (response.ok && type.includes('text/html')) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put('/', response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match('/', { ignoreSearch: true });
    if (cached) return cached;
    return new Response(OFFLINE_HTML, {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
}

async function handleAsset(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);

  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
      return response;
    })
    .catch(() => null);

  if (cached) {
    // Serve immediately, refresh quietly for the next visit.
    void network;
    return cached;
  }

  const response = await network;
  if (response) return response;

  const shellCopy = await caches.match(request);
  return shellCopy || Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;
  // Private API traffic (chat, provider status) is never cached.
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigate(request));
    return;
  }

  if (isCacheableAsset(url)) {
    event.respondWith(handleAsset(request));
  }
});

self.addEventListener('notificationclick', (event) => {
  const data = event.notification && event.notification.data ? event.notification.data : {};
  const target = typeof data.url === 'string' && data.url ? data.url : '/?open=reminders';
  event.notification.close();

  event.waitUntil(
    (async () => {
      const url = new URL(target, self.location.origin).href;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (!client.url.startsWith(self.location.origin)) continue;
        await client.focus();
        if ('navigate' in client) {
          try {
            await client.navigate(url);
          } catch {
            // Some browsers refuse navigate() on uncontrolled clients.
          }
        }
        return;
      }
      if (self.clients.openWindow) await self.clients.openWindow(url);
    })(),
  );
});
