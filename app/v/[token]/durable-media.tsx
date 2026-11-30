"use client";

import { useEffect, useRef, type RefObject } from "react";

type Props = {
  src: string;
  className?: string;
  poster?: string;
  muted?: boolean;
  autoPlay?: boolean;
  playsInline?: boolean;
  loop?: boolean;
  preload?: "none" | "metadata" | "auto";
  onErrorRetry?: () => void;
  onTimeUpdate?: (current: number, duration: number) => void;
  onPlay?: () => void;
  onPause?: () => void;
  videoRef?: RefObject<HTMLVideoElement | null>;
};

export function DurableVideo({
  src,
  className,
  poster,
  muted,
  autoPlay,
  playsInline = true,
  loop,
  preload = "metadata",
  onErrorRetry,
  onTimeUpdate,
  onPlay,
  onPause,
  videoRef,
}: Props) {
  const fallback = useRef<HTMLVideoElement>(null);
  const ref = videoRef ?? fallback;
  const prevSrc = useRef<string | undefined>(undefined);
  const retriedFor = useRef<string | undefined>(undefined);

  useEffect(() => {
    const el = ref.current;
    if (!el || !src) return;
    if (prevSrc.current === src) return;
    const hadSrc = Boolean(prevSrc.current);
    const t = el.currentTime || 0;
    const wasPaused = hadSrc ? el.paused : !autoPlay;
    prevSrc.current = src;
    if (!hadSrc) {
      if (el.src !== src) el.src = src;
      return;
    }
    const onMeta = () => {
      try {
        if (t > 0 && Number.isFinite(t)) el.currentTime = t;
      } catch {
        /* ignore seek errors on short clips */
      }
      if (!wasPaused) el.play().catch(() => undefined);
    };
    el.addEventListener("loadedmetadata", onMeta, { once: true });
    el.src = src;
    el.load();
    return () => el.removeEventListener("loadedmetadata", onMeta);
  }, [src, ref, autoPlay]);

  return (
    <video
      ref={ref}
      className={className}
      poster={poster}
      muted={muted}
      autoPlay={autoPlay}
      playsInline={playsInline}
      loop={loop}
      preload={preload}
      src={src}
      onError={() => {
        if (retriedFor.current === src) return;
        retriedFor.current = src;
        onErrorRetry?.();
      }}
      onTimeUpdate={(ev) => {
        const v = ev.currentTarget;
        onTimeUpdate?.(v.currentTime, v.duration || 0);
      }}
      onPlay={onPlay}
      onPause={onPause}
    />
  );
}
