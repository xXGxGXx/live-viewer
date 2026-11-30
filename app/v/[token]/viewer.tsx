"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PublicItem } from "@/lib/types";

type Props = { token: string };

type Conn = "connecting" | "sse" | "ably" | "polling" | "hidden" | "error";

export default function Viewer({ token }: Props) {
  const [items, setItems] = useState<PublicItem[]>([]);
  const [conn, setConn] = useState<Conn>("connecting");
  const [wake, setWake] = useState(false);
  const [mode, setMode] = useState<"sse" | "ably" | "poll">("sse");
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const lastIdRef = useRef<string | undefined>(undefined);
  const visibleRef = useRef(true);

  const merge = useCallback((incoming: PublicItem | PublicItem[]) => {
    const list = Array.isArray(incoming) ? incoming : [incoming];
    setItems((prev) => {
      const map = new Map(prev.map((i) => [i.id, i]));
      for (const item of list) map.set(item.id, item);
      const next = Array.from(map.values()).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      if (next[0]) lastIdRef.current = next[0].id;
      return next;
    });
  }, []);

  const catchUp = useCallback(async () => {
    const after = lastIdRef.current ? `&after=${encodeURIComponent(lastIdRef.current)}` : "";
    const res = await fetch(`/api/items?token=${encodeURIComponent(token)}${after}`, { cache: "no-store" });
    if (!res.ok) throw new Error("catch-up failed");
    const data = (await res.json()) as { items: PublicItem[]; realtime?: string };
    merge(data.items);
    return data;
  }, [merge, token]);

  useEffect(() => {
    let es: EventSource | null = null;
    let pollTimer: number | null = null;
    let stopped = false;

    const startPoll = () => {
      setMode("poll");
      setConn("polling");
      const tick = async () => {
        if (stopped || !visibleRef.current) return;
        try {
          await catchUp();
          setConn("polling");
        } catch {
          setConn("error");
        }
      };
      tick();
      pollTimer = window.setInterval(tick, 2000);
    };

    const startSse = () => {
      setMode("sse");
      setConn("connecting");
      const after = lastIdRef.current ? `&after=${encodeURIComponent(lastIdRef.current)}` : "";
      es = new EventSource(`/api/stream?token=${encodeURIComponent(token)}${after}`);
      es.addEventListener("item", (ev) => {
        try {
          merge(JSON.parse((ev as MessageEvent).data) as PublicItem);
          setConn("sse");
        } catch {
          /* ignore malformed */
        }
      });
      es.addEventListener("hello", () => setConn("sse"));
      es.onerror = () => {
        es?.close();
        es = null;
        if (!stopped && visibleRef.current) startPoll();
      };
    };

    const start = async () => {
      try {
        const cfgRes = await fetch(`/api/config?token=${encodeURIComponent(token)}`, { cache: "no-store" });
        const cfg = cfgRes.ok ? ((await cfgRes.json()) as { realtime: string }) : { realtime: "sse" };
        await catchUp();
        if (cfg.realtime === "ably") {
          setMode("ably");
          setConn("ably");
          // Ably key is not present in this build unless ABLY_API_KEY is set
          // and the client would subscribe here. Fall through to SSE as the
          // live path when the SDK handshake is not configured.
        }
        startSse();
      } catch {
        startPoll();
      }
    };

    start();

    const onVis = () => {
      visibleRef.current = document.visibilityState === "visible";
      if (visibleRef.current) {
        catchUp().catch(() => undefined);
        if (!es) startSse();
        if (wake && !wakeRef.current && "wakeLock" in navigator) {
          navigator.wakeLock.request("screen").then((lock) => {
            wakeRef.current = lock;
            lock.addEventListener("release", () => {
              if (wakeRef.current === lock) wakeRef.current = null;
            });
          }).catch(() => undefined);
        }
      } else {
        setConn("hidden");
        es?.close();
        es = null;
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      }
    };
    const onFreeze = () => {
      es?.close();
      es = null;
    };
    const onResume = () => {
      catchUp().catch(() => undefined);
      if (visibleRef.current && !es) startSse();
    };

    document.addEventListener("visibilitychange", onVis);
    document.addEventListener("freeze", onFreeze);
    document.addEventListener("resume", onResume);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    }

    return () => {
      stopped = true;
      es?.close();
      if (pollTimer) clearInterval(pollTimer);
      document.removeEventListener("visibilitychange", onVis);
      document.removeEventListener("freeze", onFreeze);
      document.removeEventListener("resume", onResume);
      wakeRef.current?.release().catch(() => undefined);
    };
  }, [catchUp, merge, token, wake]);

  const toggleWake = async () => {
    if (wake) {
      setWake(false);
      await wakeRef.current?.release().catch(() => undefined);
      wakeRef.current = null;
      return;
    }
    try {
      const lock = await navigator.wakeLock.request("screen");
      wakeRef.current = lock;
      setWake(true);
      lock.addEventListener("release", () => {
        if (wakeRef.current === lock) wakeRef.current = null;
      });
    } catch {
      setWake(false);
    }
  };

  const connLabel = useMemo(() => {
    switch (conn) {
      case "sse":
        return "Live (SSE)";
      case "ably":
        return "Live (Ably)";
      case "polling":
        return "Live (polling fallback)";
      case "hidden":
        return "Paused while hidden";
      case "error":
        return "Reconnecting";
      default:
        return "Connecting";
    }
  }, [conn]);

  return (
    <main className="shell">
      <header className="top">
        <h1>Live viewer</h1>
        <div className="status-line">{connLabel}{mode === "sse" || mode === "poll" ? "" : ""}</div>
        <div className="controls">
          <button type="button" aria-pressed={wake} onClick={toggleWake}>
            {wake ? "Wake lock on" : "Keep screen on"}
          </button>
        </div>
      </header>
      {items.length === 0 ? (
        <p className="empty">Waiting for items. New cards appear here as they are pushed.</p>
      ) : (
        <section className="feed">
          {items.map((item) => (
            <article className="card" key={item.id}>
              {item.thumbUrl || (item.mediaUrl && item.mediaType?.startsWith("image/")) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="thumb"
                  src={item.thumbUrl || item.mediaUrl}
                  alt={item.title}
                  loading="lazy"
                />
              ) : item.mediaUrl && item.mediaType?.startsWith("video/") ? (
                <video className="thumb" src={item.mediaUrl} controls preload="metadata" playsInline />
              ) : item.mediaId ? (
                <div className="thumb-ph" />
              ) : null}
              <div className="body">
                <p className="title">{item.title}</p>
                <p className="row">
                  <span className={`pill ${item.status === "ready" || item.status === "sourced" ? "ok" : ""}`}>
                    {item.status}
                  </span>{" "}
                  <span>{new Date(item.createdAt).toLocaleString()}</span>
                </p>
                {item.sourceUrl ? (
                  <p className="row">
                    Source:{" "}
                    <a href={item.sourceUrl} rel="noreferrer">
                      {item.sourceUrl}
                    </a>
                  </p>
                ) : null}
                {item.storage ? <p className="row">Stored: {item.storage}</p> : null}
              </div>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
