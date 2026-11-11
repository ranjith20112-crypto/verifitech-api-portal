// Shared PAN / Aadhaar logic used by the portal (/api) and the public developer API (/v1)
import { randomBytes } from 'node:crypto';
import { callApiSathi, errorOf } from '../apisathi.js';
import Verification from '../models/Verification.js';
import WalletTxn from '../models/WalletTxn.js';
import { chargeForCheck, refundCheck, toRupees } from './wallet.js';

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
