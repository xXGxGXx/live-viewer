"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PublicItem } from "@/lib/types";
import { DurableVideo } from "./durable-media";
import { getCaptions, getEndMode, getMuted, getPosition, haptic, savePosition, setCaptionsPref, setMutedPref } from "./prefs";
import { similarCatalogKey, similarItems } from "./similar";

type Props = {
  queue: PublicItem[];
  /** All playable items already loaded in the viewer. Used only for Similar. */
  catalog?: PublicItem[];
  currentId: string;
  token: string;
  onClose: () => void;
  onChange: (id: string) => void;
  onRefreshItem: () => void;
};

function resist(delta: number, atEdge: boolean): number {
  if (!atEdge) return delta;
  const sign = delta < 0 ? -1 : 1;
  const mag = Math.abs(delta);
  return sign * mag * 0.28;
}

export default function MediaPlayer({ queue, catalog, currentId, token, onClose, onChange, onRefreshItem }: Props) {
  const pool = catalog && catalog.length ? catalog : queue;
  const item = queue.find((i) => i.id === currentId) || pool.find((i) => i.id === currentId);
  const index = queue.findIndex((i) => i.id === currentId);
  const prevItem = index > 0 ? queue[index - 1] : undefined;
  const nextItem = index >= 0 && index < queue.length - 1 ? queue[index + 1] : undefined;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [chromeOn, setChromeOn] = useState(true);
  const [muted, setMuted] = useState(true);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [captionsVtt, setCaptionsVtt] = useState("");
  const [failed, setFailed] = useState(false);
  const [similarOpen, setSimilarOpen] = useState(false);
  const [endMode, setEndModeState] = useState<"loop" | "advance">("loop");
  const startTime = useMemo(() => (currentId ? getPosition(currentId)?.t ?? 0 : 0), [currentId]);
  const [paused, setPaused] = useState(false);
  const [t, setT] = useState(0);
  const [d, setD] = useState(0);
  const [rate, setRate] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);
  const [animating, setAnimating] = useState(false);
  const hideTimer = useRef<number | null>(null);
  const reduced = useRef(false);
  const start = useRef<{ x: number; y: number; at: number } | null>(null);
  const lastTap = useRef(0);
  const longTimer = useRef<number | null>(null);
  const longActive = useRef(false);
  const axis = useRef<"x" | "y" | null>(null);
  const pointers = useRef(new Set<number>());
  const pinched = useRef(false);
  const pendingNav = useRef<"prev" | "next" | "close" | null>(null);
  const widthRef = useRef(typeof window !== "undefined" ? window.innerWidth : 390);

  useEffect(() => {
    setMuted(getMuted());
    setCaptionsOn(getCaptions());
    setEndModeState(getEndMode());
  }, []);

  const applyMuted = (next: boolean) => {
    setMuted(next);
    setMutedPref(next);
  };

  const applyCaptions = (next: boolean) => {
    setCaptionsOn(next);
    setCaptionsPref(next);
  };

  useEffect(() => {
    if (!currentId || !token) {
      setCaptionsVtt("");
      return;
    }
    let cancelled = false;
    setCaptionsVtt("");
    fetch(`/api/transcripts/${encodeURIComponent(currentId)}?token=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { vtt?: string };
        if (!cancelled && data.vtt) setCaptionsVtt(data.vtt);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentId, token, item?.hasTranscript]);

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    widthRef.current = window.innerWidth;
    const onResize = () => {
      widthRef.current = window.innerWidth;
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const showChrome = useCallback((autohide = true) => {
    setChromeOn(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    if (autohide) hideTimer.current = window.setTimeout(() => setChromeOn(false), 2400);
  }, []);

  useEffect(() => {
    showChrome();
    setPaused(false);
    setT(0);
    setRate(1);
    setTx(0);
    setTy(0);
    setAnimating(false);
    setFailed(false);
    setSimilarOpen(false);
    pendingNav.current = null;
    if (videoRef.current) videoRef.current.playbackRate = 1;
    longActive.current = false;
    if (longTimer.current) window.clearTimeout(longTimer.current);
  }, [currentId, showChrome]);

  const go = useCallback(
    (dir: -1 | 1, fromVertical = false) => {
      const next = index + dir;
      if (next >= 0 && next < queue.length) {
        onChange(queue[next].id);
        return;
      }
      if (fromVertical && dir === -1) onClose();
    },
    [index, queue, onChange, onClose],
  );

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onClose();
      }
      if (ev.key === "ArrowUp" && index > 0) onChange(queue[index - 1].id);
      if (ev.key === "ArrowDown" && index < queue.length - 1) onChange(queue[index + 1].id);
      if (ev.key === "ArrowLeft" && index > 0) onChange(queue[index - 1].id);
      if (ev.key === "ArrowRight" && index < queue.length - 1) onChange(queue[index + 1].id);
      if (ev.key === " " || ev.key === "k") {
        ev.preventDefault();
        const el = videoRef.current;
        if (!el) return;
        if (el.paused) el.play().catch(() => undefined);
        else el.pause();
      }
      if (ev.key === "m") applyMuted(!muted);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onChange, queue, index]);

  useEffect(() => {
    if (!item || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const art = item.posterUrl || item.thumbUrl;
    try {
      ms.metadata = new MediaMetadata({
        title: item.title,
        artist: "Live viewer",
        album: item.category || item.code || "",
        artwork: art ? [{ src: art, sizes: "512x512", type: "image/jpeg" }] : [],
      });
    } catch {
      /* some browsers reject relative artwork */
    }
    const play = () => videoRef.current?.play().catch(() => undefined);
    const pause = () => videoRef.current?.pause();
    try {
      ms.setActionHandler("play", play);
      ms.setActionHandler("pause", pause);
      ms.setActionHandler("previoustrack", index > 0 ? () => onChange(queue[index - 1].id) : null);
      ms.setActionHandler("nexttrack", index < queue.length - 1 ? () => onChange(queue[index + 1].id) : null);
      ms.setActionHandler("seekto", (d) => {
        const el = videoRef.current;
        if (el && typeof d.seekTime === "number") el.currentTime = d.seekTime;
      });
    } catch {
      /* handler not supported */
    }
    return () => {
      try {
        ms.setActionHandler("play", null);
        ms.setActionHandler("pause", null);
        ms.setActionHandler("previoustrack", null);
        ms.setActionHandler("nexttrack", null);
        ms.setActionHandler("seekto", null);
      } catch {
        /* ignore */
      }
    };
  }, [item, index, queue, onChange]);

  const isVideo = Boolean(item?.mediaType?.startsWith("video/") && item.mediaUrl);
  const src = item?.mediaUrl || item?.posterUrl || item?.thumbUrl || "";

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) {
      showChrome();
      return;
    }
    if (el.paused) el.play().catch(() => undefined);
    else el.pause();
    showChrome();
  };

  const clearLongPress = (restore = true) => {
    if (longTimer.current) window.clearTimeout(longTimer.current);
    longTimer.current = null;
    if (longActive.current && restore) {
      const el = videoRef.current;
      if (el) el.playbackRate = 1;
      setRate(1);
    }
    const was = longActive.current;
    longActive.current = false;
    return was;
  };

  const onPointerDown = (ev: React.PointerEvent) => {
    if (!ev.isPrimary) {
      pinched.current = true;
      pointers.current.add(ev.pointerId);
      return;
    }
    pointers.current.add(ev.pointerId);
    pinched.current = pointers.current.size > 1;
    if (animating) return;
    start.current = { x: ev.clientX, y: ev.clientY, at: Date.now() };
    axis.current = null;
    longActive.current = false;
    if (longTimer.current) window.clearTimeout(longTimer.current);
    if (isVideo && !pinched.current) {
      longTimer.current = window.setTimeout(() => {
        const el = videoRef.current;
        if (!el || pinched.current) return;
        longActive.current = true;
        el.playbackRate = 2;
        setRate(2);
        haptic(18);
        showChrome(false);
      }, 450);
    }
  };

  const onPointerMove = (ev: React.PointerEvent) => {
    if (!ev.isPrimary) return;
    if (pointers.current.size > 1) {
      pinched.current = true;
      if (longTimer.current) window.clearTimeout(longTimer.current);
      return;
    }
    const s = start.current;
    if (!s || longActive.current || animating || pinched.current) return;
    const dx = ev.clientX - s.x;
    const dy = ev.clientY - s.y;
    if (!axis.current && (Math.abs(dx) > 14 || Math.abs(dy) > 14)) {
      axis.current = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (longTimer.current) window.clearTimeout(longTimer.current);
      longTimer.current = null;
    }
    if (axis.current === "x") {
      const atStart = index <= 0 && dx > 0;
      const atEnd = index >= queue.length - 1 && dx < 0;
      setTx(resist(dx, atStart || atEnd));
      setTy(0);
    } else if (axis.current === "y") {
      const atStart = index <= 0 && dy > 0;
      const atEnd = index >= queue.length - 1 && dy < 0;
      // Down on the first item is a close gesture — allow a fuller pull.
      setTy(resist(dy, atEnd || (atStart && dy <= 0)));
      setTx(0);
    }
  };

  const settle = (nav: "prev" | "next" | "close" | null, axisUsed: "x" | "y") => {
    const w = widthRef.current || 390;
    const h = window.innerHeight || 700;
    if (!nav) {
      setAnimating(true);
      setTx(0);
      setTy(0);
      return;
    }
    if (reduced.current) {
      if (nav === "close") onClose();
      else go(nav === "next" ? 1 : -1, axisUsed === "y");
      setTx(0);
      setTy(0);
      return;
    }
    pendingNav.current = nav;
    if (nav) haptic(12);
    setAnimating(true);
    if (axisUsed === "x") setTx(nav === "next" ? -w : w);
    else if (nav === "close") setTy(h);
    else setTy(nav === "next" ? -h : h);
  };

  const onPointerUp = (ev: React.PointerEvent) => {
    pointers.current.delete(ev.pointerId);
    if (!ev.isPrimary) return;
    const wasPinch = pinched.current;
    pinched.current = false;
    const wasLong = clearLongPress(true);
    const s = start.current;
    const usedAxis = axis.current;
    start.current = null;
    axis.current = null;
    if (wasLong || wasPinch || animating) {
      setTx(0);
      setTy(0);
      return;
    }
    if (!s) return;
    const dx = ev.clientX - s.x;
    const dy = ev.clientY - s.y;
    const dt = Date.now() - s.at;
    if (usedAxis === "x") {
      const goNext = dx < 0;
      const atEdge = (goNext && index >= queue.length - 1) || (!goNext && index <= 0);
      const flick = dt < 300 && Math.abs(dx) > 40;
      const far = Math.abs(dx) > Math.max(72, widthRef.current * 0.18);
      if (!atEdge && (far || flick)) settle(goNext ? "next" : "prev", "x");
      else settle(null, "x");
      return;
    }
    if (usedAxis === "y") {
      const goNext = dy < 0;
      const flick = dt < 300 && Math.abs(dy) > 40;
      const far = Math.abs(dy) > 72;
      if (far || flick) {
        if (!goNext && index <= 0) settle("close", "y");
        else if ((goNext && index >= queue.length - 1) || (!goNext && index <= 0)) settle(null, "y");
        else settle(goNext ? "next" : "prev", "y");
      } else settle(null, "y");
      return;
    }
    if (Math.abs(dx) < 18 && Math.abs(dy) < 18 && dt < 400) {
      const now = Date.now();
      if (now - lastTap.current < 280 && isVideo && videoRef.current) {
        const el = videoRef.current;
        const rect = el.getBoundingClientRect();
        const left = ev.clientX < rect.left + rect.width / 2;
        try {
          el.currentTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + (left ? -10 : 10)));
        } catch {
          /* ignore */
        }
        lastTap.current = 0;
        showChrome();
        return;
      }
      lastTap.current = now;
      togglePlay();
    }
  };

  const onTransitionEnd = (ev: React.TransitionEvent) => {
    if (ev.propertyName !== "transform") return;
    const nav = pendingNav.current;
    pendingNav.current = null;
    setAnimating(false);
    setTx(0);
    setTy(0);
    if (nav === "close") onClose();
    else if (nav === "next") go(1);
    else if (nav === "prev") go(-1, true);
  };

  const onScrub = (ev: React.PointerEvent<HTMLDivElement>) => {
    ev.stopPropagation();
    const el = videoRef.current;
    if (!el || !d) return;
    const rect = ev.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
    try {
      el.currentTime = ratio * d;
    } catch {
      /* ignore */
    }
    showChrome();
  };

  const catalogKey = useMemo(() => similarCatalogKey(pool), [pool]);
  const similar = useMemo(() => {
    if (!item) return [];
    return similarItems(item, pool);
    // catalogKey captures similarity fields only (no signed URLs)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, catalogKey]);

  if (!item) return null;

  const slideX = tx;
  const slideY = ty;
  const animate = animating && !reduced.current;

  return (
    <div
      className={`player-stage${chromeOn ? " chrome-on" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={(ev) => {
        pointers.current.delete(ev.pointerId);
        clearLongPress(true);
        start.current = null;
        axis.current = null;
        pinched.current = false;
        setTx(0);
        setTy(0);
      }}
    >
      <div className="player-viewport">
        <div
          className={`player-slider${animate ? " animate" : ""}`}
          style={{ transform: `translate3d(${slideX}px, ${slideY}px, 0)` }}
          onTransitionEnd={onTransitionEnd}
        >
          <div className="player-slide peek">
            <Peek item={prevItem} />
          </div>
          <div className="player-slide">
            {isVideo ? (
              <DurableVideo
                videoRef={videoRef}
                className="player-media"
                src={item.mediaUrl || ""}
                mediaKey={item.id}
                startTime={startTime}
                poster={item.posterUrl || item.thumbUrl}
                muted={muted}
                autoPlay
                playsInline
                loop={endMode === "loop"}
                preload="auto"
                captionsVtt={captionsVtt}
                captionsOn={captionsOn}
                onErrorRetry={onRefreshItem}
                onFatalError={() => setFailed(true)}
                onTimeUpdate={(cur, dur) => {
                  setT(cur);
                  setD(dur);
                  savePosition(item.id, cur, dur);
                  if ("mediaSession" in navigator && dur > 0) {
                    try {
                      navigator.mediaSession.setPositionState({ duration: dur, playbackRate: rate || 1, position: cur });
                    } catch {
                      /* ignore */
                    }
                  }
                }}
                onEnded={() => {
                  if (endMode === "advance") {
                    if (index < queue.length - 1) onChange(queue[index + 1].id);
                    else onChange(queue[0].id);
                  }
                }}
                onPlay={() => {
                  setPaused(false);
                  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
                }}
                onPause={() => {
                  setPaused(true);
                  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
                }}
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="player-media" src={src} alt={item.title} onError={onRefreshItem} />
            )}
          </div>
          <div className="player-slide peek">
            <Peek item={nextItem} />
          </div>
        </div>
      </div>
      <div
        className="player-chrome player-top"
        style={{ opacity: chromeOn ? 1 : 0 }}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
      >
        <button type="button" className="player-btn" onClick={onClose} aria-label="Close media">
          Close
        </button>
        <div className="player-title">
          <strong>{item.title}</strong>
          {item.code ? <span className="player-code">{item.code}</span> : null}
          {queue.length ? <span className="player-code">{index + 1} of {queue.length}</span> : null}
        </div>
      </div>
      {failed ? (
        <div className="player-retry">
          <button
            type="button"
            className="player-btn"
            onClick={(e) => {
              e.stopPropagation();
              setFailed(false);
              onRefreshItem();
            }}
          >
            Retry
          </button>
        </div>
      ) : null}
      {nextItem?.mediaUrl ? (
        <video className="preload-next" src={nextItem.mediaUrl} preload="auto" muted playsInline aria-hidden="true" />
      ) : null}
      <div
        className="player-chrome player-bottom"
        style={{ opacity: chromeOn ? 1 : 0 }}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerMove={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
      >
        {isVideo ? (
          <div
            className="player-scrub"
            role="slider"
            aria-valuemin={0}
            aria-valuemax={Math.round(d)}
            aria-valuenow={Math.round(t)}
            onPointerDown={onScrub}
            onPointerMove={(e) => {
              if (e.buttons) onScrub(e);
            }}
          >
            <div className="player-scrub-fill" style={{ width: d ? `${(t / d) * 100}%` : "0%" }} />
          </div>
        ) : null}
        {similarOpen && similar.length ? (
          <div className="similar-row" id="similar-row" role="list" aria-label="Similar to this">
            {similar.map((cand) => {
              const src = cand.posterUrl || cand.thumbUrl;
              const label = cand.code || cand.subcategory || cand.category || "Similar";
              return (
                <button
                  key={cand.id}
                  type="button"
                  className="similar-thumb"
                  role="listitem"
                  aria-label={`Open ${cand.title}`}
                  onClick={() => {
                    haptic(10);
                    onChange(cand.id);
                  }}
                >
                  {src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={src} alt="" />
                  ) : (
                    <span style={{ display: "block", width: 64, height: 64, background: "#222" }} />
                  )}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="player-thumb-zone">
          <span className="player-hint">
            {rate > 1 ? "2×" : paused ? "Paused" : isVideo ? "Playing" : "Photo"} · swipe ←→ or ↕ · hold for 2×
          </span>
          <span style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
            {similar.length ? (
              <button
                type="button"
                className="player-btn"
                aria-expanded={similarOpen}
                aria-controls="similar-row"
                onClick={() => setSimilarOpen((open) => !open)}
              >
                Similar
              </button>
            ) : null}
            {isVideo && captionsVtt ? (
              <button
                type="button"
                className="player-btn"
                aria-pressed={captionsOn}
                aria-label={captionsOn ? "Hide captions" : "Show captions"}
                onClick={() => applyCaptions(!captionsOn)}
              >
                {captionsOn ? "CC on" : "CC off"}
              </button>
            ) : null}
            {isVideo ? (
              <button type="button" className="player-btn" onClick={() => applyMuted(!muted)} aria-label={muted ? "Unmute" : "Mute"}>
                {muted ? "Muted" : "Sound"}
              </button>
            ) : null}
          </span>
        </div>
      </div>
    </div>
  );
}

function Peek({ item }: { item?: PublicItem }) {
  if (!item) return <div className="player-media peek-empty" />;
  const src = item.posterUrl || item.thumbUrl || item.mediaUrl;
  if (!src) return <div className="player-media peek-empty" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="player-media peek-media" src={src} alt="" />;
}
