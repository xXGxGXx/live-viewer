import { NextRequest, NextResponse } from "next/server";
import { isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { loadItems, loadMedia } from "@/lib/store";
import { recordOutcomeSafe } from "@/lib/outcomes";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noIndexHeaders });
}

function safeFilename(name: string): string {
  const base = name.trim().replace(/[/\\?%*:|"<>]/g, "_").replace(/\s+/g, " ") || "download";
  return base.slice(0, 180);
}

function extFor(type: string, fallback = ""): string {
  if (fallback && /\.[a-z0-9]{2,5}$/i.test(fallback)) return "";
  if (type.includes("mp4")) return ".mp4";
  if (type.includes("webm")) return ".webm";
  if (type.includes("quicktime")) return ".mov";
  if (type.includes("png")) return ".png";
  if (type.includes("jpeg") || type.includes("jpg")) return ".jpg";
  if (type.includes("webp")) return ".webp";
  if (type.includes("gif")) return ".gif";
  return fallback ? "" : ".bin";
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!isViewerOrIngestAuthed(req)) return json({ error: "Unauthorized" }, 401);
  const { id } = await ctx.params;
  if (!id) return json({ error: "Missing id" }, 400);
  const items = await loadItems();
  const item = items.find((row) => row.id === id);
  if (!item) {
    recordOutcomeSafe({ system: "viewer", action: "download", ok: false, method: "GET", error_class: "not_found" });
    return json({ error: "Not found" }, 404);
  }
  if (!item.mediaId) {
    recordOutcomeSafe({ system: "viewer", action: "download", ok: false, method: "GET", error_class: "link_only" });
    return json({ error: "link-only", message: "This item has no file to download." }, 409);
  }
  const media = await loadMedia(item.mediaId);
  if (!media) {
    recordOutcomeSafe({ system: "viewer", action: "download", ok: false, method: "GET", error_class: "not_found" });
    return json({ error: "Not found" }, 404);
  }
  const rawName = media.filename || item.mediaName || item.code || item.id;
  const filename = safeFilename(rawName) + extFor(media.contentType, media.filename || item.mediaName || "");
  const encoded = encodeURIComponent(filename);
  const bytes = new Uint8Array(media.data);
  recordOutcomeSafe({ system: "viewer", action: "download", ok: true, method: "GET" });
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      ...noIndexHeaders,
      "Content-Type": media.contentType || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}"; filename*=UTF-8''${encoded}`,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, no-store",
    },
  });
}
