import { NextRequest, NextResponse } from "next/server";
import { isViewerAuthed, noIndexHeaders } from "@/lib/auth";
import { buildCatalog } from "@/lib/catalog";
import { loadItems } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isViewerAuthed(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noIndexHeaders });
  }
  const items = await loadItems();
  const catalog = buildCatalog(items);
  return NextResponse.json(catalog, {
    status: 200,
    headers: { ...noIndexHeaders, "Cache-Control": "private, no-store" },
  });
}
