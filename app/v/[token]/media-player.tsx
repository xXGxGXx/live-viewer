"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicItem } from "@/lib/types";
import { DurableVideo } from "./durable-media";

type Props = {
  queue: PublicItem[];
  currentId: string;
  onClose: () => void;
  onChange: (id: string) => void;
  onRefreshItem: () => void;
};

export default function MediaPlayer({ queue, currentId, onClose, onChange, onRefreshItem }: Props) {
  const item = queue.find((i) => i.id === currentId);
  const index = queue.findIndex((i) => i.id === currentId);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [chromeOn, setChromeOn] = useState(true);
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(false);
  const [t, setT] = useState(0);
  const [d, setD] = useState(0);
  const [rate, setRate] = useState(1);
  const hideTimer = useRef<number | null>(null);
  const reduced = useRef(false);
  const start = useRef<{ x: number; y: number; at: number } | null>(null);
  const lastTap = useRef(0);
  const longTimer = useRef<number | null>(null);
  const longActive = useRef(false);

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
    if (videoRef.current) videoRef.current.playbackRate = 1;
    longActive.current = false;
    if (longTimer.current) window.clearTimeout(longTimer.current);
  }, [currentId, showChrome]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
      if (ev.key === "ArrowUp" && index > 0) onChange(queue[index - 1].id);
      if (ev.key === "ArrowDown" && index < queue.length - 1) onChange(queue[index + 1].id);
      if (ev.key === " " || ev.key === "k") {
        ev.preventDefault();
        const el = videoRef.current;
        if (!el) return;
        if (el.paused) el.play().catch(() => undefined);
        else el.pause();
      }
      if (ev.key === "m") setMuted((m) => !m);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onChange, queue, index]);

  if (!item) return null;
  const isVideo = Boolean(item.mediaType?.startsWith("video/") && item.mediaUrl);
  const src = item.mediaUrl || item.posterUrl || item.thumbUrl || "";

  const go = (dir: -1 | 1) => {
    const next = index + dir;
    if (next >= 0 && next < queue.length) onChange(queue[next].id);
    else if (dir === -1) onClose();
  };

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
    start.current = { x: ev.clientX, y: ev.clientY, at: Date.now() };
    longActive.current = false;
    if (longTimer.current) window.clearTimeout(longTimer.current);
    if (isVideo) {
      longTimer.current = window.setTimeout(() => {
        const el = videoRef.current;
        if (!el) return;
        longActive.current = true;
        el.playbackRate = 2;
        setRate(2);
        showChrome(false);
      }, 450);
    }
  };
  const onPointerMove = (ev: React.PointerEvent) => {
    const s = start.current;
    if (!s || longActive.current) return;
    if (Math.abs(ev.clientX - s.x) > 14 || Math.abs(ev.clientY - s.y) > 14) {
      if (longTimer.current) window.clearTimeout(longTimer.current);
      longTimer.current = null;
    }
  };
  const onPointerUp = (ev: React.PointerEvent) => {
    const wasLong = clearLongPress(true);
    const s = start.current;
    start.current = null;
    if (wasLong) return;
    if (!s) return;
    const dx = ev.clientX - s.x;
    const dy = ev.clientY - s.y;
    const dt = Date.now() - s.at;
    if (Math.abs(dy) > 72 && Math.abs(dy) > Math.abs(dx) * 1.2) {
      if (dy < 0) go(1);
      else go(-1);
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

  const onScrub = (ev: React.PointerEvent<HTMLDivElement>) => {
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

  return (
    <div
      className={`player-stage${chromeOn ? " chrome-on" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { clearLongPress(true); start.current = null; }}
    >
      <div className="player-media-wrap">
        {isVideo ? (
          <DurableVideo
            videoRef={videoRef}
            className="player-media"
            src={item.mediaUrl || ""}
            poster={item.posterUrl || item.thumbUrl}
            muted={muted}
            autoPlay
            playsInline
            preload="auto"
            onErrorRetry={onRefreshItem}
            onTimeUpdate={(cur, dur) => {
              setT(cur);
              setD(dur);
            }}
            onPlay={() => setPaused(false)}
            onPause={() => setPaused(true)}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="player-media"
            src={src}
            alt={item.title}
            onError={onRefreshItem}
          />
        )}
      </div>
      <div className="player-chrome player-top" style={{ opacity: chromeOn ? 1 : 0 }} onPointerUp={(e) => e.stopPropagation()}>
        <button type="button" className="player-btn" onClick={onClose} aria-label="Close media">
          Close
        </button>
        <div className="player-title">
          <strong>{item.title}</strong>
          {item.code ? <span className="player-code">{item.code}</span> : null}
        </div>
      </div>
      <div className="player-chrome player-bottom" style={{ opacity: chromeOn ? 1 : 0 }} onPointerUp={(e) => e.stopPropagation()}>
        {isVideo ? (
          <div className="player-scrub" role="slider" aria-valuemin={0} aria-valuemax={Math.round(d)} aria-valuenow={Math.round(t)} onPointerDown={onScrub} onPointerMove={(e) => { if (e.buttons) onScrub(e); }}>
            <div className="player-scrub-fill" style={{ width: d ? `${(t / d) * 100}%` : "0%" }} />
          </div>
        ) : null}
        <div className="player-thumb-zone">
          <span className="player-hint">{rate > 1 ? "2×" : paused ? "Paused" : isVideo ? "Playing" : "Photo"} · hold for 2× · swipe for next</span>
          {isVideo ? (
            <button type="button" className="player-btn" onClick={() => setMuted((m) => !m)} aria-label={muted ? "Unmute" : "Mute"}>
              {muted ? "Muted" : "Sound"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
