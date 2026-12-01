"use client";

import { useEffect, useState } from "react";
import { upload } from "@vercel/blob/client";

type StashedFile = { name: string; type: string; buffer: ArrayBuffer; size: number };
type Stash = { title: string; text: string; url: string; files: StashedFile[]; receivedAt: number };
type Props = {
  token: string;
  query: { added?: string; error?: string; title?: string; text?: string; url?: string };
};

const DB = "live-viewer-share";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("incoming")) req.result.createObjectStore("incoming");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readStash(): Promise<Stash | null> {
  try {
    const db = await openDb();
    const value = await new Promise<Stash | null>((resolve, reject) => {
      const tx = db.transaction("incoming", "readonly");
      const req = tx.objectStore("incoming").get("latest");
      req.onsuccess = () => resolve((req.result as Stash) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return value;
  } catch {
    return null;
  }
}

async function clearStash() {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("incoming", "readwrite");
      tx.objectStore("incoming").delete("latest");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    /* private mode */
  }
}

export default function ShareView({ token, query }: Props) {
  const [status, setStatus] = useState<"idle" | "working" | "done" | "error">(query.added ? "done" : "idle");
  const [message, setMessage] = useState(
    query.error === "too-large"
      ? "That file is too large for a direct share. Install this viewer as an app and share again so the file can upload in the background."
      : query.added
        ? `Added ${query.added} item${query.added === "1" ? "" : "s"} to your Inbox.`
        : "Waiting for a share…",
  );
  const [count, setCount] = useState(query.added ? Number(query.added) : 0);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register(`/v/${encodeURIComponent(token)}/sw.js`, { scope: `/v/${token}` }).catch(() => undefined);
    }
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (query.added || query.error) return;
      const stash = await readStash();
      const title = stash?.title || query.title || "";
      const text = stash?.text || query.text || "";
      const url = stash?.url || query.url || "";
      const files = stash?.files || [];
      if (!title && !text && !url && !files.length) {
        if (!query.added && !query.error) {
          setMessage("Install this private viewer, then choose it from the Android share sheet in Photos, Chrome, or Files. Shared clips land in the Inbox rail; shared links also go to the sourcing queue.");
        }
        return;
      }
      setStatus("working");
      setMessage(files.length ? `Uploading ${files.length} file${files.length === 1 ? "" : "s"}…` : "Saving to your Inbox…");
      try {
        const uploaded = [];
        for (const file of files) {
          const id = crypto.randomUUID();
          const blob = new File([file.buffer], file.name || id, { type: file.type || "application/octet-stream" });
          await upload(`viewer/media/${id}`, blob, {
            access: "private",
            handleUploadUrl: `/api/ingest/upload?token=${encodeURIComponent(token)}`,
            headers: { Authorization: `Bearer ${token}` },
            multipart: blob.size > 8 * 1024 * 1024,
            contentType: blob.type,
          });
          uploaded.push({
            id,
            mediaPath: `viewer/media/${id}`,
            mediaType: blob.type,
            mediaName: blob.name,
            sizeBytes: blob.size,
          });
        }
        const res = await fetch(`/api/share?token=${encodeURIComponent(token)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title, text, url, files: uploaded }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string; items?: unknown[] };
        if (!res.ok) throw new Error(data.error || `Share failed (${res.status})`);
        await clearStash();
        if (cancelled) return;
        const n = Array.isArray(data.items) ? data.items.length : uploaded.length || 1;
        setCount(n);
        setStatus("done");
        setMessage(`Added ${n} item${n === 1 ? "" : "s"} to your Inbox.`);
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setMessage(err instanceof Error ? err.message : "Share failed");
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [token, query.title, query.text, query.url, query.added, query.error]);

  return (
    <main className="share-page">
      <header className="share-top">
        <p className="share-kicker">Live viewer</p>
        <h1>Share to Inbox</h1>
      </header>
      <p className={`share-status is-${status}`} role="status">
        {message}
      </p>
      <p className="share-actions">
        <a className="share-btn" href={`/v/${encodeURIComponent(token)}`}>
          Open viewer{count ? ` (${count})` : ""}
        </a>
      </p>
    </main>
  );
}
