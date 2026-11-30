import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { isValidIngestAuth, noIndexHeaders } from "@/lib/auth";

export const dynamic = "force-dynamic";

const ALLOWED_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-m4v",
  "application/octet-stream",
];

export async function POST(req: Request) {
  if (!isValidIngestAuth(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noIndexHeaders });
  }

  let body: HandleUploadBody;
  try {
    body = (await req.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400, headers: noIndexHeaders });
  }

  try {
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        const parts = pathname.split("/").filter(Boolean);
        if (parts.length !== 3 || parts[0] !== "viewer" || parts[1] !== "media") {
          throw new Error("invalid pathname");
        }
        if (parts[2].includes("..") || parts[2].length > 80) {
          throw new Error("invalid pathname");
        }
        return {
          allowedContentTypes: ALLOWED_TYPES,
          addRandomSuffix: false,
          allowOverwrite: true,
          maximumSizeInBytes: 200 * 1024 * 1024,
          validUntil: Date.now() + 30 * 60 * 1000,
          cacheControlMaxAge: 0,
        };
      },
    });
    return NextResponse.json(result, { headers: noIndexHeaders });
  } catch {
    return NextResponse.json({ error: "upload failed" }, { status: 400, headers: noIndexHeaders });
  }
}
