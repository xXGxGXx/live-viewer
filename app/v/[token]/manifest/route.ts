import { NextResponse } from "next/server";
import { isValidViewerToken, noIndexHeaders } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!isValidViewerToken(token)) {
    return new NextResponse("Unauthorized", { status: 401, headers: noIndexHeaders });
  }
  const start = `/v/${token}`;
  const manifest = {
    id: start,
    name: "Live viewer",
    short_name: "Viewer",
    description: "Private live content viewer",
    start_url: start,
    scope: start,
    display: "standalone",
    background_color: "#0c0d10",
    theme_color: "#0c0d10",
    lang: "en",
    prefer_related_applications: false,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    share_target: {
      action: `${start}/share`,
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [
          {
            name: "media",
            accept: ["image/*", "video/*", "audio/*", "image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"],
          },
        ],
      },
    },
  };
  return new NextResponse(JSON.stringify(manifest), {
    status: 200,
    headers: {
      ...noIndexHeaders,
      "Content-Type": "application/manifest+json; charset=utf-8",
    },
  });
}
