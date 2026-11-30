import { NextRequest, NextResponse } from "next/server";
import { isValidViewerToken, noIndexHeaders } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  if (!isValidViewerToken(token)) {
    return new NextResponse("Unauthorized", { status: 401, headers: noIndexHeaders });
  }
  const key = process.env.ABLY_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "Ably is not configured" }, { status: 404, headers: noIndexHeaders });
  }
  const Ably = (await import("ably")).default;
  const client = new Ably.Rest(key);
  const tokenRequest = await client.auth.createTokenRequest({
    capability: JSON.stringify({ "live-viewer": ["subscribe", "history"] }),
    ttl: 60 * 60 * 1000,
  });
  return NextResponse.json(tokenRequest, { headers: noIndexHeaders });
}
