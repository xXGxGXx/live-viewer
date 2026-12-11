#!/usr/bin/env node
// Guard: the public repo / GitHub Pages must not contain the private adult catalog.
// Fails if data.json or a *catalog-private* file is tracked, or if any tracked data/markup file
// contains a concrete tube-site video URL. Run before every commit:  node scripts/check-public-tree.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const VIDEO_URL = /(viewkey=[\w]{6,}|youporn\.com\/(watch|embed)\/\d{4,}|xvideos\d*\.[a-z.]+\/(video\.?[a-z0-9]{5,}|embedframe\/[a-z0-9]{5,})|eporner\.com\/(video-|embed\/|hd-porn\/)[\w]{5,}|xhamster\d*\.[a-z.]+\/(videos|embed)\/[\w-]{5,}|spankbang\.com\/[a-z0-9]{3,}\/(video|embed)|redtube\.[a-z.]+\/\d{4,}|embed\.redtube\.com\/\?id=\d{4,}|xnxx\.[a-z.]+\/video-[a-z0-9]{4,})/i;
const bad = [];
for (const f of files) {
  if (f === 'data.json' || /catalog-private/i.test(f)) { bad.push(`${f}: private catalog file must not be in the public repo`); continue; }
  if (!/\.(json|html?|md|txt|csv|ya?ml)$/i.test(f) || f.startsWith('scripts/fixtures/')) continue;
  let s = ''; try { s = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
  const m = s.match(VIDEO_URL); if (m) bad.push(`${f}: contains a tube video URL (${m[0]})`);
}
if (bad.length) { console.error('Public-tree check FAILED:\n  ' + bad.join('\n  ')); process.exit(1); }
console.log(`Public-tree check OK (${files.length} tracked files).`);
