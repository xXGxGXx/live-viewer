import { signedMediaPath } from "./sign";
import { MediaStatus, PublicItem, ViewerItem } from "./types";

export function inferMediaStatus(item: ViewerItem): MediaStatus | undefined {
  if (item.media_status === "file" || item.media_status === "link") return item.media_status;
  if (item.mediaId) return "file";
  if (item.sourceUrl) return "link";
  return undefined;
}

export function inferKind(item: ViewerItem): string | undefined {
  if (item.kind && item.kind.trim()) return item.kind.trim();
  const type = item.mediaType || "";
  if (type.startsWith("video/")) return "clip";
  if (type.startsWith("image/")) return "still";
  return undefined;
}

export function present(item: ViewerItem): PublicItem {
  const media_status = inferMediaStatus(item);
  const kind = inferKind(item);
  if (!item.mediaId && !item.posterId) {
    return { ...item, media_status, kind, hasTranscript: Boolean(item.transcriptRef) };
  }

  let mediaUrl: string | undefined;
  let thumbUrl: string | undefined;
  let posterUrl: string | undefined;
  let exp: number | undefined;

  if (item.mediaId) {
    const signed = signedMediaPath(item.mediaId);
    mediaUrl = signed.url;
    exp = signed.exp;
    if ((item.mediaType || "").startsWith("image/")) thumbUrl = signed.url;
  }
  if (item.posterId) {
    const poster = signedMediaPath(item.posterId);
    posterUrl = poster.url;
    thumbUrl = thumbUrl || poster.url;
    exp = exp ? Math.min(exp, poster.exp) : poster.exp;
  }

  return {
    ...item,
    media_status,
    kind,
    mediaUrl,
    thumbUrl,
    posterUrl,
    mediaExpiresAt: exp,
    hasTranscript: Boolean(item.transcriptRef),
  };
}
