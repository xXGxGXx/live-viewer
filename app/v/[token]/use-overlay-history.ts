"use client";

import { useCallback, useEffect, useRef } from "react";

const PLAYER = "liveViewerOverlay";
const SELECT = "liveViewerSelect";
const PENDING = "liveViewerPending";

type HistState = Record<string, unknown> & {
  liveViewerOverlay?: string;
  liveViewerSelect?: boolean;
  liveViewerPending?: boolean;
};

function pageUrl(): string {
  return window.location.pathname + window.location.search + window.location.hash;
}

function currentState(): HistState {
  return { ...((window.history.state || {}) as HistState) };
}

/**
 * Android / PWA Back closes the top overlay without leaving the viewer.
 * Priority: fullscreen player, then Pending sheet, then bulk-select mode.
 * pushState on open, replaceState when changing items, history.back() on close.
 * Stale overlay state on reload is stripped so Back cannot trap or skip the page.
 */
export function useOverlayHistory(
  playerId: string | null,
  setPlayerId: (id: string | null) => void,
  selecting: boolean,
  setSelecting: (value: boolean) => void,
  pendingOpen = false,
  setPendingOpen: (value: boolean) => void = () => undefined,
) {
  const kind = useRef<"player" | "select" | "pending" | null>(null);
  const ready = useRef(false);

  useEffect(() => {
    const st = currentState();
    if (st[PLAYER] || st[SELECT] || st[PENDING]) {
      const next = { ...st };
      delete next[PLAYER];
      delete next[SELECT];
      delete next[PENDING];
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
          setPendingOpen(false);
        } else {
          const next = { ...currentState() };
          delete next[PLAYER];
          delete next[SELECT];
          delete next[PENDING];
          window.history.replaceState(next, "", pageUrl());
          setPlayerId(null);
          setPendingOpen(false);
          setSelecting(false);
        }
        return;
      }
      if (st[PENDING]) {
        if (kind.current === "pending") {
          setPendingOpen(true);
          setPlayerId(null);
        } else {
          const next = { ...currentState() };
          delete next[PENDING];
          window.history.replaceState(next, "", pageUrl());
          setPendingOpen(false);
        }
        return;
      }
      if (st[SELECT]) {
        if (kind.current === "select") {
          setSelecting(true);
          setPlayerId(null);
          setPendingOpen(false);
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
      setPendingOpen(false);
      setSelecting(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [setPlayerId, setSelecting, setPendingOpen]);

  const open = useCallback((id: string) => {
    setSelecting(false);
    setPendingOpen(false);
    setPlayerId(id);
    const st = { ...currentState(), [PLAYER]: id };
    delete st[SELECT];
    delete st[PENDING];
    if (kind.current === "player" || currentState()[PLAYER]) {
      window.history.replaceState(st, "", pageUrl());
      kind.current = "player";
    } else {
      window.history.pushState(st, "", pageUrl());
      kind.current = "player";
    }
  }, [setPlayerId, setSelecting, setPendingOpen]);

  const change = useCallback((id: string) => {
    setPlayerId(id);
    const st = { ...currentState(), [PLAYER]: id };
    delete st[SELECT];
    delete st[PENDING];
    window.history.replaceState(st, "", pageUrl());
    kind.current = "player";
  }, [setPlayerId]);

  const close = useCallback(() => {
    setPlayerId(null);
    if (kind.current === "player" && currentState()[PLAYER]) {
      kind.current = currentState()[PENDING] ? "pending" : currentState()[SELECT] ? "select" : null;
      window.history.back();
      return;
    }
    if (currentState()[PLAYER]) {
      const next = { ...currentState() };
      delete next[PLAYER];
      window.history.replaceState(next, "", pageUrl());
    }
    kind.current = currentState()[PENDING] ? "pending" : currentState()[SELECT] ? "select" : null;
  }, [setPlayerId]);

  const openSelect = useCallback(() => {
    setPlayerId(null);
    setPendingOpen(false);
    setSelecting(true);
    const st = { ...currentState(), [SELECT]: true };
    delete st[PLAYER];
    delete st[PENDING];
    if (kind.current === "select" || currentState()[SELECT]) {
      window.history.replaceState(st, "", pageUrl());
      kind.current = "select";
      return;
    }
    window.history.pushState(st, "", pageUrl());
    kind.current = "select";
  }, [setPlayerId, setSelecting, setPendingOpen]);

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

  const openPending = useCallback(() => {
    setPlayerId(null);
    setPendingOpen(true);
    const st = { ...currentState(), [PENDING]: true };
    delete st[PLAYER];
    if (kind.current === "pending" || currentState()[PENDING]) {
      window.history.replaceState(st, "", pageUrl());
      kind.current = "pending";
      return;
    }
    window.history.pushState(st, "", pageUrl());
    kind.current = "pending";
  }, [setPlayerId, setPendingOpen]);

  const closePending = useCallback(() => {
    setPendingOpen(false);
    if (kind.current === "pending" && currentState()[PENDING]) {
      kind.current = currentState()[SELECT] ? "select" : null;
      window.history.back();
      return;
    }
    if (currentState()[PENDING]) {
      const next = { ...currentState() };
      delete next[PENDING];
      window.history.replaceState(next, "", pageUrl());
    }
    if (kind.current === "pending") kind.current = currentState()[SELECT] ? "select" : null;
  }, [setPendingOpen]);

  return { open, change, close, openSelect, closeSelect, openPending, closePending, selecting, pendingOpen };
}
