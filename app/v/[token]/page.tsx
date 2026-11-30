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
    icons: {
      icon: [
        { url: "/favicon.png", type: "image/png" },
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      ],
      apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    },
    appleWebApp: {
      capable: true,
      title: "Live viewer",
      statusBarStyle: "black-translucent",
    },
    other: {
      "mobile-web-app-capable": "yes",
    },
  };
}

export default async function ViewerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isValidViewerToken(token)) notFound();
  return <Viewer token={token} />;
}
