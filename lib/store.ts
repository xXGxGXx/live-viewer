import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { ViewerItem } from "./types";

const LOG_PATH = "viewer/events.json";
const MEDIA_PREFIX = "viewer/media/";
const LOCAL_DIR = path.join(process.cwd(), ".data");

type BlobMod = typeof import("@vercel/blob");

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

async function readBlobLog(b: BlobMod): Promise<ViewerItem[]> {
  try {
    const result = await b.get(LOG_PATH, { access: "private" });
    if (!result || !result.stream) return [];
    const body = await new Response(result.stream).text();
    if (!body) return [];
    const data = JSON.parse(body) as unknown;
    return Array.isArray(data) ? (data as ViewerItem[]) : [];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("404") || msg.toLowerCase().includes("not found")) return [];
    return [];
  }
}

async function writeBlobLog(b: BlobMod, items: ViewerItem[]): Promise<void> {
  await b.put(LOG_PATH, JSON.stringify(items), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 0,
  });
}

export async function loadItems(): Promise<ViewerItem[]> {
  const b = await blob();
  if (b) return readBlobLog(b);
  return readLocalLog();
}

export async function appendItem(item: ViewerItem): Promise<ViewerItem[]> {
  const items = await loadItems();
  const next = [item, ...items.filter((x) => x.id !== item.id)];
  const b = await blob();
  if (b) await writeBlobLog(b, next);
  else await writeLocalLog(next);
  return next;
}

export async function itemsAfter(afterId?: string | null): Promise<ViewerItem[]> {
  const items = await loadItems();
  if (!afterId) return items.slice().reverse(); // chronological for catch-up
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

export async function loadMedia(id: string): Promise<{ data: Buffer; contentType: string; filename?: string } | null> {
  const b = await blob();
  if (b) {
    try {
      const result = await b.get(`${MEDIA_PREFIX}${id}`, { access: "private" });
      if (!result || !result.stream) return null;
      const buf = Buffer.from(await new Response(result.stream).arrayBuffer());
      const contentType = result.blob.contentType || "application/octet-stream";
      return { data: buf, contentType };
    } catch {
      return null;
    }
    return null;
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
