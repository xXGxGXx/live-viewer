// Add ONE entry to data.json, only if it is a direct media file (or an image/video data: URI).
// A rejected entry is never written: data.json is left byte-for-byte unchanged.
//
//   node scripts/add-entry.mjs --file data.json --json '{"id":"x","title":"T","category":"C","code":"c1","mediaType":"video/mp4","mediaUrl":"https://example.com/a.mp4","posterUrl":"","thumbUrl":""}'
//   node scripts/add-entry.mjs --json-file entry.json
//
// Keeps the one-entry-per-line format. Existing entries are never changed.
import fs from 'node:fs';
import { validateEntry, MESSAGE } from './validate-entries.mjs';

const a = process.argv.slice(2);
const opt = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; };
const file = opt('--file') || 'data.json';
let entry;
try {
  entry = opt('--json') ? JSON.parse(opt('--json')) : JSON.parse(fs.readFileSync(opt('--json-file'), 'utf8'));
} catch (e) { console.error('Could not read the entry as JSON.'); process.exit(2); }

const raw = fs.readFileSync(file, 'utf8');
const list = JSON.parse(raw);
const problems = validateEntry(entry);
if (!problems.length && list.some((e) => e.id === entry.id)) problems.push('An entry with this id already exists.');
if (problems.length) {
  console.error(problems[0] === MESSAGE ? MESSAGE : problems.join('\n'));
  if (problems[0] === MESSAGE && problems.length > 1) console.error(problems.slice(1).join('\n'));
  process.exit(1);               // nothing written
}
if (!/\n\]\s*$/.test(raw)) { console.error('data.json is not in the expected one-entry-per-line layout; not modified.'); process.exit(2); }
const next = raw.replace(/\n\]\s*$/, ',\n  ' + JSON.stringify(entry) + '\n]');
JSON.parse(next);                // sanity check before writing
const tmp = file + '.tmp-' + process.pid;
fs.writeFileSync(tmp, next);
fs.renameSync(tmp, file);
console.log(`Added ${entry.id} (${list.length + 1} entries).`);
