import { NextRequest } from "next/server";
import { isValidViewerToken, noIndexHeaders } from "@/lib/auth";
import { present } from "@/lib/present";
import { itemsAfter } from "@/lib/store";
import { recordOutcomeSafe } from "@/lib/outcomes";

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

      const tick = async () => {
        const fresh = await itemsAfter(lastId || undefined);
        for (const item of fresh) {
          send("item", present(item), item.id);
          lastId = item.id;
        }
      };

      try {
        await tick();
        recordOutcomeSafe({ system: "viewer", action: "sse", ok: true, method: "GET" });
        while (!req.signal.aborted) {
          await new Promise((r) => setTimeout(r, 500));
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
