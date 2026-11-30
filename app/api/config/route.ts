import { NextRequest, NextResponse } from "next/server";
import { isValidViewerToken, noIndexHeaders } from "@/lib/auth";
import { realtimeMode } from "@/lib/realtime";
import { DEFAULT_TTL_SECONDS } from "@/lib/sign";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  if (!isValidViewerToken(token)) {
    return new NextResponse("Unauthorized", { status: 401, headers: noIndexHeaders });
  }
  return NextResponse.json(
    { realtime: realtimeMode(), mediaTtlSeconds: DEFAULT_TTL_SECONDS },
    { headers: noIndexHeaders },
  );
}
