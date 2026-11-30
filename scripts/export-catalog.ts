import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, resolve } from "path";
import { buildCatalog } from "../lib/catalog";
import { loadItems } from "../lib/store";

const root = resolve(__dirname, "..");
const envFile = resolve(root, ".env.local");
try {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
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
  const out = process.argv[2] || "/workspace/live-viewer-export/catalog.json";
  const items = await loadItems();
  const catalog = buildCatalog(items);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(catalog, null, 2) + "\n");
  const signed = JSON.stringify(catalog).includes("sig=") || JSON.stringify(catalog).includes("/api/media/");
  console.log(JSON.stringify({ ok: true, path: out, count: catalog.items.length, signedUrls: signed }));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
