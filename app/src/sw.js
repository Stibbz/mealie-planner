// Opens the app without a connection. `vite build` fills in the version and the files (vite.config.ts).
// Only the app itself is kept here, never what Mealie or the Caloriënteller answers: that has its own
// copies in localStorage, which logging out empties.
const FILES = __FILES__;
const CACHE = 'app-__VERSION__';
const FONTS = 'fonts';
const SLOW_MS = 4000;

const inTime = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('slow')), SLOW_MS))]);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/config.json', ...FILES].map((u) => new Request(u, { cache: 'reload' })))));
});

// A new version waits until the app has been closed, so an open page keeps the files it started with.
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('app-') && k !== CACHE).map((k) => caches.delete(k)))));
});

/** From the server; without an answer, or with one that says the server is down, the copy. */
async function fresh(req, key) {
  const copy = () => caches.open(CACHE).then((c) => c.match(key));
  try {
    const r = await inTime(fetch(req));
    // A login page in front of the app answers with a redirect: that goes through as it is.
    return r.status >= 500 ? (await copy()) ?? r : r;
  } catch {
    return (await copy()) ?? Response.error();
  }
}

async function kept(req, name) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') {
    const c = await caches.open(name);
    await c.put(req, r.clone()).catch(() => undefined);
  }
  return r;
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com') return e.respondWith(kept(request, FONTS));
  if (url.origin !== location.origin) return;
  if (url.pathname === '/config.json') return e.respondWith(fresh(request, '/config.json'));
  if (url.pathname.startsWith('/assets/')) return e.respondWith(kept(request, CACHE));
  if (request.mode === 'navigate' && !/^\/(api|mealie|cdn-cgi)\//.test(url.pathname)) e.respondWith(fresh(request, '/'));
});
