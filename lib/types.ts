export type MediaStatus = "file" | "link";

export type ViewerItem = {
  id: string;
  createdAt: string;
  title: string;
  status: string;
  sourceUrl?: string;
  storage?: string;
  mediaId?: string;
  mediaType?: string;
  mediaName?: string;
  /** First-frame or still poster stored beside the media. */
  posterId?: string;
  category?: string;
  code?: string;
  /** Honest availability: "file" has playable media; "link" is source-only. */
  media_status?: MediaStatus;
  driveId?: string;
  sizeBytes?: number;
  sha256?: string;
  provenance?: string;
};

export type PublicItem = ViewerItem & {
  thumbUrl?: string;
  mediaUrl?: string;
  posterUrl?: string;
  mediaExpiresAt?: number;
};
