import { signedMediaPath } from "./sign";
import { PublicItem, ViewerItem } from "./types";

export function present(item: ViewerItem): PublicItem {
  if (!item.mediaId) return { ...item };
  const signed = signedMediaPath(item.mediaId);
  const isImage = (item.mediaType || "").startsWith("image/");
  return {
    ...item,
    mediaUrl: signed.url,
    thumbUrl: isImage ? signed.url : undefined,
    mediaExpiresAt: signed.exp,
  };
}
