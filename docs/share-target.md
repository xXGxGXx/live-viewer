# Web Share Target

Installed copies of the PWA (Android share sheet → Live viewer) can receive files, links, and text into a private Inbox. The token-scoped manifest advertises the target; records never include signed media URLs.

## Manifest

`GET /v/<token>/manifest` includes:

```json
"share_target": {
  "action": "/v/<token>/share",
  "method": "POST",
  "enctype": "multipart/form-data",
  "params": {
    "title": "title",
    "text": "text",
    "url": "url",
    "files": [{ "name": "media", "accept": ["image/*", "video/*", "audio/*"] }]
  }
}
```

The action sits inside the PWA `scope` (`/v/<token>`), so Android will only offer this viewer when that token's app is installed.

## How a share is ingested

1. The service worker (`/v/<token>/sw.js`, sourced from `public/sw.js`) intercepts `POST …/share`, stores title/text/url and file bytes in IndexedDB (`live-viewer-share`), and redirects `303` to the same path (GET).
2. `/v/<token>/share` uploads files with the existing client Blob uploader (`@vercel/blob/client` → `POST /api/ingest/upload` now accepts the viewer token as well as the ingest secret) so shares can exceed Vercel's 4.5 MB body cap.
3. `POST /api/share` creates catalog items tagged `inbox` and `share-target`, with `category: "Inbox"` and `source: "share-target"`. File items are `media_status: "file"` and are queued for transcripts when they look like clips. Shared URLs become link-only items and are also enqueued on the sourcing queue (`docs/queues.md`) so the sourcing module can retrieve them.
4. A URL stuffed into the `text` field (common on Android) is treated as `url`.

If the service worker is not yet controlling the page, middleware rewrites the same `POST /v/<token>/share` to `POST /api/share/form`, which can ingest small files and links directly and then redirect to `?added=N`. Bodies over ~3.5 MB are rejected with `?error=too-large` and a prompt to use the installed app.

`DELETE /api/share?id=` (viewer token) can remove a `source: "share-target"` item only — the five Card Clips items cannot be deleted this way.

The share page is noindex, token-gated, and links back to `/v/<token>`.
