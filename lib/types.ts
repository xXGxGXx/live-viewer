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
};

export type PublicItem = ViewerItem & {
  thumbUrl?: string;
  mediaUrl?: string;
  mediaExpiresAt?: number;
};
