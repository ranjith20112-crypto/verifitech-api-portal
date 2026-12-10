import { randomBytes } from 'node:crypto';
import { callApiSathi, errorOf } from '../apisathi.js';
import { callApiSetu, apisetuConfigured, apisetuSandbox, consentContact, apisetuErrorOf, panRequest, panResult, APISETU_PAN_PATH } from '../apisetu.js';
import Verification from '../models/Verification.js';
import WalletTxn from '../models/WalletTxn.js';
import { chargeForCheck, refundCheck } from './wallet.js';
import { DUMMY_PANS, DUMMY_AADHAARS, DUMMY_GSTINS, DUMMY_BANK_ACCOUNTS, DUMMY_DLS, DUMMY_VOTERS, DUMMY_PASSPORTS } from './sandbox.js';
import { callBev, downloadPdf, CIBIL_REPORT_URL, CIBIL_PDF_URL, AADHAAR_VALIDATION_URL } from '../bharatEverify.js';
import ReportFile from '../models/ReportFile.js';
import { callEko, ekoConfigured, EKO_GSTIN_PATH } from '../eko.js';
import { callFinch, cleanFinch, inlineImages, finchErrorOf, finchListIds, FINCH_LISTS, FINCH_MIN_THRESHOLD, FINCHSCAN_SCREEN_PATH } from '../finchscan.js';
import { lookupIfsc, ifscNotFoundMessage, withBranch } from './ifsc.js';

// Live mode: refuse the published test numbers before charging, so a client who types one by mistake isn't billed.
const testDataOnLive = (what, value) => err(400, 'TEST_DATA_ON_LIVE',
  `${value} is a test ${what} from the sandbox list, so it was not checked and you were not charged. Live mode checks real records only: enter a real ${what}. To try test data, use a test API key (vt_test_…) or ask your administrator to switch your account to Test mode.`);

const linkTxn = (txn, record) => txn && WalletTxn.updateOne({ _id: txn._id }, { verificationId: record._id }).catch(() => {});

export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const MOBILE_RE = /^[6-9][0-9]{9}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const TXN_RE = /^[0-9]{6,32}$/;
export const maskPan = (p) => p.slice(0, 3) + 'XXXX' + p.slice(7);
const err = (status, code, message) => ({ status, body: { error: { code, message } } });

/**
 * PAN input: { pan, name, dob }. name = full name as on the PAN card; dob = date of birth
 * (date of incorporation for a company) as YYYY-MM-DD or DD-MM-YYYY. Returns { error } or { input }.
 */
export function validatePan(b = {}) {
  const body = typeof b === 'string' ? { pan: b } : b || {};
  const pan = String(body.pan || '').trim().toUpperCase();
  if (!PAN_RE.test(pan)) return { error: err(400, 'INVALID_PAN', 'PAN must be 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F)') };
  const name = String(body.name || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!name) return { error: err(400, 'MISSING_NAME', 'name is required: the full name exactly as printed on the PAN card') };
  if (name.length < 2 || name.length > 85 || !/^[A-Z0-9][A-Z0-9 .&'()/,-]*$/.test(name)) return { error: err(400, 'INVALID_NAME', 'name: 2 to 85 characters, letters, digits, spaces and . & \' ( ) / , - only') };
  let dob = String(body.dob || '').trim();
  if (!dob) return { error: err(400, 'MISSING_DOB', 'dob is required: date of birth (date of incorporation for a company) as YYYY-MM-DD') };
  if (/^\d{2}[-/]\d{2}[-/]\d{4}$/.test(dob)) dob = dob.split(/[-/]/).reverse().join('-');
  const t = Date.parse(`${dob}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== dob || t > Date.now() || dob < '1900-01-01') {
    return { error: err(400, 'INVALID_DOB', 'dob must be a real past date as YYYY-MM-DD, e.g. 1990-01-15') };
  }
  // Optional: the customer's mobile / email for the consent record API Setu keeps
  const mobile = body.mobile ? String(body.mobile).trim() : '';
  const email = body.email ? String(body.email).trim() : '';
  if (mobile && !MOBILE_RE.test(mobile)) return { error: err(400, 'INVALID_MOBILE', 'mobile must be 10 digits starting with 6-9') };
  if (email && !EMAIL_RE.test(email)) return { error: err(400, 'INVALID_EMAIL', 'email is not a valid email address') };
  return { input: { pan, name, dob, ...(mobile && { mobile }), ...(email && { email }) } };
}

// ---------- PAN verification ----------
// PAN_PROVIDER in .env picks who checks PANs: eko (default, Eko "PAN Lite") or apisetu (API Setu / DigiLocker).
export const panProvider = () => (/^apisetu$/i.test(String(process.env.PAN_PROVIDER || '').trim()) ? 'apisetu' : 'eko');
const EKO_PAN_PATH = () => process.env.EKO_PAN_PATH || '/v3/tools/kyc/pan-lite';
const yn = (v) => (v == null || v === '' ? null : /^y(es)?$/i.test(String(v).trim()) ? true : /^n(o)?$/i.test(String(v).trim()) ? false : null);
// Eko pan_status codes: E* = valid (EC acquisition, EA amalgamation, ED death, EI dissolution, EL liquidated,
// EM merger, EP partition, ES split, EU under liquidation); N non-existent, X deactivated, F fake, D deleted.
const EKO_PAN_STATUS = { E: 'VALID', EC: 'VALID (ACQUISITION)', EA: 'VALID (AMALGAMATION)', ED: 'VALID (DEATH)', EI: 'VALID (DISSOLUTION)', EL: 'VALID (LIQUIDATED)', EM: 'VALID (MERGER)', EP: 'VALID (PARTITION)', ES: 'VALID (SPLIT)', EU: 'VALID (UNDER LIQUIDATION)', N: 'NOT_FOUND', X: 'DEACTIVATED', F: 'FAKE', D: 'DELETED' };

/** Eko PAN Lite answer (data object) → our PAN result. Eko echoes the name / DOB sent; it does not return the registered name. */
export function ekoPanResult(d = {}, input, top = {}) {
  const code = d.pan_status ? String(d.pan_status).trim().toUpperCase() : null;
  const valid = code ? /^E[A-Z]?$/.test(code) : String(d.status || '').toUpperCase() === 'VALID';
  const seeding = d.aadhaar_seeding_status == null ? null : String(d.aadhaar_seeding_status).trim().toUpperCase();
  return {
    verified: !!valid,
    pan_status: code ? EKO_PAN_STATUS[code] || code : String(d.status || '').toUpperCase() || null,
    pan_status_code: code,
    pan: d.pan || d.pan_number || input.pan || null,
    name: d.name || input.name,
    dob: d.dob || input.dob,
    name_match: yn(d.name_match),
    dob_match: yn(d.dob_match),
    aadhaar_linked: seeding === 'Y' ? true : seeding === 'NA' ? false : null,
    aadhaar_seeding_status: seeding,
    ...(d.aadhaar_seeding_status_desc && { aadhaar_seeding: String(d.aadhaar_seeding_status_desc) }),
    transaction_id: String(d.tid ?? top.tid ?? d.transaction_id ?? top.transaction_id ?? '') || null,
    name_given: input.name,
    dob_given: input.dob,
    details: d,
  };
}

/** PAN verification. body = { pan, name, dob }; meta = { createdBy, source, apiKeyId } */
export async function verifyPan(body, meta) {
  const v = validatePan(body);
  if (v.error) return v.error;
  const { pan } = v.input;
  const eko = panProvider() === 'eko';
  // On API Setu's UAT sandbox the demo PANs ARE the provider's test data, so they are sent on
  if (DUMMY_PANS[pan] && (eko || !apisetuSandbox())) return testDataOnLive('PAN', pan);
  if (eko ? !ekoConfigured() : !apisetuConfigured()) return err(503, 'NOT_CONFIGURED', 'PAN verification is not set up yet. Please contact support. You were not charged.');
  if (!eko && !consentContact(v.input)) return err(400, 'MISSING_CONTACT', 'Send the customer\'s mobile or email (needed for the consent record). You were not charged.');

  const charge = await chargeForCheck(meta.createdBy, 'PAN', `PAN check ${maskPan(pan)}`);
  if (charge.error) return charge.error;

  let ok; let status; let data; let error;
  if (eko) {
    const r = await callEko(EKO_PAN_PATH(), { pan_number: pan, name: v.input.name, dob: v.input.dob });
    // An unknown PAN can come back as a business error (HTTP 200, non-zero status): that is a completed check
    const notFound = !r.ok && r.status === 422 && /not\s*(found|exist)|non[-\s]?existent|invalid\s*pan|no\s*record/i.test(String(r.data?.message || ''));
    ok = r.ok || notFound; status = r.status;
    if (r.ok) data = ekoPanResult(r.data?.data || {}, v.input, r.data || {});
    else if (notFound) data = { verified: false, pan_status: 'NOT_FOUND', name_match: null, dob_match: null, name_given: v.input.name, dob_given: v.input.dob };
    else error = {
      code: status === 502 && [2483, 2484, 2485, 2486, 2487].includes(r.data?.status) ? 'PROVIDER_AUTH' : r.data?.code ? String(r.data.code).toUpperCase() : status >= 500 ? 'PROVIDER_ERROR' : 'PAN_CHECK_FAILED',
      message: String(r.data?.message || 'Could not verify the PAN right now. The Income Tax service may be down: try again later.').trim(),
    };
  } else {
    const r = await callApiSetu(APISETU_PAN_PATH, panRequest(v.input));
    // "No record found" is a completed check: billed like any other answer, with verified: false
    const notFound = !r.ok && r.httpStatus === 404 && /record_not_found/i.test(r.data?.error || '');
    ok = r.ok || notFound; status = r.status;
    data = notFound ? { verified: false, pan_status: 'NOT_FOUND', name_match: null, dob_match: null, name_given: v.input.name, dob_given: v.input.dob } : r.ok ? panResult(r.data, v.input) : null;
    if (!ok) error = apisetuErrorOf(r.data, r.httpStatus);
  }
  if (!ok) {
    const record = await Verification.create({ type: 'PAN', status: 'FAILED', reference: maskPan(pan), error, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: PAN check ${maskPan(pan)} failed (${error.code})`);
    return { status, body: { error: { ...error, ...(bal != null && { refunded: true }) } } };
  }
  // A completed check is billed even when the PAN has no record (verified: false)
  const record = await Verification.create({
    type: 'PAN',
    // Verified = the PAN is valid AND neither the name nor the date of birth was reported as different
    status: data.verified && data.name_match !== false && data.dob_match !== false ? 'VERIFIED' : 'NOT_VERIFIED',
    reference: maskPan(pan),
    // Stored with the PAN masked (History); the full PAN is only in this response to the person who ran it
    result: { ...data, ...(data.pan && { pan: maskPan(pan) }), ...(data.details && { details: { ...data.details, ...(data.details.pan && { pan: maskPan(pan) }), ...(data.details.pan_number && { pan_number: maskPan(pan) }) } }) },
    chargedPaise: charge.pricePaise,
    ...meta,
  });
  linkTxn(charge.txn, record);
  return { status: 200, body: { id: String(record._id), ...data } };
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
  return { status: 200, body: { id: String(record._id), verified: linked, masked_aadhaar: masked, masked_pan: maskedPan } };
}

// ---------- Sanctions screening (FinchSCAN: UN, OFAC, UK HMT and global lists) ----------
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
  // ID screening: identity document number (passport, national ID…) and nationality (ISO country codes)
  if (b.id_number != null && b.id_number !== '') {
    const id = String(b.id_number).replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z0-9/-]{3,50}$/.test(id)) return { error: err(400, 'INVALID_ID_NUMBER', 'id_number must be 3 to 50 letters, digits, "-" or "/"') };
    input.id_number = id;
  }
  if (b.nationality != null && b.nationality !== '' && !(Array.isArray(b.nationality) && !b.nationality.length)) {
    const codes = (Array.isArray(b.nationality) ? b.nationality : String(b.nationality).split(/[\s,;]+/)).map((c) => String(c).trim().toUpperCase()).filter(Boolean);
    if (!codes.length || codes.length > 5 || codes.some((c) => !/^[A-Z]{2}$/.test(c))) return { error: err(400, 'INVALID_NATIONALITY', 'nationality must be 2-letter country codes, e.g. "IN" or ["IN", "AE"] (at most 5)') };
    input.nationality = [...new Set(codes)];
  }
  if (b.match_type != null && b.match_type !== '') {
    if (!['exact', 'comprehensive'].includes(b.match_type)) return { error: err(400, 'INVALID_MATCH_TYPE', 'match_type must be "exact" or "comprehensive" (default)') };
    if (b.match_type === 'exact') input.match_type = 'exact';
  }
  if (b.threshold != null && b.threshold !== '') {
    const t = Number(b.threshold);
    if (!Number.isFinite(t) || t < 50 || t > 100) return { error: err(400, 'INVALID_THRESHOLD', 'threshold must be a number from 50 to 100 (default 85; values below 75 are screened at 75)') };
    input.threshold = t;
  }
  return { input };
}

// details = every field the list provider returned for the hit; profile_id = id for the full-profile lookup
const HIT_FIELDS = ['id_match', 'source', 'reference', 'type', 'listed_name', 'matched_name', 'score', 'dob_match', 'dob', 'nationality', 'programme', 'listed_on', 'list_name', 'note', 'profile_id', 'details'];
/** Keeps only the documented fields so nothing unexpected reaches clients. */
export function sanctionsResult(d = {}) {
  const hits = (Array.isArray(d.hits) ? d.hits : []).slice(0, 50)
    .map((h) => Object.fromEntries(HIT_FIELDS.filter((k) => h?.[k] !== undefined).map((k) => [k, h[k]])));
  const result = d.result === 'possible_match' ? 'possible_match' : 'clear';
  // Which lists were checked: { UN: { generated, count }, OFAC: …, EU: … }
  const lists = Object.fromEntries(Object.keys(d.lists || {}).filter((k) => /^[A-Z0-9_]{1,20}$/.test(k) && d.lists[k])
    .map((k) => [k, { generated: d.lists[k].generated ?? null, count: Number.isFinite(d.lists[k].count) ? d.lists[k].count : null }]));
  return { name: d.name, match_type: d.match_type || 'comprehensive', result, hit_count: Number.isInteger(d.hit_count) ? d.hit_count : hits.length, hits, threshold: d.threshold, lists, lists_as_of: d.lists_as_of || null };
}

// ---- FinchSCAN → our sanctions result format (same fields the portal and /v1 API always returned) ----
const asList = (v) => (v == null || v === '' ? [] : Array.isArray(v) ? v.flat().map((x) => (typeof x === 'object' ? x?.name ?? x?.value ?? '' : String(x))).filter(Boolean) : String(v).split(/\s*[,;]\s*/).filter(Boolean));
/** Which list a hit came from, as a short code (UN, OFAC, HMT, EU, C6, PEP…). L = the hit with lower-case keys. */
function finchSource(L) {
  const text = [L.listcode, L.listname, L.category, L.subcategory, ...asList(L.watchlistcategory)].filter(Boolean).join(' ');
  if (/OFAC|SDN/i.test(text)) return 'OFAC';
  if (/\bUN\b|united nations|UNSC/i.test(text)) return 'UN';
  if (/HMT|HM Treasury|OFSI/i.test(text)) return 'HMT';
  if (/\bEU\b|european/i.test(text)) return 'EU';
  if (/\bPEP\b/i.test(text)) return 'PEP';
  return L.listcode ? String(L.listcode).toUpperCase().slice(0, 20) : 'C6';
}
/** FinchSCAN mixes key styles (blacklistid, listCode, hitScore): read any of them without caring about case. */
export const lowerKeys = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.toLowerCase(), v]));
/** Their hitScore may be 0–1 or 0–100: always return 0–100. */
const pct = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n <= 1 ? n * 100 : n) : null; };
/** The hits in one FinchSCAN response: data.hitList when filled, otherwise data itself when it describes a hit. */
function finchRawHits(d) {
  if (Array.isArray(d)) return d;
  if (!d || typeof d !== 'object') return [];
  if (Array.isArray(d.hitList) && d.hitList.length) return d.hitList.map((h) => (h && typeof h === 'object' ? h : { match: String(h) }));
  return d.match || pct(d.hitScore) > 0 ? [d] : [];
}
export function finchHit(h, type, dob) {
  const L = lowerKeys(h);
  const names = asList(L.namelist);
  const hitDob = asList(L.dob);
  const year = dob?.slice(0, 4);
  const dob_match = year && hitDob.length ? hitDob.some((x) => x.includes(year)) : undefined;
  const score = L.score != null && L.score !== '' ? Math.round(Number(L.score)) : pct(L.hitscore);
  return {
    source: finchSource(L),
    reference: String(L.entitynumber || L.uid || L.hitcode || L.blacklistid || ''),
    type: L.isindividual === false || /^false$/i.test(String(L.isindividual ?? '')) ? 'entity' : L.isindividual != null ? 'individual' : type,
    listed_name: L.fullname || names[0] || L.match || L.searchname || '',
    matched_name: L.match || L.fullname || names[0] || '',
    score: Number.isFinite(score) ? score : null,
    ...(dob_match !== undefined && { dob_match }),
    dob: hitDob,
    nationality: asList(L.nationality),
    programme: L.subcategory || L.category || null,
    listed_on: L.listedon || L.listed_on || null,
    list_name: L.listname || null,
    note: typeof L.message === 'string' ? L.message.trim() || null : null,
    // id used to fetch the hit's full profile (relatives, addresses, sanctions, evidence…) on demand
    profile_id: String(L.blacklistid ?? L.uid ?? L.entitynumber ?? L.hitcode ?? '') || null,
    // keep everything else the provider sent
    details: cleanFinch(h) || null,
  };
}

/**
 * Screens input.name with FinchSCAN. Person and company are separate searches there, so when
 * no type is given both are run. Returns { ok, status, data } where data is our sanctions result
 * (or { error } on failure).
 */
async function screenWithFinch(input) {
  const threshold = Math.max(FINCH_MIN_THRESHOLD, input.threshold ?? 85);
  const listIds = finchListIds();
  const types = input.type ? [input.type] : ['individual', 'entity'];
  const fullDob = input.dob?.length === 10 ? input.dob : null; // a year alone can't be sent; it is still used to rule hits out
  const calls = await Promise.all(types.map((type) => callFinch(FINCHSCAN_SCREEN_PATH, {
    customerType: type === 'entity' ? 0 : 1,
    matchType: input.match_type === 'exact' ? 1 : 0, // 1 = exact name only, 0 = comprehensive (spelling variants)
    fullname: input.name,
    ...(fullDob && type === 'individual' && { dob: fullDob }),
    ...(input.id_number && { identificationNumber: input.id_number }),
    ...(input.nationality && { nationality: input.nationality }),
    gender: 4,
    matchThreshold: threshold,
    excludeDeceasedPerson: false,
    selectedLists: listIds,
    language: 'english',
  })));
  const bad = calls.find((c) => !c.ok);
  if (bad) return { ok: false, status: bad.status, data: { error: finchErrorOf(bad.data, bad.status) } };

  const seen = new Set();
  let hits = calls.flatMap((c, i) => finchRawHits(c.data?.data).map((h) => finchHit(h, types[i], input.dob)))
    .filter((h) => h.dob_match !== false) // a different birth year rules the hit out
    .filter((h) => { const k = `${h.source}|${h.reference}|${h.listed_name}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  hits = hits.slice(0, 50);
  // Photos: download now and keep them with the check (the provider's links may expire or need our key)
  await Promise.all(hits.slice(0, 10).map((h) => inlineImages(h.details)));
  const now = new Date().toISOString();
  return {
    ok: true, status: 200,
    data: {
      name: input.name, match_type: input.match_type || 'comprehensive', result: hits.length ? 'possible_match' : 'clear', hit_count: hits.length, hits, threshold,
      lists: Object.fromEntries(listIds.map((id) => [FINCH_LISTS[id], { generated: null, count: null }])),
      lists_as_of: now,
    },
  };
}

/** Screens a name against sanctions lists. Billed per completed screening (clear or possible match). */
export async function screenSanctions(body, meta) {
  const { input, error } = validateSanctions(body);
  if (error) return error;

  const charge = await chargeForCheck(meta.createdBy, 'SANCTIONS', `Sanctions screening: ${input.name.slice(0, 60)}`);
  if (charge.error) return charge.error;

  const { ok, status, data } = await screenWithFinch(input);
  if (!ok) {
    const e = data.error;
    const record = await Verification.create({ type: 'SANCTIONS', status: 'FAILED', reference: input.name, inputName: input.name, error: { code: e.code, message: e.message }, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: sanctions screening "${input.name.slice(0, 60)}" failed (${e.code})`);
    return { status, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }
  const result = { ...sanctionsResult(data), query: input };
  const record = await Verification.create({
    type: 'SANCTIONS', status: result.result === 'clear' ? 'VERIFIED' : 'NOT_VERIFIED', reference: input.id_number ? `${input.name} (ID ${input.id_number})` : input.name, inputName: input.name,
    result, chargedPaise: charge.pricePaise, ...meta,
  });
  linkTxn(charge.txn, record);
  const { query: _q, ...out } = result;
  return { status: 200, body: { id: String(record._id), ...out } };
}

// ---------- CIBIL credit report (score + summary + report link) ----------
export const GENDERS = ['male', 'female', 'other'];
/** Validates { fullname, pan, mobile, gender }. Gender is optional unless requireGender. Returns { input } or { error }. */
export function validateCibil(b = {}, { requireGender = false } = {}) {
  const fullname = String(b.fullname ?? b.name ?? '').replace(/\s+/g, ' ').trim();
  const pan = String(b.pan ?? '').trim().toUpperCase();
  const gender = String(b.gender ?? '').trim().toLowerCase() || null;
  const mobile = String(b.mobile ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  if (fullname.length < 2 || fullname.length > 100 || !/^[A-Za-z][A-Za-z .'-]*$/.test(fullname)) return { error: err(400, 'INVALID_NAME', 'fullname must be 2 to 100 letters, as on the PAN card') };
  if (!PAN_RE.test(pan)) return { error: err(400, 'INVALID_PAN', 'PAN must be 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F)') };
  if (requireGender && !gender) return { error: err(400, 'INVALID_GENDER', 'gender is required: "male", "female" or "other"') };
  if (gender && !GENDERS.includes(gender)) return { error: err(400, 'INVALID_GENDER', 'gender, if given, must be "male", "female" or "other"') };
  if (!MOBILE_RE.test(mobile)) return { error: err(400, 'INVALID_MOBILE', 'mobile must be a 10-digit Indian mobile number') };
  return { input: { fullname, pan, gender, mobile } };
}

/** The score as a number, or null when the bureau has no score (no credit history). */
const scoreOf = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 300 && n <= 900 ? n : null; };
// Bureau lists come as arrays, as { "1": {...}, "2": {...} } objects, or as a single object
const list = (v) => {
  if (Array.isArray(v)) return v;
  if (!v || typeof v !== 'object') return [];
  const keys = Object.keys(v);
  return keys.length && keys.every((k) => /^\d+$/.test(k)) ? keys.sort((a, b) => a - b).map((k) => v[k]) : [v];
};
// CIBIL state codes
const STATES = { '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram', 16: 'Tripura', 17: 'Meghalaya', 18: 'Assam', 19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh', 24: 'Gujarat', 25: 'Daman & Diu', 26: 'Dadra & Nagar Haveli', 27: 'Maharashtra', 28: 'Andhra Pradesh', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala', 33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman & Nicobar', 36: 'Telangana', 37: 'Andhra Pradesh', 38: 'Ladakh' };
const stateName = (c) => { const k = String(c || '').trim(); return STATES[k.padStart(2, '0')] || STATES[Number(k)] || k || null; };
/** Masks an ID number, keeping the last 4 characters (PAN keeps its usual ABCXXXX34F form). */
const maskId = (type, id) => {
  const v = String(id || '').trim();
  if (!v) return null;
  if (PAN_RE.test(v.toUpperCase())) return maskPan(v.toUpperCase());
  return v.length <= 4 ? v : 'X'.repeat(v.length - 4) + v.slice(-4);
};
const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const desc = (v) => (v && typeof v === 'object' ? v.description || '' : String(v || '')).trim() || null;
const day = (v) => (String(v || '').match(/^\d{4}-\d{2}-\d{2}/) || [null])[0];
// CIBIL account type codes (the bureau sends only the code)
const ACCOUNT_TYPES = { '01': 'Auto loan', '02': 'Housing loan', '03': 'Property loan', '04': 'Loan against shares', '05': 'Personal loan', '06': 'Consumer loan', '07': 'Gold loan', '08': 'Education loan', '09': 'Loan to professional', '10': 'Credit card', '13': 'Two-wheeler loan', '15': 'Loan against FD', '17': 'Commercial vehicle loan', '31': 'Secured credit card', '32': 'Used car loan', '35': 'Corporate credit card', '36': 'Kisan credit card', '51': 'Business loan', '61': 'Business loan (small business)', '69': 'Short-term personal loan', '70': 'Priority sector gold loan' };

/** Turns the bureau's TrueLink report into the fields we show and store. */
export function parseCibilV11(d = {}) {
  const asset = d.Asset || {};
  const t = asset.TrueLinkCreditReport || {};
  const b = list(t.Borrower)[0] || {};
  const cs = list(b.CreditScore)[0] || {};
  const nm = list(b.BorrowerName)[0]?.Name || {};
  const sum = d.CreditSummaryData || asset.CreditSummaryData || {};
  const factors = Object.values(cs.CreditScoreFactor || {})
    .flatMap((f) => Object.values(f?.FactorText || {}))
    .map((x) => String(x).replace(/^\s*(explain|factor):\s*/i, '').trim()).filter(Boolean);
  const uniqueFactors = [...new Set(factors)].slice(0, 5);
  const accounts = list(t.TradeLinePartition).map((p) => {
    const tl = list(p.Tradeline)[0] || {};
    const g = tl.GrantedTrade || {};
    const code = String(p.accountTypeSymbol || g.AccountType?.symbol || '').padStart(2, '0');
    const pos = (v) => { const n = num(v); return n != null && n >= 0 ? n : null; };
    // Worst days-past-due in the payment history (0 = always paid on time)
    const dpd = Object.values(g.PayStatusHistory?.MonthlyPayStatus || {}).map((m) => Number(m?.status)).filter(Number.isFinite);
    return {
      lender: tl.creditorName || null, type: p.accountTypeDescription || desc(g.AccountType) || ACCOUNT_TYPES[code] || null,
      status: desc(tl.OpenClosed) || desc(tl.AccountCondition), opened: day(tl.dateOpened), reported: day(tl.dateReported),
      balance: pos(tl.currentBalance), overdue: pos(g.amountPastDue), limit: pos(g.CreditLimit) ?? pos(tl.highBalance),
      emi: pos(g.EMIAmount), worst_dpd: dpd.length ? Math.max(...dpd) : null,
    };
  }).slice(0, 50);
  const birth = list(b.Birth)[0] || {};
  const bd = birth.BirthDate || {};
  const dob = day(birth.date) || (bd.year && bd.month && bd.day ? `${bd.year}-${String(bd.month).padStart(2, '0')}-${String(bd.day).padStart(2, '0')}` : null);
  const addresses = list(b.BorrowerAddress).map((a) => {
    const c = a.CreditAddress || {};
    return { address: String(c.StreetAddress || '').replace(/\s+/g, ' ').trim() || null, city: c.City || null, state: stateName(c.Region), pincode: c.PostalCode || null, reported: day(a.dateReported) };
  }).filter((a) => a.address || a.pincode).slice(0, 10);
  const phones = list(b.BorrowerTelephone).map((t) => ({ number: t.PhoneNumber?.Number || null, type: desc(t.PhoneType) })).filter((t) => t.number).slice(0, 10);
  const emails = [...new Set(list(b.EmailAddress).map((e) => String(e.Email || '').trim().toLowerCase()).filter(Boolean))].slice(0, 5);
  const ID_NAMES = { TaxId: 'PAN', PassportId: 'Passport', VoterId: 'Voter ID', DriverLicense: 'Driving licence', RationCard: 'Ration card', UID: 'Aadhaar', SocialId: 'Social ID' };
  const ids = list(b.IdentifierPartition?.Identifier ?? b.IdentifierPartition).map((i) => ({ type: ID_NAMES[i.ID?.IdentifierName] || i.ID?.IdentifierName || null, number: maskId(i.ID?.IdentifierName, i.ID?.Id) })).filter((i) => i.number).slice(0, 10);
  const emp = list(b.Employer)[0];
  const employer = emp && (emp.name || desc(emp.OccupationCode)) ? { name: emp.name || null, occupation: desc(emp.OccupationCode) } : null;
  return {
    name: [nm.Forename, nm.Surname].filter(Boolean).join(' ').trim() || null,
    gender: b.Gender || null,
    dob, age: num(birth.age),
    addresses, phones, emails, ids, employer,
    credit_score: scoreOf(cs.riskScore),
    no_score_reason: desc(cs.NoScoreReason),
    summary: {
      on_time_payments_pct: num(sum.OnTimePaymentHistory), credit_card_utilization_pct: num(sum.CreditCardUtilization),
      credit_mix: num(sum.CreditMix), enquiries: num(sum.Inquires), oldest_account: num(sum.OldestCreditAccountPeriod),
    },
    score_factors: uniqueFactors,
    accounts,
    enquiry_count: list(t.InquiryPartition).length,
    report_url: /^https:\/\//.test(d.htmlLink || '') ? d.htmlLink : null,
    report_expires: asset.ExpirationDate || null,
  };
}

/** Fetches a CIBIL report. Billed per report returned; refunded if the bureau call fails. */
const needsGender = (url) => /\/api\/v4\//.test(url);

export async function cibilReport(body, meta) {
  const url = CIBIL_REPORT_URL();
  const { input, error } = validateCibil(body, { requireGender: needsGender(url) });
  if (error) return error;
  if (DUMMY_PANS[input.pan]) return testDataOnLive('PAN', input.pan);

  const label = `CIBIL report ${maskPan(input.pan)}`;
  const charge = await chargeForCheck(meta.createdBy, 'CIBIL', label);
  if (charge.error) return charge.error;

  const common = { type: 'CIBIL', reference: maskPan(input.pan), inputName: input.fullname, contact: `XXXXXX${input.mobile.slice(-4)}` };
  const req = { fullname: input.fullname, mobile: input.mobile, pan: input.pan, ...(needsGender(url) && { gender: input.gender }) };
  const { ok, status, data } = await callBev(url, req);
  if (!ok) return cibilFailed({ status, data, common, charge, label, meta });

  // Bureau (TrueLink) format; falls back to the flat { credit_score, name } format
  const raw = data.data || {};
  const p = raw.Asset ? parseCibilV11(raw) : { ...parseCibilV11({}), name: raw.name || null, gender: raw.gender || null, credit_score: scoreOf(raw.credit_score), summary: null, report_url: null };
  const result = { ...p, gender: p.gender || input.gender, pan: maskPan(input.pan), mobile: `XXXXXX${input.mobile.slice(-4)}`, has_pdf: false };
  const record = await Verification.create({ ...common, status: result.credit_score != null ? 'VERIFIED' : 'NOT_VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
  linkTxn(charge.txn, record);

  // The bureau also returns a PDF link (top-level pdfUrl). Store the PDF ourselves, as the link expires.
  const pdfLink = [data.pdfUrl, raw.pdfUrl, raw.credit_report_link].find((u) => typeof u === 'string' && /^https:\/\//.test(u));
  if (pdfLink) {
    const pdf = await downloadPdf(pdfLink).catch(() => null);
    if (pdf) {
      await ReportFile.create({ verificationId: record._id, owner: meta.createdBy, filename: `CIBIL-${maskPan(input.pan)}.pdf`, data: pdf });
      result.has_pdf = true;
      await Verification.updateOne({ _id: record._id }, { 'result.has_pdf': true });
    } else {
      console.warn('[cibil] report returned but the PDF could not be downloaded', String(record._id));
    }
  }
  return { status: 200, body: { id: String(record._id), ...result } };
}

/** Records a failed bureau call and refunds the client. */
async function cibilFailed({ status, data, common, charge, label, meta }) {
  const e = { code: data?.code || (status === 502 ? 'PROVIDER_AUTH' : 'REPORT_FAILED'), message: String(data?.message || 'Could not fetch the credit report').trim() };
  // Don't show clients our own account/credential problems in detail
  if (e.code === 'PROVIDER_AUTH' || /plan not set|contact to support/i.test(e.message)) e.message = 'Credit report service is temporarily unavailable. Please try again later.';
  const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
  linkTxn(charge.txn, record);
  const bal = await refundCheck(charge.txn, `Refund: ${label} failed (${e.code})`);
  return { status: status === 422 ? 422 : status, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
}

/** CIBIL report as a PDF (+ score). Billed per report; refunded if the bureau call fails. The PDF is stored, as the bureau's link expires. */
export async function cibilPdfReport(body, meta) {
  const { input, error } = validateCibil(body, { requireGender: true });
  if (error) return error;
  if (DUMMY_PANS[input.pan]) return testDataOnLive('PAN', input.pan);

  const label = `CIBIL PDF report ${maskPan(input.pan)}`;
  const charge = await chargeForCheck(meta.createdBy, 'CIBIL_PDF', label);
  if (charge.error) return charge.error;

  const common = { type: 'CIBIL_PDF', reference: maskPan(input.pan), inputName: input.fullname, contact: `XXXXXX${input.mobile.slice(-4)}` };
  const { ok, status, data } = await callBev(CIBIL_PDF_URL(), input);
  if (!ok) return cibilFailed({ status, data, common, charge, label, meta });

  const d = data.data || {};
  const result = {
    name: d.name || null, gender: d.gender || input.gender, pan: maskPan(input.pan), mobile: `XXXXXX${input.mobile.slice(-4)}`,
    credit_score: scoreOf(d.credit_score), has_pdf: false,
  };
  const record = await Verification.create({ ...common, status: result.credit_score != null ? 'VERIFIED' : 'NOT_VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
  linkTxn(charge.txn, record);
  const pdf = await downloadPdf(d.credit_report_link);
  if (pdf) {
    await ReportFile.create({ verificationId: record._id, owner: meta.createdBy, filename: `CIBIL-${maskPan(input.pan)}.pdf`, data: pdf });
    result.has_pdf = true;
    await Verification.updateOne({ _id: record._id }, { 'result.has_pdf': true });
  } else if (d.credit_report_link) {
    console.warn('[cibil-pdf] report returned but the PDF could not be downloaded', String(record._id));
  }
  return { status: 200, body: { id: String(record._id), ...result } };
}

// ---------- GST verification (Eko) ----------
// GSTIN: 2-digit state code, the business PAN, entity number (1-9/A-Z), 'Z', check character
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function validateGst(b = {}) {
  const gstin = String(b.gstin ?? '').replace(/\s+/g, '').toUpperCase();
  if (!GSTIN_RE.test(gstin)) return { error: err(400, 'INVALID_GSTIN', 'gstin must be 15 characters, e.g. 29ABCDE1234F1Z5') };
  const businessName = String(b.business_name ?? '').replace(/\s+/g, ' ').trim();
  if (businessName.length < 2 || businessName.length > 100) return { error: err(400, 'INVALID_BUSINESS_NAME', 'business_name must be 2 to 100 characters (the business name you expect for this GSTIN)') };
  return { input: { gstin, business_name: businessName } };
}

const text = (v) => (v == null || v === '' ? null : String(v).trim() || null);
const isActive = (s) => /^active$/i.test(String(s || '').trim());

/** Eko's GSTIN response → the fields we return to clients (same shape in test mode). */
export function gstResult(raw = {}, input) {
  // Production sends some keys in upper case (GSTIN): read every field case-insensitively
  const d = Object.fromEntries(Object.entries(raw || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const legal = text(d.legal_name_of_business ?? d.legal_name);
  const trade = text(d.trade_name_of_business ?? d.trade_name);
  const sp = Object.fromEntries(Object.entries(d.principal_place_split_address || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const norm = (v) => String(v || '').toLowerCase().replace(/&/g, ' and ').replace(/\bpvt\b\.?/g, 'private').replace(/\bltd\b\.?/g, 'limited').replace(/\bco\b\.?/g, 'company').replace(/\bm\/s\.?\s*/g, '');
  const nameScores = [nameMatch(norm(input.business_name), norm(legal)), nameMatch(norm(input.business_name), norm(trade))];
  return {
    gstin: text(d.gstin) || input.gstin,
    valid: d.valid !== false,
    gst_status: text(d.gst_in_status ?? d.status),
    active: isActive(d.gst_in_status ?? d.status),
    legal_name: legal,
    trade_name: trade,
    business_name_entered: input.business_name,
    name_match: nameScores.includes('match') ? 'match' : nameScores.includes('partial') ? 'partial' : nameScores.includes('mismatch') ? 'mismatch' : null,
    pan: input.gstin.slice(2, 12),
    state: stateName(input.gstin.slice(0, 2)),
    taxpayer_type: text(d.taxpayer_type),
    constitution_of_business: text(d.constitution_of_business),
    date_of_registration: text(d.date_of_registration),
    last_update_date: text(d.last_update_date),
    cancellation_date: text(d.cancellation_date),
    nature_of_business_activities: String(d.nature_of_business_activities || '').split(',').map((s) => s.trim()).filter(Boolean),
    state_jurisdiction: text(d.state_jurisdiction),
    center_jurisdiction: text(d.center_jurisdiction),
    principal_address: text(d.principal_place_address),
    principal_address_parts: {
      flat_number: text(sp.flat_number), building_name: text(sp.building_name), street: text(sp.street), location: text(sp.location),
      city: text(sp.city), district: text(sp.district), state: text(sp.state), pincode: text(sp.pincode),
    },
    additional_addresses: Array.isArray(d.additional_address_array) ? d.additional_address_array : [],
  };
}

/** Eko answers "GSTIN not found" as a business error: treat it as a completed lookup with no record. */
const gstNotFound = (data) => /not\s*found|does\s*not\s*exist|no\s*record|invalid\s*gstin/i.test(String(data?.message || data?.data?.message || ''));

// A GSTIN that is not on record is a completed check, so it is charged (only errors are refunded)
async function gstNotFoundResult({ common, charge, input, meta }) {
  const message = 'GSTIN not found in government records';
  const record = await Verification.create({ ...common, status: 'NOT_VERIFIED', result: { gstin: input.gstin, valid: false, found: false, business_name_entered: input.business_name, message }, chargedPaise: charge.pricePaise, ...meta });
  linkTxn(charge.txn, record);
  return { status: 200, body: { id: String(record._id), gstin: input.gstin, valid: false, found: false, message } };
}

export async function verifyGst(body, meta) {
  const { input, error } = validateGst(body);
  if (error) return error;
  if (DUMMY_GSTINS[input.gstin]) return testDataOnLive('GSTIN', input.gstin);

  const label = `GST check ${input.gstin}`;
  const charge = await chargeForCheck(meta.createdBy, 'GST', label);
  if (charge.error) return charge.error;

  const common = { type: 'GST', reference: input.gstin, inputName: input.business_name };
  const { ok, status, data } = await callEko(EKO_GSTIN_PATH(), input);

  if (!ok && status === 422 && gstNotFound(data)) return gstNotFoundResult({ common, charge, label, input, meta });
  if (!ok) {
    const bad = data?.invalid_params && Object.entries(data.invalid_params).map(([k, v]) => `${k}: ${v}`).join('; ');
    const e = {
      code: data?.code || (status === 502 && [2483, 2484, 2485, 2486, 2487].includes(data?.status) ? 'PROVIDER_AUTH' : status >= 500 ? 'PROVIDER_ERROR' : 'GST_CHECK_FAILED'),
      message: String(bad || data?.message || 'Could not verify the GSTIN').trim(),
    };
    const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} failed (${e.code})`);
    return { status: status === 422 ? 422 : status, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }

  const result = { ...gstResult(data.data || {}, input), found: true };
  if (!result.legal_name && !result.trade_name && !result.gst_status) {
    // Production answers an unknown GSTIN with status 0 and an empty record ({ GSTIN, tid })
    return gstNotFoundResult({ common, charge, label, input, meta });
  }
  const record = await Verification.create({ ...common, status: result.valid && result.active ? 'VERIFIED' : 'NOT_VERIFIED', result: { ...result, name: result.legal_name }, chargedPaise: charge.pricePaise, ...meta });
  linkTxn(charge.txn, record);
  return { status: 200, body: { id: String(record._id), ...result } };
}

// ---------- Bank account verification (Eko penny drop: ₹1 is sent to the account) ----------
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const BANK_ACCOUNT_RE = /^[0-9A-Z]{6,20}$/;
// Bank account numbers are shown and stored in full (the client's own data, by the admin's choice). Kept for reference.
export const maskAccount = (a) => `${'X'.repeat(Math.max(0, String(a).length - 4))}${String(a).slice(-4)}`;
const EKO_BANK_PATH = () => process.env.EKO_BANK_PATH || '/v3/tools/kyc/bank-account/sync';

export function validateBank(b = {}) {
  const account = String(b.account_number ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (!BANK_ACCOUNT_RE.test(account)) return { error: err(400, 'INVALID_ACCOUNT_NUMBER', 'account_number must be 6 to 20 digits (letters allowed for a few banks)') };
  const ifsc = String(b.ifsc ?? '').replace(/\s+/g, '').toUpperCase();
  if (!IFSC_RE.test(ifsc)) return { error: err(400, 'INVALID_IFSC', 'ifsc must be 11 characters: 4 letters, 0, then 6 letters or digits (e.g. HDFC0001234)') };
  const name = String(b.name ?? '').replace(/\s+/g, ' ').trim();
  if (name && (name.length < 2 || name.length > 100)) return { error: err(400, 'INVALID_NAME', 'name must be 2 to 100 characters, or left out') };
  return { input: { account, ifsc, ...(name && { name }) } };
}

const holderName = (v) => String(v || '').toLowerCase().replace(/\b(mr|mrs|ms|miss|master|dr|shri|smt|m\/s)\b\.?/g, ' ');

/** Eko's penny-drop response → what we return to clients (same shape in test mode). */
export function bankResult(raw = {}, input) {
  const d = Object.fromEntries(Object.entries(raw || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const holder = text(d.name_at_bank ?? d.verified_beneficiary_name);
  const status = text(d.account_status);
  return {
    account_number: input.account,
    ifsc: input.ifsc,
    valid: /^valid$/i.test(status || '') || /ACCOUNT_IS_VALID/i.test(String(d.account_status_code || '')),
    account_status: status,
    account_status_code: text(d.account_status_code),
    name_at_bank: holder,
    name_entered: input.name || null,
    name_match: input.name ? nameMatch(holderName(input.name), holderName(holder)) : null,
    bank_name: text(d.bank_name),
    branch: text(d.branch),
    city: text(d.city),
    micr: text(d.micr),
    reference_id: text(d.reference_id),
  };
}

/**
 * One penny drop through Eko's single (sync) route, without charging: used to re-check bulk rows that the bulk route
 * rejected. Returns { status: 'VERIFIED' | 'NOT_VERIFIED', result } for a real bank answer, or { status: 'FAILED', reason }.
 */
export async function bankSyncCheck(input) {
  const { ok, status, data } = await callEko(EKO_BANK_PATH(), { bank_account: input.account, ifsc: input.ifsc });
  if (!ok && status === 422 && bankAccountInvalid(data)) {
    return { status: 'NOT_VERIFIED', result: { valid: false, account_status: 'INVALID', reason: String(data?.message || 'The bank reported this account as invalid').trim() } };
  }
  const st = `${data?.data?.account_status || ''} ${data?.data?.account_status_code || ''}`;
  if (!ok || (!/ACCOUNT_IS_VALID/i.test(st) && /REJECT|FAIL|ERROR|TIMEOUT|UNAVAILABLE|NOT_PROCESSED|CANCEL/i.test(st))) {
    return { status: 'FAILED', reason: String(data?.message || 'The bank could not verify this account right now. Try again later.').trim() };
  }
  const { account_number: _a, ifsc: _i, name_entered: _n, ...result } = withBranch(bankResult(data.data || {}, input), await lookupIfsc(input.ifsc));
  if (!result.valid) result.reason = String(data?.message || result.account_status || 'The bank reported this account as invalid');
  return { status: result.valid ? 'VERIFIED' : 'NOT_VERIFIED', result };
}

// Eko's answer when the account itself is bad (rather than the bank or the network)
const bankAccountInvalid = (data) => /invalid|not\s*exist|no\s*such|closed|frozen|blocked|dormant|inactive|not\s*found/i.test(`${data?.code || ''} ${data?.message || ''}`);

export async function verifyBank(body, meta) {
  const { input, error } = validateBank(body);
  if (error) return error;
  if (DUMMY_BANK_ACCOUNTS[input.account]) return testDataOnLive('bank account', input.account);
  // IMPS only looks at the bank code, so a wrong branch IFSC would still pass: refuse IFSCs that do not exist (not charged)
  const branchInfo = await lookupIfsc(input.ifsc);
  if (branchInfo && !branchInfo.found) return err(400, 'IFSC_NOT_FOUND', ifscNotFoundMessage(input.ifsc));

  const label = `Bank account check ${input.account} ${input.ifsc}`;
  const charge = await chargeForCheck(meta.createdBy, 'BANK', label);
  if (charge.error) return charge.error;

  const common = { type: 'BANK', reference: `${input.account} · ${input.ifsc}`, inputName: input.name };
  const { ok, status, data } = await callEko(EKO_BANK_PATH(), { bank_account: input.account, ifsc: input.ifsc });

  if (!ok && status === 422 && bankAccountInvalid(data)) {
    // An invalid account is a completed check, so it is charged; only errors (below) are refunded
    const reason = String(data?.message || 'The bank reported this account as invalid').trim();
    const result = { account_number: input.account, ifsc: input.ifsc, valid: false, account_status: 'INVALID', reason, name_entered: input.name || null };
    const record = await Verification.create({ ...common, status: 'NOT_VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
    linkTxn(charge.txn, record);
    return { status: 200, body: { id: String(record._id), ...result } };
  }
  if (!ok) {
    const imps = /imps/i.test(`${data?.code || ''} ${data?.message || ''}`);
    const e = {
      code: status === 502 && [2483, 2484, 2485, 2486, 2487].includes(data?.status) ? 'PROVIDER_AUTH' : imps ? 'BANK_UNREACHABLE' : data?.code ? String(data.code).toUpperCase() : status >= 500 ? 'PROVIDER_ERROR' : 'BANK_CHECK_FAILED',
      message: imps
        ? 'The bank could not be reached over IMPS. Check the IFSC; if it is right, the bank may not support IMPS verification or may be down: try again later.'
        : String(data?.message || 'Could not verify the bank account').trim(),
    };
    const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} failed (${e.code})`);
    return { status: status === 422 ? 422 : status, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }

  // REJECTED / FAILED from the provider (no ₹1 was sent) is an error, not an invalid account: record it as failed and refund
  const st = `${data.data?.account_status || ''} ${data.data?.account_status_code || ''}`;
  if (!/ACCOUNT_IS_VALID/i.test(st) && /REJECT|FAIL|ERROR|TIMEOUT|UNAVAILABLE|NOT_PROCESSED|CANCEL/i.test(st)) {
    const e = { code: 'BANK_CHECK_REJECTED', message: /REJECT/i.test(st)
      ? 'The verification service rejected this check before it reached the bank (this can happen when the same account is checked many times in a short period). Try again later.'
      : 'The bank could not verify this account right now. Try again later.' };
    const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} failed (${e.code})`);
    return { status: 422, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }
  const result = { ...withBranch(bankResult(data.data || {}, input), branchInfo), tid: text(data.data?.tid) };
  const record = await Verification.create({ ...common, status: result.valid ? 'VERIFIED' : 'NOT_VERIFIED', result: { ...result, name: result.name_at_bank }, chargedPaise: charge.pricePaise, ...meta });
  linkTxn(charge.txn, record);
  const { tid: _tid, ...out } = result;
  return { status: 200, body: { id: String(record._id), ...out } };
}

// ---------- Driving licence verification (Eko) ----------
export const DL_RE = /^[A-Z]{2}[0-9A-Z]{8,18}$/;
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const maskDl = (n) => `${String(n).slice(0, 4)}${'X'.repeat(Math.max(0, String(n).length - 8))}${String(n).slice(-4)}`;
const EKO_DL_PATH = () => process.env.EKO_DL_PATH || '/v3/tools/kyc/driving-license';

export function validateDl(b = {}) {
  const dl = String(b.dl_number ?? '').replace(/[\s/-]/g, '').toUpperCase();
  if (!DL_RE.test(dl)) return { error: err(400, 'INVALID_DL_NUMBER', 'dl_number must start with the 2-letter state code, e.g. KA0120190001234 (spaces and dashes are ignored)') };
  const dob = String(b.dob ?? '').trim();
  const t = ISO_DAY_RE.test(dob) ? Date.parse(`${dob}T00:00:00Z`) : NaN;
  const age = (Date.now() - t) / (365.25 * 864e5);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== dob || age < 16 || age > 110) return { error: err(400, 'INVALID_DOB', 'dob must be the date of birth as YYYY-MM-DD, e.g. 1994-08-05') };
  return { input: { dl_number: dl, dob } };
}

/** Eko's licence response → what we return to clients (same shape in test mode). photo_base64 is returned once and never stored. */
export function dlResult(data = {}, input) {
  const det = data.details_of_driving_licence || {};
  const v = data.dl_validity || {};
  const range = (r) => (r && (r.from || r.to) ? { from: text(r.from), to: text(r.to) } : null);
  const status = text(det.status ?? data.status);
  const addresses = (Array.isArray(det.address_list) ? det.address_list : [])
    .map((a) => ({ type: text(a?.type), address: text(a?.complete_address ?? a?.address) }))
    .filter((a) => a.address);
  if (!addresses.length && text(det.address)) addresses.push({ type: null, address: text(det.address) });
  return {
    dl_number: input.dl_number,
    dob: input.dob,
    found: !!text(det.name),
    status,
    active: /^active$/i.test(status || ''),
    name: text(det.name),
    father_or_husband_name: text(det.father_or_husband_name),
    date_of_issue: text(det.date_of_issue),
    date_of_last_transaction: text(det.date_of_last_transaction),
    last_transacted_at: text(det.last_transacted_at),
    addresses,
    vehicle_classes: (Array.isArray(det.cov_details) ? det.cov_details : []).map((c) => ({ cov: text(c?.cov), issue_date: text(c?.issue_date) })).filter((c) => c.cov),
    validity: {
      non_transport: range(v.non_transport),
      transport: range(v.transport),
      hazardous_valid_till: text(v.hazardous_valid_till),
      hill_valid_till: text(v.hill_valid_till),
    },
    badge_details: (Array.isArray(data.badge_details) ? data.badge_details : []).map((b) => ({ badge_no: text(b?.badge_no), badge_issue_date: text(b?.badge_issue_date), class_of_vehicle: Array.isArray(b?.class_of_vehicle) ? b.class_of_vehicle : [] })),
    photo_base64: typeof det.photo === 'string' && det.photo.length > 100 ? det.photo.replace(/^data:image\/\w+;base64,/, '') : null,
  };
}

export async function verifyDl(body, meta) {
  const { input, error } = validateDl(body);
  if (error) return error;
  if (input.dl_number in DUMMY_DLS) return testDataOnLive('driving licence', input.dl_number);

  const label = `Driving licence check ${maskDl(input.dl_number)}`;
  const charge = await chargeForCheck(meta.createdBy, 'DL', label);
  if (charge.error) return charge.error;

  const common = { type: 'DL', reference: maskDl(input.dl_number) };
  const { ok, status, data } = await callEko(EKO_DL_PATH(), input);
  const notFound = async (message) => {
    // Not found is a completed check, so it is charged (only errors are refunded)
    const result = { dl_number: maskDl(input.dl_number), found: false, active: false, status: 'NOT_FOUND', message };
    const record = await Verification.create({ ...common, status: 'NOT_VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
    linkTxn(charge.txn, record);
    return { status: 200, body: { id: String(record._id), ...result, dl_number: input.dl_number } };
  };

  if (!ok && status === 422 && /not\s*found|no\s*record|mismatch|invalid/i.test(`${data?.code || ''} ${data?.message || ''}`)) {
    return notFound(String(data?.message || 'Licence not found, or the date of birth does not match').trim());
  }
  if (!ok) {
    const e = {
      code: status === 502 && [2483, 2484, 2485, 2486, 2487].includes(data?.status) ? 'PROVIDER_AUTH' : data?.code ? String(data.code).toUpperCase() : status >= 500 ? 'PROVIDER_ERROR' : 'DL_CHECK_FAILED',
      message: String(data?.message || 'Could not verify the driving licence. The transport department service may be down: try again later.').trim(),
    };
    const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} failed (${e.code})`);
    return { status: status === 422 ? 422 : status, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }

  const result = dlResult(data.data || {}, input);
  // Production answers an unknown licence (or a wrong date of birth) with status 0, data.status INVALID and every field null
  if (!result.found) return notFound('Licence not found, or the date of birth does not match the transport department records');
  const { photo_base64: photo, ...stored } = result;
  const record = await Verification.create({ ...common, status: result.active ? 'VERIFIED' : 'NOT_VERIFIED', inputName: result.name, result: { ...stored, dl_number: maskDl(input.dl_number), has_photo: !!photo }, chargedPaise: charge.pricePaise, ...meta });
  linkTxn(charge.txn, record);
  return { status: 200, body: { id: String(record._id), ...result } };
}

// ---------- Voter ID (EPIC) verification (Eko) ----------
export const EPIC_RE = /^[A-Z0-9/]{6,20}$/;
const EKO_VOTER_PATH = () => process.env.EKO_VOTER_PATH || '/v3/tools/kyc/voter-id';

export function validateVoter(b = {}) {
  const epic = String(b.epic_number ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (!EPIC_RE.test(epic) || !/[A-Z]/.test(epic) || !/[0-9]/.test(epic)) return { error: err(400, 'INVALID_EPIC_NUMBER', 'epic_number must be the Voter ID (EPIC) number, usually 3 letters and 7 digits, e.g. ABC1234567') };
  const name = String(b.name ?? '').replace(/\s+/g, ' ').trim();
  if (name && (name.length < 2 || name.length > 100)) return { error: err(400, 'INVALID_NAME', 'name must be 2 to 100 characters, or left out') };
  return { input: { epic_number: epic, ...(name && { name }) } };
}

const first = (v) => { let x = v; while (Array.isArray(x)) [x] = x; return text(x); };

/** Eko's voter record → what we return to clients (same shape in test mode). */
export function voterResult(d = {}, input) {
  const sp = d.split_address || {};
  const name = text(d.name);
  return {
    epic_number: text(d.epic_number) || input.epic_number,
    found: !!name,
    name,
    name_in_regional_lang: text(d.name_in_regional_lang),
    name_entered: input.name || null,
    name_match: input.name && name ? nameMatch(input.name, name) : null,
    age: text(d.age),
    dob: text(d.dob),
    gender: text(d.gender),
    relation_type: text(d.relation_type),
    relation_name: text(d.relation_name ?? d.father_name),
    relation_name_in_regional_lang: text(d.relation_name_in_regional_lang),
    address: text(d.address) || text(sp.address_line),
    district: first(sp.district),
    city: first(sp.city),
    state: text(d.state) || first(sp.state),
    pincode: first(sp.pincode),
    assembly_constituency: text(d.assembly_constituency),
    assembly_constituency_number: text(d.assembly_constituency_number),
    parliamentary_constituency: text(d.parliamentary_constituency),
    parliamentary_constituency_number: text(d.parliamentary_constituency_number),
    part_number: text(d.part_number),
    part_name: text(d.part_name),
    serial_number: text(d.serial_number),
    polling_station: text(d.polling_station),
  };
}

export async function verifyVoter(body, meta) {
  const { input, error } = validateVoter(body);
  if (error) return error;
  if (input.epic_number in DUMMY_VOTERS) return testDataOnLive('Voter ID', input.epic_number);

  const label = `Voter ID check ${input.epic_number}`;
  const charge = await chargeForCheck(meta.createdBy, 'VOTER', label);
  if (charge.error) return charge.error;

  const common = { type: 'VOTER', reference: input.epic_number, inputName: input.name };
  const { ok, status, data } = await callEko(EKO_VOTER_PATH(), { epic_number: input.epic_number });
  const notFound = async (message) => {
    // Not found is a completed check, so it is charged (only errors are refunded)
    const result = { epic_number: input.epic_number, found: false, message, name_entered: input.name || null };
    const record = await Verification.create({ ...common, status: 'NOT_VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
    linkTxn(charge.txn, record);
    return { status: 200, body: { id: String(record._id), ...result } };
  };

  if (!ok && status === 422 && /not\s*found|no\s*record|invalid|does\s*not\s*exist/i.test(`${data?.code || ''} ${data?.message || ''}`)) {
    return notFound(String(data?.message || 'Voter ID not found on the electoral roll').trim());
  }
  if (!ok) {
    const e = {
      code: status === 502 && [2483, 2484, 2485, 2486, 2487].includes(data?.status) ? 'PROVIDER_AUTH' : data?.code ? String(data.code).toUpperCase() : status >= 500 ? 'PROVIDER_ERROR' : 'VOTER_CHECK_FAILED',
      message: String(data?.message || 'Could not verify the Voter ID. The Election Commission service may be down: try again later.').trim(),
    };
    const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} failed (${e.code})`);
    return { status: status === 422 ? 422 : status, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }

  const result = voterResult(data.data || {}, input);
  // Production answers an unknown EPIC number with status 0, data.status INVALID and no name
  if (!result.found) return notFound('Voter ID not found on the electoral roll');
  const record = await Verification.create({ ...common, status: 'VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
  linkTxn(charge.txn, record);
  return { status: 200, body: { id: String(record._id), ...result } };
}

// ---------- Passport application verification (Eko: by Passport Seva file number) ----------
export const PASSPORT_FILE_RE = /^[A-Z0-9]{8,20}$/;
const EKO_PASSPORT_PATH = () => process.env.EKO_PASSPORT_PATH || '/v3/tools/kyc/passport';

export function validatePassport(b = {}) {
  const fileNumber = String(b.file_number ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (!PASSPORT_FILE_RE.test(fileNumber)) return { error: err(400, 'INVALID_FILE_NUMBER', 'file_number must be the passport application file number from the Passport Seva receipt, 8 to 20 letters and digits (e.g. PA1000000000001)') };
  const { error, input } = validateDl({ dl_number: 'XX00000000', dob: b.dob }); // same date of birth rules
  if (error) return { error };
  const name = String(b.name ?? '').replace(/\s+/g, ' ').trim();
  if (name && (name.length < 2 || name.length > 100)) return { error: err(400, 'INVALID_NAME', 'name must be 2 to 100 characters, or left out') };
  return { input: { file_number: fileNumber, dob: input.dob, ...(name && { name }) } };
}

/** Eko's passport application record → what we return to clients (same shape in test mode). */
export function passportResult(d = {}, input) {
  const name = text(d.name);
  return {
    file_number: input.file_number,
    found: !!name,
    name,
    name_entered: input.name || null,
    name_match: input.name && name ? nameMatch(input.name, name) : null,
    dob: text(d.dob) || input.dob,
    application_type: text(d.application_type),
    application_received_date: text(d.application_received_date),
  };
}

export async function verifyPassport(body, meta) {
  const { input, error } = validatePassport(body);
  if (error) return error;
  if (input.file_number in DUMMY_PASSPORTS) return testDataOnLive('passport file number', input.file_number);

  const label = `Passport application check ${input.file_number}`;
  const charge = await chargeForCheck(meta.createdBy, 'PASSPORT', label);
  if (charge.error) return charge.error;

  const common = { type: 'PASSPORT', reference: input.file_number, inputName: input.name };
  const { ok, status, data } = await callEko(EKO_PASSPORT_PATH(), input);
  const notFound = async (message) => {
    // Not found is a completed check, so it is charged (only errors are refunded)
    const result = { file_number: input.file_number, found: false, message, name_entered: input.name || null };
    const record = await Verification.create({ ...common, status: 'NOT_VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
    linkTxn(charge.txn, record);
    return { status: 200, body: { id: String(record._id), ...result } };
  };

  if (!ok && status === 422 && /not\s*found|no\s*record|mismatch|invalid|does\s*not\s*exist/i.test(`${data?.code || ''} ${data?.message || ''}`)) {
    return notFound(String(data?.message || 'Application not found, or the date of birth does not match').trim());
  }
  if (!ok) {
    const e = {
      code: status === 502 && [2483, 2484, 2485, 2486, 2487].includes(data?.status) ? 'PROVIDER_AUTH' : data?.code ? String(data.code).toUpperCase() : status >= 500 ? 'PROVIDER_ERROR' : 'PASSPORT_CHECK_FAILED',
      message: String(data?.message || 'Could not verify the passport application. The Passport Seva service may be down: try again later.').trim(),
    };
    const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} failed (${e.code})`);
    return { status: status === 422 ? 422 : status, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }

  const result = passportResult(data.data || {}, input);
  // Production answers an unknown file number (or a wrong date of birth) with status 0, data.status INVALID and no name
  if (!result.found) return notFound('Application not found, or the date of birth does not match the Passport Seva records');
  const record = await Verification.create({ ...common, status: 'VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
  linkTxn(charge.txn, record);
  return { status: 200, body: { id: String(record._id), ...result } };
}

// ---------- Aadhaar validation by Aadhaar number (DigiVerification Aadhaar Validation V4) ----------
export const maskAadhaarVal = (a) => `XXXXXXXX${String(a).slice(-4)}`;

export function validateAadhaarVal(b = {}) {
  const { aadhaar, error } = validateAadhaarNumber(b.aadhaar_number ?? b.id_number);
  if (error) return { error };
  return { input: { aadhaar_number: aadhaar } };
}

const bool = (v) => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : null);

/** DigiVerification's Aadhaar record → what we return to clients (same shape in test mode). Never the full Aadhaar number. */
export function aadhaarValResult(d = {}, input) {
  const found = !!(text(d.aadhaar_number) || text(d.age_range) || text(d.state) || text(d.gender));
  return {
    aadhaar_number: maskAadhaarVal(input.aadhaar_number),
    found,
    age_range: text(d.age_range),
    gender: text(d.gender),
    state: text(d.state),
    mobile_linked: bool(d.is_mobile),
    mobile_last_digits: text(d.last_digits),
    less_info: bool(d.less_info),
    remarks: text(d.remarks),
  };
}

const aadhaarValNotFound = (data) => /E0002|no\s*record|not\s*(found|exist|valid)|does\s*not\s*exist|invalid\s*aadhaar/i.test(`${data?.code || ''} ${data?.response_code || ''} ${data?.message || ''} ${data?.data?.remarks || ''}`);

export async function verifyAadhaarVal(body, meta) {
  const { input, error } = validateAadhaarVal(body);
  if (error) return error;
  if (DUMMY_AADHAARS.includes(input.aadhaar_number)) return testDataOnLive('Aadhaar', maskAadhaarVal(input.aadhaar_number));

  const masked = maskAadhaarVal(input.aadhaar_number);
  const label = `Aadhaar validation ${masked}`;
  const charge = await chargeForCheck(meta.createdBy, 'AADHAAR_VAL', label);
  if (charge.error) return charge.error;

  const common = { type: 'AADHAAR_VAL', reference: masked };
  const { ok, status, data } = await callBev(AADHAAR_VALIDATION_URL(), { id_number: input.aadhaar_number });
  const notFound = async (message) => {
    // Not found is a completed check, so it is charged (only errors are refunded)
    const result = { aadhaar_number: masked, found: false, message };
    const record = await Verification.create({ ...common, status: 'NOT_VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
    linkTxn(charge.txn, record);
    return { status: 200, body: { id: String(record._id), ...result, aadhaar_number: input.aadhaar_number } };
  };

  if (!ok && status === 422 && aadhaarValNotFound(data)) {
    return notFound(String(data?.message || 'This Aadhaar number does not exist in the UIDAI records').trim());
  }
  if (!ok) {
    const e = { code: status === 502 ? 'PROVIDER_AUTH' : data?.code ? String(data.code).toUpperCase() : status >= 500 ? 'PROVIDER_ERROR' : 'AADHAAR_CHECK_FAILED', message: String(data?.message || 'Could not validate the Aadhaar. Try again later.').trim() };
    // Don't show clients our own account/credential problems in detail
    if (e.code === 'PROVIDER_AUTH' || /invalid user|partner id|onboarding|timestamp|request id|plan not set|wallet balance|service not allowed|contact to (support|admin)/i.test(e.message)) e.message = 'Aadhaar validation is temporarily unavailable. Please try again later.';
    const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} failed (${e.code})`);
    return { status: status === 422 ? 422 : status, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }

  const result = aadhaarValResult(data.data || {}, input);
  if (!result.found) return notFound(String(data?.message || 'This Aadhaar number does not exist in the UIDAI records').trim());
  const record = await Verification.create({ ...common, status: 'VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
  linkTxn(charge.txn, record);
  // The full number goes back only to the client who sent it; the stored record keeps it masked
  return { status: 200, body: { id: String(record._id), ...result, aadhaar_number: input.aadhaar_number } };
}
