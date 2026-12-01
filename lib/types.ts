export type MediaStatus = "file" | "link";

/** clip = playable video; still = image. Other short labels are allowed. */
export type MediaKind = "clip" | "still" | (string & {});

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
  subcategory?: string;
  code?: string;
  kind?: MediaKind;
  /** Freeform catalog tags used for "Similar to this". */
  tags?: string[];
  /** Origin or collection source, e.g. "google-drive". Not a signed URL. */
  source?: string;
  /** Honest availability: "file" has playable media; "link" is source-only. */
  media_status?: MediaStatus;
  driveId?: string;
  sizeBytes?: number;
  sha256?: string;
  provenance?: string;
  /** Id or path of a stored transcript (VTT/text), when one exists. */
  transcriptRef?: string;
};

export type PublicItem = ViewerItem & {
  thumbUrl?: string;
  mediaUrl?: string;
  posterUrl?: string;
  mediaExpiresAt?: number;
  /** True when a VTT/text transcript is stored for this item. */
  hasTranscript?: boolean;
};
