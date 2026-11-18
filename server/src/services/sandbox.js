// Test mode: fixed sample data. Never calls apisathi and never touches any wallet.
import { randomInt } from 'node:crypto';
import { PAN_RE, validateAadhaarNumber, maskAadhaar, validateSanctions, validateCibil, maskPan } from './kyc.js';

export const SAMPLE = {
  pan: { verified: true, name: 'Rohit Sharma', dob: '1990-01-15', category: 'individual', aadhaar_linked: true, aadhaar_number: '72XXXXXXXX67' },
  aadhaar: {
    verified: true, status: 's', masked_aadhaar: 'XXXXXXXX4321', name: 'Asha Verma', dob: '1992-08-21', gender: 'F',
    care_of: 'D/O Ramesh Verma',
    address: { house: '12', street: 'MG Road', loc: 'Indiranagar', dist: 'Bengaluru Urban', state: 'Karnataka', pc: '560038' },
    photo_base64: null, documents: [],
  },
};

// Fixed dummy PANs with distinct results (test keys / portal Test mode only)
export const DUMMY_PANS = {
  ABCDE1234F: { verified: true, name: 'Rohit Sharma', dob: '1990-01-15', category: 'individual', aadhaar_linked: true, aadhaar_number: '72XXXXXXXX67' },
  BNZPM2501F: { verified: true, name: 'Priya Nair', dob: '1988-11-03', category: 'individual', aadhaar_linked: true, aadhaar_number: '45XXXXXXXX19' },
  CQRPK7788L: { verified: true, name: 'Arjun Mehta', dob: '1995-04-27', category: 'individual', aadhaar_linked: false, aadhaar_number: null },
  AAACV1234C: { verified: true, name: 'Verifitech Demo Private Limited', dob: '2015-06-10', category: 'company', aadhaar_linked: false, aadhaar_number: null },
  AAAFT4321H: { verified: true, name: 'Sharma & Sons', dob: '2009-02-14', category: 'firm', aadhaar_linked: false, aadhaar_number: null },
  AAAAA0000A: { verified: false },
};

// Dummy Aadhaar numbers shown in the portal for Test mode (Aadhaar → PAN check)
export const DUMMY_AADHAARS = ['499118665246', '234567900000'];

export const isSandboxTxn = (t) => /^999\d{15}$/.test(String(t || ''));
/** Public address of this server: PUBLIC_API_URL if set, else the address the request came in on. */
export function publicBase(req) {
  if (process.env.PUBLIC_API_URL) return process.env.PUBLIC_API_URL.replace(/\/$/, '');
  const host = req?.get?.('x-forwarded-host') || req?.get?.('host');
  return host ? `${req.protocol}://${host}` : `http://localhost:${process.env.PORT || 5000}`;
}

/** Returns { error } or { data }. PAN digits 0000 => no record. */
export function sandboxPan(raw) {
  const pan = String(raw || '').trim().toUpperCase();
  if (!PAN_RE.test(pan)) return { error: { status: 400, body: { error: { code: 'INVALID_PAN', message: 'PAN must be 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F)' } } } };
  if (DUMMY_PANS[pan]) return { data: { ...DUMMY_PANS[pan] } };
  return { data: pan.slice(5, 9) === '0000' ? { verified: false } : { ...SAMPLE.pan } };
}

/** input from validateAadhaarInit. Contact ending 0000 => declined, 1111 => pending, else verified. */
export function sandboxInit(input, { portal = false, req } = {}) {
  const contact = input.mobile || input.emailId.split('@')[0];
  const outcome = contact.endsWith('0000') ? '1' : contact.endsWith('1111') ? '0' : '2';
  const txn = '999' + String(randomInt(1e8, 1e9)) + String(randomInt(1e4, 1e5)) + outcome; // 18 digits
  return { verified: true, transaction_id: txn, kyc_url: `${publicBase(req)}/v1/sandbox/digilocker/${txn}${portal ? '?return=portal' : ''}`, short_url: null };
}

/** Returns { state: 'PENDING'|'VERIFIED'|'FAILED', data?, error? } */
export function sandboxFetch(txn) {
  if (txn.endsWith('0')) return { state: 'PENDING', error: { code: 'INVALID_INPUT', message: 'Customer has not finished DigiLocker yet' } };
  if (txn.endsWith('1')) return { state: 'FAILED', error: { code: 'INVALID_INPUT', message: 'DG1001: customer declined consent' } };
  return { state: 'VERIFIED', data: { ...SAMPLE.aadhaar } };
}

/** Test mode for Aadhaar → PAN: Aadhaar ending 0000 = no PAN linked, anything else = linked. */
export function sandboxAadhaarPan(raw) {
  const { aadhaar, error } = validateAadhaarNumber(raw);
  if (error) return { error };
  const masked = maskAadhaar(aadhaar);
  if (aadhaar.endsWith('0000')) return { data: { verified: false, masked_aadhaar: masked, masked_pan: null } };
  return { data: { verified: true, masked_aadhaar: masked, masked_pan: 'ABCXXXX34F' } };
}

// Sanctions screening sample: this name returns a possible match, any other name is clear.
export const DUMMY_SANCTIONS_MATCH = 'Hafiz Muhammad Saeed';
const SANCTION_HITS = [
  { source: 'UN', reference: 'QDi.263', type: 'individual', listed_name: 'HAFIZ MUHAMMAD SAEED', matched_name: 'HAFIZ MUHAMMAD SAEED', score: 100, dob_match: true, dob: ['1950-06-05'], nationality: ['Pakistan'], programme: 'Al-Qaida', listed_on: '2008-12-10' },
  { source: 'EU', reference: '5419', type: 'individual', listed_name: 'Hafiz Muhammad Saeed', matched_name: 'Hafiz Muhammad Saeed', score: 100, dob_match: true, dob: ['1950-06-05'], nationality: [], programme: 'TAQA', listed_on: '2008-12-10' },
];
const SAMPLE_LISTS = { UN: { generated: '2026-10-17T23:00:01.054Z', count: 1010 }, OFAC: { generated: null, count: 17556 }, EU: { generated: '15/10/2026', count: 6234 } };
export function sandboxSanctions(body) {
  const { input, error } = validateSanctions(body);
  if (error) return { error };
  const match = input.name.toLowerCase() === DUMMY_SANCTIONS_MATCH.toLowerCase() && input.type !== 'entity';
  const hits = match ? SANCTION_HITS : [];
  return { data: { name: input.name, result: match ? 'possible_match' : 'clear', hit_count: hits.length, hits, threshold: input.threshold ?? 85, lists: SAMPLE_LISTS, lists_as_of: new Date().toISOString() } };
}

// CIBIL PDF sample: same scores as the report sample; no PDF is produced in test mode.
export function sandboxCibilPdf(body) {
  const { input, error } = validateCibil(body, { requireGender: true });
  if (error) return { error };
  const score = input.pan === 'AAAAA0000A' ? null : 650 + (parseInt(input.pan.slice(5, 9), 10) % 200);
  return { data: { name: input.fullname, gender: input.gender, pan: maskPan(input.pan), mobile: `XXXXXX${input.mobile.slice(-4)}`, credit_score: score, has_pdf: false } };
}

// CIBIL sample: PAN AAAAA0000A has no credit history; any other valid input gets a sample score and report.
export function sandboxCibil(body) {
  const { input, error } = validateCibil(body, { requireGender: true });
  if (error) return { error };
  const base = { name: input.fullname, gender: input.gender, pan: maskPan(input.pan), mobile: `XXXXXX${input.mobile.slice(-4)}`, report_url: null, report_expires: null };
  if (input.pan === 'AAAAA0000A') {
    return { data: { ...base, dob: null, age: null, addresses: [], phones: [], emails: [], ids: [], employer: null, credit_score: null, no_score_reason: 'No credit history found', summary: { on_time_payments_pct: null, credit_card_utilization_pct: null, credit_mix: null, enquiries: 0, oldest_account: null }, score_factors: [], accounts: [], enquiry_count: 0 } };
  }
  const score = 650 + (parseInt(input.pan.slice(5, 9), 10) % 200);
  return {
    data: {
      ...base, credit_score: score, no_score_reason: null,
      dob: '1990-01-15', age: 36,
      addresses: [{ address: '12 SAMPLE STREET, MG ROAD', city: null, state: 'Karnataka', pincode: '560001', reported: '2026-10-31' }],
      phones: [{ number: '9876500000', type: null }],
      emails: ['sample@example.com'],
      ids: [{ type: 'PAN', number: maskPan(input.pan) }],
      employer: null,
      summary: { on_time_payments_pct: 100, credit_card_utilization_pct: 18, credit_mix: 2, enquiries: 1, oldest_account: 4 },
      score_factors: ['Sample data (Test mode). Keep credit card use low and pay every EMI on time to keep the score high.'],
      accounts: [
        { lender: 'SAMPLE BANK', type: 'Credit card', status: null, opened: '2022-04-12', reported: '2026-10-31', balance: 9200, overdue: 0, limit: 50000, emi: null, worst_dpd: 0 },
        { lender: 'SAMPLE FINANCE', type: 'Consumer loan', status: null, opened: '2025-09-05', reported: '2026-10-31', balance: 23700, overdue: 0, limit: 35550, emi: 5925, worst_dpd: 0 },
      ],
      enquiry_count: 1,
    },
  };
}
