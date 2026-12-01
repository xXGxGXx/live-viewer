import { NextRequest, NextResponse } from "next/server";
import { bearerToken, isValidIngestAuth, isValidViewerToken, noIndexHeaders } from "@/lib/auth";

const PUBLIC_PATHS = new Set([
  "/robots.txt",
  "/favicon.ico",
  "/favicon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-512-maskable.png",
  "/apple-touch-icon.png",
  "/sw.js",
]);

function withSecurity(res: NextResponse): NextResponse {
  for (const [k, v] of Object.entries(noIndexHeaders)) res.headers.set(k, v);
  return res;
}

function deny(status: number, message: string) {
  return withSecurity(
    new NextResponse(message, { status, headers: { "content-type": "text/plain; charset=utf-8" } }),
  );
}

export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;

  if (pathname.startsWith("/_next/") || PUBLIC_PATHS.has(pathname)) {
    const res = NextResponse.next();
    res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
    return res;
  }

  if (pathname.startsWith("/api/media/")) {
    return withSecurity(NextResponse.next());
  }

  if (pathname === "/api/items" && req.method === "POST") {
    return withSecurity(NextResponse.next());
  }

  if (pathname.startsWith("/api/ingest/") && req.method === "POST") {
    return withSecurity(NextResponse.next());
  }

  // Sourcing module may call pending/decide with the ingest secret.
  const sourcingContract =
    pathname === "/api/queues/sourcing/pending" ||
    pathname === "/api/queues/sourcing/decide" ||
    (pathname === "/api/queues/sourcing" && req.method === "GET");
  const transcriptContract =
    pathname === "/api/transcripts" ||
    pathname.startsWith("/api/transcripts/") ||
    pathname === "/api/queues/transcripts" ||
    pathname.startsWith("/api/queues/transcripts/") ||
    pathname.startsWith("/api/download/");
  if ((sourcingContract || transcriptContract) && isValidIngestAuth(req.headers.get("authorization"))) {
    return withSecurity(NextResponse.next());
  }

  const parts = pathname.split("/").filter(Boolean);

  // Page and POST handler cannot share one folder in the App Router.
  // When the service worker is not in control, rewrite the share POST to the API.
  if (req.method === "POST" && parts[0] === "v" && parts[2] === "share" && isValidViewerToken(parts[1])) {
    const url = req.nextUrl.clone();
    url.pathname = "/api/share/form";
    url.searchParams.set("token", parts[1]);
    return withSecurity(NextResponse.rewrite(url));
  }

  let token: string | null = searchParams.get("token");
  if (!token && (parts[0] === "v" || parts[0] === "m") && parts[1]) {
    token = parts[1];
  }
  if (!token) token = bearerToken(req.headers.get("authorization"));

  if (!isValidViewerToken(token)) {
    if (pathname.startsWith("/api/")) return deny(401, "Unauthorized");
    return deny(404, "Not found");
  }

  return withSecurity(NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
