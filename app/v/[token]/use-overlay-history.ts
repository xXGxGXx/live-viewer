"use client";

import { useCallback, useEffect, useRef } from "react";

const PLAYER = "liveViewerOverlay";
const SELECT = "liveViewerSelect";

type HistState = Record<string, unknown> & {
  liveViewerOverlay?: string;
  liveViewerSelect?: boolean;
};

function pageUrl(): string {
  return window.location.pathname + window.location.search + window.location.hash;
}

function currentState(): HistState {
  return { ...((window.history.state || {}) as HistState) };
}

/**
 * Android / PWA Back closes the top overlay without leaving the viewer.
 * Priority: fullscreen player, then bulk-select mode.
 * pushState on open, replaceState when changing items, history.back() on close.
 * Stale overlay state on reload is stripped so Back cannot trap or skip the page.
 */
export function useOverlayHistory(
  playerId: string | null,
  setPlayerId: (id: string | null) => void,
  selecting: boolean,
  setSelecting: (value: boolean) => void,
) {
  const kind = useRef<"player" | "select" | null>(null);
  const ready = useRef(false);

  useEffect(() => {
    const st = currentState();
    if (st[PLAYER] || st[SELECT]) {
      const next = { ...st };
      delete next[PLAYER];
      delete next[SELECT];
      window.history.replaceState(next, "", pageUrl());
    }
    ready.current = true;
  }, []);

  useEffect(() => {
    const onPop = (ev: PopStateEvent) => {
      const st = (ev.state || {}) as HistState;
      const overlay = st[PLAYER];
      if (typeof overlay === "string" && overlay) {
        if (kind.current === "player") {
          setPlayerId(overlay);
          setSelecting(false);
        } else {
          const next = { ...currentState() };
          delete next[PLAYER];
          delete next[SELECT];
          window.history.replaceState(next, "", pageUrl());
          setPlayerId(null);
          setSelecting(false);
        }
        return;
      }
      if (st[SELECT]) {
        if (kind.current === "select") {
          setSelecting(true);
          setPlayerId(null);
        } else {
          const next = { ...currentState() };
          delete next[SELECT];
          window.history.replaceState(next, "", pageUrl());
          setSelecting(false);
        }
        return;
      }
      kind.current = null;
      setPlayerId(null);
      setSelecting(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [setPlayerId, setSelecting]);

  const open = useCallback((id: string) => {
    setSelecting(false);
    setPlayerId(id);
    const st = { ...currentState(), [PLAYER]: id };
    delete st[SELECT];
    if (kind.current === "player" || currentState()[PLAYER]) {
      window.history.replaceState(st, "", pageUrl());
      kind.current = "player";
    } else {
      window.history.pushState(st, "", pageUrl());
      kind.current = "player";
    }
  }, [setPlayerId, setSelecting]);

  const change = useCallback((id: string) => {
    setPlayerId(id);
    const st = { ...currentState(), [PLAYER]: id };
    delete st[SELECT];
    window.history.replaceState(st, "", pageUrl());
    kind.current = "player";
  }, [setPlayerId]);

  const close = useCallback(() => {
    setPlayerId(null);
    if (kind.current === "player" && currentState()[PLAYER]) {
      kind.current = null;
      window.history.back();
      return;
    }
    if (currentState()[PLAYER]) {
      const next = { ...currentState() };
      delete next[PLAYER];
      window.history.replaceState(next, "", pageUrl());
    }
    kind.current = null;
  }, [setPlayerId]);

  const openSelect = useCallback(() => {
    setPlayerId(null);
    setSelecting(true);
    const st = { ...currentState(), [SELECT]: true };
    delete st[PLAYER];
    if (kind.current === "select" || currentState()[SELECT]) {
      window.history.replaceState(st, "", pageUrl());
      kind.current = "select";
      return;
    }
    window.history.pushState(st, "", pageUrl());
    kind.current = "select";
  }, [setPlayerId, setSelecting]);

  const closeSelect = useCallback(() => {
    setSelecting(false);
    if (kind.current === "select" && currentState()[SELECT]) {
      kind.current = null;
      window.history.back();
      return;
    }
    if (currentState()[SELECT]) {
      const next = { ...currentState() };
      delete next[SELECT];
      window.history.replaceState(next, "", pageUrl());
    }
    if (kind.current === "select") kind.current = null;
  }, [setSelecting]);

  return { open, change, close, openSelect, closeSelect, selecting };
}
