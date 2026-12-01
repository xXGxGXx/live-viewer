import { NextRequest, NextResponse } from "next/server";
import { isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { MAX_BATCH, appendOutcomes, sanitizeEvent } from "@/lib/outcomes";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noIndexHeaders });
}

export async function POST(req: NextRequest) {
  if (!isViewerOrIngestAuthed(req)) return json({ error: "Unauthorized" }, 401);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }
  const rawList = Array.isArray(body)
    ? body
    : body && typeof body === "object" && Array.isArray((body as { events?: unknown }).events)
      ? (body as { events: unknown[] }).events
      : body
        ? [body]
        : [];
  if (!rawList.length) return json({ error: "events is required" }, 400);
  if (rawList.length > MAX_BATCH) return json({ error: `At most ${MAX_BATCH} events per request` }, 400);
  const events = rawList.map((row) => sanitizeEvent(row)).filter((row): row is NonNullable<typeof row> => Boolean(row));
  const skipped = rawList.length - events.length;
  const result = await appendOutcomes(events);
  return json({ ok: true, accepted: result.accepted, skipped: result.skipped + skipped });
}
