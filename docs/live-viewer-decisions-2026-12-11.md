# Live Viewer — decisions (11 Dec 2026, Brisbane)

Repo: xXGxGXx/live-viewer (public) · served by GitHub Pages from `main` root at https://xxgxgxx.github.io/live-viewer

## Architecture
- Static, no build step, vanilla ES modules: `index.html`, `app.js` (UI/player/data), `resolver.js` (per-source playback rules),
  `filter.js` (the one content filter), `app.css`, `sw.js`, `demo.json`, `manifest.json`.
- Player-first layout: large in-page player (16:9, sticky) → now-playing bar (title, source, honest state label,
  prev/next/open/find-elsewhere) → source chips → "Continue watching" rail → "Up next" rail (queue = current filtered view).
  No link grid.
- Data layer: IndexedDB `live-viewer` (stores `items`, `thumbs`). Record schema
  `{id,title,url,source,tags[],thumb?,duration?,driveId?}`; legacy data.json rows are converted on import.
  Import (file picker / private URL / pasted links / `#catalog=<url>`), Export JSON, Clear. Storage quota shown.
- Thumbnails: record `thumb` → YouTube i.ytimg → image itself → first-frame capture (CORS video → canvas → 320px JPEG
  + 24px tiny, cached in IndexedDB) with blur-up. Non-CORS hosts keep a placeholder (canvas would be tainted).
- Playback extras: resume positions (localStorage `lv:pos:<id>`, resumes when >5 s and >10 s from end), double-tap
  left/right ±10 s on a gesture layer above the video (single tap = play/pause, centre double-tap = fullscreen),
  Media Session metadata + play/pause/stop/seekbackward/seekforward/seekto/previoustrack/nexttrack, autoplay next.
- Voice: mic beside search, `webkitSpeechRecognition`, lang en-AU, tap-to-talk. Commands: play [X], next, previous/back,
  pause/stop, resume, forward/rewind [N], search/find X, clear. Anything else fills search. Spoken feedback (en-AU
  speechSynthesis) off by default, toggle 🔇/🔊.
- Service worker: app-shell only, network-first, same-origin GET only, skips Range requests, caches only full 200
  basic responses (never 206), never touches cross-origin media/embeds, no `clients.claim()`.

## Boundary (non-negotiable)
- Public repo + Pages contain no explicit content: no adult titles, tube video URLs, thumbnails, media or catalog.
  `data.json` removed from the tree (history before this change still contains it — not rewritten, no force-push).
  Copy saved privately to Drive 00-Inbox as `live-viewer-catalog-private.json`.
- Catalog loads at runtime from a private source only, stored on-device in IndexedDB.
- No region/geo/allowlist logic or badges anywhere. Source breadth is unrestricted.
- Exactly one content filter (`filter.js`, used by the viewer and the ingest script): skip items whose title, tags,
  source/category, description, flags or URL slug mark them non-consensual, hidden-cam/voyeur, or possibly underage
  (teen/young/schoolgirl/minor/…/explicit ages under 18). Counts of skipped items are shown in Library.
- No secrets in code. Guard: `node scripts/check-public-tree.mjs` before commits.

## Resolver rules (resolver.js)
1. Google Drive (`/file/d/ID`, `open?id=`, `uc?id=`, `drive.usercontent…?id=`, or `driveId`) → iframe
   `https://drive.google.com/file/d/ID/preview` (direct download links fail: octet-stream + nosniff). Label: embed.
2. `data:video`/`blob:` → `<video>`; `data:image` → `<img>`.
3. `.m3u8` → `<video>` (native HLS or hls.js 1.5.17 from jsDelivr). `.mp4/.m4v/.webm/.mov/.ogv/.mkv` → `<video>`.
   Images → `<img>`. Label: playable inline.
4. Known hosts → official embed URL (label: embed): YouTube `/embed/ID`, Vimeo `player.vimeo.com/video/ID`,
   Pornhub `/embed/<viewkey>`, YouPorn `/embed/<id>`, RedTube `embed.redtube.com/?id=`, Tube8 `/embed/<id>`,
   XVideos `/embedframe/<id>`, XNXX `/embedframe/<id>`, xHamster `/embed/<id>`, SpankBang `/<id>/embed/`,
   Eporner `/embed/<id>/`, RedGIFs `/ifr/<id>`, Streamable `/e/<id>`, Dailymotion `/embed/video/<id>`,
   Beeg `/e/<id>`, TNAFlix `player.tnaflix.com/video/<id>`.
5. URLs already in embed form (`/embed/`, `/embedframe/`, `/ifr/`, `/e/`) → iframe as-is.
6. Any other http(s) page → generic iframe attempt, label "link only" + hint.
7. Always available: ↗ Open source, ⇄ Find elsewhere (title search across XVideos, Eporner, SpankBang, xHamster,
   Pornhub, YouPorn, RedTube, XNXX, RedGIFs, TNAFlix, web).

## Embed reachability (checked from the box, AU IP, 11 Dec 2026, HTTP only, not rendered)
- XVideos embedframe: HTTP 200, no X-Frame-Options. Eporner embed: HTTP 200. Drive /preview: HTTP 200.
- Pornhub embed: HTTP 200 but page says "This video is unavailable" for the tested key.
- YouPorn embed and RedTube embed: HTTP 403 "maintenance"/blocked page from the AU IP.
- xHamster and SpankBang: only tested with placeholder IDs (410 / 403 + SAMEORIGIN) — inconclusive.
- No adult embed was rendered in a browser test. On K's phone/network results may differ; the fallbacks cover failures.

## Ingest pipeline
- `scripts/add-entry.mjs` + `validate-entries*.mjs` (direct-media-only rule, wrote public data.json) removed.
- `scripts/catalog-ingest.mjs` writes to a private file outside the repo (default
  `/workspace/private-catalog/live-viewer-catalog-private.json`), refuses in-repo paths, merges/dedups, applies the one filter.
  Upload that file to private Drive; import in the viewer.
