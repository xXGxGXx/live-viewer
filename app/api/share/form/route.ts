import { NextRequest, NextResponse } from "next/server";
import { isViewerAuthed, noIndexHeaders, readViewerToken } from "@/lib/auth";
import { ingestSharedContent } from "@/lib/share";
import { saveMedia } from "@/lib/store";
import { randomUUID } from "crypto";
import { recordOutcomeSafe } from "@/lib/outcomes";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function redirectTo(req: NextRequest, token: string, query: Record<string, string>) {
  const url = req.nextUrl.clone();
  url.pathname = `/v/${token}/share`;
  url.search = "";
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, { status: 303, headers: noIndexHeaders });
}

export async function POST(req: NextRequest) {
  if (!isViewerAuthed(req)) {
    return new NextResponse("Not found", { status: 404, headers: noIndexHeaders });
  }
  const token = readViewerToken(req) || "";
  const started = Date.now();
  try {
    const form = await req.formData();
    const title = String(form.get("title") || "");
    const text = String(form.get("text") || "");
    const url = String(form.get("url") || "");
    const files: { id: string; mediaPath: string; mediaType: string; mediaName: string; sizeBytes: number }[] = [];
    const incoming = [...form.getAll("media"), ...form.getAll("file"), ...form.getAll("files")];
    for (const part of incoming) {
      if (typeof part !== "object" || !("arrayBuffer" in part)) continue;
      const file = part as File;
      const buf = Buffer.from(await file.arrayBuffer());
      if (!buf.length) continue;
      if (buf.length > 3.5 * 1024 * 1024) {
        recordOutcomeSafe({ system: "viewer", action: "share_ingest", ok: false, method: "POST", error_class: "too_large", latency_ms: Date.now() - started });
        return redirectTo(req, token, { error: "too-large" });
      }
      const id = randomUUID();
      await saveMedia(id, buf, file.type || "application/octet-stream", file.name || id);
      files.push({
        id,
        mediaPath: `viewer/media/${id}`,
        mediaType: file.type || "application/octet-stream",
        mediaName: file.name || id,
        sizeBytes: buf.length,
      });
    }
    const result = await ingestSharedContent({ title, text, url, files });
    recordOutcomeSafe({
      system: "viewer",
      action: "share_ingest",
      ok: true,
      method: "POST",
      latency_ms: Date.now() - started,
      count: result.items.length,
    });
    return redirectTo(req, token, { added: String(result.items.length) });
  } catch (err) {
    recordOutcomeSafe({
      system: "viewer",
      action: "share_ingest",
      ok: false,
      method: "POST",
      error_class: "share_failed",
      latency_ms: Date.now() - started,
    });
    throw err;
  }
}
