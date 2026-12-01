import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { isValidIngestAuth, isValidViewerToken, noIndexHeaders } from "@/lib/auth";
import { present } from "@/lib/present";
import { publishLive } from "@/lib/ably-publish";
import { appendItem, itemsAfter, loadItems, mediaExists, saveMedia } from "@/lib/store";
import type { MediaStatus, ViewerItem } from "@/lib/types";
import { recordOutcomeSafe } from "@/lib/outcomes";
import { enqueueTranscriptJobs, isTranscribable } from "@/lib/transcripts";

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


function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}


function parseTags(raw: string, src: FormData | Record<string, unknown>): string[] | undefined {
  if (src instanceof FormData) {
    const many = src.getAll("tags").flatMap((v) => (typeof v === "string" ? v.split(/[,;]/) : []));
    if (many.length > 1 || (many.length === 1 && raw && !raw.trim().startsWith("["))) {
      const list = [...new Set(many.map((s) => s.trim()).filter(Boolean))];
      if (list.length) return list;
    }
  } else if (Array.isArray((src as Record<string, unknown>).tags)) {
    const list = [...new Set(((src as Record<string, unknown>).tags as unknown[]).map((s) => String(s).trim()).filter(Boolean))];
    if (list.length) return list;
  }
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("[")) {
    try {
      const arr = JSON.parse(trimmed) as unknown;
      if (Array.isArray(arr)) {
        const list = [...new Set(arr.map((s) => String(s).trim()).filter(Boolean))];
        return list.length ? list : undefined;
      }
    } catch {
      /* fall through to comma split */
    }
  }
  const list = [...new Set(trimmed.split(/[,;]/).map((s) => s.trim()).filter(Boolean))];
  return list.length ? list : undefined;
}

function applyOptionalMetadata(item: ViewerItem, src: FormData | Record<string, unknown>, posterMediaId?: string) {
  const get = (key: string) => {
    if (src instanceof FormData) return str(src.get(key));
    return str(src[key] ?? src[key.replace("_", "")] ?? "");
  };
  const category = get("category");
  const subcategory = get("subcategory") || get("sub_category");
  const code = get("code");
  const kind = get("kind");
  const source = get("source");
  const driveId = get("driveId") || get("drive_id");
  const provenance = get("provenance");
  const transcriptRef = get("transcriptRef") || get("transcript_ref");
  const sha256 = get("sha256");
  const sizeRaw = get("sizeBytes") || get("size_bytes");
  const statusRaw = (get("media_status") || get("mediaStatus")).toLowerCase();
  const tagsRaw = get("tags");
  if (category) item.category = category;
  if (subcategory) item.subcategory = subcategory;
  if (code) item.code = code;
  if (kind) item.kind = kind;
  if (source) item.source = source;
  if (driveId) item.driveId = driveId;
  if (provenance) item.provenance = provenance;
  if (transcriptRef) item.transcriptRef = transcriptRef;
  if (sha256) item.sha256 = sha256;
  if (sizeRaw && Number.isFinite(Number(sizeRaw))) item.sizeBytes = Number(sizeRaw);
  const tags = parseTags(tagsRaw, src);
  if (tags) item.tags = tags;
  if (statusRaw === "file" || statusRaw === "link") item.media_status = statusRaw as MediaStatus;
  else item.media_status = item.mediaId ? "file" : item.sourceUrl ? "link" : undefined;
  if (posterMediaId) item.posterId = posterMediaId;
}

async function readPosterFromForm(form: FormData): Promise<{ buf: Buffer; type: string; name: string } | null> {
  const file = form.get("poster");
  if (file && typeof file === "object" && "arrayBuffer" in file) {
    const f = file as File;
    const buf = Buffer.from(await f.arrayBuffer());
    if (buf.length === 0) return null;
    return { buf, type: f.type || "image/jpeg", name: f.name || "poster.jpg" };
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

  let mediaPath = "";
  let mediaTypeHint = "";
  let mediaNameHint = "";
  let requestedId = "";
  let metaSource: FormData | Record<string, unknown> | null = null;
  let poster: { buf: Buffer; type: string; name: string } | null = null;

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    metaSource = form;
    title = String(form.get("title") || "");
    status = String(form.get("status") || "sourced");
    sourceUrl = String(form.get("sourceUrl") || "");
    storage = String(form.get("storage") || "");
    mediaPath = String(form.get("mediaPath") || "");
    mediaTypeHint = String(form.get("mediaType") || "");
    mediaNameHint = String(form.get("mediaName") || "");
    requestedId = String(form.get("id") || "");
    media = await readMediaFromForm(form);
    poster = await readPosterFromForm(form);
  } else {
    const body = (await req.json()) as Record<string, unknown>;
    metaSource = body;
    title = String(body.title || "");
    status = String(body.status || "sourced");
    sourceUrl = String(body.sourceUrl || "");
    storage = String(body.storage || "");
    mediaPath = String(body.mediaPath || "");
    mediaTypeHint = String(body.mediaType || "");
    mediaNameHint = String(body.mediaName || "");
    requestedId = String(body.id || "");
    if (body.mediaUrl) {
      const form = new FormData();
      form.set("mediaUrl", String(body.mediaUrl));
      media = await readMediaFromForm(form);
    }
  }

  if (!title.trim()) return json({ error: "title is required" }, 400);

  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const id = uuidRe.test(requestedId) ? requestedId : randomUUID();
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
  } else if (mediaPath) {
    const prefix = "viewer/media/";
    const parts = mediaPath.split("/").filter(Boolean);
    if (parts.length !== 3 || parts[0] !== "viewer" || parts[1] !== "media") {
      return json({ error: "invalid mediaPath" }, 400);
    }
    const mediaId = parts[2];
    if (!(await mediaExists(mediaId))) {
      return json({ error: "mediaPath not found" }, 400);
    }
    item.mediaId = mediaId;
    item.mediaType = mediaTypeHint || "application/octet-stream";
    item.mediaName = mediaNameHint || mediaId;
    item.storage = item.storage || `blob:${prefix}${mediaId}`;
  }

  let posterMediaId: string | undefined;
  if (poster) {
    posterMediaId = `${id}-poster`;
    await saveMedia(posterMediaId, poster.buf, poster.type, poster.name);
  }
  if (metaSource) applyOptionalMetadata(item, metaSource, posterMediaId);
  else item.media_status = item.mediaId ? "file" : item.sourceUrl ? "link" : undefined;

  const started = Date.now();
  try {
    await appendItem(item);
    recordOutcomeSafe({ system: "viewer", action: "ingest", ok: true, method: "POST", latency_ms: Date.now() - started });
  } catch (err) {
    recordOutcomeSafe({
      system: "viewer",
      action: "ingest",
      ok: false,
      method: "POST",
      error_class: "ingest_failed",
      latency_ms: Date.now() - started,
    });
    throw err;
  }
  const publicItem = present(item);
  try {
    await publishLive(publicItem);
  } catch {
    /* live publish is best-effort; the log is the source of truth */
  }
  if (isTranscribable(item) && !item.transcriptRef) {
    try {
      await enqueueTranscriptJobs([item.id]);
    } catch {
      recordOutcomeSafe({ system: "transcripts", action: "queue_write", ok: false, method: "ingest", error_class: "enqueue_failed" });
    }
  }
  return json({ item: publicItem }, 201);
}
