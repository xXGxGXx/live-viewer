import { NextRequest, NextResponse } from "next/server";
import { isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { recordOutcomeSafe } from "@/lib/outcomes";
import {
  enqueueTranscriptJobs,
  loadTranscriptQueue,
  MAX_TRANSCRIPT_BATCH,
  pendingTranscriptDepth,
  removeTranscriptJob,
} from "@/lib/transcripts";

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
  const doc = await loadTranscriptQueue();
  return json({
    updatedAt: doc.updatedAt,
    count: doc.items.length,
    pending: pendingTranscriptDepth(doc),
    items: doc.items,
  });
}

export async function POST(req: NextRequest) {
  if (!isViewerOrIngestAuthed(req)) return json({ error: "Unauthorized" }, 401);
  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const ids = idsFrom(body);
  if (!ids.length) return json({ error: "ids is required" }, 400);
  if (ids.length > MAX_TRANSCRIPT_BATCH) return json({ error: `At most ${MAX_TRANSCRIPT_BATCH} ids per request` }, 400);
  const started = Date.now();
  try {
    const result = await enqueueTranscriptJobs(ids);
    recordOutcomeSafe({ system: "transcripts", action: "queue_write", ok: true, method: "POST", latency_ms: Date.now() - started });
    return json({ ok: true, queue: "transcripts", ...result });
  } catch (err) {
    recordOutcomeSafe({ system: "transcripts", action: "queue_write", ok: false, method: "POST", error_class: "queue_failed", latency_ms: Date.now() - started });
    throw err;
  }
}

export async function DELETE(req: NextRequest) {
  if (!isViewerOrIngestAuthed(req)) return json({ error: "Unauthorized" }, 401);
  const jobId = req.nextUrl.searchParams.get("jobId") || "";
  if (!jobId) return json({ error: "jobId is required" }, 400);
  const result = await removeTranscriptJob(jobId);
  return json({ ok: true, queue: "transcripts", ...result });
}
