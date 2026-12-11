// Per-source playback resolver. Best available inline method per URL; never filters sources.
// kind: video | hls | image | iframe | link      label: honest state shown in the UI
const VIDEO_EXT = /\.(mp4|m4v|webm|mov|ogv|ogg|mkv)(?:$|[?#])/i;
const HLS_EXT = /\.m3u8(?:$|[?#])/i;
const IMG_EXT = /\.(jpe?g|png|gif|webp|avif|svg|bmp)(?:$|[?#])/i;

export const SOURCE_NAMES = [
  [/(^|\.)drive\.google\.com$|(^|\.)drive\.usercontent\.google\.com$|(^|\.)docs\.google\.com$/, 'Google Drive'],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$|youtube-nocookie\.com$/, 'YouTube'], [/(^|\.)vimeo\.com$/, 'Vimeo'],
  [/(^|\.)pornhub\.[a-z.]+$/, 'Pornhub'], [/(^|\.)youporn\.com$/, 'YouPorn'], [/(^|\.)redtube\.[a-z.]+$/, 'RedTube'],
  [/(^|\.)tube8\.com$/, 'Tube8'], [/(^|\.)xvideos\d*\.[a-z.]+$/, 'XVideos'], [/(^|\.)xnxx\.[a-z.]+$/, 'XNXX'],
  [/(^|\.)xhamster\d*\.[a-z.]+$/, 'xHamster'], [/(^|\.)spankbang\.com$/, 'SpankBang'], [/(^|\.)eporner\.com$/, 'Eporner'],
  [/(^|\.)redgifs\.com$/, 'RedGIFs'], [/(^|\.)streamable\.com$/, 'Streamable'], [/(^|\.)dailymotion\.com$|(^|\.)dai\.ly$/, 'Dailymotion'],
  [/(^|\.)txxx\.com$/, 'TXXX'], [/(^|\.)hqporner\.com$/, 'HQPorner'], [/(^|\.)motherless\.com$/, 'Motherless'],
  [/(^|\.)beeg\.com$/, 'Beeg'], [/(^|\.)tnaflix\.com$/, 'TNAFlix'], [/(^|\.)porntrex\.com$/, 'PornTrex'],
  [/(^|\.)perchance\.org$/, 'Perchance'], [/mozilla\.(net|org)$/, 'MDN'], [/(^|\.)w3\.org$/, 'W3C'], [/(^|\.)wikimedia\.org$/, 'Wikimedia'], [/(^|\.)blender\.org$/, 'Blender']
];
export function sourceName(url) {
  let h = '';
  try { h = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url && url.startsWith('data:') ? 'Inline' : 'Local'; }
  for (const [rx, n] of SOURCE_NAMES) if (rx.test(h)) return n;
  return h;
}

export function driveIdOf(url) {
  if (!url) return '';
  let m = url.match(/drive\.google\.com\/(?:file\/d|drive\/folders)\/([\w-]{10,})/) || url.match(/[?&]id=([\w-]{10,})/);
  if (m && /google\.com/.test(url)) return m[1];
  return '';
}

const T = (kind, src, label, extra) => Object.assign({ kind, src, label }, extra || {});
const frame = (src) => T('iframe', src, 'embed');

// Known tube / host embed rules. Each returns an embed URL or ''.
const RULES = [
  [/youtube\.com|youtu\.be/, (u) => { const m = u.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/); return m ? 'https://www.youtube.com/embed/' + m[1] + '?playsinline=1&rel=0' : ''; },
    (u) => { const m = u.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/); return m ? 'https://i.ytimg.com/vi/' + m[1] + '/hqdefault.jpg' : ''; }],
  [/vimeo\.com/, (u) => { const m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/); return m ? 'https://player.vimeo.com/video/' + m[1] : ''; }],
  [/pornhub\./, (u) => { const m = u.match(/viewkey=([\w]+)/) || u.match(/\/embed\/([\w]+)/); return m ? 'https://www.pornhub.com/embed/' + m[1] : ''; }],
  [/youporn\.com/, (u) => { const m = u.match(/\/(?:watch|embed)\/(\d+)/); return m ? 'https://www.youporn.com/embed/' + m[1] : ''; }],
  [/redtube\./, (u) => { const m = u.match(/[?&]id=(\d+)/) || u.match(/redtube\.[a-z.]+\/(\d+)/); return m ? 'https://embed.redtube.com/?id=' + m[1] : ''; }],
  [/tube8\.com/, (u) => { const m = u.match(/\/(\d{5,})\/?/); return m ? 'https://www.tube8.com/embed/' + m[1] : ''; }],
  [/xvideos\d*\./, (u) => { const m = u.match(/\/video\.?([a-z0-9]+)\//i) || u.match(/embedframe\/([a-z0-9]+)/i); return m ? 'https://www.xvideos.com/embedframe/' + m[1] : ''; }],
  [/xnxx\./, (u) => { const m = u.match(/\/video-([a-z0-9]+)\//i) || u.match(/embedframe\/([a-z0-9]+)/i); return m ? 'https://www.xnxx.com/embedframe/' + m[1] : ''; }],
  [/xhamster\d*\./, (u) => { const m = u.match(/\/embed\/([\w]+)/) || u.match(/\/videos\/(?:[^\/?#]*-)?([a-z0-9]+)(?:[\/?#]|$)/i); return m ? 'https://xhamster.com/embed/' + m[1] : ''; }],
  [/spankbang\.com/, (u) => { const m = u.match(/spankbang\.com\/([a-z0-9]+)\/(?:video|embed|play)/i); return m ? 'https://spankbang.com/' + m[1] + '/embed/' : ''; }],
  [/eporner\.com/, (u) => { const m = u.match(/\/(?:video-|hd-porn\/|embed\/)([\w]+)/); return m ? 'https://www.eporner.com/embed/' + m[1] + '/' : ''; }],
  [/redgifs\.com/, (u) => { const m = u.match(/\/(?:watch|ifr)\/([\w]+)/); return m ? 'https://www.redgifs.com/ifr/' + m[1].toLowerCase() : ''; }],
  [/streamable\.com/, (u) => { const m = u.match(/streamable\.com\/(?:e\/)?([\w]+)/); return m ? 'https://streamable.com/e/' + m[1] : ''; }],
  [/dailymotion\.com|dai\.ly/, (u) => { const m = u.match(/(?:video\/|dai\.ly\/)([a-z0-9]+)/i); return m ? 'https://www.dailymotion.com/embed/video/' + m[1] : ''; }],
  [/motherless\.com/, () => ''], [/beeg\.com/, (u) => { const m = u.match(/beeg\.com\/-?(\d+)/); return m ? 'https://beeg.com/e/' + m[1] : ''; }],
  [/tnaflix\.com/, (u) => { const m = u.match(/video(\d+)/); return m ? 'https://player.tnaflix.com/video/' + m[1] : ''; }],
  [/hqporner\.com/, () => '']
];

export function resolve(r) {
  const url = String((r && (r.url || r.mediaUrl)) || '').trim();
  const mt = String((r && (r.mime || r.mediaType)) || '').toLowerCase();
  const did = (r && r.driveId) || driveIdOf(url);
  if (did) return T('iframe', 'https://drive.google.com/file/d/' + did + '/preview', 'embed', { via: 'Drive /preview' });
  if (/^data:video\//i.test(url) || /^blob:/i.test(url)) return T('video', url, 'playable inline');
  if (/^data:image\//i.test(url)) return T('image', url, 'playable inline');
  if (HLS_EXT.test(url) || mt.includes('mpegurl')) return T('hls', url, 'playable inline', { via: 'HLS' });
  if (VIDEO_EXT.test(url) || mt.startsWith('video/')) return T('video', url, 'playable inline');
  if (IMG_EXT.test(url) || mt === 'image' || mt.startsWith('image/')) return T('image', url, 'playable inline');
  let host = '';
  try { host = new URL(url).hostname; } catch (e) { return T('link', url, 'link only'); }
  for (const [rx, fn, thumbFn] of RULES) {
    if (rx.test(host)) {
      const e = fn(url);
      if (e) return Object.assign(frame(e), { via: sourceName(url) + ' embed', thumb: thumbFn ? thumbFn(url) : '' });
      break;
    }
  }
  if (/\/(embed|embedframe|ifr|e)\//i.test(url) || /[?&]embed=/.test(url)) return Object.assign(frame(url), { via: 'embed URL' });
  if (/^https?:/i.test(url)) return T('iframe', url, 'link only', { via: 'frame attempt', attempt: true });
  return T('link', url, 'link only');
}

// "Find elsewhere": search the same title across many tube/video sites (breadth, no restrictions).
export const MIRRORS = [
  ['XVideos', 'https://www.xvideos.com/?k='], ['Eporner', 'https://www.eporner.com/search/%s/'],
  ['SpankBang', 'https://spankbang.com/s/%s/'], ['xHamster', 'https://xhamster.com/search/%s'],
  ['Pornhub', 'https://www.pornhub.com/video/search?search='], ['YouPorn', 'https://www.youporn.com/search/?query='],
  ['RedTube', 'https://www.redtube.com/?search='], ['XNXX', 'https://www.xnxx.com/search/%s'],
  ['RedGIFs', 'https://www.redgifs.com/search?query='], ['TNAFlix', 'https://www.tnaflix.com/search?what='],
  ['Web', 'https://duckduckgo.com/?q=']
];
export function mirrorLinks(title) {
  const q = String(title || '').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return MIRRORS.map(([n, t]) => [n, t.includes('%s') ? t.replace('%s', encodeURIComponent(q).replace(/%20/g, '+')) : t + encodeURIComponent(q)]);
}
