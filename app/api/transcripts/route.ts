import { NextRequest, NextResponse } from "next/server";
import { isViewerAuthed, isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { recordOutcomeSafe } from "@/lib/outcomes";
import { loadTranscript, loadTranscriptIndex, saveTranscript } from "@/lib/transcripts";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noIndexHeaders });
}

export async function GET(req: NextRequest) {
  if (!isViewerAuthed(req)) return json({ error: "Unauthorized" }, 401);
  const index = await loadTranscriptIndex();
  const withText = req.nextUrl.searchParams.get("text") !== "0";
  if (!withText) return json(index);
  const items = [];
  for (const row of index.items) {
    const doc = await loadTranscript(row.id);
    items.push({
      id: row.id,
      updatedAt: doc?.updatedAt || row.updatedAt,
      language: doc?.language || row.language,
      chars: doc?.text.length ?? row.chars,
      text: doc?.text || "",
    });
  }
  return json({ updatedAt: index.updatedAt, items });
}

export async function POST(req: NextRequest) {
  if (!isViewerOrIngestAuthed(req)) return json({ error: "Unauthorized" }, 401);
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return json({ error: "id is required" }, 400);
  const started = Date.now();
  try {
    const record = await saveTranscript({
      id,
      jobId: typeof body.jobId === "string" ? body.jobId : undefined,
      language: typeof body.language === "string" ? body.language : undefined,
      text: typeof body.text === "string" ? body.text : undefined,
      vtt: typeof body.vtt === "string" ? body.vtt : undefined,
      segments: Array.isArray(body.segments) ? (body.segments as Array<{ start: number; end: number; text: string }>) : undefined,
      source: typeof body.source === "string" ? body.source : "api",
      durationSeconds: typeof body.durationSeconds === "number" ? body.durationSeconds : undefined,
    });
    recordOutcomeSafe({
      system: "transcripts",
      action: "write",
      ok: true,
      method: "POST",
      latency_ms: Date.now() - started,
    });
    return json({ ok: true, id: record.id, transcriptRef: `viewer/transcripts/items/${record.id}.json`, language: record.language, chars: record.text.length, updatedAt: record.updatedAt });
  } catch (err) {
    const message = err instanceof Error ? err.message : "write failed";
    const bad = /required|exceeds|bytes/i.test(message);
    recordOutcomeSafe({
      system: "transcripts",
      action: "write",
      ok: false,
      method: "POST",
      error_class: bad ? "bad_request" : "write_failed",
      latency_ms: Date.now() - started,
    });
    if (bad) return json({ error: message }, 400);
    throw err;
  }
}
