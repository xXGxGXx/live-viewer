import type { PublicItem } from "./types";
import { realtimeMode } from "./realtime";

export async function publishLive(item: PublicItem): Promise<void> {
  if (realtimeMode() !== "ably" || !process.env.ABLY_API_KEY) return;
  const Ably = (await import("ably")).default;
  const client = new Ably.Rest(process.env.ABLY_API_KEY);
  const channel = client.channels.get("live-viewer");
  await channel.publish("item", item);
}
