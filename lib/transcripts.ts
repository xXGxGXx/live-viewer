import { randomUUID } from "crypto";
import { loadItems, loadJsonDoc, mutateJsonDoc, patchItem } from "./store";
import type { ViewerItem } from "./types";
import { textFromVtt, vttFromSegments, vttFromText } from "./vtt";

export const TRANSCRIPT_QUEUE_PATH = "viewer/queues/transcripts.json";
export const TRANSCRIPT_INDEX_PATH = "viewer/transcripts/index.json";
export const TRANSCRIPT_ITEM_PREFIX = "viewer/transcripts/items/";
export const MAX_TRANSCRIPT_BATCH = 50;
export const MAX_TRANSCRIPT_QUEUE = 500;
export const MAX_TRANSCRIPT_BYTES = 200_000;
export const STALE_CLAIM_MS = 15 * 60 * 1000;

export type TranscriptJobStatus = "pending" | "processing" | "done" | "failed";

export type TranscriptJob = {
  jobId: string;
  id: string;
  mediaId?: string;
  code?: string;
  kind?: string;
  mediaType?: string;
  requestedAt: string;
  status: TranscriptJobStatus;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  attempts?: number;
  worker?: string;
  transcriptRef?: string;
};

export type TranscriptRecord = {
  id: string;
  language?: string;
  text: string;
  vtt: string;
  updatedAt: string;
  source?: string;
};

export type TranscriptIndexItem = {
  id: string;
  updatedAt: string;
  language?: string;
  chars: number;
};

export type TranscriptIndex = {
  updatedAt: string;
  items: TranscriptIndexItem[];
};

export type TranscriptQueueFile = {
  updatedAt: string;
  items: TranscriptJob[];
};

export type TranscriptEnqueueResult = {
  queued: number;
  alreadyQueued: number;
  skipped: number;
  unknown: number;
  total: number;
  jobIds: string[];
};

const emptyQueue = (): TranscriptQueueFile => ({ updatedAt: new Date(0).toISOString(), items: [] });
const emptyIndex = (): TranscriptIndex => ({ updatedAt: new Date(0).toISOString(), items: [] });

export function transcriptDocPath(id: string): string {
  return `${TRANSCRIPT_ITEM_PREFIX}${id}.json`;
}

export function isTranscribable(item: ViewerItem): boolean {
  if (!item.mediaId) return false;
  if (item.media_status === "link") return false;
  const kind = (item.kind || "").toLowerCase();
  if (kind === "still") return false;
  const type = (item.mediaType || "").toLowerCase();
  if (type.startsWith("image/")) return false;
  if (kind === "clip" || type.startsWith("video/") || type.startsWith("audio/")) return true;
  // File items without a kind still get a job; the worker can fail cheaply if there is no audio.
  return item.media_status === "file" || Boolean(item.mediaId);
}

export async function loadTranscriptQueue(): Promise<TranscriptQueueFile> {
  return loadJsonDoc(TRANSCRIPT_QUEUE_PATH, emptyQueue());
}

export async function loadTranscriptIndex(): Promise<TranscriptIndex> {
  return loadJsonDoc(TRANSCRIPT_INDEX_PATH, emptyIndex());
}

export async function loadTranscript(id: string): Promise<TranscriptRecord | null> {
  const doc = await loadJsonDoc<TranscriptRecord | { id?: string }>(transcriptDocPath(id), {});
  if (!doc || !doc.id) return null;
  const rec = doc as TranscriptRecord;
  if (rec.source === "deleted") return null;
  if (typeof rec.vtt !== "string" && typeof rec.text !== "string") return null;
  return rec;
}

export function pendingTranscriptDepth(doc: TranscriptQueueFile): number {
  return doc.items.filter((row) => row.status === "pending" || row.status === "processing").length;
}

export async function enqueueTranscriptJobs(ids: string[]): Promise<TranscriptEnqueueResult> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].slice(0, MAX_TRANSCRIPT_BATCH);
  const catalog = await loadItems();
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const now = new Date().toISOString();
  const result: TranscriptEnqueueResult = { queued: 0, alreadyQueued: 0, skipped: 0, unknown: 0, total: 0, jobIds: [] };

  await mutateJsonDoc(TRANSCRIPT_QUEUE_PATH, emptyQueue(), (doc) => {
    const items = doc.items.slice();
    const blocked = new Set(
      items.filter((row) => row.status === "pending" || row.status === "processing").map((row) => row.id),
    );
    for (const id of unique) {
      const item = byId.get(id);
      if (!item) {
        result.unknown += 1;
        continue;
      }
      if (!isTranscribable(item)) {
        result.skipped += 1;
        continue;
      }
      if (blocked.has(id)) {
        result.alreadyQueued += 1;
        continue;
      }
      if (items.length >= MAX_TRANSCRIPT_QUEUE) {
        result.skipped += 1;
        continue;
      }
      const job: TranscriptJob = {
        jobId: randomUUID(),
        id: item.id,
        mediaId: item.mediaId,
        code: item.code,
        kind: item.kind,
        mediaType: item.mediaType,
        requestedAt: now,
        status: "pending",
        attempts: 0,
      };
      items.push(job);
      blocked.add(id);
      result.queued += 1;
      result.jobIds.push(job.jobId);
    }
    result.total = items.length;
    return { updatedAt: now, items };
  });
  return result;
}

function isClaimable(row: TranscriptJob, now: number, staleMs: number): boolean {
  if (row.status === "pending") return true;
  return Boolean(
    row.status === "processing" &&
      row.startedAt &&
      now - Date.parse(row.startedAt) > staleMs,
  );
}

export async function claimTranscriptJob(worker: string, staleMs = STALE_CLAIM_MS): Promise<TranscriptJob | null> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const peek = await loadTranscriptQueue();
  if (!peek.items.some((row) => isClaimable(row, now, staleMs))) return null;
  let claimed: TranscriptJob | null = null;
  await mutateJsonDoc(TRANSCRIPT_QUEUE_PATH, emptyQueue(), (doc) => {
    const items = doc.items.map((row) => {
      if (claimed) return row;
      if (isClaimable(row, now, staleMs)) {
        claimed = {
          ...row,
          status: "processing",
          startedAt: nowIso,
          worker: worker.trim().slice(0, 64) || "worker",
          attempts: (row.attempts || 0) + 1,
          error: row.status === "processing" ? "reclaimed stale lease" : row.error,
        };
        return claimed;
      }
      return row;
    });
    if (!claimed) return doc;
    return { updatedAt: nowIso, items };
  });
  return claimed;
}

export async function finishTranscriptJob(
  jobId: string,
  status: "done" | "failed",
  extra?: { error?: string; transcriptRef?: string },
): Promise<TranscriptJob | null> {
  const now = new Date().toISOString();
  let finished: TranscriptJob | null = null;
  await mutateJsonDoc(TRANSCRIPT_QUEUE_PATH, emptyQueue(), (doc) => {
    const items = doc.items.map((row) => {
      if (row.jobId !== jobId) return row;
      finished = {
        ...row,
        status,
        finishedAt: now,
        error: status === "failed" ? (extra?.error || "failed").slice(0, 500) : undefined,
        transcriptRef: extra?.transcriptRef || row.transcriptRef,
      };
      return finished;
    });
    return { updatedAt: now, items };
  });
  return finished;
}

export async function removeTranscriptJob(jobId: string): Promise<{ removed: boolean; total: number }> {
  const now = new Date().toISOString();
  let removed = false;
  const next = await mutateJsonDoc(TRANSCRIPT_QUEUE_PATH, emptyQueue(), (doc) => {
    const items = doc.items.filter((row) => {
      if (row.jobId === jobId) {
        removed = true;
        return false;
      }
      return true;
    });
    return { updatedAt: now, items };
  });
  return { removed, total: next.items.length };
}

export type SaveTranscriptInput = {
  id: string;
  jobId?: string;
  language?: string;
  text?: string;
  vtt?: string;
  segments?: Array<{ start: number; end: number; text: string }>;
  source?: string;
  durationSeconds?: number;
};

export async function saveTranscript(input: SaveTranscriptInput): Promise<TranscriptRecord> {
  let vtt = (input.vtt || "").trim();
  let text = typeof input.text === "string" ? input.text.trim() : "";
  if (!vtt && input.segments) vtt = vttFromSegments(input.segments);
  else if (!vtt && typeof input.text === "string") vtt = vttFromText(text, input.durationSeconds || 3);
  if (!text && vtt) text = textFromVtt(vtt);
  if (!vtt) throw new Error("vtt, text, or segments is required");
  if (Buffer.byteLength(vtt, "utf8") > MAX_TRANSCRIPT_BYTES || Buffer.byteLength(text, "utf8") > MAX_TRANSCRIPT_BYTES) {
    throw new Error(`transcript exceeds ${MAX_TRANSCRIPT_BYTES} bytes`);
  }
  const record: TranscriptRecord = {
    id: input.id,
    language: input.language?.trim().slice(0, 16) || "en",
    text,
    vtt,
    updatedAt: new Date().toISOString(),
    source: input.source?.trim().slice(0, 64) || "api",
  };
  const ref = transcriptDocPath(record.id);
  await mutateJsonDoc(ref, record, () => record);
  await mutateJsonDoc(TRANSCRIPT_INDEX_PATH, emptyIndex(), (doc) => {
    const items = doc.items.filter((row) => row.id !== record.id);
    items.push({ id: record.id, updatedAt: record.updatedAt, language: record.language, chars: record.text.length });
    items.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    return { updatedAt: record.updatedAt, items };
  });
  await patchItem(record.id, { transcriptRef: ref });
  if (input.jobId) {
    await finishTranscriptJob(input.jobId, "done", { transcriptRef: ref });
  } else {
    const queue = await loadTranscriptQueue();
    const open = queue.items.find((row) => row.id === record.id && (row.status === "pending" || row.status === "processing"));
    if (open) await finishTranscriptJob(open.jobId, "done", { transcriptRef: ref });
  }
  return record;
}

export async function deleteTranscript(id: string): Promise<boolean> {
  const existing = await loadTranscript(id);
  const now = new Date().toISOString();
  await mutateJsonDoc(TRANSCRIPT_INDEX_PATH, emptyIndex(), (doc) => ({
    updatedAt: now,
    items: doc.items.filter((row) => row.id !== id),
  }));
  await mutateJsonDoc(transcriptDocPath(id), { id, text: "", vtt: "", updatedAt: now, source: "deleted" }, () => ({
    id,
    text: "",
    vtt: "",
    updatedAt: now,
    source: "deleted",
  }));
  const item = (await loadItems()).find((row) => row.id === id);
  if (item?.transcriptRef) {
    await patchItem(id, { transcriptRef: "" });
  }
  return Boolean(existing);
}
