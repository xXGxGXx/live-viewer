#!/usr/bin/env node
// Private catalog ingest. Writes the catalog to a PRIVATE file outside this public repo
// (then upload it to private Drive / import it in the viewer). It never writes inside the repo.
//
//   node scripts/catalog-ingest.mjs --add-json '{"title":"…","url":"https://…","tags":["…"]}'
//   node scripts/catalog-ingest.mjs --links links.txt          # one URL per line, any site
//   node scripts/catalog-ingest.mjs --from old-data.json        # legacy data.json / any catalog JSON
//   options: --out <file>  (default $LV_PRIVATE_CATALOG or /workspace/private-catalog/live-viewer-catalog-private.json)
//
// Source breadth is unrestricted (any site, embeds, page links, direct files). The ONE filter
// (filter.js) skips items flagged non-consensual, hidden-cam/voyeur or possibly underage.
// Upload to private Drive afterwards, e.g. from the bot: cursor.box UploadFile
//   {"connection":"user-Google-drive","sourcePath":"<out>","destination":{"folderId":"<private folder>"}}
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { blockReason } from '../filter.js';
import { sourceName, driveIdOf } from '../resolver.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = process.env.LV_PRIVATE_CATALOG || '/workspace/private-catalog/live-viewer-catalog-private.json';

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
export function normalize(r) {
  if (typeof r === 'string') r = { url: r };
  if (!r || typeof r !== 'object') return null;
  const url = String(r.url || r.mediaUrl || r.src || r.link || (r.driveId ? `https://drive.google.com/file/d/${r.driveId}/view` : '')).trim();
  if (!url) return null;
  let tags = Array.isArray(r.tags) ? r.tags : typeof r.tags === 'string' ? r.tags.split(/[,;]+/) : [];
  if (r.category && !tags.includes(r.category)) tags.push(r.category);
  let title = r.title;
  if (!title) { try { const u = new URL(url); title = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname).replace(/[_+-]+/g, ' '); } catch (e) { title = url; } }
  const out = { id: String(r.id || 'u-' + hash(url)), title: String(title), url, source: String(r.source || sourceName(url)), tags: tags.map(String).map((t) => t.trim()).filter(Boolean) };
  const th = r.thumb || r.thumbUrl || r.posterUrl; if (th) out.thumb = th;
  if (r.duration) out.duration = r.duration;
  const d = r.driveId || driveIdOf(url); if (d) out.driveId = d;
  for (const k of ['description', 'flags', 'original']) if (r[k]) out[k] = r[k];
  return out;
}
export function merge(existing, incoming) {
  const map = new Map(existing.map((r) => [r.id, r])); let added = 0, skipped = 0; const reasons = [];
  for (const raw of incoming) {
    const r = normalize(raw); if (!r) continue;
    const why = blockReason(r); if (why) { skipped++; reasons.push(`${r.id}: ${why}`); continue; }
    if (!map.has(r.id)) added++;
    map.set(r.id, Object.assign(map.get(r.id) || {}, r));
  }
  return { items: [...map.values()], added, skipped, reasons };
}
export function insideRepo(p) {
  const rel = path.relative(REPO, path.resolve(p));
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}
const listOf = (d) => (Array.isArray(d) ? d : d && Array.isArray(d.items) ? d.items : []);

function main() {
  const a = process.argv.slice(2); const opt = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; };
  const out = opt('--out') || DEFAULT_OUT;
  if (insideRepo(out)) { console.error(`Refusing to write the private catalog inside the public repo (${out}). Use a path outside ${REPO}.`); process.exit(2); }
  const incoming = [];
  if (opt('--add-json')) incoming.push(JSON.parse(opt('--add-json')));
  if (opt('--from')) incoming.push(...listOf(JSON.parse(fs.readFileSync(opt('--from'), 'utf8'))));
  if (opt('--links')) { const t = opt('--links') === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(opt('--links'), 'utf8'); incoming.push(...t.split(/\s+/).filter((s) => /^https?:\/\//i.test(s))); }
  if (!incoming.length) { console.error('Nothing to ingest. Use --add-json, --from or --links.'); process.exit(2); }
  let existing = [];
  try { existing = listOf(JSON.parse(fs.readFileSync(out, 'utf8'))); } catch (e) {}
  const m = merge(existing, incoming);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tmp = out + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify({ schema: 'live-viewer/catalog@1', updated: new Date().toISOString(), items: m.items }, null, 1) + '\n');
  fs.renameSync(tmp, out);
  console.log(JSON.stringify({ ok: true, out, total: m.items.length, added: m.added, skipped: m.skipped, skippedWhy: m.reasons }));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
