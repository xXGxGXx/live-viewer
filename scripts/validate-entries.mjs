// Rule for new data.json entries: only direct media files (or image/video data: URIs).
// Embeds and page links are rejected. Existing entries are grandfathered (see baseline below).
//
// Library:  import { validateEntry, validateNewEntries, MESSAGE } from './validate-entries.mjs'
// CLI:      node scripts/validate-entries.mjs data.json [--baseline old-data.json | --baseline-git HEAD]
//           Checks only entries whose id is NOT in the baseline. Exit 1 + message if any is rejected.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const MESSAGE = 'Only direct media files are accepted (MP4, WebM, GIF, image, or data URI). Embeds and page links are rejected.';
const EXT = /\.(mp4|webm|mov|m4v|gif|jpe?g|png|webp|svg)$/i;

export function isDirectMediaUrl(u) {
  if (typeof u !== 'string') return false;
  u = u.trim();
  if (!u) return false;
  if (/^data:(?:image|video)\/[\w.+-]+(?:;[\w=.+-]+)*[;,]/i.test(u)) return true;   // data: URI (image/video only)
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^https?:/i.test(u)) return false;       // other schemes (javascript:, blob:, data:text/...)
  let x;
  try { x = new URL(u, 'https://placeholder.invalid/'); } catch (e) { return false; }
  if (x.protocol !== 'https:' && x.protocol !== 'http:') return false;
  return EXT.test(x.pathname);
}

// Returns an array of problems ([] = accepted). The first problem for a bad media URL is always MESSAGE.
export function validateEntry(e) {
  const out = [];
  if (!e || typeof e !== 'object' || Array.isArray(e)) return ['Entry must be an object.'];
  if (typeof e.id !== 'string' || !e.id.trim()) out.push('Entry needs a non-empty "id".');
  if (typeof e.title !== 'string' || !e.title.trim()) out.push('Entry needs a non-empty "title".');
  const mt = String(e.mediaType || '').toLowerCase();
  if (mt === 'link' || mt === 'embed' || mt === 'iframe' || mt === 'page') out.unshift(MESSAGE);
  else if (!isDirectMediaUrl(e.mediaUrl)) out.unshift(MESSAGE);
  for (const k of ['posterUrl', 'thumbUrl']) {
    if (e[k] && !isDirectMediaUrl(e[k])) out.push(`"${k}" must be empty or a direct image file / data URI.`);
  }
  return out;
}

// list = full proposed data.json array; baselineIds = ids that already exist (grandfathered).
export function validateNewEntries(list, baselineIds) {
  const base = new Set(baselineIds || []);
  const seen = new Set();
  const rejected = [];
  list.forEach((e, i) => {
    const id = e && e.id;
    if (id && seen.has(id)) rejected.push({ index: i, id, problems: ['Duplicate id.'] });
    seen.add(id);
    if (id && base.has(id)) return;                       // existing entry: grandfathered, left as is
    const p = validateEntry(e);
    if (p.length) rejected.push({ index: i, id: id || null, problems: p });
  });
  return rejected;
}

function cli() {
  const a = process.argv.slice(2);
  const file = a.find((x) => !x.startsWith('--'));
  if (!file) { console.error('usage: validate-entries.mjs data.json [--baseline old.json | --baseline-git REF]'); process.exit(2); }
  let baseline = [];
  const bi = a.indexOf('--baseline'), gi = a.indexOf('--baseline-git');
  if (bi >= 0) baseline = JSON.parse(fs.readFileSync(a[bi + 1], 'utf8'));
  else if (gi >= 0) baseline = JSON.parse(execFileSync('git', ['show', `${a[gi + 1]}:${file}`], { encoding: 'utf8' }));
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(list)) { console.error('data.json must be an array'); process.exit(2); }
  const bad = validateNewEntries(list, baseline.map((e) => e.id));
  if (bad.length) {
    console.error(MESSAGE);
    for (const r of bad) console.error(`  - ${r.id || '(no id)'}: ${r.problems.join(' ')}`);
    process.exit(1);
  }
  console.log(`OK: ${list.length} entries (${list.length - baseline.length} new checked).`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) cli();
