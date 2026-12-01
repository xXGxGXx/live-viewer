import { randomUUID } from "crypto";
import { enqueueSourcing } from "./queues";
import { appendItem } from "./store";
import type { ViewerItem } from "./types";
import { present } from "./present";
import { enqueueTranscriptJobs, isTranscribable } from "./transcripts";

export const SHARE_TAGS = ["inbox", "share-target"];
export const SHARE_CATEGORY = "Inbox";
export const SHARE_SOURCE = "share-target";
export const MAX_SHARE_FILES = 10;

export function firstSharedUrl(url: string, text: string): string {
  const direct = (url || "").trim();
  if (/^https?:\/\//i.test(direct)) return direct;
  const found = (text || "").match(/https?:\/\/[^\s<>"']+/i);
  return found ? found[0].replace(/[).,;]+$/, "") : "";
}

export function kindFromType(type: string, name = ""): "clip" | "still" | undefined {
  const t = (type || "").toLowerCase();
  const n = name.toLowerCase();
  if (t.startsWith("video/") || t.startsWith("audio/") || /\.(mp4|webm|mov|m4v|m4a|mp3)$/.test(n)) return "clip";
  if (t.startsWith("image/") || /\.(png|jpe?g|gif|webp)$/.test(n)) return "still";
  return undefined;
}

export function inboxItemBase(title: string): ViewerItem {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    createdAt: now,
    title: title.trim() || "Shared item",
    status: "shared",
    category: SHARE_CATEGORY,
    tags: [...SHARE_TAGS],
    source: SHARE_SOURCE,
    provenance: "web-share-target",
  };
}

export type SharedFileRef = {
  id?: string;
  mediaPath?: string;
  mediaType?: string;
  mediaName?: string;
  sizeBytes?: number;
};

export type ShareIngestInput = {
  title?: string;
  text?: string;
  url?: string;
  files?: SharedFileRef[];
};

export type ShareIngestResult = {
  items: ReturnType<typeof present>[];
  sourced: string[];
};

export async function ingestSharedContent(input: ShareIngestInput): Promise<ShareIngestResult> {
  const titleHint = (input.title || "").trim();
  const text = (input.text || "").trim();
  const link = firstSharedUrl(input.url || "", text);
  const files = (input.files || []).filter((f) => f.mediaPath || f.id).slice(0, MAX_SHARE_FILES);
  const created: ViewerItem[] = [];

  for (const file of files) {
    const mediaId = file.id || (file.mediaPath || "").split("/").filter(Boolean).pop() || randomUUID();
    const name = file.mediaName || mediaId;
    const type = file.mediaType || "application/octet-stream";
    const item = inboxItemBase(titleHint || name);
    item.id = mediaId;
    item.mediaId = mediaId;
    item.mediaType = type;
    item.mediaName = name;
    item.media_status = "file";
    item.kind = kindFromType(type, name);
    item.sizeBytes = file.sizeBytes;
    item.storage = `blob:viewer/media/${mediaId}`;
    await appendItem(item);
    created.push(item);
    if (isTranscribable(item) && !item.transcriptRef) {
      try {
        await enqueueTranscriptJobs([item.id]);
      } catch {
        /* ingest still succeeds */
      }
    }
  }

  if (link || (text && !files.length)) {
    const item = inboxItemBase(titleHint || text.slice(0, 80) || link || "Shared link");
    if (link) item.sourceUrl = link;
    if (text && text !== item.title) item.provenance = `web-share-target: ${text.slice(0, 200)}`;
    item.media_status = link ? "link" : "link";
    await appendItem(item);
    created.push(item);
    if (link) {
      try {
        await enqueueSourcing([item.id]);
      } catch {
        /* link item is still in the inbox */
      }
    }
  }

  return {
    items: created.map(present),
    sourced: created.filter((row) => row.media_status === "link" && row.sourceUrl).map((row) => row.id),
  };
}
