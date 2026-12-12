// Live Viewer — player-first, private catalog loaded at runtime. No build step.
import { resolve, sourceName, driveIdOf, mirrorLinks } from './resolver.js';
import { blockReason } from './filter.js';

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const V = $('#v'), F = $('#f'), IMG = $('#img'), LINK = $('#linkcard');
const LS = { get: (k, d) => { try { const v = localStorage.getItem('lv:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem('lv:' + k, JSON.stringify(v)); } catch (e) {} } };

/* ---------------- IndexedDB ---------------- */
let dbp;
function db() {
  if (!dbp) dbp = new Promise((ok, no) => {
    const r = indexedDB.open('live-viewer', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('items', { keyPath: 'id' }); d.createObjectStore('thumbs'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((ok, no) => { const t = d.transaction(store, mode); const s = t.objectStore(store); const out = fn(s);
    t.oncomplete = () => ok(out && 'result' in out ? out.result : out); t.onerror = () => no(t.error); });
}
const idbAll = (store) => tx(store, 'readonly', (s) => s.getAll());
const idbPutMany = (list) => tx('items', 'readwrite', (s) => { list.forEach((r) => s.put(r)); });
const idbClear = () => tx('items', 'readwrite', (s) => s.clear());
const thumbGet = (id) => tx('thumbs', 'readonly', (s) => s.get(id));
const thumbPut = (id, v) => tx('thumbs', 'readwrite', (s) => s.put(v, id));

/* ---------------- records ---------------- */
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
function titleFromUrl(u) {
  try { const x = new URL(u); const seg = x.pathname.split('/').filter(Boolean).pop() || x.hostname;
    return decodeURIComponent(seg).replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_+-]+/g, ' ').trim() || x.hostname; } catch (e) { return u; }
}
// Accepts the v1 schema {id,title,url,source,tags[],thumb?,duration?,driveId?} and the legacy data.json shape.
export function normalize(r) {
  if (typeof r === 'string') r = { url: r };
  if (!r || typeof r !== 'object') return null;
  const url = String(r.url || r.mediaUrl || r.src || r.link || r.href || (r.driveId ? 'https://drive.google.com/file/d/' + r.driveId + '/view' : '')).trim();
  if (!url) return null;
  let tags = r.tags; if (typeof tags === 'string') tags = tags.split(/[,;]+/); if (!Array.isArray(tags)) tags = [];
  if (r.category && !tags.includes(r.category)) tags.push(r.category);
  const out = { id: String(r.id || 'u-' + hash(url)), title: String(r.title || r.name || titleFromUrl(url)), url,
    source: String(r.source || sourceName(url)), tags: tags.map((t) => String(t).trim()).filter(Boolean) };
  const thumb = r.thumb || r.thumbUrl || r.posterUrl || r.poster; if (thumb) out.thumb = String(thumb);
  if (r.duration) out.duration = Number(r.duration) || r.duration;
  const did = r.driveId || driveIdOf(url); if (did) out.driveId = did;
  if (r.mediaType && r.mediaType !== 'link') out.mime = r.mediaType;
  if (r.description) out.description = String(r.description);
  if (r.flags) out.flags = r.flags;
  if (r.original) out.original = r.original;
  return out;
}
function parseCatalog(text) {
  text = String(text || '').trim();
  let data;
  try { data = JSON.parse(text); } catch (e) { return text.split(/\s+/).filter((s) => /^https?:\/\//i.test(s)); }
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.items)) return data.items;
  if (data && Array.isArray(data.videos)) return data.videos;
  if (data && typeof data === 'object') return Object.values(data).find(Array.isArray) || [];
  return [];
}
let skipped = LS.get('skipped', 0);
async function ingest(rawList, label) {
  const ok = [], seen = new Set(); let bad = 0;
  for (const raw of rawList) {
    const r = normalize(raw); if (!r || seen.has(r.id)) continue; seen.add(r.id);
    if (blockReason(r)) { bad++; continue; }       // the one content filter
    ok.push(r);
  }
  await idbPutMany(ok);
  skipped += bad; LS.set('skipped', skipped);
  toast(`${label}: added ${ok.length}${bad ? `, skipped ${bad} (safety filter)` : ''}`);
  await reload();
  return { added: ok.length, skipped: bad };
}

/* ---------------- state ---------------- */
let lib = [], demo = [], view = [], cur = -1, srcFilter = LS.get('src', 'All'), showDemo = LS.get('demo', null);
async function loadDemo() {
  try { const r = await fetch('demo.json', { cache: 'no-cache' }); demo = parseCatalog(await r.text()).map(normalize).filter(Boolean).map((x) => (x.demo = true, x)); }
  catch (e) { demo = []; }
}
async function reload() {
  lib = (await idbAll('items')) || [];
  lib = lib.filter((r) => !blockReason(r));
  render();
}
const all = () => (lib.length && showDemo !== true ? lib : lib.concat(demo));
function matches(r, q) {
  if (!q) return true;
  const hay = (r.title + ' ' + r.source + ' ' + (r.tags || []).join(' ') + ' ' + (r.description || '')).toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}
function computeView() {
  const q = $('#q').value.trim();
  const base = all();
  view = base.filter((r) => (srcFilter === 'All' || r.source === srcFilter) && matches(r, q));
}

/* ---------------- rendering ---------------- */
const STATE_CLASS = { 'playable inline': 'inline', embed: 'embed', 'link only': 'link' };
function stateBadge(res) { const b = el('span', 'state ' + (STATE_CLASS[res.label] || ''), res.label); return b; }
function renderChips() {
  const counts = {}; const base = all().filter((r) => matches(r, $('#q').value.trim()));
  base.forEach((r) => counts[r.source] = (counts[r.source] || 0) + 1);
  const box = $('#chips'); box.textContent = '';
  const names = ['All', ...Object.keys(counts).sort((a, b) => counts[b] - counts[a])];
  if (!names.includes(srcFilter)) srcFilter = 'All';
  for (const n of names) {
    const c = el('button', 'chip' + (n === srcFilter ? ' on' : ''), n); c.appendChild(el('small', null, String(n === 'All' ? base.length : counts[n])));
    c.onclick = () => { srcFilter = n; LS.set('src', n); render(); }; box.appendChild(c);
  }
}
function progressOf(id) { const p = LS.get('pos:' + id, null); return p && p.d ? Math.min(1, p.t / p.d) : 0; }
function card(r, i, list) {
  const res = resolve(r);
  const c = el('div', 'card'); c.setAttribute('role', 'listitem'); c.dataset.id = r.id; c.tabIndex = 0;
  const th = el('div', 'thumb'); th.appendChild(el('div', 'glyph', res.kind === 'image' ? '🖼' : res.label === 'link only' ? '↗' : '▶'));
  th.appendChild(stateBadge(res));
  const pr = progressOf(r.id); if (pr > 0.01) { const bar = el('div', 'prog'); bar.style.width = (pr * 100).toFixed(1) + '%'; th.appendChild(bar); }
  c.appendChild(th);
  const m = el('div', 'meta'); m.appendChild(el('div', 'ttl', r.title)); m.appendChild(el('div', 'src', r.source + (r.tags && r.tags.length ? ' · ' + r.tags.slice(0, 3).join(', ') : ''))); c.appendChild(m);
  c.onclick = () => { if (list !== view) { const j = view.findIndex((x) => x.id === r.id); if (j < 0) { srcFilter = 'All'; $('#q').value = ''; render(); } } play(view.findIndex((x) => x.id === r.id)); };
  c.onkeydown = (e) => { if (e.key === 'Enter') c.onclick(); };
  thumbObserver.observe(c);
  return c;
}
function render() {
  thumbObserver.disconnect(); computeView(); renderChips();
  const rail = $('#rail'); rail.textContent = '';
  const curId = view[cur] ? view[cur].id : (window.__curId || null);
  view.forEach((r, i) => { const c = card(r, i, view); if (r.id === curId) c.classList.add('cur'); rail.appendChild(c); });
  if (curId) cur = view.findIndex((x) => x.id === curId);
  $('#upnextH').textContent = `Up next · ${view.length}`;
  const cont = all().filter((r) => { const p = progressOf(r.id); return p > 0.02 && p < 0.97; }).slice(0, 20);
  $('#contwrap').hidden = !cont.length; const cb = $('#cont'); cb.textContent = ''; cont.forEach((r, i) => cb.appendChild(card(r, i, cont)));
  const ban = $('#banner');
  if (!lib.length) { ban.hidden = false; ban.textContent = 'Demo catalog. Open ☰ Library → Import JSON file and pick live-viewer-catalog-private.json from Drive (or paste links).'; }
  else ban.hidden = true;
  if (view.length === 0) $('#empty').textContent = 'No matches.';
}

/* ---------------- thumbnails (first frame → canvas → IndexedDB, blur-up) ---------------- */
const thumbQueue = []; let thumbBusy = false;
const thumbObserver = new IntersectionObserver((ents) => {
  for (const e of ents) if (e.isIntersecting) { thumbObserver.unobserve(e.target); paintThumb(e.target); }
}, { rootMargin: '200px' });
function setThumb(cardEl, tiny, full) {
  const th = cardEl.querySelector('.thumb'); if (!th) return;
  if (tiny) { const t = el('img', 'tiny'); t.src = tiny; t.alt = ''; th.prepend(t); }
  if (full) { const f = el('img', 'full'); f.alt = ''; f.decoding = 'async'; f.loading = 'lazy'; f.referrerPolicy = 'no-referrer';
    f.onload = () => f.classList.add('in'); f.onerror = () => f.remove(); f.src = full; th.insertBefore(f, th.querySelector('.glyph')); }
  const g = th.querySelector('.glyph'); if (g && (tiny || full)) g.style.opacity = '0';
}
async function paintThumb(c) {
  const r = all().find((x) => x.id === c.dataset.id); if (!r) return;
  const cached = await thumbGet(r.id).catch(() => null);
  if (cached) return setThumb(c, cached.tiny, cached.full);
  const res = resolve(r);
  const url = r.thumb || res.thumb || (res.kind === 'image' ? res.src : '');
  if (url) return setThumb(c, null, url);
  if (res.kind === 'video') { thumbQueue.push([r, c]); pumpThumbs(); }
}
function grab(src) {
  return new Promise((ok) => {
    const v = document.createElement('video'); let done = false;
    const fin = (val) => { if (done) return; done = true; clearTimeout(to); v.removeAttribute('src'); v.load(); ok(val); };
    const to = setTimeout(() => fin(null), 15000);
    v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.onloadedmetadata = () => { try { v.currentTime = Math.min(2, (v.duration || 10) * 0.1); } catch (e) { fin(null); } };
    v.onseeked = () => {
      try {
        const w = 320, h = Math.round(w * (v.videoHeight / v.videoWidth || 9 / 16));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(v, 0, 0, w, h);
        const full = cv.toDataURL('image/jpeg', 0.72);
        const t = document.createElement('canvas'); t.width = 24; t.height = Math.round(24 * h / w); t.getContext('2d').drawImage(cv, 0, 0, t.width, t.height);
        fin({ full, tiny: t.toDataURL('image/jpeg', 0.5), duration: v.duration });
      } catch (e) { fin(null); }      // tainted canvas (no CORS) → keep placeholder
    };
    v.onerror = () => fin(null);
    v.src = src;
  });
}
async function pumpThumbs() {
  if (thumbBusy) return; thumbBusy = true;
  while (thumbQueue.length) {
    const [r, c] = thumbQueue.shift();
    const got = await grab(resolve(r).src);
    if (got) { await thumbPut(r.id, got).catch(() => {}); setThumb(c, got.tiny, got.full); }
    else await thumbPut(r.id, { tiny: '', full: '' , failed: 1 }).catch(() => {});
  }
  thumbBusy = false;
}

/* ---------------- player ---------------- */
let hls = null, saveTimer = 0;
function loadHls() {
  if (window.Hls) return Promise.resolve(window.Hls);
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
    s.onload = () => ok(window.Hls); s.onerror = no; document.head.appendChild(s); });
}
function stopAll() {
  if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
  V.pause(); V.removeAttribute('src'); V.load(); V.hidden = true;
  F.src = 'about:blank'; F.hidden = true; IMG.hidden = true; IMG.removeAttribute('src'); LINK.hidden = true;
  $('#gest').classList.remove('on'); $('#empty').hidden = true; $('#hint').hidden = true;
}
async function play(i, opts = {}) {
  if (i < 0 || i >= view.length) return;
  cur = i; const r = view[i]; window.__curId = r.id; const res = resolve(r);
  stopAll();
  $('#nowtitle').textContent = r.title; $('#nowsrc').textContent = r.source;
  const st = $('#nowstate'); st.className = 'state ' + (STATE_CLASS[res.label] || ''); st.textContent = res.label;
  $('#nowvia').textContent = res.via || '';
  const open = $('#open'); open.href = r.url;
  $('#linkopen').href = r.url; $('#altmenu').hidden = true;
  document.querySelectorAll('.card.cur').forEach((c) => c.classList.remove('cur'));
  document.querySelectorAll(`.card[data-id="${CSS.escape(r.id)}"]`).forEach((c) => c.classList.add('cur'));
  const c = document.querySelector(`#rail .card[data-id="${CSS.escape(r.id)}"]`); if (c) c.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  if (res.kind === 'video' || res.kind === 'hls') {
    V.hidden = false; $('#gest').classList.add('on');
    if (res.kind === 'hls' && !V.canPlayType('application/vnd.apple.mpegurl')) {
      try { const H = await loadHls(); if (H && H.isSupported()) { hls = new H({ enableWorker: true }); hls.loadSource(res.src); hls.attachMedia(V); } else V.src = res.src; }
      catch (e) { V.src = res.src; }
    } else V.src = res.src;
    V.play().catch(() => {});
  } else if (res.kind === 'image') {
    IMG.hidden = false; IMG.src = res.src;
  } else if (res.kind === 'iframe') {
    F.hidden = false; F.src = res.src;
    const h = $('#hint'); h.hidden = false;
    h.textContent = res.attempt ? 'Trying this page in a frame. If it stays blank, the site refuses framing — use ↗ Open source or ⇄ Find elsewhere.'
      : 'Embedded player. If the embed shows an error or stays blank, use ↗ Open source or ⇄ Find elsewhere.';
  } else { LINK.hidden = false; }
  setSession(r, res);
  say(r.title);
}
const next = () => { if (view.length) play((cur + 1) % view.length); };
const prev = () => { if (view.length) play((cur - 1 + view.length) % view.length); };

// resume positions
V.addEventListener('loadedmetadata', () => {
  const r = view[cur]; if (!r) return; const p = LS.get('pos:' + r.id, null);
  if (p && p.t > 5 && V.duration && p.t < V.duration - 10) { V.currentTime = p.t; toast('Resumed at ' + fmt(p.t)); }
});
V.addEventListener('timeupdate', () => {
  const r = view[cur]; if (!r || !V.duration || !isFinite(V.duration)) return;
  const now = Date.now(); if (now - saveTimer < 2000) return; saveTimer = now;
  LS.set('pos:' + r.id, { t: V.currentTime, d: V.duration, at: now });
  updatePos();
});
V.addEventListener('ended', () => { const r = view[cur]; if (r) LS.set('pos:' + r.id, null); next(); });
V.addEventListener('loadeddata', async () => {   // capture a thumbnail from the main player when possible
  const r = view[cur]; if (!r) return; const have = await thumbGet(r.id).catch(() => null); if (have && have.full) return;
  if (resolve(r).kind !== 'video') return;
  const got = await grab(resolve(r).src); if (got) { await thumbPut(r.id, got).catch(() => {});
    document.querySelectorAll(`.card[data-id="${CSS.escape(r.id)}"]`).forEach((c) => setThumb(c, got.tiny, got.full)); }
});
V.addEventListener('play', () => { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing'; });
V.addEventListener('pause', () => { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'; });
const fmt = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };

// double-tap ±10s on the video (single tap toggles play/pause)
(() => {
  const g = $('#gest'); let last = 0, timer = 0;
  g.addEventListener('pointerup', (e) => {
    const now = Date.now(), rect = g.getBoundingClientRect(), x = (e.clientX - rect.left) / rect.width;
    if (now - last < 300) {
      clearTimeout(timer); last = 0;
      if (x < 0.4) seek(-10, 'l'); else if (x > 0.6) seek(10, 'r'); else toggleFs();
    } else {
      last = now; timer = setTimeout(() => { V.paused ? V.play().catch(() => {}) : V.pause(); }, 300);
    }
  });
})();
function seek(d, side) {
  if (!V.duration) return; V.currentTime = Math.max(0, Math.min(V.duration - 0.1, V.currentTime + d));
  const r = document.querySelector('.rip.' + (side || (d < 0 ? 'l' : 'r'))); if (r) { r.classList.add('show'); setTimeout(() => r.classList.remove('show'), 450); }
}
function toggleFs() { const s = $('#screen'); if (document.fullscreenElement) document.exitFullscreen(); else (s.requestFullscreen || s.webkitRequestFullscreen || (() => {})).call(s); }

// Media Session (lock screen / notification controls)
function setSession(r, res) {
  if (!('mediaSession' in navigator)) return;
  const art = r.thumb || res.thumb;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: r.title, artist: r.source, album: 'Live Viewer', artwork: art ? [{ src: art, sizes: '512x512' }] : [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' }] });
    thumbGet(r.id).then((t) => { if (t && t.full && view[cur] === r) navigator.mediaSession.metadata.artwork = [{ src: t.full, sizes: '320x180', type: 'image/jpeg' }]; }).catch(() => {});
  } catch (e) {}
  const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch (e) {} };
  set('play', () => V.play()); set('pause', () => V.pause()); set('stop', () => V.pause());
  set('previoustrack', prev); set('nexttrack', next);
  set('seekbackward', (d) => seek(-(d.seekOffset || 10))); set('seekforward', (d) => seek(d.seekOffset || 10));
  set('seekto', (d) => { if (d.fastSeek && 'fastSeek' in V) V.fastSeek(d.seekTime); else V.currentTime = d.seekTime; updatePos(); });
}
function updatePos() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || !V.duration || !isFinite(V.duration)) return;
  try { navigator.mediaSession.setPositionState({ duration: V.duration, playbackRate: V.playbackRate, position: Math.min(V.currentTime, V.duration) }); } catch (e) {}
}

/* ---------------- voice (tap-to-talk, en-AU) + spoken feedback ---------------- */
let speakOn = LS.get('speak', false);
function paintSpeak() { const b = $('#speak'); b.textContent = speakOn ? '🔊' : '🔇'; b.setAttribute('aria-pressed', String(speakOn)); b.title = 'Spoken feedback (' + (speakOn ? 'on' : 'off') + ')'; }
function say(t) {
  if (!speakOn || !('speechSynthesis' in window)) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'en-AU';
    const v = speechSynthesis.getVoices().find((x) => x.lang === 'en-AU'); if (v) u.voice = v; speechSynthesis.speak(u); } catch (e) {}
}
export function command(text) {
  const t = String(text || '').trim().toLowerCase().replace(/[.!?]+$/, '');
  let m;
  if (!t) return 'none';
  if (/^(next|skip|next one|play next)$/.test(t)) { next(); return 'next'; }
  if (/^(previous|prev|back|go back|last one|play previous)$/.test(t)) { prev(); return 'previous'; }
  if (/^(pause|stop|hold)$/.test(t)) { V.pause(); return 'pause'; }
  if (/^(play|resume|continue|go)$/.test(t)) { V.play().catch(() => {}); return 'play'; }
  if (/^(mute|unmute)$/.test(t)) { V.muted = !V.muted; return V.muted ? 'muted' : 'unmuted'; }
  if ((m = t.match(/^(?:search|find|look for|show)\s+(.+)$/))) { $('#q').value = m[1]; render(); return 'search'; }
  if (/^(clear|reset)\s+(search|filter)$/.test(t)) { $('#q').value = ''; srcFilter = 'All'; render(); return 'clear'; }
  if (/^(library|import|open library)$/.test(t)) { $('#lib').showModal(); return 'library'; }
  if (/^(fullscreen|full screen|fs)$/.test(t)) { toggleFs(); return 'fullscreen'; }
  return 'unknown';
}

/* ---------------- UI wiring ---------------- */
$('#prev').onclick = prev; $('#next').onclick = next;
$('#alt').onclick = () => {
  const r = view[cur]; if (!r) return; const box = $('#altmenu'); box.hidden = !box.hidden;
  if (box.hidden) return; box.textContent = '';
  mirrorLinks(r.title).forEach(([n, u]) => { const a = el('a', null, n); a.href = u; a.target = '_blank'; a.rel = 'noopener'; box.appendChild(a); });
};
$('#libBtn').onclick = () => $('#lib').showModal();
$('#file').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; await ingest(parseCatalog(await f.text()), f.name); e.target.value = ''; };
$('#pasteAdd').onclick = async () => { const t = $('#paste').value; if (!t.trim()) return; await ingest(parseCatalog(t), 'pasted links'); $('#paste').value = ''; };
$('#catLoad').onclick = async () => {
  const u = $('#catUrl').value.trim(); if (!u) return;
  try { const r = await fetch(u); if (!r.ok) throw new Error(r.status); await ingest(parseCatalog(await r.text()), 'URL'); }
  catch (e) { toast('Load failed: ' + e.message); }
};
$('#export').onclick = async () => {
  const items = await idbAll('items'); const blob = new Blob([JSON.stringify({ schema: 'live-viewer/catalog@1', items }, null, 2)], { type: 'application/json' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'live-viewer-catalog.json'; a.click(); URL.revokeObjectURL(a.href);
};
$('#clear').onclick = async () => { if (!confirm('Clear the whole library on this device?')) return; await idbClear(); LS.set('skipped', 0); skipped = 0; await reload(); toast('Library cleared'); };
$('#demoToggle').onclick = () => { showDemo = !showDemo; LS.set('demo', showDemo); render(); toast(showDemo ? 'Demo items shown' : 'Demo items hidden'); };
$('#q').oninput = () => render();
$('#mic').onclick = () => {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition; if (!Rec) return toast('Voice not supported in this browser');
  const rec = new Rec(); rec.lang = 'en-AU'; rec.interimResults = false; rec.maxAlternatives = 1;
  rec.onresult = (e) => { const t = e.results[0][0].transcript; command(t); toast('“' + t + '”'); };
  rec.onerror = (e) => toast('Voice: ' + e.error); rec.onend = () => $('#mic').classList.remove('on');
  $('#mic').classList.add('on'); rec.start();
};
$('#speak').onclick = () => { speakOn = !speakOn; LS.set('speak', speakOn); paintSpeak(); };

function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2800); }

// hash catalog URL
const hashCat = location.hash.match(/catalog=([^&]+)/); if (hashCat) { try { $('#catUrl').value = decodeURIComponent(hashCat[1]); } catch (e) {} }

// boot
(async () => {
  paintSpeak(); await loadDemo(); await reload();
  if (hashCat && $('#catUrl').value) $('#catLoad').click();
})();
