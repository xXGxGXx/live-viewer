// The ONE content filter (non-negotiable). Everything else is allowed: no region, geo,
// allowlist or source restrictions anywhere in this viewer.
// An item is skipped when its title, tags, source, category, description, explicit flags
// or URL slug mark it as non-consensual, hidden-cam/voyeur, or possibly underage.
const WORDS = [
  // possibly underage
  'teen', 'teens', 'teenage', 'teenager', 'teenagers', 'young', 'underage', 'under-age', 'under age',
  'minor', 'minors', 'child', 'children', 'kid', 'kids', 'loli', 'lolita', 'schoolgirl', 'schoolgirls',
  'school girl', 'school girls', 'jailbait', 'barely legal', 'preteen', 'pre-teen', 'pubescent', 'shota',
  // non-consensual
  'non-consensual', 'nonconsensual', 'non consensual', 'noncon', 'non-con', 'forced', 'rape', 'raped',
  'drugged', 'unconscious', 'passed out', 'sleeping', 'asleep', 'molested', 'abuse', 'abused', 'leaked', 'revenge',
  // hidden cam / voyeur
  'hidden cam', 'hidden-cam', 'hiddencam', 'hidden camera', 'spy cam', 'spy-cam', 'spycam', 'voyeur',
  'voyeurism', 'upskirt', 'creepshot', 'creep shot', 'peeping'
];
const AGE = /\b(?:1[0-7]|[1-9])\s*(?:yo|y\/o|y\.o\.|yrs? old|years? old)\b/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s_-]+/g, '[\\s_-]*');
const RX = new RegExp('(?:^|[^a-z0-9])(?:' + WORDS.map(esc).join('|') + ')(?=$|[^a-z0-9])', 'i');
const FLAG_KEYS = ['nonConsensual', 'nonconsensual', 'hiddenCam', 'voyeur', 'minorRisk', 'possiblyUnderage', 'underage'];

function slug(u) {
  try { const x = new URL(u); return decodeURIComponent(x.pathname + ' ' + x.search).replace(/[\/_+.=&?-]+/g, ' '); }
  catch (e) { return ''; }
}

/** Returns a reason string when the item must be skipped, or '' when it is allowed. */
export function blockReason(r) {
  if (!r || typeof r !== 'object') return 'not an object';
  const f = r.flags || {};
  for (const k of FLAG_KEYS) if (r[k] === true || f[k] === true || (Array.isArray(r.flags) && r.flags.includes(k))) return 'flag:' + k;
  const o = r.original && typeof r.original === 'object' ? r.original : {};
  const hay = [r.title, r.description, r.source, r.category, o.title, o.category, ...(Array.isArray(r.tags) ? r.tags : []),
    slug(r.url || ''), slug(o.mediaUrl || '')].filter(Boolean).join(' | ');
  const m = hay.match(RX);
  if (m) return 'term:' + m[0].replace(/^[^a-z0-9]/i, '').toLowerCase();
  if (AGE.test(hay)) return 'term:age';
  return '';
}
export const isAllowed = (r) => !blockReason(r);
