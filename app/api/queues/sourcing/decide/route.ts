import { NextRequest, NextResponse } from "next/server";
import { isViewerOrIngestAuthed, noIndexHeaders } from "@/lib/auth";
import { recordOutcomeSafe } from "@/lib/outcomes";
import { decideSourcing, SourcingDecideError } from "@/lib/queues";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noIndexHeaders });
}

export async function POST(req: NextRequest) {
  if (!isViewerOrIngestAuthed(req)) return json({ error: "Unauthorized" }, 401);
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const decision = body.decision;
  if (decision !== "approve" && decision !== "reject") {
    return json({ error: "decision must be approve or reject" }, 400);
  }
  const started = Date.now();
  try {
    const result = await decideSourcing({
      decision,
      requestId: typeof body.requestId === "string" ? body.requestId : undefined,
      id: typeof body.id === "string" ? body.id : undefined,
      index: typeof body.index === "number" ? body.index : typeof body.index === "string" ? Number(body.index) : undefined,
      note: typeof body.note === "string" ? body.note : undefined,
      decidedBy: typeof body.decidedBy === "string" ? body.decidedBy : "api",
    });
    recordOutcomeSafe({
      system: "viewer",
      action: "sourcing_decide",
      ok: true,
      target: result.decision,
      method: "POST",
      latency_ms: Date.now() - started,
    });
    return json(result);
  } catch (err) {
    if (err instanceof SourcingDecideError) {
      recordOutcomeSafe({
        system: "viewer",
        action: "sourcing_decide",
        ok: false,
        method: "POST",
        error_class: err.status === 409 ? "already_decided" : err.status === 404 ? "not_found" : "bad_request",
        latency_ms: Date.now() - started,
      });
      return json({ error: err.message }, err.status);
    }
    recordOutcomeSafe({
      system: "viewer",
      action: "sourcing_decide",
      ok: false,
      method: "POST",
      error_class: "decide_failed",
      latency_ms: Date.now() - started,
    });
    throw err;
  }
}
