// Court case search and legal (litigation) background checks, via the eCourts India partner API.
import { randomUUID } from 'node:crypto';
import Verification from '../models/Verification.js';
import WalletTxn from '../models/WalletTxn.js';
import { chargeForCheck, refundCheck } from './wallet.js';
import { callEcourts } from '../ecourts.js';

const err = (status, code, message) => ({ status, body: { error: { code, message } } });
const linkTxn = (txn, record) => txn && WalletTxn.updateOne({ _id: txn._id }, { verificationId: record._id }).catch(() => {});
const text = (v) => (v == null || v === '' ? null : String(v).trim() || null);
const strs = (v, max = 20) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => (typeof x === 'string' ? x : x?.name || '')).map((x) => String(x).trim()).filter(Boolean).slice(0, max);
const day = (v) => (String(v || '').match(/^\d{4}-\d{2}-\d{2}/) || [null])[0];
const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const NAME_RE = /^[\p{L}][\p{L}\p{M} .'&,()/-]{1,99}$/u;

// Our own codes for problems on the provider's side: don't show clients the details
const providerDown = (code) => ['NOT_CONFIGURED', 'INSUFFICIENT_CREDITS', 'PROVIDER_AUTH'].includes(code) || /^HTTP_40[13]$/.test(code);
function providerError(r, what) {
  const code = r.status === 502 && /^HTTP_40[13]$|UNAUTHORI|FORBIDDEN/i.test(r.code) ? 'PROVIDER_AUTH' : r.code || 'PROVIDER_ERROR';
  const message = providerDown(code) || r.status >= 500 ? `${what} is temporarily unavailable. Please try again later.` : r.message;
  return { code, message };
}

// ---------- Court case search (instant, billed per search) ----------
export const PARTIES = { any: 'litigants', petitioner: 'petitioners', respondent: 'respondents' };
export const MATCH_MODES = ['all', 'phrase', 'fuzzy'];
export const COURT_LEVELS = ['SC', 'HC', 'DC', 'TRIBUNAL'];

export function validateCourtSearch(b = {}) {
  const name = cleanName(b.name);
  if (!NAME_RE.test(name)) return { error: err(400, 'INVALID_NAME', 'name must be 2 to 100 characters: the person or company to search for') };
  const party = String(b.party || 'any').toLowerCase();
  if (!PARTIES[party]) return { error: err(400, 'INVALID_PARTY', 'party must be any, petitioner or respondent') };
  const match = String(b.match || 'all').toLowerCase();
  if (!MATCH_MODES.includes(match)) return { error: err(400, 'INVALID_MATCH', 'match must be all, phrase or fuzzy') };
  const levels = strs(b.court_levels ?? b.court_level, 4).map((x) => x.toUpperCase());
  if (levels.some((l) => !COURT_LEVELS.includes(l))) return { error: err(400, 'INVALID_COURT_LEVEL', 'court_level must be SC, HC, DC or TRIBUNAL') };
  const page = b.page == null || b.page === '' ? 1 : Number(b.page);
  if (!Number.isInteger(page) || page < 1 || page > 50) return { error: err(400, 'INVALID_PAGE', 'page must be 1 to 50') };
  const pageSize = b.page_size == null || b.page_size === '' ? 20 : Number(b.page_size);
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) return { error: err(400, 'INVALID_PAGE_SIZE', 'page_size must be 1 to 50') };
  return { input: { name, party, match, court_levels: levels, page, page_size: pageSize } };
}

/** One search hit → what we return to clients. */
function caseOf(c = {}) {
  const pet = strs(c.petitioners); const res = strs(c.respondents);
  return {
    cnr: text(c.cnr),
    title: [pet[0], res[0]].filter(Boolean).join(' vs ') || null,
    case_type: text(c.caseType),
    case_number: text(c.registrationNumber ?? c.caseNumber),
    case_status: text(c.caseStatus),
    court_code: text(c.courtCode),
    court_level: text(c.courtLevel),
    filing_date: day(c.filingDate),
    registration_date: day(c.registrationDate),
    decision_date: day(c.decisionDate),
    next_hearing_date: day(c.nextHearingDate),
    petitioners: pet,
    respondents: res,
    petitioner_advocates: strs(c.petitionerAdvocates, 10),
    judges: strs(c.judges, 10),
    acts_and_sections: strs(c.actsAndSections, 20),
  };
}

export function courtSearchResult(d = {}, input) {
  const cases = (Array.isArray(d.results) ? d.results : []).map(caseOf);
  const total = Number.isFinite(d.totalHits) ? d.totalHits : cases.length;
  return {
    name: input.name, party: input.party, match: input.match, court_levels: input.court_levels,
    total_cases: total,
    total_is_estimate: d.facetMode === 'full',
    page: Number(d.page) || input.page, page_size: Number(d.pageSize) || input.page_size,
    total_pages: Number(d.totalPages) || (total ? Math.ceil(total / input.page_size) : 0),
    has_next_page: !!d.hasNextPage,
    cases,
  };
}

export async function searchCourtCases(body, meta) {
  const { input, error } = validateCourtSearch(body);
  if (error) return error;
  const label = `Court case search: ${input.name.slice(0, 60)}`;
  const charge = await chargeForCheck(meta.createdBy, 'COURT_SEARCH', label);
  if (charge.error) return charge.error;

  const common = { type: 'COURT_SEARCH', reference: input.name, inputName: input.name };
  const r = await callEcourts('GET', '/api/partner/v2/search', { query: {
    [PARTIES[input.party]]: input.name, nameMatchMode: input.match, courtLevels: input.court_levels,
    page: input.page, pageSize: input.page_size, sortBy: 'filingDate desc',
  } });
  if (!r.ok) {
    const e = providerError(r, 'Court case search');
    const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} failed (${e.code})`);
    return { status: r.status >= 500 ? r.status : 422, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }
  const result = courtSearchResult(r.data, input);
  // VERIFIED = no cases (clear), NOT_VERIFIED = cases found (review them)
  const record = await Verification.create({ ...common, status: result.total_cases > 0 ? 'NOT_VERIFIED' : 'VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
  linkTxn(charge.txn, record);
  return { status: 200, body: { id: String(record._id), ...result } };
}

// ---------- Legal check: litigation background check (async: submit → poll → report) ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validateLegalCheck(b = {}) {
  const type = String(b.subject_type || 'individual').toLowerCase();
  if (!['individual', 'company'].includes(type)) return { error: err(400, 'INVALID_SUBJECT_TYPE', 'subject_type must be individual or company') };
  const addresses = strs(b.addresses ?? b.address, 5).map((a) => a.slice(0, 300));
  const purpose = text(b.purpose)?.slice(0, 60) || null;
  const ref = text(b.client_ref_no)?.slice(0, 60) || null;
  if (type === 'individual') {
    const name = cleanName(b.name); const father = cleanName(b.father_name);
    if (!NAME_RE.test(name)) return { error: err(400, 'INVALID_NAME', 'name must be 2 to 100 characters') };
    if (!NAME_RE.test(father)) return { error: err(400, 'INVALID_FATHER_NAME', "father_name is required for an individual: 2 to 100 characters") };
    const dob = text(b.date_of_birth ?? b.dob);
    if (dob && (!DATE_RE.test(dob) || Number.isNaN(Date.parse(`${dob}T00:00:00Z`)) || Date.parse(dob) > Date.now())) return { error: err(400, 'INVALID_DOB', 'date_of_birth must be a past date, YYYY-MM-DD') };
    return { input: { subject_type: type, name, father_name: father, ...(dob && { date_of_birth: dob }), addresses, purpose, client_ref_no: ref } };
  }
  const company = cleanName(b.company_name ?? b.name);
  if (company.length < 2 || company.length > 150) return { error: err(400, 'INVALID_COMPANY_NAME', 'company_name must be 2 to 150 characters') };
  const cin = text(b.cin)?.toUpperCase() || null;
  const gst = text(b.gst ?? b.gstin)?.toUpperCase() || null;
  const directors = strs(b.directors, 10).map((d) => d.slice(0, 100));
  return { input: { subject_type: type, company_name: company, ...(cin && { cin }), ...(gst && { gst }), directors, addresses, purpose, client_ref_no: ref } };
}

const subjectName = (i) => i.name || i.company_name;
const subjectOf = (i) => (i.subject_type === 'individual'
  ? { name: i.name, father_name: i.father_name, ...(i.date_of_birth && { date_of_birth: i.date_of_birth }), ...(i.addresses.length && { addresses: i.addresses }) }
  : { company_name: i.company_name, ...(i.cin && { cin: i.cin }), ...(i.gst && { gst: i.gst }), ...(i.directors.length && { directors: i.directors }), ...(i.addresses.length && { registered_addresses: i.addresses }) });

/** The parts of a finished report we keep and return (no AI prompts, engine internals or provenance). */
export function legalReportResult(d = {}, input) {
  const risk = d.risk || {}; const s = d.summary || {};
  const matches = (Array.isArray(d.matches) ? d.matches : []).slice(0, 100).map((m) => ({
    category: text(m.category), cnr: text(m.cnr), case_number: text(m.case_number), case_type: text(m.case_type),
    title: text(m.cause_title), nature: text(m.nature), status: text(m.status_normalized ?? m.status),
    filing_date: day(m.filing_date), decision_date: day(m.decision_date), next_hearing_date: day(m.next_hearing_date),
    court: m.court ? { name: text(m.court.name), type: text(m.court.type), state: text(m.court.state) } : null,
    role: text(m.subject_party?.role),
    acts: strs(m.acts, 10), sections: strs(m.sections, 20),
    match_confidence: Number.isFinite(m.match_confidence) ? m.match_confidence : null,
    match_band: text(m.match_band), severity: text(m.severity), convicted: m.convicted ?? null,
  }));
  const strong = matches.filter((m) => ['confirmed', 'probable'].includes(m.match_band)).length;
  return {
    subject_type: input.subject_type, subject: subjectName(input), ...(input.father_name && { father_name: input.father_name }),
    status: 'completed',
    risk: { score: risk.score ?? null, band: text(risk.band_5 ?? risk.band), headline: text(risk.headline), rationale: strs(risk.rationale, 10), confidence: risk.confidence ?? null },
    summary: {
      total_matches: s.total_matches ?? matches.length, strong_matches: strong, records_screened: s.records_screened ?? null,
      pending_matters: s.pending_matters ?? null, next_hearing_date: day(s.next_hearing_date), by_band: s.by_band || null,
    },
    matches,
    completed_at: d.completed_at || null,
  };
}

/** Submits a legal check. Billed when the job is accepted; refunded if it can't be submitted or fails later. */
export async function submitLegalCheck(body, meta) {
  const { input, error } = validateLegalCheck(body);
  if (error) return error;
  const label = `Legal check: ${subjectName(input).slice(0, 60)}`;
  const charge = await chargeForCheck(meta.createdBy, 'LEGAL_CHECK', label);
  if (charge.error) return charge.error;

  const common = { type: 'LEGAL_CHECK', reference: subjectName(input), inputName: subjectName(input) };
  const r = await callEcourts('POST', '/api/partner/legal-check', {
    idempotencyKey: randomUUID(),
    body: { subject_type: input.subject_type, subject: subjectOf(input), config: { model: 'eCI-1.0', ...(input.purpose && { purpose: input.purpose }), client_ref_no: input.client_ref_no || String(charge.txn?._id || '').slice(-12) || undefined } },
  });
  if (!r.ok) {
    const e = r.code === 'LEGAL_CHECK_QUEUE_FULL'
      ? { code: 'BUSY', message: 'Too many legal checks are running right now. Please try again in a minute.' }
      : providerError(r, 'Legal check');
    const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} not accepted (${e.code})`);
    return { status: r.code === 'LEGAL_CHECK_QUEUE_FULL' ? 429 : r.status >= 500 ? r.status : 422, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }
  const job = r.data || {};
  const result = { subject_type: input.subject_type, subject: subjectName(input), ...(input.father_name && { father_name: input.father_name }), status: job.status || 'queued', estimated_seconds: job.estimated_seconds ?? 90, input };
  const record = await Verification.create({ ...common, status: 'PENDING', transactionId: job.code, result, ...meta, chargedPaise: charge.pricePaise });
  linkTxn(charge.txn, record);
  return { status: 202, body: { id: String(record._id), ...publicLegal(record.toObject()) } };
}

/** What clients see for a legal-check record (pending, completed or failed). */
export function publicLegal(v) {
  const { input: _i, ...r } = v.result || {};
  if (v.status === 'FAILED') return { ...r, status: 'failed', error: v.error };
  return r;
}

/**
 * Brings a pending legal check up to date: polls eCourts and, once done, stores the report.
 * Returns the (possibly updated) record. Polls at most every 4 s per check.
 */
export async function refreshLegalCheck(v) {
  if (v.status !== 'PENDING' || !v.transactionId) return v;
  if (Date.now() - new Date(v.updatedAt).getTime() < 4000) return v;
  const st = await callEcourts('GET', `/api/partner/legal-check/${encodeURIComponent(v.transactionId)}`);
  if (!st.ok) {
    if (st.status === 404) return failLegal(v, { code: 'NOT_FOUND', message: 'The legal check could not be found at the provider.' });
    return v; // temporary problem: try again on the next poll
  }
  const job = st.data || {};
  if (job.status === 'failed') return failLegal(v, { code: String(job.error?.code || 'CHECK_FAILED'), message: String(job.error?.message || 'The legal check could not be completed.') });
  if (job.status !== 'completed') {
    const result = { ...v.result, status: job.status || v.result.status, stage: job.current_stage || null, progress: job.progress || null };
    await Verification.updateOne({ _id: v._id, status: 'PENDING' }, { result });
    return { ...v, result };
  }
  const rep = await callEcourts('GET', `/api/partner/legal-check/${encodeURIComponent(v.transactionId)}/report`, { query: { verbosity: 'standard' }, timeout: 45000 });
  if (!rep.ok) return v; // 409 NOT_READY or a blip: next poll
  const result = { ...legalReportResult(rep.data || {}, v.result.input || { subject_type: v.result.subject_type, name: v.result.subject }), input: v.result.input };
  // VERIFIED = no confirmed/probable matches (clear), NOT_VERIFIED = matches to review
  const status = result.summary.strong_matches > 0 ? 'NOT_VERIFIED' : 'VERIFIED';
  const updated = await Verification.findOneAndUpdate({ _id: v._id, status: 'PENDING' }, { status, result }, { new: true }).lean();
  return updated || v;
}

async function failLegal(v, e) {
  const updated = await Verification.findOneAndUpdate({ _id: v._id, status: 'PENDING' }, { status: 'FAILED', error: e, chargedPaise: 0 }, { new: true }).lean();
  if (!updated) return v; // another poll got there first
  const txn = await WalletTxn.findOne({ verificationId: v._id, type: 'charge' }).lean();
  await refundCheck(txn, `Refund: Legal check ${String(v.reference).slice(0, 60)} failed (${e.code})`);
  return { ...updated, result: { ...updated.result, refunded: !!txn } };
}

/** Finds a client's legal check by our id and brings it up to date. */
export async function getLegalCheck(id, owner) {
  const v = await Verification.findOne({ _id: id, type: 'LEGAL_CHECK', ...(owner && { createdBy: owner }) }).lean();
  if (!v) return err(404, 'NOT_FOUND', 'No legal check with this id');
  const fresh = await refreshLegalCheck(v);
  return { status: 200, body: { id: String(fresh._id), ...publicLegal(fresh) } };
}

// ---------- Test mode (sample data, nothing charged) ----------
const SAMPLE_CASES = [
  { cnr: 'DLHC010012342024', caseType: 'CS(COMM)', registrationNumber: 'CS(COMM)/245/2024', caseStatus: 'PENDING', courtCode: 'DLHC01', courtLevel: 'HC', filingDate: '2024-03-12', registrationDate: '2024-03-15', nextHearingDate: '2026-12-18', petitioners: ['Rohit Sharma'], respondents: ['ABC Traders Pvt Ltd'], petitionerAdvocates: ['Anil Mehta'], judges: ['Hon. Justice R. Kumar'], actsAndSections: ['Commercial Courts Act, 2015'] },
  { cnr: 'UPGB020045672019', caseType: 'CC', registrationNumber: 'CC/1123/2019', caseStatus: 'DISPOSED', courtCode: 'UPGB02', courtLevel: 'DC', filingDate: '2019-07-02', registrationDate: '2019-07-05', decisionDate: '2021-01-20', petitioners: ['State Bank of India'], respondents: ['Rohit Sharma'], petitionerAdvocates: ['S. Verma'], judges: ['Shri P. Singh'], actsAndSections: ['Negotiable Instruments Act, 1881 s.138'] },
];
const isSampleName = (n) => /^rohit\s+sharma$/i.test(n);

export function sandboxCourtSearch(body) {
  const { input, error } = validateCourtSearch(body);
  if (error) return { error };
  let hits = isSampleName(input.name) ? SAMPLE_CASES : [];
  if (input.party === 'petitioner') hits = hits.filter((c) => c.petitioners.some((p) => isSampleName(p)));
  if (input.party === 'respondent') hits = hits.filter((c) => c.respondents.some((p) => isSampleName(p)));
  if (input.court_levels.length) hits = hits.filter((c) => input.court_levels.includes(c.courtLevel));
  return { data: courtSearchResult({ results: input.page === 1 ? hits : [], totalHits: hits.length, page: input.page, pageSize: input.page_size, totalPages: hits.length ? 1 : 0, hasNextPage: false }, input) };
}

export function sandboxLegalCheck(body) {
  const { input, error } = validateLegalCheck(body);
  if (error) return { error };
  const hit = isSampleName(subjectName(input));
  const report = hit ? {
    risk: { score: 62, band_5: 'elevated', headline: '1 pending commercial suit and 1 disposed cheque-bounce case', rationale: ['Pending civil suit in Delhi High Court', 'Disposed NI Act s.138 complaint (2021)'], confidence: 0.82 },
    summary: { total_matches: 2, records_screened: 148, pending_matters: 1, next_hearing_date: '2026-12-18', by_band: { confirmed: 1, probable: 1 } },
    matches: [
      { category: 'litigation', cnr: 'DLHC010012342024', case_number: 'CS(COMM)/245/2024', case_type: 'CS(COMM)', cause_title: 'Rohit Sharma vs ABC Traders Pvt Ltd', nature: 'civil', status_normalized: 'pending', filing_date: '2024-03-12', next_hearing_date: '2026-12-18', court: { name: 'Delhi High Court', type: 'HC', state: 'Delhi' }, subject_party: { role: 'petitioner' }, acts: ['Commercial Courts Act, 2015'], match_confidence: 91, match_band: 'confirmed', severity: 'medium', convicted: false },
      { category: 'litigation', cnr: 'UPGB020045672019', case_number: 'CC/1123/2019', case_type: 'CC', cause_title: 'State Bank of India vs Rohit Sharma', nature: 'criminal', status_normalized: 'disposed', filing_date: '2019-07-02', decision_date: '2021-01-20', court: { name: 'Chief Judicial Magistrate, Gautam Buddha Nagar', type: 'DC', state: 'Uttar Pradesh' }, subject_party: { role: 'respondent' }, acts: ['Negotiable Instruments Act, 1881'], sections: ['138'], match_confidence: 74, match_band: 'probable', severity: 'medium', convicted: false },
    ],
    completed_at: new Date().toISOString(),
  } : { risk: { score: 4, band_5: 'low', headline: 'No court records found for this subject', rationale: [], confidence: 0.9 }, summary: { total_matches: 0, records_screened: 112, pending_matters: 0 }, matches: [], completed_at: new Date().toISOString() };
  return { data: { id: `test_${Date.now().toString(36)}`, ...legalReportResult(report, input) } };
}
