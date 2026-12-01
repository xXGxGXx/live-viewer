export const OUTCOME_SYSTEMS = ["viewer", "sourcing", "retrieval", "transcripts"] as const;
export type OutcomeSystem = (typeof OUTCOME_SYSTEMS)[number];

export type OutcomeEvent = {
  ts: string;
  firstTs?: string;
  lastTs?: string;
  count?: number;
  system: OutcomeSystem;
  action: string;
  target?: string;
  host?: string;
  method?: string;
  rung?: string;
  ok: boolean;
  error_class?: string;
  latency_ms?: number;
};
