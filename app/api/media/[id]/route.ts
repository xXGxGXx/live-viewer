import { NextRequest, NextResponse } from "next/server";
import { noIndexHeaders } from "@/lib/auth";
import { verifyMediaSignature } from "@/lib/sign";
import { loadMedia } from "@/lib/store";
import { recordOutcomeSafe } from "@/lib/outcomes";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const exp = Number(req.nextUrl.searchParams.get("exp") || "0");
  const sig = req.nextUrl.searchParams.get("sig") || "";
  if (!verifyMediaSignature(id, exp, sig)) {
    recordOutcomeSafe({ system: "viewer", action: "media_sign", ok: false, method: "GET", error_class: "invalid_sig" });
    return new NextResponse("Expired or invalid media link", {
      status: 403,
      headers: { ...noIndexHeaders, "content-type": "text/plain; charset=utf-8" },
    });
  }
  const media = await loadMedia(id);
  if (!media) {
    recordOutcomeSafe({ system: "viewer", action: "media_read", ok: false, method: "GET", error_class: "not_found" });
    return new NextResponse("Not found", { status: 404, headers: noIndexHeaders });
  }
  return new NextResponse(new Uint8Array(media.data), {
    status: 200,
    headers: {
      ...noIndexHeaders,
      "Content-Type": media.contentType,
      "Cache-Control": "private, no-store",
    },
  });
}
