import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isValidViewerToken } from "@/lib/auth";
import ShareView from "./share-view";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Share to Live viewer",
    robots: { index: false, follow: false, nocache: true, noarchive: true, nosnippet: true },
  };
}

export default async function SharePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ added?: string; error?: string; title?: string; text?: string; url?: string }>;
}) {
  const { token } = await params;
  if (!isValidViewerToken(token)) notFound();
  const query = await searchParams;
  return <ShareView token={token} query={query} />;
}
