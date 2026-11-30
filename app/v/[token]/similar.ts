import type { PublicItem } from "@/lib/types";

const LIMIT = 8;
const TAG_WEIGHT = 3;
const CATEGORY_BONUS = 1;
const SUB_OR_SOURCE_BONUS = 0.45;
const FILE_BONUS = 0.15;

function norm(value?: string): string {
  return (value || "").trim().toLowerCase();
}

export function tagSet(item: PublicItem): Set<string> {
  const tags = Array.isArray(item.tags) ? item.tags : [];
  return new Set(tags.map((t) => norm(String(t))).filter(Boolean));
}

export function sourceKey(item: PublicItem): string {
  const explicit = norm(item.source);
  if (explicit) return explicit;
  const url = item.sourceUrl || "";
  if (/drive\.google\.com/i.test(url)) return "google-drive";
  return "";
}

export function similarityScore(current: PublicItem, other: PublicItem): number {
  const a = tagSet(current);
  const b = tagSet(other);
  let intersection = 0;
  for (const tag of a) if (b.has(tag)) intersection += 1;
  const union = a.size + b.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;
  let score = jaccard * TAG_WEIGHT;
  if (norm(current.category) && norm(current.category) === norm(other.category)) score += CATEGORY_BONUS;
  if (norm(current.subcategory) && norm(current.subcategory) === norm(other.subcategory)) {
    score += SUB_OR_SOURCE_BONUS;
  }
  const src = sourceKey(current);
  if (src && src === sourceKey(other)) score += SUB_OR_SOURCE_BONUS;
  const file = other.media_status === "file" || Boolean(other.mediaId);
  score += file ? FILE_BONUS : 0;
  return score;
}

function newestFirst(items: PublicItem[]): PublicItem[] {
  return items.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1));
}

function isPlayable(item: PublicItem): boolean {
  return item.media_status === "file" || Boolean(item.mediaId);
}

/** Rank catalog items similar to `current`. Excludes the current item. No URLs involved. */
export function similarItems(current: PublicItem, catalog: PublicItem[], limit = LIMIT): PublicItem[] {
  const cap = Math.max(1, Math.min(limit, 8));
  const others = catalog.filter((item) => item.id !== current.id && isPlayable(item));
  const scored = others
    .map((item) => ({ item, score: similarityScore(current, item) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || (a.item.createdAt < b.item.createdAt ? 1 : -1));
  if (scored.length) return scored.slice(0, cap).map((row) => row.item);

  const cat = norm(current.category);
  const sameCategory = newestFirst(others.filter((item) => cat && norm(item.category) === cat));
  if (sameCategory.length) return sameCategory.slice(0, cap);
  return newestFirst(others).slice(0, cap);
}

/** Stable memo key: catalog identity and similarity fields only — never signed URLs. */
export function similarCatalogKey(catalog: PublicItem[]): string {
  return catalog
    .map((item) =>
      [
        item.id,
        (item.tags || []).join(","),
        item.category || "",
        item.subcategory || "",
        item.source || "",
        item.media_status || "",
        item.kind || "",
        item.code || "",
      ].join("|"),
    )
    .join(";");
}
