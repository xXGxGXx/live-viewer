# Viewer action queues

Bulk-select in the phone viewer can send items to two durable Blob queues. A later sourcing pipeline or assistant consumes them; this document is the contract. Records never include signed media URLs.

Both files are private Vercel Blob objects, updated with the same compare-and-swap (`ifMatch` + strong ETag) pattern as `viewer/events.json`. The authenticated viewer-token API is:

- `GET/POST/DELETE /api/queues/sourcing`
- `GET/POST/DELETE /api/queues/canva`

Auth: `?token=` query or `Authorization: Bearer <VIEWER_TOKEN>`. Ingest secrets are not accepted. `POST` body is `{ "ids": ["item-id", ...] }` (max 50). `DELETE ?requestId=` removes one record (used to undo a test enqueue). Duplicate pending item ids are counted as `alreadyQueued` and not appended again.

Limits: 50 ids per request, 500 records per queue file.

## `viewer/queues/sourcing.json`

```json
{
  "updatedAt": "2026-12-01T00:00:00.000Z",
  "items": [
    {
      "requestId": "uuid",
      "id": "item-uuid",
      "code": "keepers",
      "driveId": "optional-google-drive-id",
      "kind": "clip",
      "title": "Card Clips preview · keepers",
      "category": "Card Clips",
      "subcategory": "keepers",
      "source": "google-drive",
      "tags": ["card-clips", "preview", "clip"],
      "media_status": "file",
      "provenance": "optional",
      "requestedAt": "2026-12-01T00:00:00.000Z",
      "status": "pending"
    }
  ]
}
```

`status` starts as `pending`. The sourcing module (and the viewer Pending sheet) decide records through the contract below. Treat unknown statuses as pending.

## `viewer/queues/canva.json`

The Canva upload itself happens server- or assistant-side later. This queue is only a request list:

```json
{
  "updatedAt": "2026-12-01T00:00:00.000Z",
  "items": [
    {
      "requestId": "uuid",
      "id": "item-uuid",
      "code": "keepers",
      "driveId": "optional-google-drive-id",
      "kind": "clip",
      "requestedAt": "2026-12-01T00:00:00.000Z"
    }
  ]
}
```


## Approve / reject contract

The sourcing module under `/workspace/sourcing` (and the voice assistant during a call) must use these endpoints. Do not write `viewer/queues/sourcing.json` directly. Records never include signed media URLs.

Auth: viewer token (`?token=` or `Authorization: Bearer <VIEWER_TOKEN>`) **or** ingest secret (`Authorization: Bearer <INGEST_SECRET>`). Enqueue (`POST /api/queues/sourcing`) and test cleanup (`DELETE`) stay viewer-token only.

### `GET /api/queues/sourcing/pending`

Returns only `pending` records, with a stable **1-based** `index` into the current pending list (oldest pending is `1`). Use this list for voice prompts such as "approve number 1".

```json
{
  "updatedAt": "2026-12-01T00:00:00.000Z",
  "count": 1,
  "items": [
    {
      "index": 1,
      "requestId": "uuid",
      "id": "item-uuid",
      "code": "keepers",
      "title": "Card Clips preview · keepers",
      "category": "Card Clips",
      "subcategory": "keepers",
      "kind": "clip",
      "source": "google-drive",
      "tags": ["card-clips", "preview", "clip"],
      "media_status": "file",
      "driveId": "optional",
      "provenance": "optional",
      "requestedAt": "2026-12-01T00:00:00.000Z",
      "status": "pending"
    }
  ]
}
```

`GET /api/queues/sourcing` still returns the full queue (pending, approved, and rejected) plus `pending` as a count. The sourcing module should prefer `/pending` when it only needs work to decide.

### `POST /api/queues/sourcing/decide`

Body:

```json
{
  "decision": "approve",
  "requestId": "uuid",
  "id": "item-uuid",
  "index": 1,
  "note": "optional, max 500 chars",
  "decidedBy": "sourcing"
}
```

`decision` is required and must be `"approve"` or `"reject"`. Locate the record with **one** of:

1. `requestId` (preferred, unique, unchanged if the pending list is reordered)
2. `index` — 1-based into the **current** pending list from `GET …/pending`
3. `id` — first pending record with that item id

If more than one locator is sent, priority is `requestId`, then `index`, then `id`. A successful decision sets `status` to `approved` or `rejected`, writes `decidedAt` (ISO-8601), optional `decidedBy` (max 64) and `note`, and updates `updatedAt`.

Responses:

- `200` `{ "ok": true, "decision": "approve"|"reject", "item": {…record}, "index": 1, "pending": { updatedAt, count, items } }` — `pending` is the list after this decision so the caller does not need a second GET.
- `400` missing locator or invalid `decision`
- `401` bad auth
- `404` no matching record, or `index` out of range
- `409` the record is already approved or rejected (idempotent clients should treat this as already done)

The viewer Pending sheet (`Pending` in the header, live via SSE `sourcing` events on `/api/stream`, polling fallback on the same GET) calls this API as `decidedBy: "viewer"`. The sourcing module should send `decidedBy: "sourcing"` (or `"assistant"` for a voice decision). Decisions appear on the phone immediately because the SSE stream polls the queue about every 2 seconds and emits a `sourcing` event when `updatedAt` changes.
