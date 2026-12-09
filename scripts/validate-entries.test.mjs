// node --test scripts/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateEntry, validateNewEntries, isDirectMediaUrl, MESSAGE } from './validate-entries.mjs';

const ok = (u, mt = 'video/mp4') => ({ id: 'n1', title: 'T', category: 'C', code: 'c', mediaType: mt, mediaUrl: u, posterUrl: '', thumbUrl: '' });

test('direct files pass', () => {
  for (const u of ['https://x.test/a.mp4', 'https://x.test/a.WEBM?x=1', 'https://x.test/a.mov', 'https://x.test/a.m4v', 'https://x.test/a.gif', 'https://x.test/a.jpg', 'https://x.test/a.jpeg', 'https://x.test/a.png', 'https://x.test/a.webp', 'https://x.test/a.svg', 'media/a.svg', 'data:image/png;base64,AAAA', 'data:video/mp4;base64,AAAA'])
    assert.equal(isDirectMediaUrl(u), true, u);
});
test('page links and embeds are rejected', () => {
  for (const u of ['https://www.xvideos.com/video.abc123/some_title', 'https://www.xvideos.com/embedframe/abc123', 'https://www.pornhub.com/view_video.php?viewkey=ph1', 'https://www.youtube.com/embed/abcdefghijk', 'https://x.test/a.mp4.html', 'javascript:alert(1)', 'data:text/html;base64,AAAA', 'blob:https://x.test/1', ''])
    assert.deepEqual(validateEntry(ok(u)).slice(0, 1), [MESSAGE], u);
  assert.deepEqual(validateEntry(ok('https://x.test/a.mp4', 'link')).slice(0, 1), [MESSAGE]);
});
test('baseline entries are grandfathered, new ones are checked', () => {
  const list = [{ id: 'old', title: 'Old', mediaType: 'link', mediaUrl: 'https://www.xvideos.com/video.x/y' }, ok('https://www.xvideos.com/video.z/q')];
  const bad = validateNewEntries(list, ['old']);
  assert.equal(bad.length, 1); assert.equal(bad[0].id, 'n1'); assert.equal(bad[0].problems[0], MESSAGE);
});
test('add-entry writes direct files and never writes rejected ones', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'add-'));
  const f = path.join(dir, 'data.json');
  fs.writeFileSync(f, '[\n  {"id":"a","title":"A","mediaType":"link","mediaUrl":"https://www.xvideos.com/video.1/x"}\n]');
  const before = fs.readFileSync(f, 'utf8');
  const run = (e) => spawnSync('node', [path.resolve('scripts/add-entry.mjs'), '--file', f, '--json', JSON.stringify(e)], { encoding: 'utf8' });
  for (const u of ['https://www.xvideos.com/video.omdueea629f/some_title', 'https://www.xvideos.com/embedframe/omdueea629f']) {
    const r = run(ok(u)); assert.equal(r.status, 1); assert.match(r.stderr, /^Only direct media files are accepted/);
    assert.equal(fs.readFileSync(f, 'utf8'), before);
  }
  const g = run(ok('https://x.test/clip.mp4')); assert.equal(g.status, 0);
  const after = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(after.length, 2); assert.equal(after[1].mediaUrl, 'https://x.test/clip.mp4');
  assert.equal(run(ok('https://x.test/clip.mp4')).status, 1);   // duplicate id
});
