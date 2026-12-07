// FinchSCAN (finchscan.com): sanctions screening. Settings come from server/.env:
//   FINCHSCAN_API_KEY   sent as the x-api-key header (UAT/test key or production key)
//   FINCHSCAN_BASE_URL  optional, defaults to https://api.finchscan.com
//   FINCHSCAN_HIT_INFO_PATH optional, path of the "hit additional info" endpoint (default /api/HitAdditionalInfo)
//   FINCHSCAN_LISTS     optional, comma-separated list IDs to screen (default 3,10,14,15:
//                       C6 Sanction, UN Consolidated, OFAC, HMT). See finscan.txt for all IDs.
const BASE = () => (process.env.FINCHSCAN_BASE_URL || 'https://api.finchscan.com').replace(/\/+$/, '');
export const FINCHSCAN_SCREEN_PATH = '/api/CustomerScreening';
// Full profile of one hit (addresses, relatives, associates, all lists…). GET ?blacklistId=…
// The docs don't print this path; override with FINCHSCAN_HIT_INFO_PATH if FinchSCAN uses another one.
export const FINCHSCAN_HIT_INFO_PATH = () => process.env.FINCHSCAN_HIT_INFO_PATH || '/api/HitAdditionalInfo';

export const finchConfigured = () => !!process.env.FINCHSCAN_API_KEY;

/** FinchSCAN list IDs → our short source codes. */
export const FINCH_LISTS = { 3: 'C6', 4: 'PEP', 5: 'MEDIA', 6: 'LAW', 7: 'INSOLVENCY', 8: 'REGULATOR', 9: 'DISQUALIFIED', 10: 'UN', 11: 'UAE', 12: 'POI', 13: 'SOE', 14: 'OFAC', 15: 'HMT' };
export const finchListIds = () => {
  const ids = String(process.env.FINCHSCAN_LISTS || '3,10,14,15').split(',').map((s) => Number(s.trim())).filter((n) => FINCH_LISTS[n]);
  return ids.length ? ids : [3, 10, 14, 15];
};

/** FinchSCAN only accepts a match threshold from 75 to 100. */
export const FINCH_MIN_THRESHOLD = 75;

/**
 * POSTs to a FinchSCAN endpoint. Returns { ok, status, data } and never throws.
 * Their 401/403 mean OUR key is wrong or the scan quota is used up, not that the client's
 * login expired: those are sent on as 502 so the app doesn't log the client out.
 */
export async function callFinch(path, body, { method = 'POST', query } = {}) {
  if (!finchConfigured()) return { ok: false, status: 503, data: { message: 'Sanctions screening is not configured (FINCHSCAN_API_KEY missing in server/.env)', code: 'NOT_CONFIGURED' } };
  try {
    const qs = query ? `?${new URLSearchParams(query)}` : '';
    const res = await fetch(`${BASE()}${path}${qs}`, {
      method,
      headers: { 'x-api-key': process.env.FINCHSCAN_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      ...(method !== 'GET' && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30000),
    });
    let data;
    try { data = await res.json(); } catch { data = {}; }
    if (!res.ok) console.warn(`[finchscan] ${path} -> HTTP ${res.status}`, JSON.stringify(data).slice(0, 400));
    // A wrong key comes back as HTTP 400 "Authentication failed.": that is our setup, not the client's input.
    const authFailed = /authenticat|api[\s-]?key/i.test(data?.message || '');
    if (authFailed && !data.code) data.code = 'PROVIDER_AUTH';
    const status = res.ok ? 200 : authFailed || res.status === 401 || res.status === 403 || res.status === 409 ? 502 : res.status >= 500 ? 502 : res.status;
    return { ok: res.ok, status, data };
  } catch (err) {
    const timeout = err.name === 'TimeoutError';
    return { ok: false, status: timeout ? 504 : 502, data: { code: timeout ? 'TIMEOUT' : 'NETWORK_ERROR', message: timeout ? 'The screening service took too long to respond' : err.message } };
  }
}

// Never show the provider's name to clients
const hideProvider = (s) => (typeof s === 'string' ? s.replace(/finch\s?scan/gi, 'the screening service') : s);

/** Normalises a FinchSCAN error body (their { message, statusCode } or ASP.NET validation errors) into { code, message }. */
export function finchErrorOf(data, httpStatus) {
  if (data?.code === 'PROVIDER_AUTH') return { code: 'PROVIDER_AUTH', message: 'The screening service rejected our credentials. Please contact support.' };
  if (data?.code) return { code: data.code, message: hideProvider(data.message) };
  if (data?.errors && typeof data.errors === 'object') {
    const first = Object.values(data.errors).flat()[0];
    return { code: 'VALIDATION_ERROR', message: hideProvider(first || data.title || 'Invalid request') };
  }
  const code = { 400: 'BAD_REQUEST', 401: 'PROVIDER_AUTH', 403: 'PROVIDER_QUOTA', 409: 'PROVIDER_PROFILE', 422: 'VALIDATION_ERROR' }[httpStatus] || 'PROVIDER_ERROR';
  return { code, message: hideProvider(data?.message || data?.title || 'The screening service returned an error') };
}

/** Fetches the full profile of one screening hit. Returns { ok, status, data }. */
export const getFinchHitInfo = (blacklistId) => callFinch(FINCHSCAN_HIT_INFO_PATH(), null, { method: 'GET', query: { blacklistId: String(blacklistId) } });

// Internal FinchSCAN fields that mean nothing to clients (account plan, timings, alert numbers).
const DROP_KEY = /subscription|planid|^time$|^records$|^alertid$|^statuscode$/i;
// Photo fields: kept whole (no truncation / renaming) so the picture still works.
export const IMAGE_KEY = /image|photo|picture|pic$|^pic|avatar|thumbnail/i;
const MAX_IMAGE = 3 * 1024 * 1024;
/**
 * Cleans provider data before it is stored or shown: drops internal fields and empty values,
 * hides the provider's name and caps size so one odd record can't bloat the database.
 */
export function cleanFinch(v, depth = 0) {
  if (v == null || v === '') return undefined;
  if (typeof v === 'string') { const t = v.trim(); return !t || /^(none|null|nan|undefined)$/i.test(t) ? undefined : hideProvider(t).slice(0, 4000); }
  if (typeof v !== 'object') return v;
  if (depth > 6) return undefined;
  if (Array.isArray(v)) {
    const arr = v.slice(0, 200).map((x) => cleanFinch(x, depth + 1)).filter((x) => x !== undefined);
    return arr.length ? arr : undefined;
  }
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (DROP_KEY.test(k)) continue;
    if (IMAGE_KEY.test(k) && typeof x === 'string' && x.trim() && !/^none$/i.test(x.trim()) && x.length <= MAX_IMAGE) { out[k] = x.trim(); continue; }
    const c = cleanFinch(x, depth + 1);
    if (c !== undefined && !(typeof c === 'object' && !Array.isArray(c) && !Object.keys(c).length)) out[k] = c;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Turns a raw base64 string or an image URL into a data: URI, or null if it isn't a usable picture. */
async function toDataUri(v) {
  if (typeof v !== 'string' || !v) return null;
  if (v.startsWith('data:image/')) return v;
  if (/^[A-Za-z0-9+/=\s]{200,}$/.test(v)) return `data:image/jpeg;base64,${v.replace(/\s/g, '')}`;
  if (!/^https?:\/\//i.test(v)) return null;
  try {
    const own = /finchscan\.com$/i.test(new URL(v).hostname);
    const res = await fetch(v, { headers: own ? { 'x-api-key': process.env.FINCHSCAN_API_KEY || '' } : {}, signal: AbortSignal.timeout(10000) });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length <= MAX_IMAGE ? `data:${type.split(';')[0]};base64,${buf.toString('base64')}` : null;
  } catch { return null; }
}

/**
 * Replaces every photo field (URL or base64) in cleaned provider data with a data: URI, so pictures
 * keep showing even if the provider's link expires or needs our key. Unusable photo fields are dropped.
 */
export async function inlineImages(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return obj;
  const jobs = [];
  const walk = (o, d) => {
    if (!o || typeof o !== 'object' || d > 6) return;
    for (const [k, x] of Object.entries(o)) {
      if (IMAGE_KEY.test(k) && typeof x === 'string') {
        jobs.push(toDataUri(x).then((uri) => { if (uri) o[k] = uri; else delete o[k]; }));
      } else if (Array.isArray(x) && IMAGE_KEY.test(k)) {
        x.forEach((y, j) => typeof y === 'string' && jobs.push(toDataUri(y).then((uri) => { x[j] = uri; })));
      } else walk(x, d + 1);
    }
  };
  walk(obj, depth);
  await Promise.all(jobs);
  // drop failed entries inside photo arrays
  const prune = (o, d) => { if (!o || typeof o !== 'object' || d > 6) return; for (const [k, x] of Object.entries(o)) { if (Array.isArray(x) && IMAGE_KEY.test(k)) o[k] = x.filter(Boolean); else prune(x, d + 1); } };
  prune(obj, depth);
  return obj;
}

// ---------- Full profile (HitAdditionalInfo) → the tabs shown in the portal and the PDF ----------
// 3: sections keep up to 1000 rows (was 200), so profiles saved before are fetched again once.
export const PROFILE_VERSION = 3;
export const PROFILE_TABS = [
  ['profile', 'Profile details'], ['associations', 'Associations'], ['sanctions', 'Sanctions'], ['other', 'Other datasets'], ['evidence', 'Evidence'],
];
// FinchSCAN section → [tab, title]
const SECTIONS = {
  aliasDTO: ['profile', 'Aliases'],
  addressDTO: ['profile', 'Addresses'],
  documentsDTO: ['profile', 'Identity documents'],
  contactsDTO: ['profile', 'Contacts'],
  individualPoliticalPositionDTO: ['profile', 'Political positions'],
  notesDTO: ['profile', 'Notes'],
  associationDTO: ['associations', 'Relatives & close associates'],
  individualPartnersDTO: ['associations', 'Business associates & partners'],
  individualBusinessAssociationDTO: ['associations', 'Associated businesses'],
  sanctionArticlesDTO: ['sanctions', 'Sanctions'],
  relentriesDTO: ['other', 'Regulatory enforcement (REL)'],
  rreentriesDTO: ['other', 'Reputational risk (RRE)'],
  insolvencyDTO: ['other', 'Insolvency'],
  disqualifiedsDTO: ['other', 'Disqualified directors'],
  poiDTO: ['other', 'Profiles of interest'],
  evidenceDTO: ['evidence', 'Evidence'],
};
const MAX_ROWS = 1000; // per section; the full count is kept in `total`
const humanize = (k) => String(k).replace(/DTO$/, '').replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().replace(/^./, (c) => c.toUpperCase());

/** Turns FinchSCAN's HitAdditionalInfo response into { version, summary, photo, sections: [{ key, tab, title, total, rows }] }. */
export function normalizeProfile(resp) {
  const d = resp?.data && typeof resp.data === 'object' && !Array.isArray(resp.data) ? resp.data : resp || {};
  const p = (Array.isArray(d.primaryDTO) ? d.primaryDTO[0] : d.primaryDTO) || {};
  const sections = [];
  const add = (key, tab, title, v) => {
    if (!Array.isArray(v) || !v.length) return;
    const rows = v.slice(0, MAX_ROWS).map((x) => (x && typeof x === 'object' ? cleanFinch(x) : cleanFinch({ value: x }))).filter(Boolean);
    if (rows.length) sections.push({ key, tab, title, total: v.length, rows });
  };
  for (const [key, [tab, title]] of Object.entries(SECTIONS)) add(key, tab, title, d[key]);
  // Anything FinchSCAN adds later still shows up, under Other datasets
  for (const [key, v] of Object.entries(d)) if (!SECTIONS[key] && !['primaryDTO', 'nameTitleDTO', 'hits'].includes(key)) add(key, 'other', humanize(key), v);
  const titles = (Array.isArray(d.nameTitleDTO) ? d.nameTitleDTO : []).map((t) => t?.title).filter((t) => t && !/^none$/i.test(t));
  const name = [p.firstName, p.middleName, p.lastName, p.fourthName].filter((x) => x && !/^none$/i.test(String(x).trim())).join(' ');
  const summary = cleanFinch({
    name, titles: titles.length ? titles.join(', ') : undefined, entity_number: p.entityNumber, type: p.custTypeName, gender: p.gender,
    date_of_birth: p.date_of_Birth, date_of_death: p.date_of_Death, place_of_birth: p.placeOfBirth, nationality: p.nationality,
    list: p.listName, list_code: p.listCode, category: p.category, source: p.source, pep_tier: p.pepTier,
    listed_on: p.listedOn, last_updated: p.lastUpdateOn, email: p.email, keywords: p.keyword, remarks: p.remarks,
  }) || {};
  const photo = cleanFinch({ photo: p.picture })?.photo || null;
  return { version: PROFILE_VERSION, summary, photo, sections };
}
