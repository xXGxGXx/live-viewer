export type RealtimeMode = "ably" | "sse";

export function realtimeMode(): RealtimeMode {
  return process.env.ABLY_API_KEY ? "ably" : "sse";
}
