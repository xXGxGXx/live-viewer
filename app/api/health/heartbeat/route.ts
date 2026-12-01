import { NextRequest, NextResponse } from "next/server";
import { isViewerOrIngestAuthed, noIndexHeaders, safeEqual } from "@/lib/auth";
import { recordHeartbeat } from "@/lib/health";

export const dynamic = "force-dynamic";

function isCronAuthed(req: NextRequest): boolean {
  if (isViewerOrIngestAuthed(req)) return true;
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const bearer = req.headers.get("authorization");
  const qs = req.nextUrl.searchParams.get("secret") || req.nextUrl.searchParams.get("token");
  const token = (bearer && bearer.toLowerCase().startsWith("bearer ") ? bearer.slice(7).trim() : "") || qs || "";
  try {
    return Boolean(token) && safeEqual(token, secret);
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  if (!isCronAuthed(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noIndexHeaders });
  }
  const doc = await recordHeartbeat();
  return NextResponse.json(
    { ok: true, lastBeat: doc.beats[doc.beats.length - 1] || null, beats: doc.beats.length },
    { status: 200, headers: noIndexHeaders },
  );
}

export const POST = GET;
