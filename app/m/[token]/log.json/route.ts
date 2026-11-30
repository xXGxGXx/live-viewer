import { NextResponse } from "next/server";
import { isValidViewerToken, noIndexHeaders } from "@/lib/auth";
import { present } from "@/lib/present";
import { loadItems } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!isValidViewerToken(token)) {
    return new NextResponse("Unauthorized", { status: 401, headers: noIndexHeaders });
  }
  const items = (await loadItems()).map(present);
  return NextResponse.json(
    { updatedAt: new Date().toISOString(), items },
    { headers: noIndexHeaders },
  );
}
