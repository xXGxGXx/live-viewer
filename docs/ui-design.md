# Live viewer phone media UI

Design proposal for a private, adults-only phone viewer used while K is on a voice call. The product has two jobs: a low-latency **Live feed** of newly pushed items, and a **Gallery** for browsing short clips and stills already in the log. Access stays token-gated, `noindex`, PWA-installable, and the event log stays compare-and-swap safe.

## Patterns studied

- **TikTok / Reels / Shorts.** Fullscreen vertical stage, tap to play/pause, chrome auto-hides, thumb-zone mute, swipe to the next clip, muted autoplay only when the user opted in. Progress is a thin bar, not a bulky scrubber.
- **Google Photos / Apple Photos lightbox.** Dark stage, media letterboxed (`object-fit: contain`) so landscape clips are not cropped, swipe down on the first item (or Close / Escape) to dismiss, swipe between items, shared-element *feeling* via a fade rather than a fragile FLIP animation on signed URLs.
- **Netflix / app store rails.** Category rows with horizontal scroll, still posters as the default face of a card.
- **Honest commerce / DAM UIs.** Never show a player chrome for a link that has no file. Label **File** vs **Link only** explicitly.

## Decisions

1. **Live feed and Gallery are peers**, toggled in the header. Live stays a chronological vertical list (SSE + catch-up). Gallery groups items into horizontal rails by `category`. The last tab is remembered in `localStorage`.
2. **The fullscreen player is the only place clips play at full length.** Opening a File item (from feed or a rail) enters a black, safe-area-aware stage. Tap toggles play/pause and reveals chrome; chrome auto-hides after ~2.4s. Double-tap left/right seeks ±10s. Swipe up goes to the next File item in the current queue; swipe down goes to the previous, and dismisses when already on the first. Close and Escape still work. Mute sits in the bottom thumb zone. A thin bar scrubs time.
3. **Landscape clips stay letterboxed.** These Card Clips previews are 16:9. We do not fake a 9:16 crop. The chrome and gestures are phone-first; the picture uses `contain` on black.
4. **Posters, not surprise autoplay.** Gallery and feed cards show a still (stored `posterId`, else image thumb, else a placeholder). A **3s muted preview** is an explicit setting, default **off**, persisted in `localStorage`. It only runs when the card is in view (~60% visible), the item is a File video, and the browser is not in data-saver mode (`navigator.connection.saveData`).
5. **Honest labels.** Each card shows **File** or **Link only**. Link-only items open `sourceUrl` and never mount a fake player. `media_status` is stored on the item; if it is missing, the client infers File from `mediaId` and Link only from a source URL with no media.
6. **Optional metadata is backward compatible.** New optional fields on the item record: `category`, `subcategory`, `code`, `kind`, `tags`, `source`, `media_status`, `driveId`, `sizeBytes`, `sha256`, `provenance`, plus `posterId`. Older items without them still render. Gallery rails group by `subcategory`, falling back to `category`.
7. **Signed media URLs must be refreshed.** HMAC URLs previously expired mid-session (env default was 90s; code default 120s) because `mediaExpiresAt` was unused. The client now re-fetches `/api/items` about 20s before the soonest expiry, again on `visibilitychange` / resume, and once on a media `error`. Video `src` swaps keep `currentTime` and pause state. TTL is raised to **15 minutes (900s)** — still short-lived, still HMAC-signed, much less churn on a phone that stays in the foreground with wake lock.
8. **Poster generation happens at push time**, not in the Vercel function (no ffmpeg there). `bin/push` runs ffmpeg locally for videos when no `--poster` is given.
9. **Motion and data.** `prefers-reduced-motion: reduce` turns off chrome fade. Data-saver disables in-view previews even if the setting is on.
10. **Security is unchanged.** Token gate, `X-Robots-Tag: noindex`, PWA scope under `/v/<token>`, and Blob CAS for `events.json` stay in place. The Drive mirror remains metadata-only (no signed URLs).

## Interaction map

| Gesture | Feed / gallery card | Fullscreen player |
| --- | --- | --- |
| Tap | Open player (File) or source (Link only) | Play/pause; show chrome |
| Double-tap | — | Seek −10s / +10s (left / right half) |
| Swipe up / down | Pull-to-refresh on the feed | Next / previous File item; down on first item closes (History API Back) |
| Swipe left / right | Scroll a gallery rail | Next / previous File item in the current rail, then the next rail (feed uses feed order); peek neighbors; edge resistance; axis-locked so it does not fight scrub, double-tap, long-press 2×, or pinch |
| Android / PWA Back | — | Closes only the overlay (pushState on open, replaceState between items, history.back() on Close). Reload does not restore a stale overlay. |
| Similar | — | A compact “Similar” control (collapsed by default on a phone) reveals poster thumbs. Tapping one opens that item in the same overlay (`replaceState`). |
| Long-press (~450ms) | Enter bulk-select (haptic; cancelled by scroll / pull-to-refresh) | — |
| Rail **Select** | Enter select mode and select that whole rail | — |
| Android / PWA Back | Exits select mode first, then the player overlay | Closes only the overlay |
| Escape / Close | — | Dismiss |
| Long session | Signed URLs refresh in the background | Same; playing time is preserved |

## What this pass ships vs later

**Ships now:** signed-URL refresh + 15 min TTL; Live / Gallery tabs; category rails; File / Link only badges; optional metadata fields; first-frame posters at ingest and for the five Card Clips already in the log; 3s preview opt-in; fullscreen player with auto-hiding chrome, tap play/pause, double-tap seek, long-press 2×, vertical swipe, horizontal peek swipe with edge resistance, scrub bar, mute, safe-area insets, reduced-motion and data-saver respect; Android / PWA Back closes only the overlay via the History API; mute, per-clip watch position (resume bars), and “new since last visit” badges in `localStorage`; snap between items and preload the next file; loop or auto-advance at clip end (setting, default loop); Media Session lock-screen controls; `navigator.vibrate` haptic ticks on swipe and long-press (no-op under reduced motion); visible Retry on media error; service-worker cache-first for posters (query-stripped keys so signed URLs can rotate); pull-to-refresh on the feed; “Similar to this” in the fullscreen player, scored client-side from the loaded feed (tag Jaccard, category / subcategory / source bonuses, File preference); bulk-select (long-press or rail Select) with sequential same-origin Download, optional Share/Save, Send to sourcing, Queue for Canva, and device-local favourites.

**Later, if needed:** true shared-element open/close; infinite gallery paging (the log is still a single list); Web Push / Ably as the live transport; a dedicated “Card Clips” filter chip if categories multiply; generating posters inside the serverless ingest path without ffmpeg.
