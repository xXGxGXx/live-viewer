"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { PublicItem } from "@/lib/types";
import { DurableVideo } from "./durable-media";
import MediaPlayer from "./media-player";
import { useOverlayHistory } from "./use-overlay-history";
import { getEndMode, getFavourites, getLastVisit, getPositions, getSeen, haptic, isNewItem, markSeen, setEndModePref, stampLastVisit, toggleFavourites } from "./prefs";
import SelectBar from "./select-bar";
import PendingSheet, { type PendingSourcingSnapshot } from "./pending-sheet";
import { SHARE_MAX_BYTES, SHARE_MAX_FILES, canShareFiles, fetchDownloadFile, sleep, triggerDownload } from "./select-actions";
import { installOutcomeFlush, recordClientOutcome } from "./outcomes-beacon";

type Props = { token: string };
type Conn = "connecting" | "sse" | "ably" | "polling" | "hidden" | "error";
type Tab = "live" | "gallery";

const PREVIEW_KEY = "live-viewer:preview3s";
const TAB_KEY = "live-viewer:tab";
const REFRESH_MARGIN_MS = 20_000;

function isFile(item: PublicItem): boolean {
  return item.media_status === "file" || Boolean(item.mediaId);
}

function isLinkOnly(item: PublicItem): boolean {
  return item.media_status === "link" || (!item.mediaId && Boolean(item.sourceUrl));
}

function saveDataOn(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  return Boolean(nav.connection?.saveData);
}

export default function Viewer({ token }: Props) {
  const [items, setItems] = useState<PublicItem[]>([]);
  const [conn, setConn] = useState<Conn>("connecting");
  const [wake, setWake] = useState(false);
  const [mode, setMode] = useState<"sse" | "ably" | "poll">("sse");
  const [tab, setTab] = useState<Tab>("live");
  const [previewOn, setPreviewOn] = useState(false);
  const [endMode, setEndMode] = useState<"loop" | "advance">("loop");
  const [lastVisit, setLastVisit] = useState(0);
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [positions, setPositions] = useState<Record<string, { t: number; d: number }>>({});
  const [failedIds, setFailedIds] = useState<Set<string>>(() => new Set());
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [playerQueue, setPlayerQueue] = useState<PublicItem[]>([]);
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [favourites, setFavourites] = useState<Set<string>>(() => new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shareOk, setShareOk] = useState(false);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [pending, setPending] = useState<PendingSourcingSnapshot>({ updatedAt: "", count: 0, items: [] });
  const pullStart = useRef<number | null>(null);
  const toastTimer = useRef<number | null>(null);
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const lastIdRef = useRef<string | undefined>(undefined);
  const visibleRef = useRef(true);

  useEffect(() => {
    try {
      setPreviewOn(localStorage.getItem(PREVIEW_KEY) === "1");
      const t = localStorage.getItem(TAB_KEY);
      if (t === "gallery" || t === "live") setTab(t);
      setEndMode(getEndMode());
      setLastVisit(getLastVisit());
      setSeen(getSeen());
      setPositions(getPositions());
      setFavourites(getFavourites());
      setShareOk(canShareFiles());
    } catch {
      /* private mode */
    }
    const detachOutcomes = installOutcomeFlush(token);
    const onHide = () => stampLastVisit();
    const onVis = () => {
      if (document.visibilityState === "hidden") onHide();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onHide);
      detachOutcomes();
    };
  }, [token]);

  const persistPreview = (on: boolean) => {
    setPreviewOn(on);
    try {
      localStorage.setItem(PREVIEW_KEY, on ? "1" : "0");
    } catch {
      /* ignore */
    }
  };
  const persistTab = (next: Tab) => {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      /* ignore */
    }
  };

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

  const refreshMedia = useCallback(async () => {
    const started = Date.now();
    try {
      const res = await fetch(`/api/items?token=${encodeURIComponent(token)}`, { cache: "no-store" });
      if (!res.ok) throw new Error("media refresh failed");
      const data = (await res.json()) as { items: PublicItem[] };
      merge(data.items);
      recordClientOutcome({ action: "media_refresh", ok: true, method: "GET", latency_ms: Date.now() - started });
      return data.items;
    } catch (err) {
      recordClientOutcome({ action: "media_refresh", ok: false, method: "GET", error_class: "refresh_failed", latency_ms: Date.now() - started });
      throw err;
    }
  }, [merge, token]);

  const catchUp = useCallback(async () => {
    const after = lastIdRef.current ? `&after=${encodeURIComponent(lastIdRef.current)}` : "";
    const res = await fetch(`/api/items?token=${encodeURIComponent(token)}${after}`, { cache: "no-store" });
    if (!res.ok) throw new Error("catch-up failed");
    const data = (await res.json()) as { items: PublicItem[]; realtime?: string };
    merge(data.items);
    return data;
  }, [merge, token]);

  useEffect(() => {
    const exps = items.map((i) => i.mediaExpiresAt).filter((n): n is number => typeof n === "number");
    if (!exps.length) return;
    const delay = Math.min(...exps) * 1000 - Date.now() - REFRESH_MARGIN_MS;
    const id = window.setTimeout(() => {
      refreshMedia().catch(() => undefined);
    }, Math.max(750, delay));
    return () => window.clearTimeout(id);
  }, [items, refreshMedia]);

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
          await loadPending();
          setConn("polling");
        } catch {
          setConn("error");
        }
      };
      tick();
      pollTimer = window.setInterval(tick, 10_000);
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
      es.addEventListener("hello", () => {
        setConn("sse");
        recordClientOutcome({ action: "sse_connect", ok: true, method: "GET" });
      });
      es.addEventListener("sourcing", (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as PendingSourcingSnapshot;
          if (typeof data.count === "number" && Array.isArray(data.items)) setPending(data);
        } catch {
          /* ignore malformed */
        }
      });
      es.addEventListener("transcript", (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { items?: { id?: string }[] };
          const ids = new Set((data.items || []).map((row) => row.id).filter((id): id is string => Boolean(id)));
          if (!ids.size) return;
          setItems((prev) => prev.map((it) => (ids.has(it.id) ? { ...it, hasTranscript: true, transcriptRef: it.transcriptRef || `viewer/transcripts/items/${it.id}.json` } : it)));
        } catch {
          /* ignore malformed */
        }
      });
      es.onerror = () => {
        recordClientOutcome({ action: "sse_reconnect", ok: false, method: "GET", error_class: "sse_error" });
        es?.close();
        es = null;
        if (!stopped && visibleRef.current) {
          startPoll();
          window.setTimeout(() => {
            if (stopped || !visibleRef.current || es) return;
            if (pollTimer) {
              clearInterval(pollTimer);
              pollTimer = null;
            }
            startSse();
          }, 15_000);
        }
      };
    };

    const start = async () => {
      try {
        const cfgRes = await fetch(`/api/config?token=${encodeURIComponent(token)}`, { cache: "no-store" });
        const cfg = cfgRes.ok ? ((await cfgRes.json()) as { realtime: string }) : { realtime: "sse" };
        await catchUp();
        await loadPending();
        if (cfg.realtime === "ably") {
          setMode("ably");
          setConn("ably");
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
        refreshMedia().catch(() => catchUp().catch(() => undefined));
        if (!es) startSse();
        if (wake && !wakeRef.current && "wakeLock" in navigator) {
          navigator.wakeLock
            .request("screen")
            .then((lock) => {
              wakeRef.current = lock;
              lock.addEventListener("release", () => {
                if (wakeRef.current === lock) wakeRef.current = null;
              });
            })
            .catch(() => undefined);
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
      refreshMedia().catch(() => catchUp().catch(() => undefined));
      if (visibleRef.current && !es) startSse();
    };

    document.addEventListener("visibilitychange", onVis);
    document.addEventListener("freeze", onFreeze);
    document.addEventListener("resume", onResume);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register(`/v/${encodeURIComponent(token)}/sw.js`, { scope: `/v/${token}` })
        .catch(() => undefined);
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
  }, [catchUp, merge, refreshMedia, token, wake]);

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

  const fileQueue = useMemo(() => items.filter(isFile), [items]);
  const { open: openOverlay, change: changeOverlay, close: closeOverlay, openSelect, closeSelect, openPending, closePending } = useOverlayHistory(
    playerId,
    setPlayerId,
    selecting,
    setSelecting,
    pendingOpen,
    setPendingOpen,
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const loadPending = useCallback(async () => {
    try {
      const res = await fetch(`/api/queues/sourcing/pending?token=${encodeURIComponent(token)}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as PendingSourcingSnapshot;
      if (typeof data.count === "number" && Array.isArray(data.items)) setPending(data);
    } catch {
      /* keep last snapshot */
    }
  }, [token]);

  const enterSelect = useCallback((ids?: string[]) => {
    if (ids && ids.length) setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
    openSelect();
  }, [openSelect]);

  const exitSelect = useCallback(() => {
    setSelected(new Set());
    closeSelect();
  }, [closeSelect]);

  const toggleSelected = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!selecting) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        exitSelect();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting, exitSelect]);

  const currentTabItems = tab === "live" ? items : items;

  const rails = useMemo(() => {
    const map = new Map<string, PublicItem[]>();
    for (const item of items) {
      const cat = item.subcategory?.trim() || item.category?.trim() || "Ungrouped";
      const list = map.get(cat) || [];
      list.push(item);
      map.set(cat, list);
    }
    return [...map.entries()];
  }, [items]);

  const galleryQueue = useMemo(() => rails.flatMap(([, list]) => list.filter(isFile)), [rails]);

  const selectedItems = useMemo(() => items.filter((item) => selected.has(item.id)), [items, selected]);

  const runBusy = async (fn: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    try {
      showToast(await fn());
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const onDownloadSelected = () =>
    runBusy(async () => {
      const files = selectedItems.filter(isFile);
      const links = selectedItems.filter((item) => isLinkOnly(item) && !isFile(item));
      let ok = 0;
      const failed: string[] = [];
      for (const item of files) {
        const result = await fetchDownloadFile(token, item.id, item.mediaName || item.code || item.id);
        if (result.ok) {
          triggerDownload(result.file);
          ok += 1;
          await sleep(350);
        } else if (result.skipped) {
          links.push(item);
        } else {
          failed.push(item.code || item.title);
        }
      }
      const bits = [`Downloaded ${ok} file${ok === 1 ? "" : "s"}`];
      if (links.length) bits.push(`skipped ${links.length} link-only`);
      if (failed.length) bits.push(`failed ${failed.length}`);
      return bits.join(" · ");
    });

  const onShareSelected = () =>
    runBusy(async () => {
      const files = selectedItems.filter(isFile);
      const links = selectedItems.filter((item) => isLinkOnly(item) && !isFile(item));
      if (files.length === 0) return links.length ? "Nothing to share — selection is link-only." : "Nothing to share.";
      if (files.length > SHARE_MAX_FILES) return `Share/Save is limited to ${SHARE_MAX_FILES} files. Select fewer, or Download instead.`;
      const known = files.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
      if (known > SHARE_MAX_BYTES) return "Selection is too large to Share/Save here. Use Download instead.";
      const blobs: File[] = [];
      for (const item of files) {
        const result = await fetchDownloadFile(token, item.id, item.mediaName || item.code || item.id);
        if (result.ok) blobs.push(result.file);
      }
      if (!blobs.length) return "Could not prepare files to share.";
      if (!navigator.canShare?.({ files: blobs })) return "This browser cannot share these files. Use Download instead.";
      await navigator.share({ files: blobs, title: "Live viewer" });
      const note = links.length ? ` · skipped ${links.length} link-only` : "";
      return `Shared ${blobs.length} file${blobs.length === 1 ? "" : "s"}${note}`;
    });

  const postQueue = async (queue: "sourcing" | "canva") => {
    const ids = selectedItems.map((item) => item.id);
    const res = await fetch(`/api/queues/${queue}?token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    const data = (await res.json()) as { queued?: number; alreadyQueued?: number; unknown?: number; skipped?: number; error?: string };
    if (!res.ok) throw new Error(data.error || `Queue failed (${res.status})`);
    const bits = [`Queued ${data.queued ?? 0} for ${queue === "canva" ? "Canva" : "sourcing"}`];
    if (data.alreadyQueued) bits.push(`${data.alreadyQueued} already in queue`);
    if (data.unknown) bits.push(`${data.unknown} unknown`);
    if (data.skipped) bits.push(`${data.skipped} skipped`);
    return bits.join(" · ");
  };

  const openItem = (item: PublicItem, queue: PublicItem[]) => {
    if (selecting) {
      toggleSelected(item.id);
      return;
    }
    if (isLinkOnly(item) && !isFile(item)) {
      if (item.sourceUrl) window.open(item.sourceUrl, "_blank", "noopener,noreferrer");
      return;
    }
    if (!isFile(item)) return;
    const q = queue.filter(isFile);
    setPlayerQueue(q.length ? q : [item]);
    openOverlay(item.id);
    markSeen(item.id);
    setSeen((prev) => new Set(prev).add(item.id));
  };

  const onMediaKeyDown = (ev: ReactKeyboardEvent, item: PublicItem, queue: PublicItem[]) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      openItem(item, queue);
    }
  };


  const onFeedTouchStart = (ev: React.TouchEvent) => {
    if (tab !== "live" || refreshing || selecting) return;
    const scroller = ev.currentTarget as HTMLElement;
    if ((scroller.scrollTop || window.scrollY) > 8) return;
    pullStart.current = ev.touches[0]?.clientY ?? null;
  };
  const onFeedTouchMove = (ev: React.TouchEvent) => {
    if (pullStart.current == null) return;
    const dy = (ev.touches[0]?.clientY ?? pullStart.current) - pullStart.current;
    if (dy > 0) setPullPx(Math.min(88, dy));
  };
  const onFeedTouchEnd = () => {
    const should = pullPx > 56 && !refreshing;
    pullStart.current = null;
    setPullPx(0);
    if (!should) return;
    setRefreshing(true);
    haptic(10);
    refreshMedia()
      .catch(() => undefined)
      .finally(() => setRefreshing(false));
  };

  return (
    <main className={`shell${selecting ? " is-selecting" : ""}`}>
      <header className="top">
        <h1>Live viewer</h1>
        <div className="status-line">{connLabel}{mode === "sse" || mode === "poll" ? "" : ""}</div>
        <div className="tabs" role="tablist" aria-label="View mode">
          <button type="button" role="tab" aria-selected={tab === "live"} className={tab === "live" ? "tab on" : "tab"} onClick={() => persistTab("live")}>
            Live feed
          </button>
          <button type="button" role="tab" aria-selected={tab === "gallery"} className={tab === "gallery" ? "tab on" : "tab"} onClick={() => persistTab("gallery")}>
            Gallery
          </button>
        </div>
        <div className="controls">
          <button type="button" aria-pressed={wake} onClick={toggleWake}>
            {wake ? "Wake lock on" : "Keep screen on"}
          </button>
          <button type="button" aria-pressed={previewOn} onClick={() => persistPreview(!previewOn)}>
            {previewOn ? "3s preview on" : "3s preview off"}
          </button>
          <button
            type="button"
            aria-pressed={endMode === "loop"}
            onClick={() => {
              const next = endMode === "loop" ? "advance" : "loop";
              setEndMode(next);
              setEndModePref(next);
            }}
          >
            {endMode === "loop" ? "Loop clips" : "Auto-advance"}
          </button>
          <button
            type="button"
            aria-pressed={selecting}
            onClick={() => (selecting ? exitSelect() : enterSelect())}
          >
            {selecting ? "Cancel select" : "Select"}
          </button>
          <button
            type="button"
            aria-pressed={pendingOpen}
            onClick={() => (pendingOpen ? closePending() : openPending())}
          >
            {pending.count > 0 ? `Pending (${pending.count})` : "Pending"}
          </button>
        </div>
      </header>
      {items.length === 0 ? (
        <p className="empty">Waiting for items. New cards appear here as they are pushed.</p>
      ) : tab === "live" ? (
        <section
          className="feed"
          onTouchStart={onFeedTouchStart}
          onTouchMove={onFeedTouchMove}
          onTouchEnd={onFeedTouchEnd}
        >
          {pullPx > 0 || refreshing ? (
            <p className="pull-indicator" style={{ height: Math.max(refreshing ? 36 : pullPx, 0) }}>
              {refreshing ? "Refreshing…" : pullPx > 56 ? "Release to refresh" : "Pull to refresh"}
            </p>
          ) : null}
          {items.map((item) => (
            <article className={`card${selected.has(item.id) ? " is-selected" : ""}`} key={item.id}>
              <MediaCard
                item={item}
                previewOn={previewOn && !selecting}
                queue={fileQueue}
                onOpen={openItem}
                onKey={onMediaKeyDown}
                onRefresh={() => {
                  setFailedIds((s) => { const n = new Set(s); n.delete(item.id); return n; });
                  refreshMedia().catch(() => undefined);
                }}
                progress={positions[item.id]}
                failed={failedIds.has(item.id)}
                selecting={selecting}
                selected={selected.has(item.id)}
                favourite={favourites.has(item.id)}
                onLongSelect={() => enterSelect([item.id])}
              />
              <ItemBody item={item} isNew={isNewItem(item.createdAt, item.id, lastVisit, seen)} />
            </article>
          ))}
        </section>
      ) : (
        <section className="gallery">
          {rails.map(([category, list]) => (
            <div className="rail" key={category}>
              <div className="rail-head">
                <h2 className="rail-title">{category}</h2>
                <button
                  type="button"
                  className="rail-select"
                  onClick={() => enterSelect(list.map((item) => item.id))}
                >
                  Select
                </button>
              </div>
              <div className="rail-scroller">
                {list.map((item) => (
                  <article className={`rail-card${selected.has(item.id) ? " is-selected" : ""}`} key={item.id}>
                    <MediaCard
                      item={item}
                      previewOn={previewOn && !selecting}
                      queue={galleryQueue}
                      onOpen={openItem}
                      onKey={onMediaKeyDown}
                      onRefresh={() => {
                        setFailedIds((s) => { const n = new Set(s); n.delete(item.id); return n; });
                        refreshMedia().catch(() => undefined);
                      }}
                      progress={positions[item.id]}
                      failed={failedIds.has(item.id)}
                      selecting={selecting}
                      selected={selected.has(item.id)}
                      favourite={favourites.has(item.id)}
                      onLongSelect={() => enterSelect([item.id])}
                    />
                    <p className="rail-caption">{item.title}</p>
                    <ItemBadges item={item} isNew={isNewItem(item.createdAt, item.id, lastVisit, seen)} />
                  </article>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
      {selecting ? (
        <SelectBar
          count={selected.size}
          busy={busy}
          canShare={shareOk}
          onSelectAll={() => setSelected(new Set(currentTabItems.map((item) => item.id)))}
          onClear={() => setSelected(new Set())}
          onDone={exitSelect}
          onDownload={onDownloadSelected}
          onShare={onShareSelected}
          onSourcing={() => runBusy(() => postQueue("sourcing"))}
          onCanva={() => runBusy(() => postQueue("canva"))}
          onFavourite={() => {
            const next = toggleFavourites([...selected]);
            setFavourites(new Set(next));
            const allIn = selectedItems.length > 0 && selectedItems.every((item) => next.has(item.id));
            showToast(allIn ? `Favourited ${selected.size}` : `Removed ${selected.size} from favourites`);
          }}
        />
      ) : null}
      <PendingSheet
        token={token}
        open={pendingOpen}
        snapshot={pending}
        busy={busy}
        onClose={closePending}
        onDecided={(next, message) => {
          setPending(next);
          showToast(message);
        }}
        onError={showToast}
      />
      {toast ? <div className="toast" role="status">{toast}</div> : null}
      {playerId ? (
        <MediaPlayer
          token={token}
          queue={playerQueue}
          catalog={fileQueue}
          currentId={playerId}
          onClose={() => { setPositions(getPositions()); closeOverlay(); }}
          onChange={(id) => {
            if (!playerQueue.some((item) => item.id === id)) {
              const found = fileQueue.find((item) => item.id === id);
              if (found) setPlayerQueue(fileQueue);
            }
            changeOverlay(id);
          }}
          onRefreshItem={() => refreshMedia().catch(() => undefined)}
        />
      ) : null}
    </main>
  );
}

function ItemBadges({ item, isNew }: { item: PublicItem; isNew?: boolean }) {
  const file = isFile(item);
  const link = isLinkOnly(item) && !file;
  return (
    <p className="row badges">
      <span className={`pill ${file ? "ok" : ""}`}>{item.status}</span>
      <span className={`pill ${file ? "file" : link ? "link" : ""}`}>{file ? "File" : link ? "Link only" : "No media"}</span>
      {isNew ? <span className="pill new">New</span> : null}
      {item.hasTranscript ? <span className="pill">CC</span> : null}
      {item.code ? <span className="pill">{item.code}</span> : null}
    </p>
  );
}

function ItemBody({ item, isNew }: { item: PublicItem; isNew?: boolean }) {
  return (
    <div className="body">
      <p className="title">{item.title}</p>
      <ItemBadges item={item} isNew={isNew} />
      <p className="row">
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
  );
}

function MediaCard({
  item,
  previewOn,
  queue,
  onOpen,
  onKey,
  onRefresh,
  progress,
  failed,
  selecting,
  selected,
  favourite,
  onLongSelect,
}: {
  item: PublicItem;
  previewOn: boolean;
  queue: PublicItem[];
  onOpen: (item: PublicItem, queue: PublicItem[]) => void;
  onKey: (ev: ReactKeyboardEvent, item: PublicItem, queue: PublicItem[]) => void;
  onRefresh: () => void;
  progress?: { t: number; d: number };
  failed?: boolean;
  selecting?: boolean;
  selected?: boolean;
  favourite?: boolean;
  onLongSelect?: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [inView, setInView] = useState(false);
  const longTimer = useRef<number | null>(null);
  const longStart = useRef<{ x: number; y: number } | null>(null);
  const longFired = useRef(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting && entry.intersectionRatio >= 0.6), {
      threshold: [0, 0.6, 1],
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const clearLong = () => {
    if (longTimer.current) window.clearTimeout(longTimer.current);
    longTimer.current = null;
    longStart.current = null;
  };

  const onCardPointerDown = (ev: React.PointerEvent) => {
    if (selecting) return;
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    longFired.current = false;
    longStart.current = { x: ev.clientX, y: ev.clientY };
    const cancel = () => clearLong();
    const scroller = ev.currentTarget.closest(".feed, .rail-scroller, .gallery");
    scroller?.addEventListener("scroll", cancel, { once: true, capture: true });
    window.addEventListener("scroll", cancel, { once: true, capture: true });
    longTimer.current = window.setTimeout(() => {
      longTimer.current = null;
      longFired.current = true;
      haptic(18);
      onLongSelect?.();
    }, 450);
  };

  const onCardPointerMove = (ev: React.PointerEvent) => {
    const start = longStart.current;
    if (!start || !longTimer.current) return;
    if (Math.abs(ev.clientX - start.x) > 12 || Math.abs(ev.clientY - start.y) > 12) clearLong();
  };

  const onCardPointerUp = () => clearLong();

  const wantsPreview =
    previewOn &&
    !saveDataOn() &&
    inView &&
    isFile(item) &&
    Boolean(item.mediaType?.startsWith("video/") && item.mediaUrl);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (!wantsPreview) {
      el.pause();
      try {
        el.currentTime = 0;
      } catch {
        /* ignore */
      }
      return;
    }
    const stopAt3 = () => {
      if (el.currentTime >= 3) {
        el.pause();
        try {
          el.currentTime = 0;
        } catch {
          /* ignore */
        }
      }
    };
    el.addEventListener("timeupdate", stopAt3);
    el.play().catch(() => undefined);
    return () => el.removeEventListener("timeupdate", stopAt3);
  }, [wantsPreview]);

  const still = item.posterUrl || item.thumbUrl;
  const canOpen = isFile(item) || isLinkOnly(item);
  if (!still && !item.mediaUrl && !isLinkOnly(item) && !item.mediaId) {
    return item.mediaId ? <div className="thumb-ph" /> : null;
  }

  return (
    <>
    <div
      ref={wrapRef}
      className={`media-hit${canOpen ? "" : " disabled"}${selected ? " is-selected" : ""}`}
      role="button"
      tabIndex={0}
      aria-label={selecting ? `${selected ? "Deselect" : "Select"} ${item.title}` : (isLinkOnly(item) && !isFile(item) ? `Open source for ${item.title}` : `Open ${item.title}`)}
      aria-pressed={selecting ? Boolean(selected) : undefined}
      onPointerDown={onCardPointerDown}
      onPointerMove={onCardPointerMove}
      onPointerUp={onCardPointerUp}
      onPointerCancel={onCardPointerUp}
      onClick={(ev) => {
        if (longFired.current) {
          longFired.current = false;
          ev.preventDefault();
          ev.stopPropagation();
          return;
        }
        onOpen(item, queue);
      }}
      onKeyDown={(ev) => onKey(ev, item, queue)}
    >
      {wantsPreview ? (
        <DurableVideo
          videoRef={videoRef}
          className="thumb"
          src={item.mediaUrl || ""}
          poster={still}
          muted
          playsInline
          preload="metadata"
          onErrorRetry={onRefresh} onFatalError={() => undefined}
        />
      ) : still ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="thumb" src={still} alt={item.title} loading="lazy" onError={onRefresh} />
      ) : item.mediaType?.startsWith("video/") && item.mediaUrl ? (
        <DurableVideo className="thumb" src={item.mediaUrl} muted playsInline preload="metadata" onErrorRetry={onRefresh} onFatalError={() => undefined} />
      ) : item.mediaUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="thumb" src={item.mediaUrl} alt={item.title} loading="lazy" onError={onRefresh} />
      ) : isLinkOnly(item) ? (
        <div className="thumb-ph link-ph">Link only</div>
      ) : (
        <div className="thumb-ph" />
      )}
      {favourite ? <span className="fav-mark" aria-label="Favourited">♥</span> : null}
      {selected ? <span className="check-mark" aria-hidden="true">✓</span> : null}
      {failed ? (
        <div className="retry-overlay">
          <button
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              recordClientOutcome({ action: "media_retry", ok: true, method: "tap" });
              onRefresh();
            }}
          >
            Retry
          </button>
        </div>
      ) : null}
    </div>
    {progress && progress.d > 0 && progress.t > 0 ? (
      <div className="watch-bar" aria-hidden="true">
        <span style={{ width: `${Math.min(100, (progress.t / progress.d) * 100)}%` }} />
      </div>
    ) : null}
    </>
  );
}
