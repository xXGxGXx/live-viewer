import { NextRequest } from "next/server";
import { isValidViewerToken, noIndexHeaders } from "@/lib/auth";
import { present } from "@/lib/present";
import { itemsAfter } from "@/lib/store";
import { recordOutcomeSafe } from "@/lib/outcomes";
import { listPendingSourcing } from "@/lib/queues";
import { loadTranscriptIndex } from "@/lib/transcripts";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  if (!isValidViewerToken(token)) {
    return new Response("Unauthorized", { status: 401, headers: noIndexHeaders });
  }

  let lastId = req.headers.get("last-event-id") || req.nextUrl.searchParams.get("after") || "";
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data?: unknown, id?: string) => {
        let chunk = "";
        if (id) chunk += `id: ${id}\n`;
        if (event) chunk += `event: ${event}\n`;
        if (data !== undefined) chunk += `data: ${JSON.stringify(data)}\n`;
        chunk += "\n";
        controller.enqueue(encoder.encode(chunk));
      };

      send("hello", { ok: true, now: Date.now() });

      let lastQueueAt = "";
      let lastTranscriptAt = "";
      let ticks = 0;
      const TICK_MS = 5_000;
      const SIDE_EVERY = 2; // sourcing + transcript index every 10s
      const pushSourcing = async (force = false) => {
        try {
          const snap = await listPendingSourcing();
          if (force || snap.updatedAt !== lastQueueAt) {
            lastQueueAt = snap.updatedAt;
            send("sourcing", snap);
          }
        } catch {
          /* keep the item stream alive if the queue read fails */
        }
      };
      const pushTranscripts = async (force = false) => {
        try {
          const snap = await loadTranscriptIndex();
          if (force || snap.updatedAt !== lastTranscriptAt) {
            lastTranscriptAt = snap.updatedAt;
            send("transcript", { updatedAt: snap.updatedAt, items: snap.items });
          }
        } catch {
          /* keep the item stream alive if the index read fails */
        }
      };

      const tick = async () => {
        const fresh = await itemsAfter(lastId || undefined);
        for (const item of fresh) {
          send("item", present(item), item.id);
          lastId = item.id;
        }
        ticks += 1;
        if (ticks === 1 || ticks % SIDE_EVERY === 0) {
          await pushSourcing(ticks === 1);
          await pushTranscripts(ticks === 1);
        }
      };

      try {
        await tick();
        recordOutcomeSafe({ system: "viewer", action: "sse", ok: true, method: "GET" });
        while (!req.signal.aborted) {
          await new Promise((r) => setTimeout(r, TICK_MS));
          send("ping", { t: Date.now() });
          await tick();
        }
      } catch {
        recordOutcomeSafe({ system: "viewer", action: "sse", ok: false, method: "GET", error_class: "sse_failed" });
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {},
  });

  return new Response(stream, {
    headers: {
      ...noIndexHeaders,
      "Content-Type": "text/event-stream; charset=utf-8",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
