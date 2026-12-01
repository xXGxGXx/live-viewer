import { NextRequest, NextResponse } from "next/server";
import { isViewerAuthed, noIndexHeaders } from "@/lib/auth";
import { buildHealthReport } from "@/lib/health";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (!isViewerAuthed(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noIndexHeaders });
  }
  const report = await buildHealthReport();
  return NextResponse.json(report, { status: 200, headers: { ...noIndexHeaders, "Cache-Control": "private, max-age=15" } });
}
