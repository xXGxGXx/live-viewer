import { loadCanvaQueue, loadSourcingQueue } from "./queues";
import { loadTranscriptQueue, pendingTranscriptDepth } from "./transcripts";
import { loadJsonDoc, loadItems, mutateJsonDoc } from "./store";
import { countErrorsSince, summarizeOutcomes } from "./outcomes";

export const HEARTBEAT_PATH = "viewer/health/heartbeats.json";
export const STORAGE_CACHE_PATH = "viewer/health/storage-cache.json";
export const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000;
/** How often a beat is actually written to Blob. 5-minute pings no-op until this elapses. Override with HEARTBEAT_PERSIST_MS. Default 30 minutes so Hobby's 2k advanced-ops cap is not burned by the pinger alone. */
export const HEARTBEAT_PERSIST_MS = Math.max(
  HEARTBEAT_INTERVAL_MS,
  Number(process.env.HEARTBEAT_PERSIST_MS || 30 * 60 * 1000) || 30 * 60 * 1000,
);
const STORAGE_CACHE_MS = 5 * 60 * 1000;
const WEEK_MS = 7 * 24 * 3_600_000;

export type HeartbeatFile = {
  intervalMs: number;
  beats: number[];
};

export type StorageCache = {
  at: number;
  bytes: number;
  blobs: number;
};

const emptyBeats = (): HeartbeatFile => ({ intervalMs: HEARTBEAT_INTERVAL_MS, beats: [] });

export async function recordHeartbeat(at = Date.now()): Promise<HeartbeatFile> {
  return mutateJsonDoc(HEARTBEAT_PATH, emptyBeats(), (doc) => {
    const cutoff = at - WEEK_MS - HEARTBEAT_INTERVAL_MS;
    const beats = (doc.beats || []).filter((t) => t >= cutoff);
    const persistMs = HEARTBEAT_PERSIST_MS;
    if (!beats.length || at - beats[beats.length - 1] >= persistMs) beats.push(at);
    return { intervalMs: persistMs, beats };
  });
}

export function uptimePercent(beats: number[], windowMs: number, now = Date.now(), intervalMs = HEARTBEAT_INTERVAL_MS): number | null {
  if (windowMs <= 0) return null;
  const from = now - windowMs;
  const inWindow = beats.filter((t) => t >= from - intervalMs && t <= now).sort((a, b) => a - b);
  if (inWindow.length < 2 && now - from > intervalMs * 3) {
    // a single fresh beat after a new deploy is not enough history
    if (!inWindow.length) return null;
  }
  const expected = Math.max(1, Math.round(windowMs / intervalMs));
  let covered = 0;
  let cursor = from;
  for (const t of inWindow) {
    if (t < from - intervalMs) continue;
    const start = Math.max(from, t - intervalMs / 2);
    const end = Math.min(now, t + intervalMs / 2);
    if (end > cursor) {
      covered += end - Math.max(cursor, start);
      cursor = end;
    }
  }
  const pct = (covered / windowMs) * 100;
  return Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
}

async function storageUsed(): Promise<StorageCache> {
  const cached = await loadJsonDoc<StorageCache>(STORAGE_CACHE_PATH, { at: 0, bytes: 0, blobs: 0 });
  if (cached.at && Date.now() - cached.at < STORAGE_CACHE_MS) return cached;
  let bytes = 0;
  let blobs = 0;
  try {
    const configured = Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID || process.env.VERCEL);
    if (configured) {
      const b = await import("@vercel/blob");
      let cursor: string | undefined;
      do {
        const page = await b.list({ prefix: "viewer/", cursor, limit: 1000 });
        for (const info of page.blobs) {
          blobs += 1;
          bytes += Number(info.size || 0);
        }
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
    }
  } catch {
    if (cached.at) return cached;
  }
  const next = { at: Date.now(), bytes, blobs };
  try {
    await mutateJsonDoc(STORAGE_CACHE_PATH, { at: 0, bytes: 0, blobs: 0 }, () => next);
  } catch {
    /* cache write is best-effort */
  }
  return next;
}

async function transcriptQueueDepth(): Promise<number> {
  try {
    return pendingTranscriptDepth(await loadTranscriptQueue());
  } catch {
    return 0;
  }
}

import type { HealthReport } from "./health-types";

export type { HealthReport } from "./health-types";


export async function buildHealthReport(): Promise<HealthReport> {
  const now = new Date();
  const [beatsDoc, items, sourcing, canva, storage, errors24h, summary, transcripts] = await Promise.all([
    loadJsonDoc(HEARTBEAT_PATH, emptyBeats()),
    loadItems(),
    loadSourcingQueue(),
    loadCanvaQueue(),
    storageUsed(),
    countErrorsSince(24 * 3_600_000, now),
    summarizeOutcomes(now).catch(() => null),
    transcriptQueueDepth(),
  ]);
  const beats = beatsDoc.beats || [];
  const newest = items[0];
  const sse = summary?.windows["24h"].byAction["sse"] || summary?.windows["24h"].byAction["sse_connect"];
  let sseStatus = "unknown";
  if (sse && sse.total) sseStatus = sse.fail && sse.ok / sse.total < 0.5 ? "degraded" : "ok";
  else if (beats.length) sseStatus = "unobserved";
  return {
    generatedAt: now.toISOString(),
    deployId: process.env.VERCEL_DEPLOYMENT_ID || null,
    uptime: {
      intervalMinutes: HEARTBEAT_INTERVAL_MS / 60000,
      lastBeat: beats.length ? beats[beats.length - 1] : null,
      pct24h: uptimePercent(beats, 24 * 3_600_000, now.getTime(), beatsDoc.intervalMs || HEARTBEAT_INTERVAL_MS),
      pct7d: uptimePercent(beats, WEEK_MS, now.getTime(), beatsDoc.intervalMs || HEARTBEAT_INTERVAL_MS),
      beats24h: beats.filter((t) => t >= now.getTime() - 24 * 3_600_000).length,
      beats7d: beats.filter((t) => t >= now.getTime() - WEEK_MS).length,
    },
    lastPush: newest
      ? { id: newest.id, title: newest.title, createdAt: newest.createdAt, code: newest.code }
      : null,
    storage: { bytes: storage.bytes, blobs: storage.blobs, cachedAt: storage.at },
    errors24h,
    sse: {
      status: sseStatus,
      ok24h: sse?.ok || 0,
      fail24h: sse?.fail || 0,
      rate24h: sse && sse.total ? sse.rate : null,
    },
    queues: {
      sourcing: sourcing.items.length,
      sourcingPending: sourcing.items.filter((row) => row.status === "pending").length,
      canva: canva.items.length,
      transcripts,
    },
  };
}
