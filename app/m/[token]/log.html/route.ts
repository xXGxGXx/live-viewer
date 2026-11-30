import { NextResponse } from "next/server";
import { isValidViewerToken, noIndexHeaders } from "@/lib/auth";
import { present } from "@/lib/present";
import { loadItems } from "@/lib/store";

export const dynamic = "force-dynamic";

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!isValidViewerToken(token)) {
    return new NextResponse("Unauthorized", { status: 401, headers: noIndexHeaders });
  }
  const items = (await loadItems()).map(present);
  const rows = items
    .map((item) => {
      const media = item.mediaUrl
        ? item.mediaType?.startsWith("video/")
          ? `<video src="${esc(item.mediaUrl)}" controls preload="metadata" style="max-width:100%"></video>`
          : `<img src="${esc(item.thumbUrl || item.mediaUrl)}" alt="${esc(item.title)}" style="max-width:100%" loading="lazy" />`
        : "";
      const src = item.sourceUrl ? `<div>Source: <a href="${esc(item.sourceUrl)}">${esc(item.sourceUrl)}</a></div>` : "";
      const storage = item.storage ? `<div>Stored: ${esc(item.storage)}</div>` : "";
      return `<article style="border:1px solid #333;border-radius:12px;padding:12px;margin:0 0 12px">
        ${media}
        <h2 style="font-size:1.05rem">${esc(item.title)}</h2>
        <div>${esc(item.status)} · ${esc(item.createdAt)}</div>
        ${src}${storage}
      </article>`;
    })
    .join("\n");
  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" />
<meta name="robots" content="noindex,nofollow,noarchive,nosnippet" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Live viewer log</title>
</head>
<body style="font-family:system-ui,sans-serif;background:#0c0d10;color:#f2f3f5;max-width:42rem;margin:0 auto;padding:16px">
<h1>Live viewer log</h1>
<p>Updated ${esc(new Date().toISOString())}. This page is a pull snapshot, not the live stream.</p>
${rows || "<p>No items yet.</p>"}
</body></html>`;
  return new NextResponse(html, {
    headers: {
      ...noIndexHeaders,
      "content-type": "text/html; charset=utf-8",
    },
  });
}
