export type HealthReport = {
  generatedAt: string;
  deployId: string | null;
  uptime: { intervalMinutes: number; lastBeat: number | null; pct24h: number | null; pct7d: number | null; beats24h: number; beats7d: number };
  lastPush: { id: string; title: string; createdAt: string; code?: string } | null;
  storage: { bytes: number; blobs: number; cachedAt: number };
  errors24h: number;
  sse: { status: string; ok24h: number; fail24h: number; rate24h: number | null };
  queues: { sourcing: number; sourcingPending: number; canva: number; transcripts: number };
};
