// Test mode: fixed sample data. Never calls apisathi and never touches any wallet.
import { randomInt } from 'node:crypto';
import { PAN_RE, validatePan, validateAadhaarNumber, maskAadhaar, validateSanctions, validateCibil, maskPan, validateGst, gstResult, validateBank, bankResult, validateDl, dlResult, validateVoter, voterResult, validatePassport, passportResult, validateAadhaarVal, aadhaarValResult, maskAadhaarVal } from './kyc.js';
import { PROFILE_VERSION } from '../finchscan.js';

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
  AAACV1234C: { verified: true, name: 'ABC DEMO Private Limited', dob: '2015-06-10', category: 'company', aadhaar_linked: false, aadhaar_number: null },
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

/**
 * Test-mode PAN check: same input as live ({ pan, name, dob }). Returns { error } or { data }.
 * Listed sample PANs are compared with the name / DOB given; PAN digits 0000 => no record;
 * any other valid PAN => valid, matching whatever name and DOB were given.
 */
export function sandboxPan(body) {
  const v = validatePan(body);
  if (v.error) return { error: v.error };
  const { pan, name, dob } = v.input;
  const given = { name_given: name, dob_given: dob };
  const rec = DUMMY_PANS[pan] || (pan.slice(5, 9) === '0000' ? { verified: false } : { ...SAMPLE.pan, name, dob });
  if (!rec.verified) return { data: { verified: false, pan_status: 'NOT_FOUND', name_match: null, dob_match: null, ...given } };
  const norm = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return {
    data: {
      verified: true, pan_status: 'VALID',
      name_match: norm(rec.name) === norm(name), dob_match: rec.dob === dob,
      ...rec, ...given,
    },
  };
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

// Sanctions screening sample: a small fixed list matched with fuzzy name scoring, so spelling
// variants, word order, strictness (threshold) and date of birth all change the result.
export const DUMMY_SANCTIONS_MATCH = 'Hafiz Muhammad Saeed';
export const DUMMY_SANCTIONS_ID = 'SAMPLE-0001'; // ID screening: matches the UN sample entry
const SAMPLE_ENTRIES = [
  { source: 'UN', reference: 'QDi.263', type: 'individual', listed_name: 'HAFIZ MUHAMMAD SAEED', aliases: ['Hafiz Mohammad Sayeed', 'Hafiz Mohammad Sayid', 'Hafez Mohammad Saeed'], dob: ['1950-06-05'], nationality: ['Pakistan'], programme: 'Al-Qaida', listed_on: '2008-12-10' },
  { source: 'EU', reference: '5419', type: 'individual', listed_name: 'Hafiz Muhammad Saeed', aliases: [], dob: ['1950-06-05'], nationality: [], programme: 'TAQA', listed_on: '2008-12-10' },
  { source: 'OFAC', reference: 'SAMPLE-1001', type: 'individual', listed_name: 'MOHAMMED SAEED HAFEEZ', aliases: ['Mohd Saeed Hafeez'], dob: ['1972'], nationality: ['Sample Country'], programme: 'SDGT', listed_on: '2015-03-02' },
  { source: 'UN', reference: 'SAMPLE-2002', type: 'individual', listed_name: 'MUHAMMAD SAYED KHAN', aliases: [], dob: ['1968-11-20'], nationality: ['Sample Country'], programme: 'Sample programme', listed_on: '2012-07-18' },
  { source: 'OFAC', reference: 'SAMPLE-3003', type: 'entity', listed_name: 'SAEED TRADING COMPANY LLC', aliases: ['Saeed Trading Co'], dob: [], nationality: [], programme: 'SDGT', listed_on: '2019-01-09' },
];
// Placeholder picture (live hits carry the real photo when the list has one)
const SAMPLE_PHOTO = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI5NiIgaGVpZ2h0PSIxMjAiIHZpZXdCb3g9IjAgMCA5NiAxMjAiPjxyZWN0IHdpZHRoPSI5NiIgaGVpZ2h0PSIxMjAiIGZpbGw9IiNlNWU3ZWIiLz48Y2lyY2xlIGN4PSI0OCIgY3k9IjQ0IiByPSIyMCIgZmlsbD0iIzljYTNhZiIvPjxwYXRoIGQ9Ik0xNCAxMTJjNC0yNiAxOC0zOCAzNC0zOHMzMCAxMiAzNCAzOHoiIGZpbGw9IiM5Y2EzYWYiLz48dGV4dCB4PSI0OCIgeT0iMTE2IiBmb250LXNpemU9IjkiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGZpbGw9IiM2YjcyODAiIGZvbnQtZmFtaWx5PSJzYW5zLXNlcmlmIj5TQU1QTEU8L3RleHQ+PC9zdmc+';

// Sample of the extra details a live hit carries (every field the list provider returns).
const SAMPLE_DETAILS = {
  'QDi.263': {
    photo: SAMPLE_PHOTO,
    category: 'Sanction', subcategory: 'Al-Qaida', listCode: 'UN Consolidated List', watchListCategory: ['UN Consolidated List', 'OFAC Sanctions List', 'HMT Sanctions List'],
    aliases: ['Hafiz Mohammad Sayeed', 'Hafiz Mohammad Sayid', 'Hafez Mohammad Saeed', 'Hafiz Ahmed'],
    addresses: [{ address: 'Sample Road 1', city: 'Sample City', country: 'Pakistan' }],
    placeOfBirth: 'Sample City, Pakistan', gender: 'Male', title: 'Professor', position: 'Leader of a listed organisation',
    identityList: [{ type: 'National ID', number: 'SAMPLE-0001', country: 'Pakistan' }],
    relations: [
      { name: 'Sample Relative One', relationship: 'Son', listed: true },
      { name: 'Sample Relative Two', relationship: 'Brother-in-law', listed: false },
    ],
    associates: [{ name: 'Sample Organisation', relationship: 'Founder', type: 'entity' }],
    keywords: ['Terrorism', 'Al-Qaida'],
    sources: [{ name: 'UN Security Council press release (sample)', date: '2008-12-10' }],
    remarks: 'Sample data for test mode. Live screening returns the real record.',
  },
};

// Sample full profile (same shape as a live one) so the tabs can be tried in test mode.
const SAMPLE_PROFILE = {
  version: PROFILE_VERSION,
  photo: SAMPLE_PHOTO,
  summary: { name: 'Hafiz Muhammad Saeed', entity_number: 'SAMPLE-1371040', type: 'Individual', gender: 'Male', date_of_birth: '1950-06-05', nationality: 'PAKISTAN', list: 'Sample Risk Intelligence Dataset', category: 'SAN-CURRENT', source: 'Sanction', listed_on: '2008-08-27', last_updated: '2026-07-09', remarks: 'Sample data for test mode. Live screening returns the real record.' },
  sections: [
    { key: 'aliasDTO', tab: 'profile', title: 'Aliases', total: 3, rows: [{ alias: 'Hafiz Mohammad Sayeed', type: 'Also known as' }, { alias: 'Hafez Mohammad Saeed', type: 'Also known as' }, { alias: 'Hafiz Ahmed', type: 'Low quality' }] },
    { key: 'addressDTO', tab: 'profile', title: 'Addresses', total: 1, rows: [{ town_City: 'Sample City', county_State: 'Sample State', country: 'PAKISTAN' }] },
    { key: 'documentsDTO', tab: 'profile', title: 'Identity documents', total: 1, rows: [{ doc_Type: 'National Identity Card', doc_Number: 'SAMPLE-0001' }] },
    { key: 'associationDTO', tab: 'associations', title: 'Relatives & close associates', total: 12, rows: Array.from({ length: 12 }, (_, n) => ({ id: `SAMPLE-${1000 + n}`, name: `Sample Associate ${n + 1}`, relationship: n === 2 ? 'Brother-in-law' : 'Accomplice', datasets: n % 3 ? 'RRE' : 'REL,RRE,SAN-CURRENT' })) },
    { key: 'individualPartnersDTO', tab: 'associations', title: 'Business associates & partners', total: 2, rows: [{ name: 'Sample Partner A', relationship: 'Partner' }, { name: 'Sample Partner B', relationship: 'Associate' }] },
    { key: 'individualBusinessAssociationDTO', tab: 'associations', title: 'Associated businesses', total: 1, rows: [{ name: 'Sample Trading Company', relationship: 'Founder' }] },
    { key: 'sanctionArticlesDTO', tab: 'sanctions', title: 'Sanctions', total: 2, rows: [
      { measures: 'Asset Freeze, Travel Ban', eventType: 'Added', dateIso: '2008-12-10', body: 'United Nations Security Council', isCurrent: 'True', sanctions: 'UN Al-Qaida sanctions list (sample)', originalUrl: 'https://www.un.org/securitycouncil/', credibility: 'High' },
      { measures: 'Asset Freeze', eventType: 'Added', dateIso: '2012-04-03', body: 'US Department of the Treasury (OFAC)', isCurrent: 'True', sanctions: 'SDN list (sample)', originalUrl: 'https://ofac.treasury.gov/', credibility: 'High' },
    ] },
    { key: 'rreentriesDTO', tab: 'other', title: 'Reputational risk (RRE)', total: 1, rows: [{ category: 'Terrorism', subcategory: 'Leadership', summary: 'Sample reputational risk entry.' }] },
    { key: 'evidenceDTO', tab: 'evidence', title: 'Evidence', total: 2, rows: [
      { title: 'Sample press release', summary: 'Sample evidence summary for test mode.', credibility: 'High', language: 'eng', publicationDateIso: '2008-12-10', originalUrl: 'https://www.un.org/press/' },
      { title: 'Sample notice', summary: 'Another sample evidence item.', credibility: 'Medium', language: 'eng', publicationDateIso: '2012-04-03', originalUrl: 'https://ofac.treasury.gov/' },
    ] },
  ],
};

const SAMPLE_LISTS = { UN: { generated: '2026-10-17T23:00:01.054Z', count: 1010 }, OFAC: { generated: null, count: 17556 }, EU: { generated: '15/10/2026', count: 6234 } };

const normName = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
function levenshtein(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const ratio = (a, b) => (!a.length && !b.length ? 1 : 1 - levenshtein(a, b) / Math.max(a.length, b.length));
/** 0–100 similarity; word order is ignored (also compares the words sorted). */
function nameScore(x, y) {
  const a = normName(x), b = normName(y);
  const sa = a.split(' ').sort().join(' '), sb = b.split(' ').sort().join(' ');
  return Math.round(100 * Math.max(ratio(a, b), ratio(sa, sb)));
}

export function sandboxSanctions(body) {
  const { input, error } = validateSanctions(body);
  if (error) return { error };
  const threshold = Math.max(75, input.threshold ?? 85); // same floor as live screening
  const year = input.dob?.slice(0, 4);
  const hits = SAMPLE_ENTRIES
    .filter((e) => !input.type || e.type === input.type)
    .map((e) => {
      const best = [e.listed_name, ...e.aliases].map((nm) => ({ nm, s: nameScore(input.name, nm) })).sort((p, q) => q.s - p.s)[0];
      const dob_match = year && e.dob.length ? e.dob.some((d) => d.startsWith(year)) : null;
      const { aliases: _a, ...hit } = e;
      return { ...hit, matched_name: best.nm, score: best.s, ...(dob_match !== null && { dob_match }), details: SAMPLE_DETAILS[e.reference] || { aliases: e.aliases, category: 'Sanction', subcategory: e.programme }, ...(e.reference === 'QDi.263' && { profile: SAMPLE_PROFILE }) };
    })
    // Below the strictness, or a different birth year, is set aside (as in live screening).
    // ID screening sample: SAMPLE-0001 is the ID number on the UN sample entry, so it matches whatever the name
    .map((h) => (input.id_number && h.reference === 'QDi.263' ? { ...h, id_match: input.id_number === DUMMY_SANCTIONS_ID } : h))
    .filter((h) => h.id_match || ((input.match_type === 'exact' ? h.score === 100 : h.score >= threshold) && h.dob_match !== false))
    .sort((p, q) => q.score - p.score);
  return { data: { name: input.name, match_type: input.match_type || 'comprehensive', result: hits.length ? 'possible_match' : 'clear', hit_count: hits.length, hits, threshold, lists: SAMPLE_LISTS, lists_as_of: new Date().toISOString() } };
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

// GST test data: fixed GSTINs with distinct results (test keys / portal Test mode only)
export const DUMMY_GSTINS = {
  '29AAACV1234C1Z5': {
    gstin: '29AAACV1234C1Z5', valid: true, gst_in_status: 'Active', legal_name_of_business: 'ABC DEMO Private Limited', trade_name_of_business: 'ABC DEMO',
    taxpayer_type: 'Regular', constitution_of_business: 'Private Limited Company', date_of_registration: '01/07/2017', last_update_date: '01/02/2024', cancellation_date: '',
    nature_of_business_activities: 'Supplier of Services, Recipient of Goods or Services', state_jurisdiction: 'Karnataka', center_jurisdiction: 'Commissionerate of Central Tax, Bangalore',
    principal_place_address: '12, MG Towers, MG Road, Bengaluru, Karnataka 560001',
    principal_place_split_address: { flat_number: '12', building_name: 'MG Towers', street: 'MG Road', location: 'Bengaluru', city: 'Bengaluru', district: 'Bengaluru Urban', state: 'Karnataka', pincode: '560001' },
    additional_address_array: [],
  },
  '27AAAFT4321H1ZM': {
    gstin: '27AAAFT4321H1ZM', valid: true, gst_in_status: 'Cancelled', legal_name_of_business: 'SHARMA & SONS', trade_name_of_business: 'SHARMA TRADERS',
    taxpayer_type: 'Regular', constitution_of_business: 'Partnership', date_of_registration: '01/07/2017', last_update_date: '15/03/2023', cancellation_date: '31/03/2023',
    nature_of_business_activities: 'Wholesale Business, Retail Business', state_jurisdiction: 'Maharashtra', center_jurisdiction: 'Commissionerate of Central Tax, Mumbai East',
    principal_place_address: '4, Market Yard, Pune, Maharashtra 411037',
    principal_place_split_address: { flat_number: '4', building_name: '', street: 'Market Yard', location: 'Pune', city: 'Pune', district: 'Pune', state: 'Maharashtra', pincode: '411037' },
    additional_address_array: [],
  },
  '33AAAAA0000A1Z9': null, // not found
};

export function sandboxGst(body) {
  const { input, error } = validateGst(body);
  if (error) return { error };
  if (!(input.gstin in DUMMY_GSTINS) || DUMMY_GSTINS[input.gstin] === null) {
    return { data: { gstin: input.gstin, valid: false, found: false, message: `GSTIN not found in government records (in Test mode only ${Object.keys(DUMMY_GSTINS).slice(0, 2).join(' and ')} are on record)` } };
  }
  return { data: { ...gstResult(DUMMY_GSTINS[input.gstin], input), found: true } };
}

// Bank account test data (test keys / portal Test mode only)
export const DUMMY_BANK_ACCOUNTS = {
  '026291800001191': { ifsc: 'YESB0000262', name_at_bank: 'ROHIT SHARMA', bank_name: 'YES BANK', branch: 'SANTACRUZ, MUMBAI', city: 'MUMBAI', micr: '400532001', account_status: 'VALID', account_status_code: 'ACCOUNT_IS_VALID', reference_id: '5205950' },
  '50100012345678': { ifsc: 'HDFC0001234', name_at_bank: 'ABC DEMO PRIVATE LIMITED', bank_name: 'HDFC BANK', branch: 'MG ROAD, BENGALURU', city: 'BENGALURU', micr: '560240002', account_status: 'VALID', account_status_code: 'ACCOUNT_IS_VALID', reference_id: '5205951' },
  '123456780000': null, // invalid account
};

export function sandboxBank(body) {
  const { input, error } = validateBank(body);
  if (error) return { error };
  const d = DUMMY_BANK_ACCOUNTS[input.account];
  if (!d) {
    return { data: { account_number: input.account, ifsc: input.ifsc, valid: false, account_status: 'INVALID', reason: `Invalid account number (in Test mode only ${Object.keys(DUMMY_BANK_ACCOUNTS).slice(0, 2).join(' and ')} are valid)`, name_entered: input.name || null } };
  }
  // Like the real bank check: the account only verifies with its own branch IFSC
  if (d.ifsc !== input.ifsc) {
    return { data: { account_number: input.account, ifsc: input.ifsc, valid: false, account_status: 'INVALID', reason: `IFSC does not match this account (in Test mode use ${d.ifsc} for this account)`, name_entered: input.name || null } };
  }
  return { data: bankResult(d, input) };
}

// Driving licence test data: licence number → { dob, record } (test keys / portal Test mode only)
const dlRecord = (name, father, status, cov, issue, ntFrom, ntTo, addr) => ({
  status, details_of_driving_licence: {
    name, father_or_husband_name: father, status, date_of_issue: issue, date_of_last_transaction: issue, last_transacted_at: 'RTO, SAMPLE CITY',
    address_list: [{ type: 'permanent', complete_address: addr }], cov_details: cov.map((c) => ({ cov: c, issue_date: issue })), photo: null,
  },
  dl_validity: { non_transport: { from: ntFrom, to: ntTo }, transport: { from: null, to: null }, hazardous_valid_till: null, hill_valid_till: null },
  badge_details: [],
});
export const DUMMY_DLS = {
  KA0120190001234: { dob: '1990-01-15', data: dlRecord('ROHIT SHARMA', 'RAMESH SHARMA', 'Active', ['MCWG', 'LMV'], '2019-03-12', '2019-03-12', '2039-01-14', '12, MG ROAD, BENGALURU, KARNATAKA 560001') },
  MH0220100005678: { dob: '1985-06-20', data: dlRecord('PRIYA NAIR', 'SURESH NAIR', 'Expired', ['LMV'], '2010-07-01', '2010-07-01', '2025-06-19', '4, MARKET YARD, PUNE, MAHARASHTRA 411037') },
};

export function sandboxDl(body) {
  const { input, error } = validateDl(body);
  if (error) return { error };
  const d = DUMMY_DLS[input.dl_number];
  if (!d || d.dob !== input.dob) {
    return { data: { dl_number: input.dl_number, found: false, active: false, status: 'NOT_FOUND', message: `Licence not found, or the date of birth does not match (in Test mode use KA0120190001234 with 1990-01-15, or MH0220100005678 with 1985-06-20)` } };
  }
  return { data: dlResult(d.data, input) };
}

// Voter ID test data (test keys / portal Test mode only)
export const DUMMY_VOTERS = {
  ABC1234567: {
    epic_number: 'ABC1234567', name: 'Rohit Sharma', name_in_regional_lang: 'रोहित शर्मा', age: '36', dob: '1990-01-15', gender: 'Male',
    relation_type: 'Father', relation_name: 'Ramesh Sharma', relation_name_in_regional_lang: 'रमेश शर्मा',
    address: 'Ward 12, Sector 5, Noida', state: 'Uttar Pradesh',
    split_address: { district: ['Gautam Buddha Nagar'], city: ['Noida'], state: [['Uttar Pradesh']], pincode: '201301', country: ['India'], address_line: 'Ward 12, Sector 5, Noida, Gautam Buddha Nagar, Uttar Pradesh - 201301' },
    assembly_constituency: 'Noida (62)', assembly_constituency_number: '62', parliamentary_constituency: 'Gautam Buddha Nagar', parliamentary_constituency_number: '47',
    part_number: '142', part_name: 'Sector 5 Ward', serial_number: '312', polling_station: 'Govt. School Noida Sec 5',
  },
};

export function sandboxVoter(body) {
  const { input, error } = validateVoter(body);
  if (error) return { error };
  const d = DUMMY_VOTERS[input.epic_number];
  if (!d) return { data: { epic_number: input.epic_number, found: false, message: 'Voter ID not found on the electoral roll (in Test mode only ABC1234567 is on record)', name_entered: input.name || null } };
  return { data: voterResult(d, input) };
}

// Passport application test data: file number → { dob, record } (test keys / portal Test mode only)
export const DUMMY_PASSPORTS = {
  PA1000000000001: { dob: '1990-01-15', data: { file_number: 'PA1000000000001', name: 'ROHIT SHARMA', dob: '1990-01-15', application_type: 'Normal', application_received_date: '2025-11-03' } },
  PA1000000000002: { dob: '1985-06-20', data: { file_number: 'PA1000000000002', name: 'PRIYA NAIR', dob: '1985-06-20', application_type: 'Tatkal', application_received_date: '2026-02-17' } },
};

export function sandboxPassport(body) {
  const { input, error } = validatePassport(body);
  if (error) return { error };
  const d = DUMMY_PASSPORTS[input.file_number];
  if (!d || d.dob !== input.dob) {
    return { data: { file_number: input.file_number, found: false, message: 'Application not found, or the date of birth does not match (in Test mode use PA1000000000001 with 1990-01-15, or PA1000000000002 with 1985-06-20)', name_entered: input.name || null } };
  }
  return { data: passportResult(d.data, input) };
}

// Aadhaar validation test data: the sandbox Aadhaar numbers → record (test keys / portal Test mode only)
const AADHAAR_VAL_DATA = {
  499118665246: { age_range: '30-40', aadhaar_number: 'XXXXXXXX5246', state: 'Karnataka', gender: 'M', last_digits: '210', is_mobile: true, remarks: 'success', less_info: false },
};

export function sandboxAadhaarVal(body) {
  const { input, error } = validateAadhaarVal(body);
  if (error) return { error };
  const d = AADHAAR_VAL_DATA[input.aadhaar_number];
  if (!d) return { data: { aadhaar_number: maskAadhaarVal(input.aadhaar_number), found: false, message: 'This Aadhaar number does not exist in the UIDAI records (in Test mode only 499118665246 is on record)', aadhaar_number: input.aadhaar_number } };
  return { data: { ...aadhaarValResult(d, input), aadhaar_number: input.aadhaar_number } };
}
