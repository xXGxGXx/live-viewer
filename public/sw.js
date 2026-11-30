const SHELL = "live-viewer-shell-v2";
const PRECACHE = [
  "/icon-192.png",
  "/icon-512.png",
  "/icon-512-maskable.png",
  "/apple-touch-icon.png",
  "/favicon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      await Promise.allSettled(PRECACHE.map((url) => cache.add(url)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Live data and media must always hit the network.
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/m/")
  ) {
    event.respondWith(fetch(event.request));
    return;
  }

  event.respondWith(
    (async () => {
      try {
        const res = await fetch(event.request);
        if (
          res.ok &&
          (url.pathname.startsWith("/_next/static/") ||
            url.pathname.endsWith(".png") ||
            url.pathname.endsWith("/sw.js"))
        ) {
          const cache = await caches.open(SHELL);
          cache.put(event.request, res.clone());
        }
        return res;
      } catch (err) {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === "navigate") {
          return new Response(
            "<!doctype html><title>Offline</title><p>Live viewer is offline. Reopen when you have a connection.</p>",
            { headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        throw err;
      }
    })(),
  );
});
