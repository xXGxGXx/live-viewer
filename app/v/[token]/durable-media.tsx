"use client";

import { useEffect, useRef, type RefObject } from "react";
import { parseVttCues } from "@/lib/vtt";

type Props = {
  src: string;
  mediaKey?: string;
  startTime?: number;
  className?: string;
  poster?: string;
  muted?: boolean;
  autoPlay?: boolean;
  playsInline?: boolean;
  loop?: boolean;
  preload?: "none" | "metadata" | "auto";
  onErrorRetry?: () => void;
  onFatalError?: () => void;
  onTimeUpdate?: (current: number, duration: number) => void;
  onEnded?: () => void;
  onPlay?: () => void;
  onPause?: () => void;
  videoRef?: RefObject<HTMLVideoElement | null>;
  captionsVtt?: string;
  captionsOn?: boolean;
};

export function DurableVideo({
  src,
  mediaKey,
  startTime = 0,
  className,
  poster,
  muted,
  autoPlay,
  playsInline = true,
  loop,
  preload = "metadata",
  onErrorRetry,
  onFatalError,
  onTimeUpdate,
  onEnded,
  onPlay,
  onPause,
  videoRef,
  captionsVtt,
  captionsOn = true,
}: Props) {
  const fallback = useRef<HTMLVideoElement>(null);
  const ref = videoRef ?? fallback;
  const prevSrc = useRef<string | undefined>(undefined);
  const prevKey = useRef<string | undefined>(undefined);
  const retriedFor = useRef<string | undefined>(undefined);

  useEffect(() => {
    const el = ref.current;
    if (!el || !src) return;
    const key = mediaKey || src;
    const sameItem = prevKey.current === key;
    if (prevSrc.current === src && sameItem) return;
    const preserve = sameItem && Boolean(prevSrc.current);
    const resume = preserve ? el.currentTime || 0 : startTime > 0.25 ? startTime : 0;
    const wasPaused = preserve ? el.paused : !autoPlay;
    prevSrc.current = src;
    prevKey.current = key;
    retriedFor.current = undefined;
    const onMeta = () => {
      try {
        if (resume > 0 && Number.isFinite(resume)) el.currentTime = resume;
      } catch {
        /* ignore seek errors on short clips */
      }
      if (!wasPaused) el.play().catch(() => undefined);
    };
    el.addEventListener("loadedmetadata", onMeta, { once: true });
    if (el.src !== src) {
      el.src = src;
      el.load();
    } else if (resume > 0 && el.readyState >= 1) {
      onMeta();
    }
    return () => el.removeEventListener("loadedmetadata", onMeta);
  }, [src, mediaKey, startTime, ref, autoPlay]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    for (const track of Array.from(el.textTracks)) track.mode = "disabled";
    if (!captionsVtt) return;
    const track = el.addTextTrack("captions", "Captions", "en");
    for (const cue of parseVttCues(captionsVtt)) {
      try {
        track.addCue(new VTTCue(cue.start, cue.end, cue.text));
      } catch {
        /* ignore malformed cue */
      }
    }
    track.mode = captionsOn ? "showing" : "hidden";
    return () => {
      track.mode = "disabled";
    };
  }, [captionsVtt, mediaKey, src, ref]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    for (const track of Array.from(el.textTracks)) {
      if (track.kind === "captions" || track.kind === "subtitles") {
        track.mode = captionsOn && captionsVtt ? "showing" : "hidden";
      }
    }
  }, [captionsOn, captionsVtt, ref]);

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
        if (retriedFor.current === src) {
          onFatalError?.();
          return;
        }
        retriedFor.current = src;
        onErrorRetry?.();
      }}
      onTimeUpdate={(ev) => {
        const v = ev.currentTarget;
        onTimeUpdate?.(v.currentTime, v.duration || 0);
      }}
      onEnded={onEnded}
      onPlay={onPlay}
      onPause={onPause}
    />
  );
}
