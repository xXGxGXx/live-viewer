import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isValidViewerToken } from "@/lib/auth";
import Viewer from "./viewer";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  if (!isValidViewerToken(token)) return { robots: { index: false, follow: false } };
  return {
    title: "Live viewer",
    robots: { index: false, follow: false, nocache: true, noarchive: true, nosnippet: true },
    manifest: `/v/${token}/manifest`,
    appleWebApp: { capable: true, title: "Live viewer", statusBarStyle: "black-translucent" },
  };
}

export default async function ViewerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isValidViewerToken(token)) notFound();
  return <Viewer token={token} />;
}
