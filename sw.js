// App-shell cache only. Media is never cached here. No clients.claim(): a new worker takes
// over on the next navigation. Range requests and partial (206) responses are never cached.
const CACHE = 'lv-shell-v2';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'resolver.js', 'filter.js', 'demo.json', 'manifest.json', 'icon.svg'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('lv-shell-') && k !== CACHE).map((k) => caches.delete(k)))));
});
const cacheable = (res) => res && res.status === 200 && res.type === 'basic' && !res.headers.has('Content-Range');
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;               // cross-origin media/embeds: untouched
  if (!SHELL.some((p) => url.pathname.endsWith('/' + p.replace('./', '')) || (p === './' && url.pathname.endsWith('/')))) return;
  // network-first for the shell so new builds show up; cache fallback when offline
  e.respondWith(fetch(req).then((res) => {
    if (cacheable(res)) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
