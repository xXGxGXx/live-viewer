# Per-clip transcripts

Clips that land in the viewer with stored media are queued for transcription. A box-side worker (faster-whisper or any command that implements the `run.sh` contract) writes WebVTT and plain text back through an authenticated API. The phone player shows captions; `GET /api/transcripts` exposes text for client-side search over title, tags, and transcript. Records never include signed media URLs.

## Queue

`viewer/queues/transcripts.json` is a private Blob object, updated with the same compare-and-swap pattern as the other queues.

`POST /api/items` enqueues a job automatically when the new item has file media (not link-only, not a still/image) and no `transcriptRef` yet. The ingest response still succeeds if that enqueue fails; the failure is recorded in the outcome log. Existing clips can be backfilled with `POST /api/queues/transcripts`.

Auth for the queue, claim, download, and write APIs: viewer token (`?token=` or `Authorization: Bearer <VIEWER_TOKEN>`) **or** ingest secret (`Authorization: Bearer <INGEST_SECRET>`). `GET /api/transcripts` and the VTT route are viewer-token only.

### `GET /api/queues/transcripts`

Returns `{ updatedAt, count, pending, items }`. `pending` is the number of `pending` + `processing` jobs (this is also the health dashboard depth).

### `POST /api/queues/transcripts`

Body: `{ "ids": ["item-id", ...] }` (max 50). Skips unknown ids, link-only/stills, and items that already have a pending or processing job. A new job is `{ jobId, id, mediaId, code, kind, mediaType, requestedAt, status: "pending", attempts: 0 }`.

### `POST /api/queues/transcripts/claim`

Body: `{ "worker": "box-whisper" }`. Claims the next `pending` job, or a `processing` job whose lease is older than 15 minutes. Sets `status: "processing"`, `startedAt`, `worker`, and increments `attempts`. Response: `{ ok: true, job }` or `{ ok: true, job: null }` when the queue is idle.

### `DELETE /api/queues/transcripts?jobId=`

Removes one job (test cleanup).

### `POST /api/queues/transcripts/finish`

Body: `{ "jobId", "status": "done"|"failed", "error"?, "transcriptRef"? }`. The worker uses this when ffmpeg or whisper fails so the job does not sit in `processing` until the 15-minute lease expires.

## Write and read

Transcript bodies live at `viewer/transcripts/items/<id>.json` (`{ id, language, text, vtt, updatedAt, source }`). An index at `viewer/transcripts/index.json` lists `{ id, updatedAt, language, chars }` and is what the SSE stream watches.

### `POST /api/transcripts`

Body: `{ "id", "jobId"?, "language"?, "text"?, "vtt"?, "segments"?: [{ start, end, text }], "source"?, "durationSeconds"? }`. Requires `vtt`, `text`, or `segments`. Saving:

1. Stores the document (max 200 KB each for VTT and text)
2. Updates the index
3. Patches the item's `transcriptRef` (no signed URLs)
4. Marks the matching job `done` (`jobId`, or the open job for that item)

### `GET /api/transcripts`

Viewer-token index plus plain `text` for search (`?text=0` skips bodies). No VTT in the index response.

### `GET /api/transcripts/:id`

`{ id, language, text, vtt, updatedAt, source }`.

### `GET /api/transcripts/:id/vtt`

`Content-Type: text/vtt`. The player fetches JSON and attaches cues in-page so captions work with cross-origin signed media URLs.

### `DELETE /api/transcripts/:id`

Removes the index entry and clears `transcriptRef` (used to undo a test write).

## Worker

`scripts/transcribe-worker.ts` claims a job, downloads the file from `GET /api/download/:id` (ingest or viewer auth), converts it to 16 kHz mono WAV with ffmpeg, runs `/workspace/live-viewer-ops/whisper/run.sh` (or `$WHISPER_CMD`) which must write `{ text, language, segments }` JSON, then `POST /api/transcripts`. If a clip has no audio stream, the worker writes an empty VTT/text with `source: "whisper-no-audio"` and marks the job done (the five 3s preview clips are video-only). If no whisper command is installed the worker logs that and exits without failing the queue contract.

The live SSE stream emits a `transcript` event when the index `updatedAt` changes (same ~2s cadence as sourcing). The player then loads captions for the open clip; cards show a **CC** badge.

Health `queues.transcripts` counts pending + processing jobs only.
