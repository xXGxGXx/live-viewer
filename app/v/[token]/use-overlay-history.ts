"use client";

import { useCallback, useEffect, useRef } from "react";

const KEY = "liveViewerOverlay";

type HistState = Record<string, unknown> & { liveViewerOverlay?: string };

function pageUrl(): string {
  return window.location.pathname + window.location.search + window.location.hash;
}

function currentState(): HistState {
  return { ...((window.history.state || {}) as HistState) };
}

/**
 * Android / PWA back closes the fullscreen overlay without leaving the viewer.
 * pushState on open, replaceState when changing items, history.back() on close.
 * Stale overlay state on reload is stripped so Back cannot trap or skip the page.
 */
export function useOverlayHistory(
  playerId: string | null,
  setPlayerId: (id: string | null) => void,
) {
  const pushed = useRef(false);
  const ready = useRef(false);

  useEffect(() => {
    const st = currentState();
    if (st[KEY]) {
      const next = { ...st };
      delete next[KEY];
      window.history.replaceState(next, "", pageUrl());
    }
    ready.current = true;
  }, []);

  useEffect(() => {
    const onPop = (ev: PopStateEvent) => {
      const overlay = (ev.state as HistState | null)?.[KEY];
      if (typeof overlay === "string" && overlay) {
        // Forward-navigation after a close: only restore if we had pushed in this session.
        if (pushed.current) setPlayerId(overlay);
        else {
          const next = { ...currentState() };
          delete next[KEY];
          window.history.replaceState(next, "", pageUrl());
          setPlayerId(null);
        }
        return;
      }
      pushed.current = false;
      setPlayerId(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [setPlayerId]);

  const open = useCallback((id: string) => {
    setPlayerId(id);
    const st = { ...currentState(), [KEY]: id };
    if (pushed.current || currentState()[KEY]) {
      window.history.replaceState(st, "", pageUrl());
      pushed.current = true;
    } else {
      window.history.pushState(st, "", pageUrl());
      pushed.current = true;
    }
  }, [setPlayerId]);

  const change = useCallback((id: string) => {
    setPlayerId(id);
    window.history.replaceState({ ...currentState(), [KEY]: id }, "", pageUrl());
  }, [setPlayerId]);

  const close = useCallback(() => {
    setPlayerId(null);
    if (pushed.current && currentState()[KEY]) {
      pushed.current = false;
      window.history.back();
      return;
    }
    if (currentState()[KEY]) {
      const next = { ...currentState() };
      delete next[KEY];
      window.history.replaceState(next, "", pageUrl());
    }
    pushed.current = false;
  }, [setPlayerId]);

  return { open, change, close };
}
