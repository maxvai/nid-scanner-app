/* Zihan's Doc Scanner - service worker (offline shell + cached OCR engine) */
const VERSION = 'v1.0.0';
const SHELL = 'zds-shell-' + VERSION;
const RUNTIME = 'zds-runtime';
const SHELL_FILES = [
  './', 'index.html', 'styles.css', 'parser.js', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon.svg'
];
const OCR_SCRIPT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(SHELL_FILES);
    try { const r = await fetch(OCR_SCRIPT, { mode: 'cors' }); if (r.ok) await (await caches.open(RUNTIME)).put(OCR_SCRIPT, r); } catch (e) { /* offline install is fine */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('zds-shell-') && k !== SHELL).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);

  // Page loads: network first, fall back to the cached shell when offline.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try { return await fetch(req); }
      catch (e) { return (await caches.match('index.html')) || (await caches.match('./')); }
    })());
    return;
  }

  // Same-origin files: serve from cache instantly, refresh in the background.
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cached = await caches.match(req);
      const update = fetch(req).then(async (res) => {
        if (res && res.ok) (await caches.open(SHELL)).put(req, res.clone());
        return res;
      }).catch(() => null);
      return cached || (await update) || Response.error();
    })());
    return;
  }

  // OCR engine files from the CDN (script, wasm, language data): cache on first use, then work offline.
  event.respondWith((async () => {
    const cache = await caches.open(RUNTIME);
    const cached = await cache.match(req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
      return res;
    } catch (e) { return Response.error(); }
  })());
});
