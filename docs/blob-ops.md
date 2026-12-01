# Blob operation budget and reduction plan

Not deployed. This documents why the Hobby Blob store was suspended and the
code on branch `blob-op-reduction` that should ship only after the store is
usable again. Official limits and wording: [Vercel Blob usage and pricing](https://vercel.com/docs/vercel-blob/usage-and-pricing) and [Hobby billing cycle](https://vercel.com/docs/plans/hobby#hobby-billing-cycle).

## Official Hobby included limits (team-wide, all Blob stores)

| Resource | Hobby included | Classification |
| --- | --- | --- |
| Storage | 1 GB / month | Monthly average size of all stores |
| Simple operations | 10,000 / month | Cache-miss URL reads, or metadata (`head`) without download |
| Advanced operations | 2,000 / month | `put` / upload, copy, **`list`**, TTL, create store |
| Data transfer | 10 GB / month | Downloads / views |

Deletes are free for billing (they still count toward rate limits). Dashboard browsing also counts as advanced operations. Hobby rate limits: 1,200 simple/min and 900 advanced/min.

Pro (stated publicly): plan **$20 / user / month**. Blob then usage-based: storage starting at **$0.023 / GB**, simple **$0.35 / 1M**, advanced **$4.50 / 1M**, data transfer included in Flat Rate CDN. A 14-day Pro trial exists (one per user, $20 credit); Blob docs say a Pro trial removes the Hobby hard caps.

## What the production code was doing (before this branch)

Per **one open viewer tab** with SSE connected (tick every 500 ms; sourcing + transcript index every ~2 s):

| Path | Blob calls per tick | Per hour | Kind |
| --- | --- | --- | --- |
| `itemsAfter` → `loadItems` → `readBlobLog` | `get` events.json + `head` events.json | 7,200 + 7,200 | simple |
| `loadItems` → `unionLog` → `listItemRecords` | `list` of `viewer/events/items/` | **7,200** | **advanced** |
| Every ~2 s: `listPendingSourcing` + `loadTranscriptIndex` | 2× (`get` + `head`) | 3,600 + 3,600 | simple |

**One tab, one hour:** about **7,200 advanced** (`list`) and **~21,600 simple** (`get`+`head`). Hobby includes **2,000 advanced / month** and **10,000 simple / month**.

Time to exhaust the monthly caps with a single open tab (this code, no other traffic):

- Advanced (`list` every 500 ms): **2,000 / 7,200 × 60 ≈ 17 minutes**
- Simple (`get`+`head` on the log plus 2 s queue/index reads): **10,000 / 21,600 × 60 ≈ 28 minutes**

Hobby SSE `maxDuration` is 300 s, so the phone reconnects at least every 5 minutes; each reconnect still ticks at 500 ms. Two tabs or a polling fallback (client `/api/items` every 2 s, which also called `loadItems` → `list`) multiplies this.

Other contributors (much smaller than SSE `list`, but some would still blow the monthly cap on their own if left running for weeks):

| Source | Cadence | Approx / hour | Notes |
| --- | --- | --- | --- |
| Health pinger `POST /api/health/heartbeat` | 5 min | 12 `get`+`head` + 12 `put` | 12 advanced/hour × 24 × 30 ≈ **8,640 advanced / month**, 4× the Hobby cap, if it ran 24/7 |
| Transcript worker `--loop` | 30 s idle claim | 120 `mutateJsonDoc` | Idle claims always wrote a new `updatedAt`, so ~**120 advanced puts / hour**. 15 minutes of idle looping ≈ 30 writes |
| Health page | client poll 30 s, `storageUsed` `list` every 5 min | 120 `loadItems` (each with a `list`) plus cache writes | Leaving `/health` open was another `list` stream |
| CAS + outcomes | per ingest / SSE start / beacon | low tens / hour in normal use | `recordOutcomeSafe` writes a daily shard; SSE start recorded an outcome |
| Health `storageUsed` | `list prefix=viewer/` | 12/hour when uncached | Already cached 5 minutes |
| Client polling fallback | 2 s | 1,800 `loadItems` / hour | Only when SSE errors |

Storage (9.64 MB / 52 files on `live-viewer-media`; the other three team stores were 0 bytes) is ~1% of the 1 GB cap. Data transfer of small JSON documents even at 500 ms is tens to hundreds of MB/hour, not 10 GB, unless media was repeatedly `get()`’d uncached. The cap that matches both the symptoms and the code is **operations**, almost certainly **advanced `list` first**, with simple `get`/`head` close behind.

The store was created 07:52 and marked `limits-exceeded-suspended` at 10:39 Australia/Brisbane (UTC+10) the same day — about 2 hours 47 minutes of development, verification, an open viewer, and supervisors. That window is more than enough for the SSE `list` loop alone to pass 2,000 advanced operations.

## Changes on this branch (do not deploy until the store works)

1. **No `list()` on the hot path.** `loadItems()` reads only `viewer/events.json`. `unionLog` / `listItemRecords` run only with `loadItems({ recover: true })` after a failed CAS append. Estimated saving: **~7,200 advanced ops/hour per open SSE stream** (essentially all of the advanced burn).
2. **In-memory ETag cache + `head` before `get`.** Unchanged JSON docs short-circuit after one simple `head`. Extra `head` after `get` only when a write needs a strong ETag. Saving: **~7,200 simple `get`s/hour per stream**, plus the follow-up `head`s, once the isolate has a cache. First tick of a new isolate still `get`s.
3. **SSE tick 500 ms → 5 s**; sourcing/transcript side channel every 10 s. Saving vs the old 500 ms head loop: **~7,200 → ~720 simple heads/hour** for events, plus fewer queue/index reads (~360 heads/hour each instead of 1,800).
4. **Skip no-op CAS puts.** `mutateJsonDoc` does not `put` when the document is unchanged.
5. **Idle transcript claims no longer write.** Peek the queue first; only mutate when a pending or stale job exists. Saving if the worker is running idle: **~120 advanced puts/hour**.
6. **Heartbeat Blob persist default 30 minutes** (`HEARTBEAT_PERSIST_MS`). The box pinger may still hit the API every 5 minutes; four of five calls no-op. Saving vs 24/7 5-minute puts: **~12 → ~2 advanced writes/hour** (~1,440/month, under the 2,000 cap if almost nothing else writes). On Pro, set `HEARTBEAT_PERSIST_MS=300000` to restore 5-minute resolution.
7. **Client polling fallback 2 s → 10 s**, and retry SSE after 15 s instead of staying on poll. Health page poll 30 s → 120 s.

### Estimated residual rate (one always-open tab, this branch, store healthy)

- Advanced: ingest/share/queue writes + ~2 heartbeat puts/hour + rare recover `list`. Idle should be **~2–10 advanced/hour**.
- Simple: ~720 event `head`s/hour + ~360 + ~360 side-channel heads, plus reconnect `get`s every ~5 minutes (Hobby SSE duration). About **1,400–1,600 simple/hour**.

That residual simple rate is still **~1,400 × 24 ≈ 33,600/day**, which **does not fit** Hobby’s 10,000 simple/month if a tab stays open 24/7. The hard math: 10,000 simple / 30 / 24 ≈ **13.9 metadata reads per hour**, i.e. one Blob `head` every ~4 minutes, for a single always-on client.

So this branch stops the store being exhausted in minutes and makes short viewing sessions fit, but **always-live 24/7 polling of Blob cannot stay on Hobby**. Options after unsuspend:

- Use the viewer in shorter sessions, or
- Upgrade to Pro (ops are cheap at the stated rates: 1,600 simple/hour is ~1.2M/month ≈ $0.41; advanced at a few thousand a month is cents), or
- Move the live bus off Blob (Ably, already an optional realtime path, or a generation key in a cheaper store). Edge Config is not a 2 s bus: Hobby includes 100,000 Global Config reads / month (~139/hour).

## Deploy rule

Do not `vercel deploy --prod` or merge to `main` until `live-viewer-media` is no longer `limits-exceeded-suspended`. A deploy would not unsuspend the store and would not help reads that still 403.
