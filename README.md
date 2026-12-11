# Live viewer

## GitHub Pages viewer (player-first, static) — https://xxgxgxx.github.io/live-viewer

Static files at the repo root (`index.html`, `app.js`, `app.css`, `resolver.js`, `filter.js`, `sw.js`, `demo.json`).
No build step. Player on top, horizontal rails below, source chips, search + en-AU voice, Media Session,
resume positions, double-tap ±10s, first-frame thumbnails with blur-up.
The public repo holds only the app and a neutral demo catalog; the private catalog loads at runtime
(see `ADDING.md` and `docs/live-viewer-decisions-2026-12-11.md`).

## Vercel app (Next.js, separate deployment)

Private, mobile-first PWA that shows items as they are sourced. Built fresh for K. This repository does not contain secrets.

## Open on the phone

The viewer URL is:

`https://<deployment>/v/<VIEWER_TOKEN>`

Add to Home Screen from Android Chrome. Keep the app in the foreground during a session. A Wake Lock toggle can keep the screen on. If the app is backgrounded, Android Chrome may freeze the page after about one minute; on return it catch-up loads missed items. The unguessable token is the access control; responses send `noindex`.

## Push an item from the box

Secrets live in `.secrets/` (gitignored). The helper never prints them.

```bash
/workspace/live-viewer/bin/push \
  --title "Item title" \
  --status sourced \
  --source-url "https://example.com/source" \
  --media ./path/to/thumb.jpg \
  --storage "blob:viewer/media/<id>"
```

`--media-url` can be used instead of `--media` to fetch a remote file at push time.

`VIEWER_ORIGIN` in `.secrets/` is the deployed origin. Override with `--origin` if needed.

The ingest route is `POST /api/items` with `Authorization: Bearer $INGEST_SECRET`.

## Realtime path

Default live transport is SSE on Vercel Fluid Compute, with short polling as an automatic fallback, and a durable event log for catch-up. If `ABLY_API_KEY` is set in the Vercel project, ingest also publishes to Ably and `/api/config` reports `ably`. No Ably key is required to ship.

## Fallback mirrors

- JSON: `/m/<VIEWER_TOKEN>/log.json`
- HTML: `/m/<VIEWER_TOKEN>/log.html`

Both require the view token and are noindex. They are pull snapshots, updated on each ingest.

A private Google Drive metadata log can be updated after pushes (the CLI cannot call Drive MCP itself; the operator or bot updates the Drive file from the log). Do not put adults-only binaries in Drive.

## Media

Private Blob when a Blob store is connected; otherwise a local `.data/` store in development. The app issues short-lived HMAC signed URLs under `/api/media/<id>?exp=&sig=`. Expired links return 403.
