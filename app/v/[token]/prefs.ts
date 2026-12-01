"use client";

const MUTE = "live-viewer:muted";
const POS = "live-viewer:positions";
const LAST = "live-viewer:lastVisit";
const SEEN = "live-viewer:seen";
const END = "live-viewer:endMode";
const FAV = "live-viewer:favourites";
const CAPTIONS = "live-viewer:captions";

export type EndMode = "loop" | "advance";
type PosMap = Record<string, { t: number; d: number }>;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

export function getMuted(): boolean {
  const v = read(MUTE);
  return v !== "0";
}
export function setMutedPref(muted: boolean) {
  write(MUTE, muted ? "1" : "0");
}

export function getCaptions(): boolean {
  const v = read(CAPTIONS);
  return v !== "0";
}
export function setCaptionsPref(on: boolean) {
  write(CAPTIONS, on ? "1" : "0");
}

export function getEndMode(): EndMode {
  return read(END) === "advance" ? "advance" : "loop";
}
export function setEndModePref(mode: EndMode) {
  write(END, mode);
}

export function getPositions(): PosMap {
  try {
    const raw = read(POS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PosMap;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
export function getPosition(id: string): { t: number; d: number } | undefined {
  return getPositions()[id];
}
export function savePosition(id: string, t: number, d: number) {
  if (!id || !Number.isFinite(t) || t < 0) return;
  const all = getPositions();
  const dur = Number.isFinite(d) && d > 0 ? d : all[id]?.d || 0;
  if (dur && t >= dur - 0.4) {
    delete all[id];
  } else {
    all[id] = { t, d: dur };
  }
  write(POS, JSON.stringify(all));
}

export function getLastVisit(): number {
  const n = Number(read(LAST) || "0");
  return Number.isFinite(n) ? n : 0;
}
export function stampLastVisit() {
  write(LAST, String(Date.now()));
}

export function getSeen(): Set<string> {
  try {
    const raw = read(SEEN);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}
export function markSeen(id: string) {
  const seen = getSeen();
  seen.add(id);
  write(SEEN, JSON.stringify([...seen].slice(-400)));
}

export function isNewItem(createdAt: string, id: string, lastVisit: number, seen: Set<string>): boolean {
  if (seen.has(id)) return false;
  const t = Date.parse(createdAt);
  return Number.isFinite(t) && lastVisit > 0 && t > lastVisit;
}

export function haptic(ms = 12) {
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(ms);
    }
  } catch {
    /* ignore */
  }
}

export function getFavourites(): Set<string> {
  try {
    const raw = read(FAV);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}
export function setFavourites(ids: Set<string>) {
  write(FAV, JSON.stringify([...ids].slice(-500)));
}
/** If every id is already a favourite, unfavourite them; otherwise favourite all of them. */
export function toggleFavourites(ids: string[]): Set<string> {
  const current = getFavourites();
  const unique = [...new Set(ids.filter(Boolean))];
  const allIn = unique.length > 0 && unique.every((id) => current.has(id));
  if (allIn) unique.forEach((id) => current.delete(id));
  else unique.forEach((id) => current.add(id));
  setFavourites(current);
  return current;
}
