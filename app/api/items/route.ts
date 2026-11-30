import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { isValidIngestAuth, isValidViewerToken, noIndexHeaders } from "@/lib/auth";
import { present } from "@/lib/present";
import { publishLive } from "@/lib/ably-publish";
import { appendItem, itemsAfter, loadItems, saveMedia } from "@/lib/store";
import type { ViewerItem } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noIndexHeaders });
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  if (!isValidViewerToken(token)) return json({ error: "Unauthorized" }, 401);
  const after = req.nextUrl.searchParams.get("after");
  const items = after ? await itemsAfter(after) : (await loadItems()).slice();
  // loadItems is newest-first; catch-up without after should return newest-first for the feed
  const presented = (after ? items.slice().reverse() : items).map(present);
  // Wait: itemsAfter already returns chronological. For initial load we want newest-first.
  // For after, client merges and sorts. Return consistent newest-first always.
  const newestFirst = [...presented].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return json({ items: newestFirst });
}

async function readMediaFromForm(form: FormData): Promise<{ buf: Buffer; type: string; name: string } | null> {
  const file = form.get("media");
  if (file && typeof file === "object" && "arrayBuffer" in file) {
    const f = file as File;
    const buf = Buffer.from(await f.arrayBuffer());
    if (buf.length === 0) return null;
    return { buf, type: f.type || "application/octet-stream", name: f.name || "upload" };
  }
  const url = String(form.get("mediaUrl") || "");
  if (url.startsWith("http://") || url.startsWith("https://")) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch mediaUrl: ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const type = res.headers.get("content-type") || "application/octet-stream";
    const name = url.split("?")[0].split("/").pop() || "remote";
    return { buf, type, name };
  }
  return null;
}

export async function POST(req: NextRequest) {
  if (!isValidIngestAuth(req.headers.get("authorization"))) {
    return json({ error: "Unauthorized" }, 401);
  }

  const contentType = req.headers.get("content-type") || "";
  let title = "";
  let status = "sourced";
  let sourceUrl = "";
  let storage = "";
  let media: { buf: Buffer; type: string; name: string } | null = null;

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    title = String(form.get("title") || "");
    status = String(form.get("status") || "sourced");
    sourceUrl = String(form.get("sourceUrl") || "");
    storage = String(form.get("storage") || "");
    media = await readMediaFromForm(form);
  } else {
    const body = (await req.json()) as Record<string, string>;
    title = String(body.title || "");
    status = String(body.status || "sourced");
    sourceUrl = String(body.sourceUrl || "");
    storage = String(body.storage || "");
    if (body.mediaUrl) {
      const form = new FormData();
      form.set("mediaUrl", body.mediaUrl);
      media = await readMediaFromForm(form);
    }
  }

  if (!title.trim()) return json({ error: "title is required" }, 400);

  const id = randomUUID();
  const item: ViewerItem = {
    id,
    createdAt: new Date().toISOString(),
    title: title.trim(),
    status: status.trim() || "sourced",
    sourceUrl: sourceUrl.trim() || undefined,
    storage: storage.trim() || undefined,
  };

  if (media) {
    item.mediaId = id;
    item.mediaType = media.type;
    item.mediaName = media.name;
    const stored = await saveMedia(id, media.buf, media.type, media.name);
    item.storage = item.storage || stored;
  }

  await appendItem(item);
  const publicItem = present(item);
  try {
    await publishLive(publicItem);
  } catch {
    /* live publish is best-effort; the log is the source of truth */
  }
  return json({ item: publicItem }, 201);
}
