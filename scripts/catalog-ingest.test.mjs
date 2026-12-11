// node --test scripts/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { normalize, merge, insideRepo } from './catalog-ingest.mjs';
import { blockReason } from '../filter.js';
import { resolve } from '../resolver.js';

test('the one filter: non-consensual, hidden-cam/voyeur, possibly underage are skipped', () => {
  for (const t of ['teen x', 'Young one', 'schoolgirl', 'school-girl', 'hidden cam', 'spycam', 'voyeur', 'non-consensual', 'forced', '16 yo', 'barely legal'])
    assert.ok(blockReason({ title: t, url: 'https://x.test/a.mp4' }), t);
  assert.ok(blockReason({ title: 'ok', tags: ['upskirt'], url: 'https://x.test/a.mp4' }));
  assert.ok(blockReason({ title: 'ok', url: 'https://x.test/teen-clip.mp4' }));
  assert.ok(blockReason({ title: 'ok', url: 'https://x.test/a.mp4', flags: { minorRisk: true } }));
});
test('everything else is allowed — no source/region/allowlist restrictions', () => {
  for (const u of ['https://www.pornhub.com/view_video.php?viewkey=abc123', 'https://www.youporn.com/watch/123456/', 'https://www.xvideos.com/video.abc123/x', 'https://anything.example/page', 'https://x.test/a.m3u8'])
    assert.equal(blockReason({ title: 'Compilation', url: u }), '', u);
  assert.equal(blockReason({ title: 'Stepmom 18yo adult', url: 'https://x.test/a.mp4' }), '');
});
test('resolver rules', () => {
  const r = (url) => resolve({ url });
  assert.equal(r('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing').src, 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview');
  assert.equal(r('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOp').src, 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview');
  assert.equal(r('https://x.test/a.mp4').kind, 'video');
  assert.equal(r('https://x.test/a.webm?x=1').label, 'playable inline');
  assert.equal(r('https://x.test/live.m3u8').kind, 'hls');
  assert.equal(r('https://www.xvideos.com/video.abc123/slug').src, 'https://www.xvideos.com/embedframe/abc123');
  assert.equal(r('https://www.pornhub.com/view_video.php?viewkey=ph5abc').src, 'https://www.pornhub.com/embed/ph5abc');
  assert.equal(r('https://www.youporn.com/watch/123456/slug/').src, 'https://www.youporn.com/embed/123456');
  assert.equal(r('https://www.redtube.com/123456').src, 'https://embed.redtube.com/?id=123456');
  assert.equal(r('https://xhamster.com/videos/some-slug-xhAbC12').src, 'https://xhamster.com/embed/xhAbC12');
  assert.equal(r('https://spankbang.com/8abc/video/slug').src, 'https://spankbang.com/8abc/embed/');
  assert.equal(r('https://www.eporner.com/video-AbC123/slug/').src, 'https://www.eporner.com/embed/AbC123/');
  assert.equal(r('https://example.com/page').label, 'link only');
});
test('normalize accepts legacy data.json rows', () => {
  const n = normalize({ id: 'a', title: 'T', category: 'C', mediaType: 'link', mediaUrl: 'https://www.youporn.com/watch/1/', thumbUrl: '' });
  assert.equal(n.url, 'https://www.youporn.com/watch/1/'); assert.deepEqual(n.tags, ['C']); assert.equal(n.source, 'YouPorn');
});
test('merge dedups and reports skips', () => {
  const m = merge([], ['https://x.test/a.mp4', 'https://x.test/a.mp4', { title: 'teen', url: 'https://x.test/b.mp4' }]);
  assert.equal(m.items.length, 1); assert.equal(m.skipped, 1);
});
test('CLI refuses to write inside the public repo, writes outside it', () => {
  const script = new URL('./catalog-ingest.mjs', import.meta.url).pathname;
  assert.ok(insideRepo(path.join(path.dirname(script), '..', 'data.json')));
  const bad = spawnSync(process.execPath, [script, '--out', path.join(path.dirname(script), '..', 'data.json'), '--add-json', '{"url":"https://x.test/a.mp4"}'], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lv-')), 'cat.json');
  const ok = spawnSync(process.execPath, [script, '--out', out, '--add-json', '{"url":"https://x.test/a.mp4"}'], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr); assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).items.length, 1);
});
