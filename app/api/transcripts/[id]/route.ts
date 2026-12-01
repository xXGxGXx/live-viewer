import { NextRequest, NextResponse } from "next/server";
import { isViewerAuthed, isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { deleteTranscript, loadTranscript } from "@/lib/transcripts";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noIndexHeaders });
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!isViewerAuthed(req)) return json({ error: "Unauthorized" }, 401);
  const { id } = await ctx.params;
  if (!id) return json({ error: "Missing id" }, 400);
  const doc = await loadTranscript(id);
  if (!doc) return json({ error: "Not found" }, 404);
  return json({ id: doc.id, language: doc.language, text: doc.text, vtt: doc.vtt, updatedAt: doc.updatedAt, source: doc.source });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!isViewerOrIngestAuthed(req)) return json({ error: "Unauthorized" }, 401);
  const { id } = await ctx.params;
  if (!id) return json({ error: "Missing id" }, 400);
  const removed = await deleteTranscript(id);
  return json({ ok: true, removed });
}
