// API Setu (apisetu.gov.in): PAN verification, POST /certificate/v3/pan/pancr. Settings come from server/.env:
//   APISETU_CLIENT_ID  sent as X-APISETU-CLIENTID
//   APISETU_API_KEY    sent as X-APISETU-APIKEY
//   APISETU_BASE_URL   optional, defaults to the UAT sandbox https://sandbox.api-setu.in
//                      (production: https://apisetu.gov.in)
//   APISETU_PAN_FORMAT optional, "format" sent in the request (default xml, as in API Setu's own example)
import { randomUUID } from 'node:crypto';

const BASE = () => (process.env.APISETU_BASE_URL || 'https://sandbox.api-setu.in').replace(/\/+$/, '');
export const APISETU_PAN_PATH = '/certificate/v3/pan/pancr';
/** True while pointed at API Setu's UAT sandbox (its demo PAN ABCDE1234F must then reach it). */
export const apisetuSandbox = () => /sandbox/i.test(BASE());
export const apisetuConfigured = () => !!(process.env.APISETU_CLIENT_ID && process.env.APISETU_API_KEY);

// ---------- Minimal XML → object (the response may be an XML certificate) ----------
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** Elements become keys, attributes become keys of their element, repeated elements become arrays. */
export function xmlToObject(xml) {
  const src = String(xml).replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, cdata) => (cdata != null ? cdata : ''));
  const root = { children: {} };
  const stack = [root];
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  const put = (parent, name, value) => {
    const c = parent.children;
    if (c[name] === undefined) c[name] = value;
    else c[name] = Array.isArray(c[name]) ? [...c[name], value] : [c[name], value];
  };
  const finish = (node) => {
    const keys = Object.keys(node.children);
    const text = node.text.trim();
    if (!keys.length) return text === '' ? null : decode(text);
    if (text) node.children._text = decode(text);
    return node.children;
  };
  while ((m = re.exec(src))) {
    const [, close, rawName, attrs, selfClose, text] = m;
    if (text != null) { if (stack.length > 1) stack[stack.length - 1].text += text; continue; }
    const name = rawName.replace(/^[\w.-]+:/, ''); // drop namespace prefix
    if (close) {
      const node = stack.pop();
      if (stack.length) put(stack[stack.length - 1], node.name, finish(node));
      continue;
    }
    const node = { name, children: {}, text: '' };
    for (const a of attrs.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      if (/^xmlns/.test(a[1])) continue;
      node.children[a[1].replace(/^[\w.-]+:/, '')] = decode(a[2] ?? a[3]);
    }
    if (selfClose) put(stack[stack.length - 1], name, Object.keys(node.children).length ? node.children : null);
    else stack.push(node);
  }
  return root.children;
}

/**
 * POSTs to API Setu. Returns { ok, status, data } and never throws. data is parsed JSON or XML.
 * Their 401 means OUR credentials are wrong, not the client's login: sent on as 502.
 */
export async function callApiSetu(path, body) {
  if (!apisetuConfigured()) return { ok: false, status: 503, data: { code: 'NOT_CONFIGURED', message: 'PAN verification is not configured (APISETU_CLIENT_ID / APISETU_API_KEY missing in server/.env)' } };
  try {
    const res = await fetch(`${BASE()}${path}`, {
      method: 'POST',
      headers: {
        'X-APISETU-CLIENTID': process.env.APISETU_CLIENT_ID,
        'X-APISETU-APIKEY': process.env.APISETU_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json, application/xml;q=0.9, */*;q=0.5',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = /^\s*</.test(text) ? xmlToObject(text) : { raw: text.slice(0, 2000) }; }
    if (!res.ok) console.warn(`[apisetu] ${path} -> HTTP ${res.status}`, JSON.stringify(data).slice(0, 400));
    const status = res.ok ? 200 : res.status === 401 || res.status === 403 ? 502 : res.status >= 500 ? 502 : res.status;
    return { ok: res.ok, status, httpStatus: res.status, data };
  } catch (err) {
    const timeout = err.name === 'TimeoutError';
    return { ok: false, status: timeout ? 504 : 502, data: { code: timeout ? 'TIMEOUT' : 'NETWORK_ERROR', message: timeout ? 'The PAN service took too long to respond' : err.message } };
  }
}

// Never show the provider's name to clients
const hideProvider = (s) => (typeof s === 'string' ? s.replace(/api[\s-]?setu(\.gov\.in)?/gi, 'the verification service') : s);

/** API Setu error body { error, errorDescription } → { code, message }. */
export function apisetuErrorOf(data, httpStatus) {
  if (data?.code) return { code: data.code, message: hideProvider(data.message) };
  if (httpStatus === 401 || httpStatus === 403 || data?.error === 'invalid_authentication') {
    return { code: 'PROVIDER_AUTH', message: 'The PAN service rejected our credentials. Please contact support.' };
  }
  const code = String(data?.error || 'PROVIDER_ERROR').toUpperCase();
  return { code, message: hideProvider(data?.errorDescription || data?.message || 'The PAN service returned an error') };
}

/** YYYY-MM-DD (or DD-MM-YYYY) → DD-MM-YYYY, the format API Setu wants. */
const toDmy = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('-') : d);

// The UAT sandbox is a mock: it returns its record only for this exact demo request
// (PAN ABCDE1234F, DEMO USER, 01-01-1999 plus these extra fields); anything else is "no record".
const SANDBOX_DEMO = { pan: 'ABCDE1234F', extra: { UID: '123456789012', orgid: 1891, GENDER: 'Male' }, mobile: '9988776655', email: 'test@email.com' };

/**
 * Who consented, as API Setu wants it: a mobile or an email is required. Taken from the request,
 * else APISETU_CONSENT_MOBILE / APISETU_CONSENT_EMAIL in .env, else (sandbox only) the demo values.
 * Returns { mobile, email } or null when there is none.
 */
export function consentContact({ mobile, email } = {}) {
  const m = mobile || process.env.APISETU_CONSENT_MOBILE || '';
  const e = email || process.env.APISETU_CONSENT_EMAIL || '';
  if (m || e) return { mobile: m, email: e };
  return apisetuSandbox() ? { mobile: SANDBOX_DEMO.mobile, email: SANDBOX_DEMO.email } : null;
}

/** Request body for /certificate/v3/pan/pancr. format must be xml: the sandbox never answers json. */
export function panRequest({ pan, name, dob, mobile, email }) {
  const now = new Date().toISOString();
  const txnId = randomUUID();
  const contact = consentContact({ mobile, email }) || { mobile: '', email: '' };
  const extra = apisetuSandbox() && pan === SANDBOX_DEMO.pan ? SANDBOX_DEMO.extra : {};
  return {
    txnId,
    format: process.env.APISETU_PAN_FORMAT || 'xml',
    certificateParameters: { panno: pan, ...extra, PANFullName: name, FullName: name, DOB: toDmy(dob) },
    consentArtifact: {
      consent: {
        consentId: randomUUID(),
        timestamp: now,
        dataConsumer: { id: process.env.APISETU_CLIENT_ID || '' },
        dataProvider: { id: 'ITD' },
        purpose: { description: 'PAN verification (KYC)' },
        user: { idType: 'PAN', idNumber: pan, mobile: contact.mobile, email: contact.email },
        data: { id: txnId },
        permission: { access: 'VIEW', dateRange: { from: now, to: now }, frequency: { unit: 'ONCE', value: 1, repeats: 0 } },
      },
      signature: { signature: '' },
    },
  };
}

// ---------- Reading the answer (field names are matched loosely: the exact reply is not documented) ----------
/** Every [lowercased key, value] pair in the reply, at any depth. */
function flat(obj, out = [], depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 8) return out;
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object') flat(v, out, depth + 1);
    else out.push([k.toLowerCase().replace(/[^a-z0-9]/g, ''), v]);
  }
  return out;
}
const pick = (pairs, re) => pairs.find(([k, v]) => re.test(k) && v != null && v !== '')?.[1];
const yes = (v) => (v == null ? null : /^(y|yes|true|1|match(ed)?|valid|e|exact)$/i.test(String(v).trim()) ? true : /^(n|no|false|0|mismatch|not ?match(ed)?|invalid)$/i.test(String(v).trim()) ? false : null);

const norm = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const toYmd = (d) => (/^\d{2}-\d{2}-\d{4}$/.test(String(d || '')) ? String(d).split('-').reverse().join('-') : d || null);
const join = (...xs) => xs.filter((x) => x != null && String(x).trim() !== '').join(', ') || null;

/** Drops the bulky / internal parts of the certificate (QR code image, digital signature, empty photo). */
function slimCertificate(cert) {
  const { QRMeta: _qr, Signature: _sig, ...rest } = cert || {};
  const person = rest.IssuedTo?.Person;
  if (person?.Photo && !Object.values(person.Photo).some(Boolean)) {
    const { Photo: _p, ...p } = person;
    return { ...rest, IssuedTo: { ...rest.IssuedTo, Person: p } };
  }
  return rest;
}

/**
 * API Setu reply → our PAN result. The reply is a DigiLocker "PAN Verification Record" certificate:
 * Certificate.status (A = active), IssuedTo.Person (name, dob DD-MM-YYYY, gender, address),
 * CertificateData.PAN (num, verifiedOn). API Setu returns it only when PAN, name and DOB match the record
 * (otherwise 404 record_not_found); name_match / dob_match are still worked out from the record.
 */
export function panResult(data, input) {
  const cert = data?.Certificate;
  if (cert && typeof cert === 'object') {
    const person = cert.IssuedTo?.Person || {};
    const panData = cert.CertificateData?.PAN || {};
    const st = cert.status == null ? null : String(cert.status).trim();
    const active = st == null ? true : /^(a|active|e|valid)$/i.test(st);
    const addr = person.Address || {};
    return {
      verified: active,
      pan_status: st == null ? null : /^a$/i.test(st) ? 'ACTIVE' : st.toUpperCase(),
      name_match: person.name ? norm(person.name) === norm(input.name) : null,
      dob_match: person.dob ? toYmd(person.dob) === input.dob : null,
      ...(person.name && { name: person.name }),
      ...(person.dob && { dob: toYmd(person.dob) }),
      ...(person.gender && { gender: person.gender }),
      ...(join(addr.house, addr.line1, addr.line2, addr.landmark, addr.locality, addr.vtc, addr.district, addr.state, addr.pin, addr.country) && { address: join(addr.house, addr.line1, addr.line2, addr.landmark, addr.locality, addr.vtc, addr.district, addr.state, addr.pin, addr.country) }),
      ...(panData.verifiedOn && { verified_on: panData.verifiedOn }),
      name_given: input.name,
      dob_given: input.dob,
      details: slimCertificate(cert),
    };
  }
  // Any other shape: read the fields loosely
  const pairs = flat(data);
  const status = pick(pairs, /^panstatus/) ?? pick(pairs, /^(status|statusdesc)$/);
  const st = status == null ? null : String(status).trim();
  const statusOk = st == null ? null
    : /invalid|inactive|deactivat|delete|fake|marked|not|^x$|^f$|^d$|^n$/i.test(st) ? false
    : /^(a|e|y|valid|active)$/i.test(st) || /exist.*valid|^valid|^active/i.test(st);
  const nameMatch = yes(pick(pairs, /name.*match|matchname|fullnamematch/));
  const dobMatch = yes(pick(pairs, /dob.*match|dateofbirth.*match|matchdob/));
  const seeding = pick(pairs, /aadhaar.*seed|seeding|aadhaarlink/);
  return {
    verified: !pick(pairs, /^error$/) && (statusOk ?? true),
    pan_status: st,
    name_match: nameMatch,
    dob_match: dobMatch,
    aadhaar_linked: seeding == null ? null : yes(seeding),
    name_given: input.name,
    dob_given: input.dob,
    details: data,
  };
}
