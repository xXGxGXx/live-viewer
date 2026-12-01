import { randomUUID } from "crypto";
import { loadItems, loadJsonDoc, mutateJsonDoc } from "./store";
import type { ViewerItem } from "./types";

export const SOURCING_QUEUE_PATH = "viewer/queues/sourcing.json";
export const CANVA_QUEUE_PATH = "viewer/queues/canva.json";
export const MAX_QUEUE_BATCH = 50;
export const MAX_QUEUE_LENGTH = 500;

export type SourcingQueueRecord = {
  requestId: string;
  id: string;
  code?: string;
  driveId?: string;
  kind?: string;
  title?: string;
  category?: string;
  subcategory?: string;
  source?: string;
  tags?: string[];
  media_status?: string;
  provenance?: string;
  requestedAt: string;
  status: "pending" | "approved" | "rejected";
  decidedAt?: string;
  decidedBy?: string;
  note?: string;
};

export type PendingSourcingItem = SourcingQueueRecord & { index: number };

export type PendingSourcingSnapshot = {
  updatedAt: string;
  count: number;
  items: PendingSourcingItem[];
};

export type DecideSourcingInput = {
  requestId?: string;
  id?: string;
  index?: number;
  decision: "approve" | "reject";
  note?: string;
  decidedBy?: string;
};

export type DecideSourcingResult = {
  ok: true;
  decision: "approve" | "reject";
  item: SourcingQueueRecord;
  index: number;
  pending: PendingSourcingSnapshot;
};

export class SourcingDecideError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "SourcingDecideError";
    this.status = status;
  }
};

export type CanvaQueueRecord = {
  requestId: string;
  id: string;
  code?: string;
  driveId?: string;
  kind?: string;
  requestedAt: string;
};

export type QueueFile<T> = {
  updatedAt: string;
  items: T[];
};

const emptyQueue = <T>(): QueueFile<T> => ({ updatedAt: new Date(0).toISOString(), items: [] });

function catalogSlice(item: ViewerItem) {
  return {
    id: item.id,
    code: item.code,
    driveId: item.driveId,
    kind: item.kind,
    title: item.title,
    category: item.category,
    subcategory: item.subcategory,
    source: item.source,
    tags: item.tags,
    media_status: item.media_status,
    provenance: item.provenance,
  };
}

export async function loadSourcingQueue(): Promise<QueueFile<SourcingQueueRecord>> {
  return loadJsonDoc(SOURCING_QUEUE_PATH, emptyQueue<SourcingQueueRecord>());
}

export async function loadCanvaQueue(): Promise<QueueFile<CanvaQueueRecord>> {
  return loadJsonDoc(CANVA_QUEUE_PATH, emptyQueue<CanvaQueueRecord>());
}

export type EnqueueResult = {
  queued: number;
  alreadyQueued: number;
  skipped: number;
  unknown: number;
  total: number;
  requestIds: string[];
};

export async function enqueueSourcing(ids: string[]): Promise<EnqueueResult> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].slice(0, MAX_QUEUE_BATCH);
  const catalog = await loadItems();
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const now = new Date().toISOString();
  const result: EnqueueResult = { queued: 0, alreadyQueued: 0, skipped: 0, unknown: 0, total: 0, requestIds: [] };

  await mutateJsonDoc(SOURCING_QUEUE_PATH, emptyQueue<SourcingQueueRecord>(), (doc) => {
    const items = doc.items.slice();
    const pendingIds = new Set(items.filter((row) => row.status === "pending").map((row) => row.id));
    for (const id of unique) {
      const item = byId.get(id);
      if (!item) {
        result.unknown += 1;
        continue;
      }
      if (pendingIds.has(id)) {
        result.alreadyQueued += 1;
        continue;
      }
      if (items.length >= MAX_QUEUE_LENGTH) {
        result.skipped += 1;
        continue;
      }
      const record: SourcingQueueRecord = {
        requestId: randomUUID(),
        ...catalogSlice(item),
        requestedAt: now,
        status: "pending",
      };
      items.push(record);
      pendingIds.add(id);
      result.queued += 1;
      result.requestIds.push(record.requestId);
    }
    result.total = items.length;
    return { updatedAt: now, items };
  });
  return result;
}

export async function enqueueCanva(ids: string[]): Promise<EnqueueResult> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].slice(0, MAX_QUEUE_BATCH);
  const catalog = await loadItems();
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const now = new Date().toISOString();
  const result: EnqueueResult = { queued: 0, alreadyQueued: 0, skipped: 0, unknown: 0, total: 0, requestIds: [] };

  await mutateJsonDoc(CANVA_QUEUE_PATH, emptyQueue<CanvaQueueRecord>(), (doc) => {
    const items = doc.items.slice();
    const existing = new Set(items.map((row) => row.id));
    for (const id of unique) {
      const item = byId.get(id);
      if (!item) {
        result.unknown += 1;
        continue;
      }
      if (existing.has(id)) {
        result.alreadyQueued += 1;
        continue;
      }
      if (items.length >= MAX_QUEUE_LENGTH) {
        result.skipped += 1;
        continue;
      }
      const record: CanvaQueueRecord = {
        requestId: randomUUID(),
        id: item.id,
        code: item.code,
        driveId: item.driveId,
        kind: item.kind,
        requestedAt: now,
      };
      items.push(record);
      existing.add(id);
      result.queued += 1;
      result.requestIds.push(record.requestId);
    }
    result.total = items.length;
    return { updatedAt: now, items };
  });
  return result;
}

export async function removeQueueRecord(queue: "sourcing" | "canva", requestId: string): Promise<{ removed: boolean; total: number }> {
  const now = new Date().toISOString();
  let removed = false;
  if (queue === "sourcing") {
    const next = await mutateJsonDoc(SOURCING_QUEUE_PATH, emptyQueue<SourcingQueueRecord>(), (doc) => {
      const items = doc.items.filter((row) => {
        if (row.requestId === requestId) {
          removed = true;
          return false;
        }
        return true;
      });
      return { updatedAt: now, items };
    });
    return { removed, total: next.items.length };
  }
  const next = await mutateJsonDoc(CANVA_QUEUE_PATH, emptyQueue<CanvaQueueRecord>(), (doc) => {
    const items = doc.items.filter((row) => {
      if (row.requestId === requestId) {
        removed = true;
        return false;
      }
      return true;
    });
    return { updatedAt: now, items };
  });
  return { removed, total: next.items.length };
}

export function pendingSourcingSnapshot(doc: QueueFile<SourcingQueueRecord>): PendingSourcingSnapshot {
  const items = doc.items
    .filter((row) => row.status === "pending")
    .map((row, i) => ({ ...row, index: i + 1 }));
  return { updatedAt: doc.updatedAt, count: items.length, items };
}

export async function listPendingSourcing(): Promise<PendingSourcingSnapshot> {
  return pendingSourcingSnapshot(await loadSourcingQueue());
}

/** Decide a pending sourcing record. Locator priority: requestId, then 1-based index into the current pending list, then item id (first pending match). */
export async function decideSourcing(input: DecideSourcingInput): Promise<DecideSourcingResult> {
  const decision = input.decision;
  if (decision !== "approve" && decision !== "reject") {
    throw new SourcingDecideError(400, "decision must be approve or reject");
  }
  const indexNum = typeof input.index === "number" ? Math.trunc(input.index) : Number.NaN;
  const hasIndex = Number.isFinite(indexNum);
  if (!input.requestId && !input.id && !hasIndex) {
    throw new SourcingDecideError(400, "requestId, id, or index is required");
  }

  const now = new Date().toISOString();
  let decided: SourcingQueueRecord | null = null;
  let decidedIndex = 0;
  let pendingAfter: PendingSourcingSnapshot = { updatedAt: now, count: 0, items: [] };

  await mutateJsonDoc(SOURCING_QUEUE_PATH, emptyQueue<SourcingQueueRecord>(), (doc) => {
    const pending = doc.items.filter((row) => row.status === "pending");
    let target: SourcingQueueRecord | undefined;
    if (input.requestId) {
      target = doc.items.find((row) => row.requestId === input.requestId);
    } else if (hasIndex) {
      if (indexNum < 1 || indexNum > pending.length) {
        throw new SourcingDecideError(404, "index out of range");
      }
      target = pending[indexNum - 1];
    } else if (input.id) {
      target = pending.find((row) => row.id === input.id);
    }
    if (!target) throw new SourcingDecideError(404, "record not found");
    if (target.status !== "pending") {
      throw new SourcingDecideError(409, `already ${target.status}`);
    }
    decidedIndex = pending.findIndex((row) => row.requestId === target!.requestId) + 1;
    const items = doc.items.map((row) => {
      if (row.requestId !== target!.requestId) return row;
      decided = {
        ...row,
        status: decision === "approve" ? "approved" : "rejected",
        decidedAt: now,
        decidedBy: input.decidedBy?.trim().slice(0, 64) || undefined,
        note: input.note?.trim().slice(0, 500) || undefined,
      };
      return decided;
    });
    const updated = { updatedAt: now, items };
    pendingAfter = pendingSourcingSnapshot(updated);
    return updated;
  });

  if (!decided) throw new SourcingDecideError(500, "decision did not persist");
  return { ok: true, decision, item: decided, index: decidedIndex, pending: pendingAfter };
}
