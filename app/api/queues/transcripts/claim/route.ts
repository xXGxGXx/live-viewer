import { NextRequest, NextResponse } from "next/server";
import { isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { recordOutcomeSafe } from "@/lib/outcomes";
import { claimTranscriptJob } from "@/lib/transcripts";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isViewerOrIngestAuthed(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noIndexHeaders });
  }
  let worker = "worker";
  try {
    const body = (await req.json()) as { worker?: unknown };
    if (typeof body.worker === "string" && body.worker.trim()) worker = body.worker.trim();
  } catch {
    /* default worker name */
  }
  const started = Date.now();
  try {
    const job = await claimTranscriptJob(worker);
    recordOutcomeSafe({
      system: "transcripts",
      action: "claim",
      ok: true,
      method: "POST",
      latency_ms: Date.now() - started,
    });
    return NextResponse.json({ ok: true, job }, { headers: noIndexHeaders });
  } catch (err) {
    recordOutcomeSafe({
      system: "transcripts",
      action: "claim",
      ok: false,
      method: "POST",
      error_class: "claim_failed",
      latency_ms: Date.now() - started,
    });
    throw err;
  }
}
