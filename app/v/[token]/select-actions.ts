export const SHARE_MAX_FILES = 5;
export const SHARE_MAX_BYTES = 20 * 1024 * 1024;

export function canShareFiles(): boolean {
  try {
    if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
    if (typeof navigator.canShare !== "function") return false;
    const probe = new File(["x"], "t.txt", { type: "text/plain" });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function fetchDownloadFile(
  token: string,
  id: string,
  fallbackName: string,
): Promise<{ ok: true; file: File } | { ok: false; name: string; skipped?: boolean; error: string }> {
  const res = await fetch(`/api/download/${encodeURIComponent(id)}?token=${encodeURIComponent(token)}`, { cache: "no-store" });
  if (res.status === 409) return { ok: false, name: fallbackName, skipped: true, error: "link-only" };
  if (!res.ok) return { ok: false, name: fallbackName, error: `HTTP ${res.status}` };
  const blob = await res.blob();
  const disp = res.headers.get("content-disposition") || "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disp);
  const quoted = /filename="([^"]+)"/i.exec(disp);
  let name = fallbackName;
  try {
    name = (star ? decodeURIComponent(star[1]) : quoted?.[1]) || fallbackName;
  } catch {
    name = quoted?.[1] || fallbackName;
  }
  const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
  return { ok: true, file };
}

export function triggerDownload(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
