import { NextRequest, NextResponse } from "next/server";
import { isValidViewerToken, noIndexHeaders } from "@/lib/auth";

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!isValidViewerToken(token)) {
    return new NextResponse("Unauthorized", { status: 401, headers: noIndexHeaders });
  }
  const manifest = {
    name: "Live viewer",
    short_name: "Viewer",
    start_url: `/v/${token}`,
    scope: `/v/${token}`,
    display: "standalone",
    background_color: "#0c0d10",
    theme_color: "#0c0d10",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
  return NextResponse.json(manifest, {
    headers: {
      ...noIndexHeaders,
      "content-type": "application/manifest+json",
    },
  });
}
