import { NextRequest, NextResponse } from "next/server";
import { isViewerAuthed, noIndexHeaders } from "@/lib/auth";
import { recordOutcomeSafe } from "@/lib/outcomes";
import { ingestSharedContent, SHARE_SOURCE } from "@/lib/share";
import { loadItems, removeItem } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noIndexHeaders });
}

export async function POST(req: NextRequest) {
  if (!isViewerAuthed(req)) return json({ error: "Unauthorized" }, 401);
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const started = Date.now();
  try {
    const result = await ingestSharedContent({
      title: typeof body.title === "string" ? body.title : undefined,
      text: typeof body.text === "string" ? body.text : undefined,
      url: typeof body.url === "string" ? body.url : undefined,
      files: Array.isArray(body.files) ? (body.files as { id?: string; mediaPath?: string; mediaType?: string; mediaName?: string; sizeBytes?: number }[]) : undefined,
    });
    if (!result.items.length) return json({ error: "title, text, url, or files is required" }, 400);
    recordOutcomeSafe({
      system: "viewer",
      action: "share_ingest",
      ok: true,
      method: "POST",
      latency_ms: Date.now() - started,
      count: result.items.length,
    });
    return json({ ok: true, ...result }, 201);
  } catch (err) {
    recordOutcomeSafe({
      system: "viewer",
      action: "share_ingest",
      ok: false,
      method: "POST",
      error_class: "share_failed",
      latency_ms: Date.now() - started,
    });
    throw err;
  }
}

export async function DELETE(req: NextRequest) {
  if (!isViewerAuthed(req)) return json({ error: "Unauthorized" }, 401);
  const id = req.nextUrl.searchParams.get("id") || "";
  if (!id) return json({ error: "id is required" }, 400);
  const item = (await loadItems()).find((row) => row.id === id);
  if (!item) return json({ error: "Not found" }, 404);
  if (item.source !== SHARE_SOURCE) return json({ error: "only share-target items can be removed this way" }, 409);
  const removed = await removeItem(id);
  return json({ ok: true, removed });
}
