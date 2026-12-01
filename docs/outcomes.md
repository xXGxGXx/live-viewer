# Outcome log

The awareness loop records successes and failures from the viewer and from sibling systems (sourcing, retrieval, transcripts). The sourcing learner seeds its priors from `GET /api/outcomes/summary`. This is an ops log, not a media catalog, and it never stores signed URLs.

## Auth

`POST /api/outcomes` and `GET /api/outcomes/summary` accept the viewer token (`?token=` or `Authorization: Bearer <VIEWER_TOKEN>`) or the ingest secret (`Authorization: Bearer <INGEST_SECRET>`). Both are `noindex`.

## Event shape

```json
{
  "ts": "2026-12-01T00:00:00.000Z",
  "firstTs": "2026-12-01T00:00:00.000Z",
  "lastTs": "2026-12-01T00:00:05.000Z",
  "count": 3,
  "system": "viewer",
  "action": "media_refresh",
  "target": "optional-label",
  "host": "optional-host",
  "method": "optional-method",
  "rung": "optional-rung",
  "ok": true,
  "error_class": "optional_class",
  "latency_ms": 120
}
```

- `system` is an allowlist: `viewer` | `sourcing` | `retrieval` | `transcripts`.
- `action` must match `^[a-zA-Z][a-zA-Z0-9_.:-]{0,63}$`.
- If `rung` is present it must match `^[a-z][a-z0-9_-]{0,31}$` (blocks path/URL evasion).
- `count` (default 1), `firstTs`, and `lastTs` are used when the client aggregates repeated events instead of dropping them under throttle.
- POST body is `{ "events": [ ... ] }` (max 100). Invalid events are skipped and counted in `skipped`.

## Storage

Daily CAS shards at `viewer/outcomes/YYYY-MM-DD.json` (UTC), same `ifMatch` + strong ETag pattern as the event log:

```json
{ "updatedAt": "...", "events": [ /* OutcomeEvent */ ] }
```

Cap: 8000 events per day shard.

## Summary

`GET /api/outcomes/summary` returns windowed **and** decayed rates (24 hour half-life) for 24h and 7d, rolled up by system, action, and host/method (host falls back to `target`, method to `rung`):

```json
{
  "generatedAt": "...",
  "halfLifeHours": 24,
  "windows": {
    "24h": { "ok": 0, "fail": 0, "total": 0, "rate": 0, "decayedOk": 0, "decayedTotal": 0, "decayedRate": 0, "bySystem": {}, "byAction": {}, "byHostMethod": {} },
    "7d": { }
  }
}
```

`rate` is raw `ok/total` in the window. `decayedRate` is the same counts weighted by `exp(-ln(2) * ageHours / 24)`.

## Client beacons

The viewer queues events in `localStorage` (`live-viewer:outcomes-spool`). Repeated events in the spool are **aggregated** (`count`, `firstTs`, `lastTs`) rather than dropped when a flush is delayed. The spool survives being offline and is flushed with `navigator.sendBeacon` (or `fetch` + `keepalive`) on a 5s timer, `visibilitychange`, `online`, and `pagehide`. A failed flush merges the batch back into the spool so no event is discarded.

Client events include media refresh ok/fail, Retry taps, and SSE connect/reconnect.

## Server events

Route handlers record ingest, direct Blob upload, media signing / missing media, queue writes, and SSE start/fail. CAS retries and exhausted give-ups on `mutateJsonDoc` / `appendItem` are also recorded. Successes are logged as well as failures so rates are meaningful. Individual signed-media `200` hits are not logged (too chatty for CAS); use the download endpoint and client media-refresh / Retry events for media success rates.

The logger never throws: a failure to record an outcome is swallowed so it cannot take down a request.

## Sourcing contract

The sourcing module posts the same event shape (system `sourcing`) and should read `windows["24h"]` / `windows["7d"]` decayed rates as priors. Matching sourcing-side fixes: try/finally on every stage, credit only after verify, cache hits excluded, decay, durable spool, and a rung allowlist that blocks evasion.
