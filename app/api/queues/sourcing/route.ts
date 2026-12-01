import { NextRequest, NextResponse } from "next/server";
import { isViewerAuthed, isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { recordOutcomeSafe } from "@/lib/outcomes";
import { enqueueSourcing, loadSourcingQueue, MAX_QUEUE_BATCH, removeQueueRecord } from "@/lib/queues";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noIndexHeaders });
}

function idsFrom(body: unknown): string[] {
  if (!body || typeof body !== "object") return [];
  const rec = body as { ids?: unknown; id?: unknown };
  if (Array.isArray(rec.ids)) return rec.ids.map((v) => String(v));
  if (typeof rec.id === "string") return [rec.id];
  return [];
}

export async function GET(req: NextRequest) {
  if (!isViewerOrIngestAuthed(req)) return json({ error: "Unauthorized" }, 401);
  const doc = await loadSourcingQueue();
  return json({
    updatedAt: doc.updatedAt,
    count: doc.items.length,
    pending: doc.items.filter((row) => row.status === "pending").length,
    items: doc.items,
  });
}

export async function POST(req: NextRequest) {
  if (!isViewerAuthed(req)) return json({ error: "Unauthorized" }, 401);
  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const ids = idsFrom(body);
  if (!ids.length) return json({ error: "ids is required" }, 400);
  if (ids.length > MAX_QUEUE_BATCH) return json({ error: `At most ${MAX_QUEUE_BATCH} ids per request` }, 400);
  const started = Date.now();
  try {
    const result = await enqueueSourcing(ids);
    recordOutcomeSafe({ system: "viewer", action: "queue_write", ok: true, target: "sourcing", method: "POST", latency_ms: Date.now() - started });
    return json({ ok: true, queue: "sourcing", ...result });
  } catch (err) {
    recordOutcomeSafe({ system: "viewer", action: "queue_write", ok: false, target: "sourcing", method: "POST", error_class: "queue_failed", latency_ms: Date.now() - started });
    throw err;
  }
}

export async function DELETE(req: NextRequest) {
  if (!isViewerAuthed(req)) return json({ error: "Unauthorized" }, 401);
  const requestId = req.nextUrl.searchParams.get("requestId") || "";
  if (!requestId) return json({ error: "requestId is required" }, 400);
  const result = await removeQueueRecord("sourcing", requestId);
  return json({ ok: true, queue: "sourcing", ...result });
}
