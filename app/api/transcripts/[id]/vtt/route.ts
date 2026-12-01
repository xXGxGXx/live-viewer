import { NextRequest, NextResponse } from "next/server";
import { isViewerAuthed, noIndexHeaders } from "@/lib/auth";
import { loadTranscript } from "@/lib/transcripts";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!isViewerAuthed(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noIndexHeaders });
  }
  const { id } = await ctx.params;
  const doc = await loadTranscript(id || "");
  if (!doc) {
    return NextResponse.json({ error: "Not found" }, { status: 404, headers: noIndexHeaders });
  }
  return new NextResponse(doc.vtt || "WEBVTT\n\n", {
    status: 200,
    headers: {
      ...noIndexHeaders,
      "Content-Type": "text/vtt; charset=utf-8",
    },
  });
}
