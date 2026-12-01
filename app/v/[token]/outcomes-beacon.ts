"use client";

import type { OutcomeEvent, OutcomeSystem } from "@/lib/outcome-types";

const SPOOL = "live-viewer:outcomes-spool";
const FLUSH_MS = 5000;
const MAX_SPOOL = 200;

type PartialEvent = Omit<OutcomeEvent, "ts" | "system"> & { ts?: string; system?: OutcomeSystem };

function keyOf(event: OutcomeEvent): string {
  return [event.system, event.action, event.target || "", event.host || "", event.method || "", event.rung || "", event.ok ? "1" : "0", event.error_class || ""].join("|");
}

function readSpool(): OutcomeEvent[] {
  try {
    const raw = localStorage.getItem(SPOOL);
    const arr = raw ? (JSON.parse(raw) as OutcomeEvent[]) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writeSpool(events: OutcomeEvent[]) {
  try {
    localStorage.setItem(SPOOL, JSON.stringify(events.slice(-MAX_SPOOL)));
  } catch {
    /* private mode */
  }
}

function mergeEvent(list: OutcomeEvent[], incoming: OutcomeEvent): OutcomeEvent[] {
  const key = keyOf(incoming);
  const count = Math.max(1, incoming.count || 1);
  const ts = incoming.lastTs || incoming.ts;
  const existing = list.find((row) => keyOf(row) === key);
  if (!existing) {
    list.push({
      ...incoming,
      count,
      firstTs: incoming.firstTs || incoming.ts,
      lastTs: ts,
      ts,
    });
    return list;
  }
  existing.count = Math.max(1, existing.count || 1) + count;
  existing.firstTs = existing.firstTs || existing.ts;
  existing.lastTs = ts;
  existing.ts = ts;
  if (incoming.latency_ms != null) existing.latency_ms = incoming.latency_ms;
  return list;
}

let token = "";
let flushTimer: number | null = null;
let flushing = false;

export function recordClientOutcome(event: PartialEvent) {
  const now = new Date().toISOString();
  const full: OutcomeEvent = {
    system: event.system || "viewer",
    action: event.action,
    ok: event.ok,
    ts: event.ts || now,
    firstTs: event.firstTs || event.ts || now,
    lastTs: event.lastTs || event.ts || now,
    count: event.count || 1,
  };
  if (event.target) full.target = event.target;
  if (event.host) full.host = event.host;
  if (event.method) full.method = event.method;
  if (event.rung) full.rung = event.rung;
  if (event.error_class) full.error_class = event.error_class;
  if (event.latency_ms != null) full.latency_ms = event.latency_ms;
  const next = mergeEvent(readSpool(), full);
  writeSpool(next);
  scheduleFlush();
}

function scheduleFlush() {
  if (flushTimer != null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flushOutcomes();
  }, FLUSH_MS);
}

export async function flushOutcomes(): Promise<void> {
  if (flushing || !token) return;
  const batch = readSpool();
  if (!batch.length) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  flushing = true;
  writeSpool([]);
  const body = JSON.stringify({ events: batch });
  const url = `/api/outcomes?token=${encodeURIComponent(token)}`;
  let ok = false;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      ok = navigator.sendBeacon(url, blob);
    }
    if (!ok) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        keepalive: true,
        cache: "no-store",
      });
      ok = res.ok;
    }
  } catch {
    ok = false;
  }
  if (!ok) {
    // Put the batch back, re-aggregating with anything queued while we were sending.
    let restored = readSpool();
    for (const event of batch) restored = mergeEvent(restored, event);
    writeSpool(restored);
  }
  flushing = false;
}

export function installOutcomeFlush(viewerToken: string) {
  token = viewerToken;
  const onFlush = () => {
    void flushOutcomes();
  };
  window.addEventListener("online", onFlush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" || document.visibilityState === "visible") onFlush();
  });
  window.addEventListener("pagehide", onFlush);
  scheduleFlush();
  return () => {
    window.removeEventListener("online", onFlush);
    window.removeEventListener("pagehide", onFlush);
    onFlush();
  };
}
