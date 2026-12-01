import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isValidViewerToken } from "@/lib/auth";
import HealthView from "./health-view";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  return {
    title: "Viewer health",
    robots: { index: false, follow: false, nocache: true, noarchive: true, nosnippet: true },
  };
}

export default async function HealthPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isValidViewerToken(token)) notFound();
  return <HealthView token={token} />;
}
