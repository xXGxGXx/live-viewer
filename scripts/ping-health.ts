import { readFileSync } from "fs";
import { resolve } from "path";

const root = resolve(__dirname, "..");
try {
  for (const line of readFileSync(resolve(root, ".env.local"), "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
} catch {
  /* env may already be set */
}

async function main() {
  const origin = (process.env.VIEWER_ORIGIN || process.argv[2] || "https://live-viewer-ten.vercel.app").replace(/\/$/, "");
  const token = process.env.VIEWER_TOKEN || process.env.CRON_SECRET || "";
  if (!token) {
    console.error("Missing VIEWER_TOKEN or CRON_SECRET");
    process.exit(1);
  }
  const url = `${origin}/api/health/heartbeat?token=${encodeURIComponent(token)}`;
  const res = await fetch(url, { cache: "no-store" });
  const text = await res.text();
  console.log(res.status, text.slice(0, 300));
  if (!res.ok) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
