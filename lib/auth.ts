import { safeEqual } from "./crypto-equal";
export { safeEqual };

export function viewerToken(): string {
  const t = process.env.VIEWER_TOKEN;
  if (!t) throw new Error("VIEWER_TOKEN is not configured");
  return t;
}

export function ingestSecret(): string {
  const t = process.env.INGEST_SECRET;
  if (!t) throw new Error("INGEST_SECRET is not configured");
  return t;
}

export function isValidViewerToken(candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  try {
    return safeEqual(candidate, viewerToken());
  } catch {
    return false;
  }
}

export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  if (!scheme || !token) return null;
  if (scheme.toLowerCase() !== "bearer") return null;
  return token;
}

export function isValidIngestAuth(header: string | null): boolean {
  const token = bearerToken(header);
  if (!token) return false;
  try {
    return safeEqual(token, ingestSecret());
  } catch {
    return false;
  }
}

export const noIndexHeaders: Record<string, string> = {
  "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "private, no-store",
};

export function readViewerToken(req: { nextUrl: { searchParams: URLSearchParams }; headers: { get(name: string): string | null } }): string | null {
  return req.nextUrl.searchParams.get("token") || bearerToken(req.headers.get("authorization"));
}

export function isViewerAuthed(req: { nextUrl: { searchParams: URLSearchParams }; headers: { get(name: string): string | null } }): boolean {
  return isValidViewerToken(readViewerToken(req));
}

export function isViewerOrIngestAuthed(req: { nextUrl: { searchParams: URLSearchParams }; headers: { get(name: string): string | null } }): boolean {
  return isViewerAuthed(req) || isValidIngestAuth(req.headers.get("authorization"));
}
