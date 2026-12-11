# Adding items (private catalog)

The viewer at https://xxgxgxx.github.io/live-viewer is a **shell only**. The catalog is private and is
never committed here: `data.json` and `*catalog-private*.json` are gitignored, and
`node scripts/check-public-tree.mjs` fails if a catalog or a tube video URL is tracked.

## Build / update the private catalog on the box

```
node scripts/catalog-ingest.mjs --add-json '{"title":"…","url":"https://…","tags":["…"]}'
node scripts/catalog-ingest.mjs --links links.txt        # one URL per line, any site
node scripts/catalog-ingest.mjs --from old-data.json      # legacy rows are converted
```

Output defaults to `/workspace/private-catalog/live-viewer-catalog-private.json`
(override with `--out` or `LV_PRIVATE_CATALOG`). The script refuses to write inside this repo.
Upload the file to private Drive (00-Inbox) and import it in the viewer.

Any site and any link type is accepted (direct files, HLS, Drive, embeds, page links).
The one filter (`filter.js`) skips items flagged non-consensual, hidden-cam/voyeur, or possibly underage.

## Load it in the viewer

☰ Library → **Import JSON file** (Android's picker opens Drive files), **Load** a private URL, or
**Paste links**. Or open `https://xxgxgxx.github.io/live-viewer/#catalog=<private-json-url>`.
The catalog is stored only in the browser's IndexedDB on that device.

## Record schema

`{ id, title, url, source, tags[], thumb?, duration?, driveId? }` — wrapped as `{ "items": [...] }` or a bare array.

## Before committing

```
node --test scripts/catalog-ingest.test.mjs
node scripts/check-public-tree.mjs
```
