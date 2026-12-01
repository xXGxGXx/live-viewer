import { NextRequest, NextResponse } from "next/server";
import { isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { listPendingSourcing } from "@/lib/queues";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isViewerOrIngestAuthed(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noIndexHeaders });
  }
  const snap = await listPendingSourcing();
  return NextResponse.json(snap, { headers: noIndexHeaders });
}
