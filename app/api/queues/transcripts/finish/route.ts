import { NextRequest, NextResponse } from "next/server";
import { isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { recordOutcomeSafe } from "@/lib/outcomes";
import { finishTranscriptJob } from "@/lib/transcripts";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noIndexHeaders });
}

export async function POST(req: NextRequest) {
  if (!isViewerOrIngestAuthed(req)) return json({ error: "Unauthorized" }, 401);
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const jobId = typeof body.jobId === "string" ? body.jobId.trim() : "";
  const status = body.status === "failed" || body.status === "done" ? body.status : "";
  if (!jobId || !status) return json({ error: "jobId and status (done|failed) are required" }, 400);
  const started = Date.now();
  try {
    const job = await finishTranscriptJob(jobId, status, {
      error: typeof body.error === "string" ? body.error : undefined,
      transcriptRef: typeof body.transcriptRef === "string" ? body.transcriptRef : undefined,
    });
    if (!job) return json({ error: "job not found" }, 404);
    recordOutcomeSafe({
      system: "transcripts",
      action: "finish",
      ok: status === "done",
      method: "POST",
      error_class: status === "failed" ? "job_failed" : undefined,
      latency_ms: Date.now() - started,
    });
    return json({ ok: true, job });
  } catch (err) {
    recordOutcomeSafe({
      system: "transcripts",
      action: "finish",
      ok: false,
      method: "POST",
      error_class: "finish_failed",
      latency_ms: Date.now() - started,
    });
    throw err;
  }
}
