import { NextRequest, NextResponse } from "next/server";
import { isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { summarizeOutcomes } from "@/lib/outcomes";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isViewerOrIngestAuthed(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noIndexHeaders });
  }
  const summary = await summarizeOutcomes();
  return NextResponse.json(summary, { status: 200, headers: { ...noIndexHeaders, "Cache-Control": "private, no-store" } });
}
