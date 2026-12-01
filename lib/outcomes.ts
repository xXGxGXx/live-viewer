import { loadJsonDoc, mutateJsonDoc } from "./store";
import { OUTCOME_SYSTEMS, type OutcomeEvent, type OutcomeSystem } from "./outcome-types";

export { OUTCOME_SYSTEMS, type OutcomeEvent, type OutcomeSystem } from "./outcome-types";

export type OutcomeDayFile = {
  updatedAt: string;
  events: OutcomeEvent[];
};

export const MAX_EVENTS_PER_DAY = 8000;
export const MAX_BATCH = 100;
const HALF_LIFE_HOURS = 24;

const ACTION_RE = /^[a-zA-Z][a-zA-Z0-9_.:-]{0,63}$/;
const RUNG_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const LABEL_RE = /^[^\n\r]{1,120}$/;

export function dayPath(d: Date): string {
  const iso = d.toISOString().slice(0, 10);
  return `viewer/outcomes/${iso}.json`;
}

export function emptyDay(): OutcomeDayFile {
  return { updatedAt: new Date(0).toISOString(), events: [] };
}

function cleanLabel(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (!v || !LABEL_RE.test(v)) return undefined;
  if (/[?&]sig=/.test(v) || v.includes("/api/media/")) return undefined;
  return v;
}

export function sanitizeEvent(raw: unknown, now = new Date()): OutcomeEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const system = rec.system;
  if (typeof system !== "string" || !OUTCOME_SYSTEMS.includes(system as OutcomeSystem)) return null;
  const action = typeof rec.action === "string" ? rec.action.trim() : "";
  if (!ACTION_RE.test(action)) return null;
  const ok = rec.ok === true || rec.ok === "true" || rec.ok === 1;
  const tsRaw = typeof rec.ts === "string" ? rec.ts : typeof rec.lastTs === "string" ? rec.lastTs : now.toISOString();
  const ts = Number.isFinite(Date.parse(tsRaw)) ? new Date(tsRaw).toISOString() : now.toISOString();
  const firstRaw = typeof rec.firstTs === "string" ? rec.firstTs : ts;
  const lastRaw = typeof rec.lastTs === "string" ? rec.lastTs : ts;
  const firstTs = Number.isFinite(Date.parse(firstRaw)) ? new Date(firstRaw).toISOString() : ts;
  const lastTs = Number.isFinite(Date.parse(lastRaw)) ? new Date(lastRaw).toISOString() : ts;
  let count = Number(rec.count);
  if (!Number.isFinite(count) || count < 1) count = 1;
  count = Math.min(10000, Math.round(count));
  const rung = cleanLabel(rec.rung);
  if (rec.rung && !rung) return null;
  if (rung && !RUNG_RE.test(rung)) return null;
  const latency = Number(rec.latency_ms);
  const event: OutcomeEvent = {
    ts: lastTs,
    firstTs,
    lastTs,
    count,
    system: system as OutcomeSystem,
    action,
    ok,
  };
  const target = cleanLabel(rec.target);
  const host = cleanLabel(rec.host);
  const method = cleanLabel(rec.method);
  const errorClass = cleanLabel(rec.error_class);
  if (target) event.target = target;
  if (host) event.host = host;
  if (method && LABEL_RE.test(method) && method.length <= 64) event.method = method;
  if (rung) event.rung = rung;
  if (errorClass) event.error_class = errorClass.slice(0, 64);
  if (Number.isFinite(latency) && latency >= 0) event.latency_ms = Math.min(600000, Math.round(latency));
  return event;
}

export async function appendOutcomes(events: OutcomeEvent[]): Promise<{ accepted: number; skipped: number }> {
  const now = new Date();
  const valid = events.filter(Boolean);
  if (!valid.length) return { accepted: 0, skipped: events.length };
  const byDay = new Map<string, OutcomeEvent[]>();
  for (const event of valid) {
    const day = (event.lastTs || event.ts).slice(0, 10);
    const list = byDay.get(day) || [];
    list.push(event);
    byDay.set(day, list);
  }
  let accepted = 0;
  for (const [day, list] of byDay) {
    const path = `viewer/outcomes/${day}.json`;
    const next = await mutateJsonDoc(path, emptyDay(), (doc) => {
      const items = doc.events.slice();
      for (const event of list) {
        if (items.length >= MAX_EVENTS_PER_DAY) break;
        items.push(event);
        accepted += 1;
      }
      return { updatedAt: now.toISOString(), events: items };
    });
    void next;
  }
  return { accepted, skipped: events.length - valid.length };
}

export async function recordOutcome(partial: Omit<OutcomeEvent, "ts"> & { ts?: string }): Promise<void> {
  try {
    const event = sanitizeEvent({ ...partial, ts: partial.ts || new Date().toISOString() });
    if (!event) return;
    await appendOutcomes([event]);
  } catch {
    /* never throw from the logger itself */
  }
}

export function recordOutcomeSafe(partial: Omit<OutcomeEvent, "ts"> & { ts?: string }): void {
  void recordOutcome(partial);
}

export type RateBucket = {
  ok: number;
  fail: number;
  total: number;
  rate: number;
  decayedOk: number;
  decayedTotal: number;
  decayedRate: number;
};

export type WindowSummary = RateBucket & {
  bySystem: Record<string, RateBucket & { byAction: Record<string, RateBucket> }>;
  byAction: Record<string, RateBucket>;
  byHostMethod: Record<string, RateBucket>;
};

function emptyBucket(): RateBucket {
  return { ok: 0, fail: 0, total: 0, rate: 0, decayedOk: 0, decayedTotal: 0, decayedRate: 0 };
}

function addTo(bucket: RateBucket, ok: boolean, count: number, weight: number) {
  const n = count;
  if (ok) bucket.ok += n;
  else bucket.fail += n;
  bucket.total += n;
  if (ok) bucket.decayedOk += n * weight;
  bucket.decayedTotal += n * weight;
}

function finalize(bucket: RateBucket): RateBucket {
  bucket.rate = bucket.total ? bucket.ok / bucket.total : 0;
  bucket.decayedRate = bucket.decayedTotal ? bucket.decayedOk / bucket.decayedTotal : 0;
  // round for stable JSON
  bucket.rate = Math.round(bucket.rate * 10000) / 10000;
  bucket.decayedOk = Math.round(bucket.decayedOk * 1000) / 1000;
  bucket.decayedTotal = Math.round(bucket.decayedTotal * 1000) / 1000;
  bucket.decayedRate = Math.round(bucket.decayedRate * 10000) / 10000;
  return bucket;
}

function decayWeight(ts: string, now: number): number {
  const ageMs = Math.max(0, now - Date.parse(ts));
  const ageHours = ageMs / 3_600_000;
  return Math.exp((-Math.LN2 * ageHours) / HALF_LIFE_HOURS);
}

function hostMethodKey(event: OutcomeEvent): string {
  const host = event.host || event.target || "_";
  const method = event.rung || event.method || "_";
  return `${host} ${method}`;
}

function ensureSystem(window: WindowSummary, system: string) {
  if (!window.bySystem[system]) {
    window.bySystem[system] = { ...emptyBucket(), byAction: {} };
  }
  return window.bySystem[system];
}

async function loadWindowEvents(from: Date, to: Date): Promise<OutcomeEvent[]> {
  const events: OutcomeEvent[] = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()));
  for (let d = new Date(cursor); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const doc = await loadJsonDoc(dayPath(d), emptyDay());
    events.push(...(doc.events || []));
  }
  return events;
}

function summarizeEvents(events: OutcomeEvent[], fromMs: number, toMs: number, now: number): WindowSummary {
  const window: WindowSummary = { ...emptyBucket(), bySystem: {}, byAction: {}, byHostMethod: {} };
  for (const event of events) {
    const ts = event.lastTs || event.ts;
    const t = Date.parse(ts);
    if (!Number.isFinite(t) || t < fromMs || t > toMs) continue;
    const count = Math.max(1, event.count || 1);
    const weight = decayWeight(ts, now);
    addTo(window, event.ok, count, weight);
    const sys = ensureSystem(window, event.system);
    addTo(sys, event.ok, count, weight);
    if (!sys.byAction[event.action]) sys.byAction[event.action] = emptyBucket();
    addTo(sys.byAction[event.action], event.ok, count, weight);
    if (!window.byAction[event.action]) window.byAction[event.action] = emptyBucket();
    addTo(window.byAction[event.action], event.ok, count, weight);
    const hm = hostMethodKey(event);
    if (!window.byHostMethod[hm]) window.byHostMethod[hm] = emptyBucket();
    addTo(window.byHostMethod[hm], event.ok, count, weight);
  }
  finalize(window);
  for (const sys of Object.values(window.bySystem)) {
    finalize(sys);
    for (const bucket of Object.values(sys.byAction)) finalize(bucket);
  }
  for (const bucket of Object.values(window.byAction)) finalize(bucket);
  for (const bucket of Object.values(window.byHostMethod)) finalize(bucket);
  return window;
}

export async function summarizeOutcomes(now = new Date()): Promise<{
  generatedAt: string;
  halfLifeHours: number;
  windows: { "24h": WindowSummary; "7d": WindowSummary };
}> {
  const nowMs = now.getTime();
  const start7 = new Date(nowMs - 7 * 24 * 3_600_000);
  const events = await loadWindowEvents(start7, now);
  return {
    generatedAt: now.toISOString(),
    halfLifeHours: HALF_LIFE_HOURS,
    windows: {
      "24h": summarizeEvents(events, nowMs - 24 * 3_600_000, nowMs, nowMs),
      "7d": summarizeEvents(events, nowMs - 7 * 24 * 3_600_000, nowMs, nowMs),
    },
  };
}

export async function countErrorsSince(msAgo: number, now = new Date()): Promise<number> {
  const from = new Date(now.getTime() - msAgo);
  const events = await loadWindowEvents(from, now);
  const fromMs = from.getTime();
  let fail = 0;
  for (const event of events) {
    const t = Date.parse(event.lastTs || event.ts);
    if (!event.ok && Number.isFinite(t) && t >= fromMs) fail += Math.max(1, event.count || 1);
  }
  return fail;
}
