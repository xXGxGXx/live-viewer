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

`status` starts as `pending`. Approve/reject is a later step; consumers should treat unknown statuses as pending.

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
