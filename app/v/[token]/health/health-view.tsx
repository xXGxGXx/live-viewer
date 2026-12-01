"use client";

import { useEffect, useState } from "react";
import type { HealthReport } from "@/lib/health-types";

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fmtTime(iso?: string | number | null): string {
  if (!iso) return "—";
  const d = typeof iso === "number" ? new Date(iso) : new Date(iso);
  if (!Number.isFinite(d.getTime())) return "—";
  return d.toLocaleString();
}

function pct(n: number | null): string {
  return n == null ? "n/a" : `${n}%`;
}

export default function HealthView({ token }: { token: string }) {
  const [report, setReport] = useState<HealthReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/health?token=${encodeURIComponent(token)}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as HealthReport;
        if (!stopped) setReport(data);
      } catch (err) {
        if (!stopped) setError(err instanceof Error ? err.message : "Failed to load health");
      }
    };
    load();
    const id = window.setInterval(load, 120_000);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [token]);

  return (
    <main className="health-page">
      <header className="health-top">
        <p className="health-kicker">Live viewer</p>
        <h1>Health</h1>
        <p className="meta">{error ? error : report ? `Updated ${fmtTime(report.generatedAt)}` : "Loading…"}</p>
      </header>
      {report ? (
        <section className="health-grid">
          <article className="health-card">
            <h2>Uptime</h2>
            <p className="health-big">{pct(report.uptime.pct24h)} <span>24h</span></p>
            <p className="meta">7d {pct(report.uptime.pct7d)} · {report.uptime.beats24h} beats / 24h · last {fmtTime(report.uptime.lastBeat)}</p>
            <p className="meta">Expected every {report.uptime.intervalMinutes} min (cron or box pinger).</p>
          </article>
          <article className="health-card">
            <h2>Last push</h2>
            {report.lastPush ? (
              <>
                <p className="health-big">{report.lastPush.code || report.lastPush.title}</p>
                <p className="meta">{report.lastPush.title}</p>
                <p className="meta">{fmtTime(report.lastPush.createdAt)}</p>
              </>
            ) : (
              <p className="meta">No items in the log.</p>
            )}
          </article>
          <article className="health-card">
            <h2>Storage</h2>
            <p className="health-big">{fmtBytes(report.storage.bytes)}</p>
            <p className="meta">{report.storage.blobs} blobs · cached {fmtTime(report.storage.cachedAt)}</p>
          </article>
          <article className="health-card">
            <h2>Errors (24h)</h2>
            <p className="health-big">{report.errors24h}</p>
            <p className="meta">From the outcome log (failures only).</p>
          </article>
          <article className="health-card">
            <h2>SSE</h2>
            <p className="health-big">{report.sse.status}</p>
            <p className="meta">
              24h {report.sse.ok24h} ok / {report.sse.fail24h} fail
              {report.sse.rate24h != null ? ` · rate ${(report.sse.rate24h * 100).toFixed(0)}%` : ""}
            </p>
          </article>
          <article className="health-card">
            <h2>Queues</h2>
            <p className="meta">Sourcing {report.queues.sourcingPending} pending / {report.queues.sourcing} total</p>
            <p className="meta">Canva {report.queues.canva}</p>
            <p className="meta">Transcripts {report.queues.transcripts}</p>
          </article>
          <article className="health-card">
            <h2>Deploy</h2>
            <p className="health-mono">{report.deployId || "local / unknown"}</p>
          </article>
        </section>
      ) : null}
    </main>
  );
}
