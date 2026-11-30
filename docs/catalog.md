# Shared catalog

One canonical metadata schema for the live viewer, the Drive metadata mirror, and later sourcing / transcript / Canva work. The catalog is metadata-only: it never includes signed media URLs, Blob tokens, or file bytes.

## Record fields

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Item id (UUID) |
| `createdAt` | ISO string | Ingest time |
| `title` | string | |
| `status` | string | e.g. `sourced` |
| `code` | string? | Short code, often the rail slug |
| `kind` | `clip` \| `still` \| string? | Inferred from media type when omitted |
| `category` | string? | Collection, e.g. `Card Clips` |
| `subcategory` | string? | Rail, e.g. `keepers` |
| `source` | string? | Origin label, e.g. `google-drive` — not a URL |
| `tags` | string[]? | Freeform catalog tags |
| `media_status` | `file` \| `link`? | Honest availability |
| `driveId` | string? | Google Drive file id |
| `provenance` | string? | How the item was produced |
| `transcriptRef` | string? | Id or path of a stored transcript, when one exists |
| `sourceUrl` | string? | Public source link only (Drive page, etc.). Signed `/api/media` URLs are stripped |
| `sizeBytes` | number? | |
| `sha256` | string? | |
| `hasFile` | boolean? | Whether playable media is stored |
| `hasPoster` | boolean? | Whether a poster is stored |

## File shape

```json
{
  "version": 1,
  "updatedAt": "2026-12-01T00:00:00.000Z",
  "items": []
}
```

Items are newest-first. `lib/catalog.ts` (`toCatalogItem`, `buildCatalog`) is the source of truth used by the API and the export script.

## Access

- `GET /api/catalog` — viewer-token auth (`?token=` or `Authorization: Bearer`). `noindex`, no-store.
- `scripts/export-catalog.ts` writes the same JSON to `/workspace/live-viewer-export/catalog.json` (or a path given as the first argument) for the Drive metadata mirror. Upload to Drive is handled separately; this file contains no binaries and no signed URLs.
