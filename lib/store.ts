import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { BlobPreconditionFailedError } from "@vercel/blob";
import { ViewerItem } from "./types";

const LOG_PATH = "viewer/events.json";
const MEDIA_PREFIX = "viewer/media/";
const ITEM_PREFIX = "viewer/events/items/";
const LOCAL_DIR = path.join(process.cwd(), ".data");
const MAX_CAS_ATTEMPTS = 16;

type BlobMod = typeof import("@vercel/blob");

type LogSnapshot = {
  items: ViewerItem[];
  etag: string | null;
};

async function blob(): Promise<BlobMod | null> {
  const configured = Boolean(
    process.env.BLOB_READ_WRITE_TOKEN ||
    process.env.BLOB_STORE_ID ||
    process.env.VERCEL,
  );
  if (!configured) return null;
  try {
    return await import("@vercel/blob");
  } catch {
    return null;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function strongEtag(...candidates: Array<string | null | undefined>): string | null {
  for (const raw of candidates) {
    if (!raw) continue;
    const body = String(raw).replace(/^W\//i, "");
    return body.startsWith('"') ? body : `"${body}"`;
  }
  return null;
}

function isCasConflict(err: unknown): boolean {
  if (err instanceof BlobPreconditionFailedError) return true;
  if (!err || typeof err !== "object") return false;
  const rec = err as { name?: string; message?: string; status?: number; statusCode?: number; code?: string | number; constructor?: { name?: string } };
  const name = `${rec.name || ""} ${rec.constructor?.name || ""}`;
  const msg = rec.message || String(err);
  const status = rec.status ?? rec.statusCode ?? rec.code;
  if (status === 412 || status === "412") return true;
  return (
    name.includes("PreconditionFailed") ||
    /precondition|already exists|cannot overwrite|not allowed to overwrite|status code 412|\b412\b/i.test(msg)
  );
}

function newestFirst(items: ViewerItem[]): ViewerItem[] {
  return items.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1));
}

function mergeById(existing: ViewerItem[], incoming: ViewerItem[]): ViewerItem[] {
  const map = new Map<string, ViewerItem>();
  for (const item of existing) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return newestFirst([...map.values()]);
}

async function readLocalLog(): Promise<ViewerItem[]> {
  try {
    const raw = await readFile(path.join(LOCAL_DIR, "events.json"), "utf8");
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function writeLocalLog(items: ViewerItem[]): Promise<void> {
  await mkdir(LOCAL_DIR, { recursive: true });
  await writeFile(path.join(LOCAL_DIR, "events.json"), JSON.stringify(items, null, 2));
}

let localTail: Promise<unknown> = Promise.resolve();
function withLocalLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = localTail.then(fn, fn);
  localTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

type CachedJson = { etag: string | null; text: string };

const jsonCache = new Map<string, CachedJson>();

function cacheGet(pathname: string): CachedJson | undefined {
  return jsonCache.get(pathname);
}

function cacheSet(pathname: string, etag: string | null, text: string): void {
  jsonCache.set(pathname, { etag, text });
}

function cacheClear(pathname: string): void {
  jsonCache.delete(pathname);
}

async function headEtag(b: BlobMod, pathname: string): Promise<string | null> {
  try {
    const info = await b.head(pathname);
    return strongEtag(info.etag);
  } catch {
    return null;
  }
}

/** Read a private JSON blob. Prefer a cached ETag + head() so unchanged hot-path polls skip get() and list(). */
async function readBlobText(
  b: BlobMod,
  pathname: string,
  opts?: { needStrongEtag?: boolean },
): Promise<{ text: string; etag: string | null }> {
  const cached = cacheGet(pathname);
  if (cached?.etag) {
    const current = await headEtag(b, pathname);
    if (current && current === cached.etag) return { text: cached.text, etag: current };
  }
  try {
    const result = await b.get(pathname, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) {
      const etag = strongEtag(result?.blob?.etag);
      cacheSet(pathname, etag, "");
      return { text: "", etag };
    }
    let etag = strongEtag(result.blob.etag, result.headers.get("etag"));
    const text = await new Response(result.stream).text();
    // get() often returns a weak ETag (W/"..."); ifMatch requires the strong tag from head().
    if (opts?.needStrongEtag) {
      const strong = await headEtag(b, pathname);
      if (strong) etag = strong;
    }
    cacheSet(pathname, etag, text);
    return { text, etag };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("404") || msg.toLowerCase().includes("not found")) {
      cacheSet(pathname, null, "");
      return { text: "", etag: null };
    }
    throw err;
  }
}

async function readBlobLog(b: BlobMod, opts?: { needStrongEtag?: boolean }): Promise<LogSnapshot> {
  const { text, etag } = await readBlobText(b, LOG_PATH, opts);
  if (!text) return { items: [], etag };
  const data = JSON.parse(text) as unknown;
  const items = Array.isArray(data) ? (data as ViewerItem[]) : [];
  return { items, etag };
}

async function writeBlobLog(b: BlobMod, items: ViewerItem[], etag: string | null): Promise<void> {
  const body = JSON.stringify(items);
  const base = {
    access: "private" as const,
    addRandomSuffix: false,
    contentType: "application/json",
    cacheControlMaxAge: 0,
  };
  try {
    if (etag) {
      await b.put(LOG_PATH, body, { ...base, ifMatch: etag });
    } else {
      // First write (or missing etag): only succeed if the object does not already exist.
      await b.put(LOG_PATH, body, { ...base, allowOverwrite: false });
    }
    cacheSet(LOG_PATH, null, body);
  } catch (err) {
    cacheClear(LOG_PATH);
    throw err;
  }
}

async function writeItemRecord(b: BlobMod, item: ViewerItem): Promise<void> {
  await b.put(`${ITEM_PREFIX}${item.id}.json`, JSON.stringify(item), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 0,
  });
}

async function listItemRecords(b: BlobMod): Promise<ViewerItem[]> {
  const found: ViewerItem[] = [];
  let cursor: string | undefined;
  do {
    const page = await b.list({ prefix: ITEM_PREFIX, cursor, limit: 1000 });
    for (const blobInfo of page.blobs) {
      try {
        const result = await b.get(blobInfo.pathname, { access: "private", useCache: false });
        if (!result || result.statusCode !== 200 || !result.stream) continue;
        const data = JSON.parse(await new Response(result.stream).text()) as ViewerItem;
        if (data && typeof data.id === "string") found.push(data);
      } catch {
        /* skip a corrupt record; the assembled log is still used */
      }
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return found;
}

async function deleteItemRecords(b: BlobMod): Promise<void> {
  const paths: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await b.list({ prefix: ITEM_PREFIX, cursor, limit: 1000 });
    for (const blobInfo of page.blobs) paths.push(blobInfo.pathname);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  if (paths.length) await b.del(paths);
}

async function unionLog(b: BlobMod, logItems: ViewerItem[]): Promise<ViewerItem[]> {
  try {
    const records = await listItemRecords(b);
    if (records.length === 0) return newestFirst(logItems);
    return mergeById(logItems, records);
  } catch {
    return newestFirst(logItems);
  }
}


function noteOutcome(event: { action: string; ok: boolean; target?: string; method?: string; error_class?: string; count?: number }): void {
  void import("./outcomes")
    .then((mod) => mod.recordOutcomeSafe({ system: "viewer", ...event }))
    .catch(() => undefined);
}

export async function loadItems(opts?: { recover?: boolean }): Promise<ViewerItem[]> {
  const b = await blob();
  if (!b) return readLocalLog();
  const { items } = await readBlobLog(b);
  // list() is an advanced Blob operation. Do not union item records on the hot
  // path (SSE, /api/items, health). Recover only after a failed CAS append.
  if (opts?.recover) return unionLog(b, items);
  return newestFirst(items);
}

export async function appendItem(item: ViewerItem): Promise<ViewerItem[]> {
  const b = await blob();
  if (!b) {
    return withLocalLock(async () => {
      const items = await readLocalLog();
      const next = mergeById(items, [item]);
      await writeLocalLog(next);
      return next;
    });
  }

  // Durable per-item record so a lost events.json write can still be recovered
  // even if list() or a CAS write lags.
  await writeItemRecord(b, item);

  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    try {
      // CAS only on the assembled log + this item. Do not list() here:
      // Blob list can lag and would hide concurrent records from a stale snapshot
      // if the write also lost a compare-and-swap.
      const snapshot = await readBlobLog(b, { needStrongEtag: true });
      const next = mergeById(snapshot.items, [item]);
      await writeBlobLog(b, next, snapshot.etag);
      const verify = await readBlobLog(b);
      if (verify.items.some((x) => x.id === item.id)) {
        return mergeById(verify.items, [item]);
      }
      lastErr = new Error("appendItem verify missed item after write");
    } catch (err) {
      if (isCasConflict(err)) {
        lastErr = err;
      } else {
        throw err;
      }
    }
    const backoff = 25 * 2 ** Math.min(attempt, 6) + Math.floor(Math.random() * 40);
    await sleep(backoff);
  }
  // Item record was written first; recover rather than 500 if the union contains it.
  const recovered = await unionLog(b, (await readBlobLog(b)).items);
  if (recovered.some((x) => x.id === item.id)) return recovered;
  noteOutcome({ action: "cas_write", ok: false, target: "viewer/events.json", method: "append", error_class: "cas_exhausted", count: MAX_CAS_ATTEMPTS });
  throw new Error(`appendItem failed after ${MAX_CAS_ATTEMPTS} CAS attempts: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}

export async function replaceItems(next: ViewerItem[]): Promise<ViewerItem[]> {
  const items = newestFirst(next);
  const b = await blob();
  if (!b) {
    return withLocalLock(async () => {
      await writeLocalLog(items);
      return items;
    });
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    try {
      const snapshot = await readBlobLog(b, { needStrongEtag: true });
      await writeBlobLog(b, items, snapshot.etag);
      if (items.length === 0) {
        await deleteItemRecords(b);
      } else {
        await Promise.all(items.map((item) => writeItemRecord(b, item)));
      }
      return items;
    } catch (err) {
      if (isCasConflict(err)) {
        lastErr = err;
        await sleep(25 * 2 ** Math.min(attempt, 6) + Math.floor(Math.random() * 40));
        continue;
      }
      throw err;
    }
  }
  throw new Error(`replaceItems failed after ${MAX_CAS_ATTEMPTS} CAS attempts: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}

export async function patchItem(id: string, patch: Partial<ViewerItem>): Promise<ViewerItem | null> {
  const items = await loadItems();
  const current = items.find((row) => row.id === id);
  if (!current) return null;
  const next: ViewerItem = { ...current, ...patch, id: current.id, createdAt: current.createdAt };
  if (patch.transcriptRef === "") delete next.transcriptRef;
  await appendItem(next);
  return next;
}

export async function removeItem(id: string): Promise<boolean> {
  const items = await loadItems();
  if (!items.some((row) => row.id === id)) return false;
  const next = items.filter((row) => row.id !== id);
  await replaceItems(next);
  const b = await blob();
  if (b) {
    try {
      await b.del(`${ITEM_PREFIX}${id}.json`);
    } catch {
      /* record may already be gone */
    }
  }
  return true;
}

export async function itemsAfter(afterId?: string | null): Promise<ViewerItem[]> {
  const items = await loadItems();
  if (!afterId) return items.slice().reverse();
  const idx = items.findIndex((x) => x.id === afterId);
  if (idx === -1) return items.slice().reverse();
  return items.slice(0, idx).slice().reverse();
}

export async function saveMedia(id: string, data: Buffer, contentType: string, filename: string): Promise<string> {
  const pathname = `${MEDIA_PREFIX}${id}`;
  const b = await blob();
  if (b) {
    await b.put(pathname, data, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType,
      cacheControlMaxAge: 0,
    });
    return `blob:${pathname}`;
  }
  const dir = path.join(LOCAL_DIR, "media");
  await mkdir(dir, { recursive: true });
  const ext = path.extname(filename) || "";
  const filePath = path.join(dir, `${id}${ext}`);
  await writeFile(filePath, data);
  await writeFile(path.join(dir, `${id}.meta.json`), JSON.stringify({ contentType, filename }));
  return `file:${filePath}`;
}

export async function mediaExists(id: string): Promise<boolean> {
  const b = await blob();
  if (b) {
    try {
      const info = await b.head(`${MEDIA_PREFIX}${id}`);
      return Boolean(info);
    } catch {
      return false;
    }
  }
  const dir = path.join(LOCAL_DIR, "media");
  try {
    await readFile(path.join(dir, `${id}.meta.json`));
    return true;
  } catch {
    return false;
  }
}

export async function loadMedia(id: string): Promise<{ data: Buffer; contentType: string; filename?: string } | null> {
  const b = await blob();
  if (b) {
    try {
      const result = await b.get(`${MEDIA_PREFIX}${id}`, { access: "private", useCache: false });
      if (!result || !result.stream) return null;
      const buf = Buffer.from(await new Response(result.stream).arrayBuffer());
      const contentType = result.blob.contentType || "application/octet-stream";
      return { data: buf, contentType };
    } catch {
      return null;
    }
  }
  const dir = path.join(LOCAL_DIR, "media");
  try {
    const meta = JSON.parse(await readFile(path.join(dir, `${id}.meta.json`), "utf8")) as {
      contentType: string;
      filename: string;
    };
    const ext = path.extname(meta.filename) || "";
    const data = await readFile(path.join(dir, `${id}${ext}`));
    return { data, contentType: meta.contentType, filename: meta.filename };
  } catch {
    return null;
  }
}

export type JsonDocSnapshot<T> = { value: T; etag: string | null };

function localDocPath(pathname: string): string {
  return path.join(LOCAL_DIR, pathname);
}

async function readLocalJson<T>(pathname: string, empty: T): Promise<T> {
  try {
    const raw = await readFile(localDocPath(pathname), "utf8");
    return raw ? (JSON.parse(raw) as T) : empty;
  } catch {
    return empty;
  }
}

async function writeLocalJson<T>(pathname: string, value: T): Promise<void> {
  const full = localDocPath(pathname);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, JSON.stringify(value, null, 2));
}

async function readBlobJson<T>(b: BlobMod, pathname: string, empty: T, opts?: { needStrongEtag?: boolean }): Promise<JsonDocSnapshot<T>> {
  const { text, etag } = await readBlobText(b, pathname, opts);
  if (!text) return { value: empty, etag };
  return { value: JSON.parse(text) as T, etag };
}

async function writeBlobJson<T>(b: BlobMod, pathname: string, value: T, etag: string | null): Promise<void> {
  const body = JSON.stringify(value);
  const base = {
    access: "private" as const,
    addRandomSuffix: false,
    contentType: "application/json",
    cacheControlMaxAge: 0,
  };
  try {
    if (etag) {
      await b.put(pathname, body, { ...base, ifMatch: etag });
    } else {
      await b.put(pathname, body, { ...base, allowOverwrite: false });
    }
    cacheSet(pathname, null, body);
  } catch (err) {
    cacheClear(pathname);
    throw err;
  }
}

export async function loadJsonDoc<T>(pathname: string, empty: T): Promise<T> {
  const b = await blob();
  if (!b) return readLocalJson(pathname, empty);
  const { value } = await readBlobJson(b, pathname, empty);
  return value;
}

export async function mutateJsonDoc<T>(pathname: string, empty: T, mutator: (current: T) => T): Promise<T> {
  const b = await blob();
  if (!b) {
    return withLocalLock(async () => {
      const current = await readLocalJson(pathname, empty);
      const next = mutator(current);
      await writeLocalJson(pathname, next);
      return next;
    });
  }
  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    try {
      const snapshot = await readBlobJson(b, pathname, empty, { needStrongEtag: true });
      const before = JSON.stringify(snapshot.value);
      const next = mutator(snapshot.value);
      if (JSON.stringify(next) === before) return snapshot.value;
      await writeBlobJson(b, pathname, next, snapshot.etag);
      if (attempt > 0) noteOutcome({ action: "cas_write", ok: true, target: pathname, method: "retry", count: attempt });
      return next;
    } catch (err) {
      if (isCasConflict(err)) {
        lastErr = err;
        await sleep(25 * 2 ** Math.min(attempt, 6) + Math.floor(Math.random() * 40));
        continue;
      }
      noteOutcome({ action: "cas_write", ok: false, target: pathname, method: "write", error_class: "cas_error" });
      throw err;
    }
  }
  noteOutcome({ action: "cas_write", ok: false, target: pathname, method: "write", error_class: "cas_exhausted", count: MAX_CAS_ATTEMPTS });
  throw new Error(`mutateJsonDoc failed after ${MAX_CAS_ATTEMPTS} CAS attempts: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}
