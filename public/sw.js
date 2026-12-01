
const SHARE_DB = "live-viewer-share";

function openShareDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("incoming")) db.createObjectStore("incoming");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function stashShare(request) {
  const form = await request.formData();
  const files = [];
  const parts = [...form.getAll("media"), ...form.getAll("file"), ...form.getAll("files")];
  for (const part of parts) {
    if (typeof part !== "object" || !part || typeof part.arrayBuffer !== "function") continue;
    const buf = await part.arrayBuffer();
    if (!buf.byteLength) continue;
    files.push({ name: part.name || "shared", type: part.type || "application/octet-stream", buffer: buf, size: buf.byteLength });
  }
  const payload = {
    title: String(form.get("title") || ""),
    text: String(form.get("text") || ""),
    url: String(form.get("url") || ""),
    files,
    receivedAt: Date.now(),
  };
  const db = await openShareDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction("incoming", "readwrite");
    tx.objectStore("incoming").put(payload, "latest");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  const dest = new URL(request.url);
  dest.search = "";
  dest.hash = "";
  return Response.redirect(dest.toString(), 303);
}

const SHELL = "live-viewer-shell-v4";
const POSTERS = "live-viewer-posters-v1";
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
      const keep = new Set([SHELL, POSTERS]);
      await Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const requestUrl = new URL(event.request.url);
  if (
    event.request.method === "POST" &&
    requestUrl.origin === self.location.origin &&
    /\/share\/?$/.test(requestUrl.pathname)
  ) {
    event.respondWith(stashShare(event.request));
    return;
  }
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Posters are cache-first under a query-stripped key so expired signatures still paint.
  if (url.pathname.startsWith("/api/media/") && url.pathname.includes("-poster")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(POSTERS);
        const key = new Request(url.origin + url.pathname, { method: "GET" });
        const cached = await cache.match(key);
        if (cached) return cached;
        const res = await fetch(event.request);
        if (res.ok) cache.put(key, res.clone());
        return res;
      })(),
    );
    return;
  }

  // Live data and clip media must always hit the network.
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
