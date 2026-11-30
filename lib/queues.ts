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
