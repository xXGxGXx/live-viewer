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
  if (!lib.length) { ban.hidden = false; ban.textContent = 'Demo catalog. Open ☰ Library to import your private catalog (file, private URL, or pasted links).'; }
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
  if (/^(pause|stop|hold on|wait)$/.test(t)) { V.pause(); say('Paused'); return 'pause'; }
  if (/^(resume|continue|play|start|go)$/.test(t)) { if (cur < 0) play(0); else if (!V.hidden) V.play().catch(() => {}); else play(cur); return 'play'; }
  if ((m = t.match(/^(?:forward|skip forward|fast forward)(?: (\d+))?(?: seconds?)?$/))) { seek(+(m[1] || 10)); return 'forward'; }
  if ((m = t.match(/^(?:rewind|back up|skip back)(?: (\d+))?(?: seconds?)?$/))) { seek(-(m[1] || 10)); return 'rewind'; }
  if (/^(clear( search)?|show all|everything)$/.test(t)) { $('#q').value = ''; srcFilter = 'All'; render(); say('Showing everything'); return 'clear'; }
  if ((m = t.match(/^(?:search|find|show|look for|search for)(?: for)? (.+)$/))) { $('#q').value = m[1]; render(); say(view.length + ' results'); return 'search'; }
  if ((m = t.match(/^play (.+)$/))) { $('#q').value = m[1]; render(); if (view.length) play(0); else say('Nothing matches ' + m[1]); return 'play-search'; }
  $('#q').value = text; render(); return 'search-text';
}
window.__lv = { command, normalize, resolve, ingest, play, get view() { return view; } };
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; const mic = $('#mic');
  if (!SR) { mic.disabled = true; mic.title = 'Voice needs Chrome speech recognition'; mic.style.opacity = '.4'; return; }
  let rec = null;
  mic.onclick = () => {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = 'en-AU'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    mic.classList.add('on');
    rec.onresult = (e) => { const r = e.results[e.results.length - 1]; const txt = r[0].transcript; $('#q').value = txt; if (r.isFinal) { const what = command(txt); toast('🎤 ' + txt + (what.startsWith('search') ? '' : ' → ' + what)); } };
    rec.onerror = (e) => toast('Voice: ' + e.error);
    rec.onend = () => { mic.classList.remove('on'); rec = null; };
    try { rec.start(); } catch (e) { mic.classList.remove('on'); rec = null; }
  };
})();

/* ---------------- library dialog ---------------- */
function toast(t) { const n = $('#toast'); n.textContent = t; n.classList.add('show'); clearTimeout(n._t); n._t = setTimeout(() => n.classList.remove('show'), 2600); }
async function libStat() {
  let q = ''; try { const e = await navigator.storage.estimate(); q = ` · storage ${(e.usage / 1048576).toFixed(1)} MB of ${(e.quota / 1048576 / 1024).toFixed(1)} GB`; } catch (e) {}
  $('#libstat').textContent = `${lib.length} items in your library · ${skipped} skipped by safety filter${q}`;
  $('#demoToggle').textContent = showDemo === true ? 'Hide demo items' : 'Show demo items';
}
function driveDirect(u) { const id = driveIdOf(u); return id ? 'https://drive.usercontent.google.com/download?id=' + id + '&export=download&confirm=t' : u; }
async function loadUrl(u) {
  u = u.trim(); if (!u) return;
  LS.set('catUrl', u);
  const tries = [...new Set([u, driveDirect(u)])];
  for (const t of tries) {
    try { const r = await fetch(t, { cache: 'no-cache' }); if (!r.ok) continue; const list = parseCatalog(await r.text()); if (list.length) return ingest(list, 'URL'); } catch (e) {}
  }
  toast('Could not read that URL from the browser (CORS or sharing). Use Import JSON file — the Android picker can open it from Drive.');
}
$('#libBtn').onclick = () => { libStat(); $('#catUrl').value = LS.get('catUrl', ''); $('#lib').showModal(); };
$('#file').onchange = async (e) => { for (const f of e.target.files) await ingest(parseCatalog(await f.text()), f.name); e.target.value = ''; libStat(); };
$('#catLoad').onclick = async () => { await loadUrl($('#catUrl').value); libStat(); };
$('#pasteAdd').onclick = async () => { const list = $('#paste').value.split(/\s+/).filter((s) => /^https?:\/\//i.test(s)); if (list.length) { await ingest(list, 'Links'); $('#paste').value = ''; libStat(); } };
$('#export').onclick = () => {
  const blob = new Blob([JSON.stringify({ schema: 'live-viewer/catalog@1', exported: new Date().toISOString(), items: lib }, null, 1)], { type: 'application/json' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'live-viewer-catalog-private.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('#clear').onclick = async () => { if (!confirm('Remove all imported items from this device?')) return; await idbClear(); skipped = 0; LS.set('skipped', 0); await reload(); libStat(); };
$('#demoToggle').onclick = () => { showDemo = showDemo === true ? false : true; LS.set('demo', showDemo); render(); libStat(); };

/* ---------------- wiring ---------------- */
$('#q').addEventListener('input', () => render());
$('#next').onclick = next; $('#prev').onclick = prev;
$('#speak').onclick = () => { speakOn = !speakOn; LS.set('speak', speakOn); paintSpeak(); if (speakOn) say('Spoken feedback on'); };
$('#alt').onclick = () => {
  const r = view[cur]; const box = $('#altmenu'); if (!r) return;
  if (!box.hidden) { box.hidden = true; return; }
  box.textContent = ''; for (const [n, href] of mirrorLinks(r.title)) { const a = el('a', null, n + ' ↗'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; box.appendChild(a); }
  box.hidden = false;
};
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input,textarea')) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.key === '/') { e.preventDefault(); $('#q').focus(); }
  else if (e.key === 'n') next(); else if (e.key === 'p') prev();
  else if (e.key === 'j' || e.key === 'ArrowLeft') seek(-10); else if (e.key === 'l' || e.key === 'ArrowRight') seek(10);
  else if (e.key === ' ' || e.key === 'k') { e.preventDefault(); V.paused ? V.play() : V.pause(); }
});

(async function boot() {
  paintSpeak();
  await loadDemo();
  await reload();
  // Optional private catalog via URL hash (#catalog=<url>) — never stored in the repo.
  const h = new URLSearchParams(location.hash.slice(1)); if (h.get('catalog')) await loadUrl(h.get('catalog'));
  if (!view.length) $('#empty').textContent = 'Nothing yet — open ☰ Library to import.';
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  document.body.dataset.ready = '1';
})();
