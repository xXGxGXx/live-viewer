import type { MediaKind, MediaStatus, ViewerItem } from "./types";

/** Canonical catalog record. Never includes signed media URLs. */
export type CatalogItem = {
  id: string;
  createdAt: string;
  title: string;
  status: string;
  code?: string;
  kind?: MediaKind;
  category?: string;
  subcategory?: string;
  source?: string;
  tags?: string[];
  media_status?: MediaStatus;
  driveId?: string;
  provenance?: string;
  transcriptRef?: string;
  sourceUrl?: string;
  sizeBytes?: number;
  sha256?: string;
  hasFile?: boolean;
  hasPoster?: boolean;
};

export type CatalogFile = {
  version: 1;
  updatedAt: string;
  items: CatalogItem[];
};

function clean(value?: string): string | undefined {
  const v = value?.trim();
  return v ? v : undefined;
}

function looksSigned(url?: string): boolean {
  if (!url) return false;
  return /[?&]sig=/.test(url) || url.includes("/api/media/");
}

export function toCatalogItem(item: ViewerItem): CatalogItem {
  const tags = Array.isArray(item.tags)
    ? [...new Set(item.tags.map((t) => String(t).trim()).filter(Boolean))]
    : undefined;
  const sourceUrl = looksSigned(item.sourceUrl) ? undefined : clean(item.sourceUrl);
  return {
    id: item.id,
    createdAt: item.createdAt,
    title: item.title,
    status: item.status,
    code: clean(item.code),
    kind: clean(item.kind) as MediaKind | undefined,
    category: clean(item.category),
    subcategory: clean(item.subcategory),
    source: clean(item.source),
    tags: tags && tags.length ? tags : undefined,
    media_status: item.media_status === "file" || item.media_status === "link" ? item.media_status : item.mediaId ? "file" : item.sourceUrl ? "link" : undefined,
    driveId: clean(item.driveId),
    provenance: clean(item.provenance),
    transcriptRef: clean(item.transcriptRef),
    sourceUrl,
    sizeBytes: typeof item.sizeBytes === "number" && Number.isFinite(item.sizeBytes) ? item.sizeBytes : undefined,
    sha256: clean(item.sha256),
    hasFile: Boolean(item.mediaId),
    hasPoster: Boolean(item.posterId),
  };
}

export function buildCatalog(items: ViewerItem[], updatedAt = new Date().toISOString()): CatalogFile {
  const seen = new Map<string, CatalogItem>();
  for (const item of items) {
    if (!item?.id) continue;
    seen.set(item.id, toCatalogItem(item));
  }
  const list = [...seen.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1));
  return { version: 1, updatedAt, items: list };
}
