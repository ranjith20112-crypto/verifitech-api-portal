// Shared PAN / Aadhaar logic used by the portal (/api) and the public developer API (/v1)
import { randomBytes } from 'node:crypto';
import { callApiSathi, errorOf } from '../apisathi.js';
import Verification from '../models/Verification.js';
import WalletTxn from '../models/WalletTxn.js';
import { chargeForCheck, refundCheck, toRupees } from './wallet.js';
import { DUMMY_PANS, DUMMY_AADHAARS } from './sandbox.js';

// Live mode: refuse the published test numbers before charging, so a client who types one by mistake isn't billed.
const testDataOnLive = (what, value) => err(400, 'TEST_DATA_ON_LIVE',
  `${value} is a test ${what} from the sandbox list, so it was not checked and you were not charged. Live mode checks real records only: enter a real ${what}. To try test data, use a test API key (vt_test_…) or ask your administrator to switch your account to Test mode.`);

const billing = (charged, balancePaise) => ({ charged: toRupees(charged), balance: toRupees(balancePaise) });
const linkTxn = (txn, record) => txn && WalletTxn.updateOne({ _id: txn._id }, { verificationId: record._id }).catch(() => {});

export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const MOBILE_RE = /^[6-9][0-9]{9}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const TXN_RE = /^[0-9]{6,32}$/;
export const maskPan = (p) => p.slice(0, 3) + 'XXXX' + p.slice(7);
const err = (status, code, message) => ({ status, body: { error: { code, message } } });

/** PAN verification. meta = { createdBy, source, apiKeyId } */
export async function verifyPan(rawPan, meta) {
  const pan = String(rawPan || '').trim().toUpperCase();
  if (!PAN_RE.test(pan)) return err(400, 'INVALID_PAN', 'PAN must be 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F)');
  if (DUMMY_PANS[pan]) return testDataOnLive('PAN', pan);

  const charge = await chargeForCheck(meta.createdBy, 'PAN', `PAN check ${maskPan(pan)}`);
  if (charge.error) return charge.error;

  const { ok, status, data } = await callApiSathi('pan-verification-v1', { pan });
  if (!ok) {
    const error = errorOf(data);
    const record = await Verification.create({ type: 'PAN', status: 'FAILED', reference: maskPan(pan), error, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: PAN check ${maskPan(pan)} failed (${error.code})`);
    return { status, body: { error: { ...error, ...(bal != null && { refunded: true }) } } };
  }
  // A completed check is billed even when the PAN has no record (verified: false)
  const record = await Verification.create({
    type: 'PAN',
    status: data.verified ? 'VERIFIED' : 'NOT_VERIFIED',
    reference: maskPan(pan),
    result: data,
    chargedPaise: charge.pricePaise,
    ...meta,
  });
  linkTxn(charge.txn, record);
  return { status: 200, body: { id: String(record._id), ...data, billing: billing(charge.pricePaise, charge.balancePaise) } };
}

/** Validates Aadhaar init input. Returns { error } or { input } */
export function validateAadhaarInit(b = {}) {
  const firstName = String(b.firstName || '').trim();
  const lastName = String(b.lastName || '').trim();
  const mobile = b.mobile ? String(b.mobile).trim() : '';
  const emailId = b.emailId ? String(b.emailId).trim() : '';
  const redirectionUrl = b.redirectionUrl ? String(b.redirectionUrl).trim() : '';
  // uid = your own reference (optional here; generated when empty). Same rules as apisathi.
  const uid = b.uid != null && String(b.uid).trim() !== '' ? String(b.uid).trim() : '';
  if (uid && !/^[\w.@-]{1,80}$/.test(uid)) return { error: err(400, 'INVALID_UID', 'uid / Reference ID: max 80 characters, letters, numbers, _ . @ - only') };
  if (uid && /^\d{12}$/.test(uid)) return { error: err(400, 'INVALID_UID', 'uid / Reference ID must be your own reference (e.g. LOAN-48213), not an Aadhaar number') };
  if (!mobile && !emailId) return { error: err(400, 'MISSING_CONTACT', 'Provide mobile or emailId') };
  if (mobile && !MOBILE_RE.test(mobile)) return { error: err(400, 'INVALID_MOBILE', 'mobile must be 10 digits starting with 6-9') };
  if (emailId && !EMAIL_RE.test(emailId)) return { error: err(400, 'INVALID_EMAIL', 'emailId is not a valid email') };
  if (redirectionUrl && (!/^https?:\/\/\S+$/i.test(redirectionUrl) || redirectionUrl.length > 512)) {
    return { error: err(400, 'INVALID_REDIRECT', 'redirectionUrl must be an http(s) URL, max 512 characters') };
  }
  return { input: { uid, firstName: firstName.slice(0, 45), lastName: lastName.slice(0, 45), mobile, emailId, redirectionUrl } };
}

const maskContact = ({ mobile, emailId }) =>
  mobile ? `XXXXXX${mobile.slice(-4)}` : emailId.replace(/^(.).*(@.*)$/, '$1***$2');

/** Starts DigiLocker. input from validateAadhaarInit. */
export async function initAadhaar(input, meta) {
  const uid = input.uid || `kyc-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const body = {
    uid,
    redirectionUrl: input.redirectionUrl || `${process.env.CLIENT_URL || 'http://localhost:5173'}/kyc-done`,
    isHideExplanationScreen: false,
  };
  if (input.mobile) body.mobile = input.mobile;
  if (input.emailId) body.emailId = input.emailId;
  if (input.firstName) body.firstName = input.firstName;   // optional for apisathi
  if (input.lastName) body.lastName = input.lastName;

  const contact = maskContact(input);
  // One Aadhaar verification = one charge, taken when the DigiLocker link is created. Fetching the result is free.
  const charge = await chargeForCheck(meta.createdBy, 'AADHAAR', `Aadhaar verification (${contact})`);
  if (charge.error) return charge.error;

  const { ok, status, data } = await callApiSathi('aadhaar-digilocker-init-v1', body);
  if (!ok) {
    const error = errorOf(data);
    if (input.uid && /uid|duplicate|already|repeat/i.test(`${error.message} ${JSON.stringify(error.details || '')}`)) {
      error.code = 'DUPLICATE_UID';
      error.message = `Reference ID "${input.uid}" was already used. Each Reference ID can only be used once.`;
    }
    const record = await Verification.create({ type: 'AADHAAR', status: 'FAILED', uid, contact, error, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: Aadhaar link for ${contact} failed (${error.code})`);
    return { status, body: { error: { ...error, ...(bal != null && { refunded: true }) } } };
  }
  const record = await Verification.create({
    type: 'AADHAAR',
    status: 'PENDING',
    uid,
    contact,
    inputName: [input.firstName, input.lastName].filter(Boolean).join(' ') || undefined,
    transactionId: data.transaction_id,
    kycUrl: data.short_url || data.kyc_url,
    chargedPaise: charge.pricePaise,
    ...meta,
  });
  linkTxn(charge.txn, record);
  return {
    status: 200,
    body: {
      // apisathi's init 'verified' = the DigiLocker link was issued (NOT that the Aadhaar is verified)
      id: String(record._id), verified: data.verified === true, transaction_id: data.transaction_id, kyc_url: data.kyc_url, short_url: data.short_url,
      billing: billing(charge.pricePaise, charge.balancePaise),
    },
  };
}

const nameTokens = (s) => String(s || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((t) => t.length > 1);

/** Compares the name entered in the form with the name on the Aadhaar: 'match' | 'partial' | 'mismatch' | null */
export function nameMatch(entered, onAadhaar) {
  const want = nameTokens(entered);
  const have = new Set(nameTokens(onAadhaar));
  if (!want.length || !have.size) return null;
  const hits = want.filter((t) => have.has(t)).length;
  return hits === want.length ? 'match' : hits > 0 ? 'partial' : 'mismatch';
}

/** What the portal shows for a verified Aadhaar: no address, DOB, gender, photo or documents. */
export const aadhaarSummary = (data, inputName) => ({
  verified: true,
  masked_aadhaar: data?.masked_aadhaar || null,
  name_match: nameMatch(inputName, data?.name),
});

/**
 * Checks a DigiLocker transaction for an existing record.
 * Returns { state: 'PENDING'|'VERIFIED'|'FAILED', data?, error?, retryAfter? }
 * data includes photo/documents only when freshly fetched; stored results never contain them.
 */
export async function fetchAadhaar(record) {
  if (record.status === 'VERIFIED') return { state: 'VERIFIED', data: record.result };
  if (record.status === 'FAILED') return { state: 'FAILED', error: record.error };

  const { ok, status, data } = await callApiSathi('aadhaar-digilocker-fetch-v1', { transaction_id: record.transactionId });
  if (ok && data.verified) {
    const { photo_base64, documents, ...safe } = data;
    record.status = 'VERIFIED';
    record.reference = data.masked_aadhaar;
    record.result = safe;
    record.error = undefined;
    await record.save();
    return { state: 'VERIFIED', data };
  }

  const error = ok ? { code: 'NOT_VERIFIED', message: 'DigiLocker did not verify this Aadhaar' } : errorOf(data);
  // 422 "...is not success" => customer hasn't finished DigiLocker yet
  if (status === 422 && String(error.message).toLowerCase().includes('not success')) return { state: 'PENDING', error };
  if ([429, 502, 503, 504].includes(status)) return { state: 'PENDING', error, retryAfter: 10 };

  // DG1001/DG1002/DG1003 or anything else => final failure
  record.status = 'FAILED';
  record.error = error;
  await record.save();
  return { state: 'FAILED', error };
}


// ---------------- Aadhaar → masked PAN ----------------
// The full Aadhaar number is only used for the provider call: never stored, logged or returned.
const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
/** Official Aadhaar format: 12 digits, not starting with 0 or 1, valid Verhoeff check digit. */
export function validAadhaar(a) {
  if (!/^[2-9][0-9]{11}$/.test(a)) return false;
  let c = 0;
  a.split('').reverse().forEach((d, i) => { c = VD[c][VP[i % 8][Number(d)]]; });
  return c === 0;
}
export const maskAadhaar = (a) => `XXXXXXXX${String(a).slice(-4)}`;

/** Scrubs anything that looks like a full Aadhaar number from a provider response. */
const scrubAadhaar = (v) => JSON.parse(JSON.stringify(v ?? {}).replace(/(?<![0-9])[2-9][0-9]{11}(?![0-9])/g, (m) => maskAadhaar(m)));

/** Finds the masked PAN in a provider response whatever the field is called. */
function findMaskedPan(o, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 4) return null;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /pan/i.test(k) && /^[A-Z0-9X*]{10}$/i.test(v.trim())) return v.trim().toUpperCase();
  }
  for (const v of Object.values(o)) { const f = findMaskedPan(v, depth + 1); if (f) return f; }
  return null;
}

export function validateAadhaarNumber(raw) {
  const aadhaar = String(raw || '').replace(/[\s-]/g, '');
  if (!/^[0-9]{12}$/.test(aadhaar)) return { error: err(400, 'INVALID_AADHAAR', 'Aadhaar number must be 12 digits') };
  if (!validAadhaar(aadhaar)) return { error: err(400, 'INVALID_AADHAAR', 'This is not a valid Aadhaar number (check digit does not match). Please re-check the number.') };
  return { aadhaar };
}

/** Aadhaar → masked PAN. Returns { status, body } like the other checks. */
export async function aadhaarToMaskedPan(raw, meta) {
  const { aadhaar, error } = validateAadhaarNumber(raw);
  if (error) return error;
  const masked = maskAadhaar(aadhaar);
  if (DUMMY_AADHAARS.includes(aadhaar)) return testDataOnLive('Aadhaar number', masked);

  const charge = await chargeForCheck(meta.createdBy, 'AADHAAR_PAN', `Aadhaar → PAN check ${masked}`);
  if (charge.error) return charge.error;

  const { ok, status, data } = await callApiSathi('aadhaar-to-masked-pan', { aadhaar });
  if (!ok) {
    const e = errorOf(data);
    const record = await Verification.create({ type: 'AADHAAR_PAN', status: 'FAILED', reference: masked, error: { code: e.code, message: e.message }, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: Aadhaar → PAN check ${masked} failed (${e.code})`);
    return { status, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }
  const clean = scrubAadhaar(data);
  const maskedPan = findMaskedPan(clean);
  const linked = clean.verified === true || (clean.verified !== false && !!maskedPan);
  const result = { verified: linked, masked_pan: maskedPan, masked_aadhaar: masked, raw: clean };
  const record = await Verification.create({
    type: 'AADHAAR_PAN', status: linked ? 'VERIFIED' : 'NOT_VERIFIED', reference: masked, result, chargedPaise: charge.pricePaise, ...meta,
  });
  linkTxn(charge.txn, record);
  return { status: 200, body: { id: String(record._id), verified: linked, masked_aadhaar: masked, masked_pan: maskedPan, billing: billing(charge.pricePaise, charge.balancePaise) } };
}

// ---------- Sanctions screening (UN, OFAC, EU lists) ----------
const DOB_RE = /^\d{4}(-\d{2}-\d{2})?$/;
/** Validates { name, type?, dob?, threshold? }. Returns { input } or { error }. */
export function validateSanctions(b = {}) {
  const name = String(b.name ?? '').replace(/\s+/g, ' ').trim();
  if (name.length < 3 || name.length > 200) return { error: err(400, 'INVALID_NAME', 'name must be 3 to 200 characters') };
  const input = { name };
  if (b.type != null && b.type !== '') {
    if (!['individual', 'entity'].includes(b.type)) return { error: err(400, 'INVALID_TYPE', 'type must be "individual" or "entity" (leave it out to search both)') };
    input.type = b.type;
  }
  if (b.dob != null && b.dob !== '') {
    const dob = String(b.dob).trim();
    if (!DOB_RE.test(dob) || Number.isNaN(Date.parse(dob.length === 4 ? `${dob}-01-01` : dob))) return { error: err(400, 'INVALID_DOB', 'dob must be a year (1975) or a date (1975-05-12)') };
    input.dob = dob;
  }
  if (b.threshold != null && b.threshold !== '') {
    const t = Number(b.threshold);
    if (!Number.isFinite(t) || t < 50 || t > 100) return { error: err(400, 'INVALID_THRESHOLD', 'threshold must be a number from 50 to 100 (default 85)') };
    input.threshold = t;
  }
  return { input };
}

const HIT_FIELDS = ['source', 'reference', 'type', 'listed_name', 'matched_name', 'score', 'dob_match', 'dob', 'nationality', 'programme', 'listed_on'];
/** Keeps only the documented fields so nothing unexpected reaches clients. */
export function sanctionsResult(d = {}) {
  const hits = (Array.isArray(d.hits) ? d.hits : []).slice(0, 50)
    .map((h) => Object.fromEntries(HIT_FIELDS.filter((k) => h?.[k] !== undefined).map((k) => [k, h[k]])));
  const result = d.result === 'possible_match' ? 'possible_match' : 'clear';
  // Which lists were checked: { UN: { generated, count }, OFAC: …, EU: … }
  const lists = Object.fromEntries(['UN', 'OFAC', 'EU'].filter((k) => d.lists?.[k])
    .map((k) => [k, { generated: d.lists[k].generated ?? null, count: Number.isFinite(d.lists[k].count) ? d.lists[k].count : null }]));
  return { name: d.name, result, hit_count: Number.isInteger(d.hit_count) ? d.hit_count : hits.length, hits, threshold: d.threshold, lists, lists_as_of: d.lists_as_of || null };
}

/** Screens a name against sanctions lists. Billed per completed screening (clear or possible match). */
export async function screenSanctions(body, meta) {
  const { input, error } = validateSanctions(body);
  if (error) return error;

  const charge = await chargeForCheck(meta.createdBy, 'SANCTIONS', `Sanctions screening: ${input.name.slice(0, 60)}`);
  if (charge.error) return charge.error;

  const { ok, status, data } = await callApiSathi('sanctions-screening-v1', input);
  if (!ok) {
    const e = errorOf(data);
    const record = await Verification.create({ type: 'SANCTIONS', status: 'FAILED', reference: input.name, inputName: input.name, error: { code: e.code, message: e.message }, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: sanctions screening "${input.name.slice(0, 60)}" failed (${e.code})`);
    return { status, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }
  const result = { ...sanctionsResult(data), query: input };
  const record = await Verification.create({
    type: 'SANCTIONS', status: result.result === 'clear' ? 'VERIFIED' : 'NOT_VERIFIED', reference: input.name, inputName: input.name,
    result, chargedPaise: charge.pricePaise, ...meta,
  });
  linkTxn(charge.txn, record);
  const { query: _q, ...out } = result;
  return { status: 200, body: { id: String(record._id), ...out, billing: billing(charge.pricePaise, charge.balancePaise) } };
}
