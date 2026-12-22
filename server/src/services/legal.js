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

// ---------- Court case detail: the full record of one case by its CNR (instant, billed per case) ----------
export const CNR_RE = /^[A-Z]{4}[A-Z0-9]{2}\d{10}$/;
export function validateCnr(v) {
  const cnr = String(v ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (!CNR_RE.test(cnr)) return { error: err(400, 'INVALID_CNR', 'cnr must be the 16-character CNR number of the case, e.g. DLHC010012342024') };
  return { cnr };
}
const arr = (v, max = 200) => (Array.isArray(v) ? v : []).slice(0, max);
const joinStr = (v) => (Array.isArray(v) ? v.filter(Boolean).join('; ') : text(v));
// eCourts order file name → what our clients pass to download it (no URL to the provider)
const orderFile = (u) => { const f = String(u || '').split(/[/?#]/).filter(Boolean).pop(); return f ? decodeURIComponent(f) : null; };

/** eCourts case detail → what we return to clients. */
export function courtCaseResult(d = {}) {
  const c = d.courtCaseData || d.case || d || {};
  const pet = strs(c.petitioners, 50); const res = strs(c.respondents, 50);
  const fir = c.firDetails && (c.firDetails.caseNumber || c.firDetails.policeStation) ? { fir_number: text(c.firDetails.caseNumber), police_station: text(c.firDetails.policeStation), year: text(c.firDetails.year) } : null;
  return {
    cnr: text(c.cnr),
    title: [pet[0], res[0]].filter(Boolean).join(' vs ') || null,
    case_type: text(c.caseType ?? c.caseTypeRaw),
    case_number: text(c.registrationNumber ?? c.caseNumber),
    filing_number: text(c.filingNumber),
    case_status: text(c.caseStatus),
    court_name: text(c.courtName),
    court_number: text(c.courtNo),
    court_code: text(c.courtCode),
    district: text(c.district),
    state: text(c.state),
    filing_date: day(c.filingDate),
    registration_date: day(c.registrationDate),
    first_hearing_date: day(c.firstHearingDate),
    last_hearing_date: day(c.lastHearingDate),
    next_hearing_date: day(c.nextHearingDate),
    decision_date: day(c.decisionDate),
    purpose: text(c.purpose),
    disposal_type: text(c.disposalType ?? c.disposalTypeRaw),
    case_duration_days: Number.isFinite(c.caseDurationDays) ? c.caseDurationDays : null,
    petitioners: pet,
    respondents: res,
    petitioner_advocates: strs(c.petitionerAdvocates, 30),
    respondent_advocates: strs(c.respondentAdvocates, 30),
    judges: strs(c.judges, 20),
    acts_and_sections: joinStr(c.actsAndSections),
    provisions: arr(c.provisions, 50).map((x) => ({ act: text(x?.act), section: text([x?.unit, x?.number].filter(Boolean).join(' ')) })).filter((x) => x.act || x.section),
    fir,
    hearings: arr(c.historyOfCaseHearings).map((h) => ({ date: day(h?.hearingDate) || day(h?.businessOnDate), judge: text(h?.judge), purpose: text(h?.purposeOfListing) })),
    interim_orders: arr(c.interimOrders).map((o) => ({ date: day(o?.orderDate), description: text(o?.description), file: orderFile(o?.orderUrl) })),
    judgments: arr(c.judgmentOrders).map((o) => ({ date: day(o?.orderDate), type: text(o?.orderType), file: orderFile(o?.orderUrl) })),
    tagged_matters: arr(c.taggedMatters, 50).map((t) => ({ type: text(t?.type), case_number: text(t?.caseNumber) })).filter((t) => t.case_number),
    counts: { hearings: Number(c.hearingCount) || arr(c.historyOfCaseHearings).length, orders: Number(c.orderCount) || 0, judgments: Number(c.judgmentCount) || 0, interlocutory_applications: Number(c.iaCount) || 0 },
    last_updated: text(d.entityInfo?.dateModified),
  };
}

export async function getCourtCase(rawCnr, meta) {
  const { cnr, error } = validateCnr(rawCnr);
  if (error) return error;
  const label = `Court case detail: ${cnr}`;
  const charge = await chargeForCheck(meta.createdBy, 'COURT_CASE', label);
  if (charge.error) return charge.error;

  const common = { type: 'COURT_CASE', reference: cnr };
  const r = await callEcourts('GET', `/api/partner/case/${encodeURIComponent(cnr)}`, { timeout: 45000 });
  if (!r.ok) {
    const notFound = r.status === 404;
    const e = notFound ? { code: 'CASE_NOT_FOUND', message: `No case found with CNR ${cnr}` } : providerError(r, 'Court case detail');
    const record = await Verification.create({ ...common, status: notFound ? 'NOT_VERIFIED' : 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} ${notFound ? 'not found' : `failed (${e.code})`}`);
    return { status: notFound ? 404 : r.status >= 500 ? r.status : 422, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
  }
  const result = courtCaseResult(r.data);
  const record = await Verification.create({ ...common, inputName: result.title || undefined, status: 'VERIFIED', result, chargedPaise: charge.pricePaise, ...meta });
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
  const notes = text(b.notes)?.slice(0, 500) || null;
  const ticket = b.ticket_size == null || b.ticket_size === '' ? null : Number(b.ticket_size);
  if (ticket != null && (!Number.isFinite(ticket) || ticket < 0 || ticket > 1e12)) return { error: err(400, 'INVALID_TICKET_SIZE', 'ticket_size must be a positive number (the deal or loan amount in ₹)') };
  const common = { addresses, purpose, client_ref_no: ref, ...(notes && { notes }), ...(ticket != null && { ticket_size: ticket }) };
  if (type === 'individual') {
    const name = cleanName(b.name); const father = cleanName(b.father_name);
    if (!NAME_RE.test(name)) return { error: err(400, 'INVALID_NAME', 'name must be 2 to 100 characters') };
    if (!NAME_RE.test(father)) return { error: err(400, 'INVALID_FATHER_NAME', "father_name is required for an individual: 2 to 100 characters") };
    const dob = text(b.date_of_birth ?? b.dob);
    if (!dob) return { error: err(400, 'MISSING_DOB', 'date_of_birth is required for an individual: YYYY-MM-DD') };
    if (!addresses.length) return { error: err(400, 'MISSING_ADDRESS', 'addresses is required for an individual: at least one address, e.g. ["Sector 5, Noida, Uttar Pradesh"]') };
    if ((!DATE_RE.test(dob) || Number.isNaN(Date.parse(`${dob}T00:00:00Z`)) || Date.parse(dob) > Date.now())) return { error: err(400, 'INVALID_DOB', 'date_of_birth must be a past date, YYYY-MM-DD') };
    const aliases = strs(b.aliases, 5).map(cleanName).filter((a) => NAME_RE.test(a));
    const gender = text(b.gender)?.toLowerCase() || null;
    if (gender && !['male', 'female', 'other'].includes(gender)) return { error: err(400, 'INVALID_GENDER', 'gender must be male, female or other') };
    return { input: { subject_type: type, name, father_name: father, date_of_birth: dob, ...(aliases.length && { aliases }), ...(gender && { gender }), ...common } };
  }
  const company = cleanName(b.company_name ?? b.name);
  if (company.length < 2 || company.length > 150) return { error: err(400, 'INVALID_COMPANY_NAME', 'company_name must be 2 to 150 characters') };
  const cin = text(b.cin)?.toUpperCase() || null;
  const gst = text(b.gst ?? b.gstin)?.toUpperCase() || null;
  const pan = text(b.pan)?.toUpperCase() || null;
  if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) return { error: err(400, 'INVALID_PAN', 'pan must be 10 characters, e.g. AAACV1234C') };
  const companyType = text(b.company_type)?.slice(0, 60) || null;
  const directors = strs(b.directors, 10).map((d) => d.slice(0, 100));
  return { input: { subject_type: type, company_name: company, ...(cin && { cin }), ...(gst && { gst }), ...(pan && { pan }), ...(companyType && { company_type: companyType }), directors, ...common } };
}

const subjectName = (i) => i.name || i.company_name;
const subjectOf = (i) => (i.subject_type === 'individual'
  ? { name: i.name, father_name: i.father_name, ...(i.aliases && { aliases: i.aliases }), ...(i.date_of_birth && { date_of_birth: i.date_of_birth }), ...(i.addresses.length && { addresses: i.addresses }), ...(i.gender && { gender: i.gender }), ...(i.notes && { notes: i.notes }) }
  : { company_name: i.company_name, ...(i.cin && { cin: i.cin }), ...(i.gst && { gst: i.gst }), ...(i.pan && { pan: i.pan }), ...(i.company_type && { company_type: i.company_type }), ...(i.directors.length && { directors: i.directors }), ...(i.addresses.length && { registered_addresses: i.addresses }), ...(i.notes && { notes: i.notes }) });

// Which subject details a case matched on: { name, father_name, date_of_birth, address } each true | 'partial' | false
const MATCH_KEYS = ['name', 'father_name', 'date_of_birth', 'address'];
function matchedOn(v) {
  if (Array.isArray(v)) { const set = new Set(v.map((x) => String(x).toLowerCase())); return Object.fromEntries(MATCH_KEYS.map((k) => [k, set.has(k)])); }
  if (v && typeof v === 'object') return Object.fromEntries(MATCH_KEYS.filter((k) => k in v).map((k) => [k, v[k] === 'partial' ? 'partial' : !!v[k]]));
  return null;
}

// The matched party's details as written in the court record (name, father's name, DOB or age, address)
function partyOf(p) {
  if (!p || typeof p !== 'object') return null;
  const o = { name: text(p.name), father_name: text(p.father_name ?? p.relation_name), date_of_birth: day(p.date_of_birth ?? p.dob), age: Number.isFinite(p.age) ? p.age : null, address: text(p.address) };
  return Object.values(o).some((v) => v != null && v !== '') ? o : null;
}

/** The parts of a finished report we keep and return (no AI prompts, engine internals or provenance). */
export function legalReportResult(d = {}, input) {
  const risk = d.risk || {}; const s = d.summary || {};
  const matches = (Array.isArray(d.matches) ? d.matches : []).slice(0, 100).map((m) => ({
    category: text(m.category), cnr: text(m.cnr), case_number: text(m.case_number), case_type: text(m.case_type),
    title: text(m.cause_title), nature: text(m.nature), status: text(m.status_normalized ?? m.status),
    filing_date: day(m.filing_date), decision_date: day(m.decision_date), next_hearing_date: day(m.next_hearing_date),
    court: m.court ? { name: text(m.court.name), type: text(m.court.type), state: text(m.court.state) } : null,
    role: text(m.subject_party?.role),
    party: partyOf(m.subject_party),
    acts: strs(m.acts, 10), sections: strs(m.sections, 20),
    match_confidence: Number.isFinite(m.match_confidence) ? m.match_confidence : null,
    match_band: text(m.match_band), severity: text(m.severity), convicted: m.convicted ?? null,
    matched_on: matchedOn(m.matched_on ?? m.match_signals ?? m.matched_fields),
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
    body: { subject_type: input.subject_type, subject: subjectOf(input), config: { model: 'eCI-1.0', ...(input.purpose && { purpose: input.purpose }), ...(input.ticket_size != null && { ticket_size: input.ticket_size }), client_ref_no: input.client_ref_no || String(charge.txn?._id || '').slice(-12) || undefined } },
  });
  if (!r.ok) {
    // eCourts submit errors (docs: LegalCheck Submit): queue full (3 running), submissions paused, bad body
    const e = r.code === 'LEGAL_CHECK_QUEUE_FULL'
      ? { code: 'BUSY', message: 'Too many legal checks are running right now. Please try again in a minute.' }
      : r.code === 'LEGAL_CHECK_UNAVAILABLE'
        ? { code: 'SERVICE_UNAVAILABLE', message: 'New legal checks are paused for a short while. Please try again later.' }
        : r.code === 'VALIDATION_ERROR'
          ? { code: 'INVALID_REQUEST', message: r.message || 'The legal check details could not be accepted. Check the fields and try again.' }
          : providerError(r, 'Legal check');
    const record = await Verification.create({ ...common, status: 'FAILED', error: e, ...meta });
    linkTxn(charge.txn, record);
    const bal = await refundCheck(charge.txn, `Refund: ${label} not accepted (${e.code})`);
    return { status: r.code === 'LEGAL_CHECK_QUEUE_FULL' ? 429 : r.code === 'LEGAL_CHECK_UNAVAILABLE' ? 503 : r.status >= 500 ? r.status : 422, body: { error: { ...e, ...(bal != null && { refunded: true }) } } };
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

/** A finished legal check for its PDF: { report, input, meta } or an error (not found / not finished yet). */
export async function legalCheckForPdf(id, owner) {
  const v = await Verification.findOne({ _id: id, type: 'LEGAL_CHECK', ...(owner && { createdBy: owner }) }).lean();
  if (!v) return { error: err(404, 'NOT_FOUND', 'No legal check with this id') };
  const fresh = await refreshLegalCheck(v);
  const report = publicLegal(fresh);
  if (report.status !== 'completed') {
    return { error: report.status === 'failed' ? err(409, 'CHECK_FAILED', 'This legal check failed, so there is no report') : err(409, 'NOT_READY', 'The report is not ready yet: wait until status is completed') };
  }
  return { report, input: fresh.result?.input || {}, meta: { id: String(fresh._id), createdAt: fresh.createdAt } };
}

// ---------- Test mode (sample data, nothing charged) ----------
const SAMPLE_CASES = [
  { cnr: 'DLHC010012342024', caseType: 'CS(COMM)', registrationNumber: 'CS(COMM)/245/2024', caseStatus: 'PENDING', courtCode: 'DLHC01', courtLevel: 'HC', filingDate: '2024-03-12', registrationDate: '2024-03-15', nextHearingDate: '2026-12-18', petitioners: ['Rohit Sharma'], respondents: ['ABC Traders Pvt Ltd'], petitionerAdvocates: ['Anil Mehta'], judges: ['Hon. Justice R. Kumar'], actsAndSections: ['Commercial Courts Act, 2015'] },
  { cnr: 'UPGB020045672019', caseType: 'CC', registrationNumber: 'CC/1123/2019', caseStatus: 'DISPOSED', courtCode: 'UPGB02', courtLevel: 'DC', filingDate: '2019-07-02', registrationDate: '2019-07-05', decisionDate: '2021-01-20', petitioners: ['State Bank of India'], respondents: ['Rohit Sharma'], petitionerAdvocates: ['S. Verma'], judges: ['Shri P. Singh'], actsAndSections: ['Negotiable Instruments Act, 1881 s.138'] },
];
const normName = (n) => String(n || '').toLowerCase().replace(/\b(pvt|private|ltd|limited)\b\.?/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const isParty = (list, n) => list.some((p) => normName(p) === normName(n));

export function sandboxCourtSearch(body) {
  const { input, error } = validateCourtSearch(body);
  if (error) return { error };
  // Test data: "Rohit Sharma" (2 cases) or "ABC Traders Pvt Ltd" (1 case) are found; any other name finds nothing
  let hits = SAMPLE_CASES.filter((c) => isParty([...c.petitioners, ...c.respondents], input.name));
  if (input.party === 'petitioner') hits = hits.filter((c) => isParty(c.petitioners, input.name));
  if (input.party === 'respondent') hits = hits.filter((c) => isParty(c.respondents, input.name));
  if (input.court_levels.length) hits = hits.filter((c) => input.court_levels.includes(c.courtLevel));
  return { data: courtSearchResult({ results: input.page === 1 ? hits : [], totalHits: hits.length, page: input.page, pageSize: input.page_size, totalPages: hits.length ? 1 : 0, hasNextPage: false }, input) };
}

// Sample full records for the two sample cases (Test mode case detail)
const SAMPLE_DETAIL = {
  DLHC010012342024: { courtName: 'Delhi High Court', courtNo: '12', state: 'Delhi', district: 'New Delhi', filingNumber: 'CS(COMM)/1871/2024', firstHearingDate: '2024-04-02', lastHearingDate: '2026-10-14', purpose: 'Arguments', respondentAdvocates: ['Neha Kapoor'], hearingCount: 9, orderCount: 3,
    historyOfCaseHearings: [
      { hearingDate: '2026-10-14', judge: 'Hon. Justice R. Kumar', purposeOfListing: 'Arguments' },
      { hearingDate: '2026-07-21', judge: 'Hon. Justice R. Kumar', purposeOfListing: 'Admission / denial of documents' },
      { hearingDate: '2025-11-03', judge: 'Hon. Justice R. Kumar', purposeOfListing: 'Framing of issues' },
      { hearingDate: '2024-04-02', judge: 'Hon. Justice R. Kumar', purposeOfListing: 'First hearing' },
    ],
    interimOrders: [
      { orderDate: '2026-10-14', description: 'Arguments heard in part. List on next date.', orderUrl: 'DLHC010012342024_2026-10-14.pdf' },
      { orderDate: '2024-04-02', description: 'Summons issued to the defendant. Interim protection granted.', orderUrl: 'DLHC010012342024_2024-04-02.pdf' },
    ] },
  UPGB020045672019: { courtName: 'Chief Judicial Magistrate, Gautam Buddha Nagar', courtNo: '4', state: 'Uttar Pradesh', district: 'Gautam Buddha Nagar', filingNumber: 'CC/3390/2019', firstHearingDate: '2019-08-01', lastHearingDate: '2021-01-20', disposalType: 'Compounded', respondentAdvocates: ['R. K. Tiwari'], hearingCount: 11, judgmentCount: 1,
    firDetails: null,
    historyOfCaseHearings: [
      { hearingDate: '2021-01-20', judge: 'Shri P. Singh', purposeOfListing: 'Final order' },
      { hearingDate: '2020-09-15', judge: 'Shri P. Singh', purposeOfListing: 'Evidence' },
      { hearingDate: '2019-08-01', judge: 'Shri P. Singh', purposeOfListing: 'Appearance' },
    ],
    judgmentOrders: [{ orderDate: '2021-01-20', orderType: 'Final order', orderUrl: 'UPGB020045672019_2021-01-20.pdf' }] },
};
export const SAMPLE_CNRS = SAMPLE_CASES.map((c) => c.cnr);

export function sandboxCourtCase(rawCnr) {
  const { cnr, error } = validateCnr(rawCnr);
  if (error) return { error };
  const base = SAMPLE_CASES.find((c) => c.cnr === cnr);
  if (!base) return { error: err(404, 'CASE_NOT_FOUND', `No case found with CNR ${cnr}. Test mode: try ${SAMPLE_CNRS.join(' or ')}`) };
  return { data: courtCaseResult({ courtCaseData: { ...base, ...SAMPLE_DETAIL[cnr], actsAndSections: base.actsAndSections } }) };
}

export function sandboxLegalCheck(body) {
  const { input, error } = validateLegalCheck(body);
  if (error) return { error };
  // Test data (individual "Rohit Sharma"): the sample person is s/o Suresh Sharma, born 15-01-1990, of Noida.
  //   all of father's name, DOB and address match = exact match (confirmed); some match = partial (probable);
  //   none match = similar name only (possible). "Rohit Verma" = similar-name cases, company "ABC Traders Pvt Ltd"
  //   = 1 matched case, anything else = clear (no cases)
  const name = normName(subjectName(input));
  const at = () => new Date().toISOString();
  const CASE_DL = { category: 'litigation', cnr: 'DLHC010012342024', case_number: 'CS(COMM)/245/2024', case_type: 'CS(COMM)', cause_title: 'Rohit Sharma vs ABC Traders Pvt Ltd', nature: 'civil', status_normalized: 'pending', filing_date: '2024-03-12', next_hearing_date: '2026-12-18', court: { name: 'Delhi High Court', type: 'HC', state: 'Delhi' }, acts: ['Commercial Courts Act, 2015'], severity: 'medium', convicted: false };
  const CASE_UP = { category: 'litigation', cnr: 'UPGB020045672019', case_number: 'CC/1123/2019', case_type: 'CC', cause_title: 'State Bank of India vs Rohit Sharma', nature: 'criminal', status_normalized: 'disposed', filing_date: '2019-07-02', decision_date: '2021-01-20', court: { name: 'Chief Judicial Magistrate, Gautam Buddha Nagar', type: 'DC', state: 'Uttar Pradesh' }, subject_party: { role: 'respondent' }, acts: ['Negotiable Instruments Act, 1881'], sections: ['138'], severity: 'medium', convicted: false };
  let report;
  if (input.subject_type === 'individual' && name === 'rohit sharma') {
    const fa = normName(input.father_name);
    const on = {
      name: true,
      father_name: fa === 'suresh sharma' ? true : fa.split(' ')[0] === 'suresh' ? 'partial' : false,
      date_of_birth: input.date_of_birth === '1990-01-15',
      address: /noida|gautam buddha nagar/i.test((input.addresses || []).join(' ')),
    };
    const parts = [on.father_name, on.date_of_birth, on.address];
    const exact = parts.every((x) => x === true);
    const some = parts.some(Boolean);
    const band = exact ? 'confirmed' : some ? 'probable' : 'possible';
    const conf = exact ? 96 : some ? 55 + parts.filter((x) => x === true).length * 10 + parts.filter((x) => x === 'partial').length * 5 : 38;
    const miss = [['father_name', "father's name"], ['date_of_birth', 'date of birth'], ['address', 'address']].filter(([k]) => on[k] !== true).map(([, l]) => l);
    const why = exact ? "Name, father's name, date of birth and address all match the party in these cases"
      : `Name matches; ${miss.join(', ')} ${miss.length > 1 ? 'do' : 'does'} not fully match the party in these cases`;
    // Other people named Rohit Sharma: always similar-name only (father's name, DOB and address do not match)
    const others = [
      { category: 'litigation', cnr: 'MHMU010034562022', case_number: 'CC/5512/2022', case_type: 'CC', cause_title: 'State of Maharashtra vs Rohit Sharma S/o Vinod Sharma', nature: 'criminal', status_normalized: 'pending', filing_date: '2022-05-18', next_hearing_date: '2027-01-11', court: { name: 'Metropolitan Magistrate Court, Andheri', type: 'DC', state: 'Maharashtra' }, subject_party: { role: 'respondent', name: 'Rohit Sharma', father_name: 'Vinod Sharma', age: 41, address: 'Andheri East, Mumbai, Maharashtra' }, acts: ['Indian Penal Code, 1860'], sections: ['420'], match_confidence: 32, match_band: 'possible', severity: 'low', convicted: false, matched_on: { name: true, father_name: false, date_of_birth: false, address: false } },
      { category: 'litigation', cnr: 'KAHC010078902020', case_number: 'WP/7890/2020', case_type: 'WP', cause_title: 'Rohit K Sharma vs Karnataka Housing Board', nature: 'civil', status_normalized: 'disposed', filing_date: '2020-09-03', decision_date: '2022-02-14', court: { name: 'High Court of Karnataka', type: 'HC', state: 'Karnataka' }, subject_party: { role: 'petitioner', name: 'Rohit K Sharma', father_name: 'Krishan Sharma', date_of_birth: '1979-11-02', address: 'Jayanagar, Bengaluru, Karnataka' }, acts: ['Constitution of India'], sections: ['226'], match_confidence: 27, match_band: 'possible', severity: 'low', convicted: false, matched_on: { name: 'partial', father_name: false, date_of_birth: false, address: false } },
    ];
    const REC = { name: 'Rohit Sharma', father_name: 'Suresh Sharma', date_of_birth: '1990-01-15', address: 'Sector 5, Noida, Uttar Pradesh' };
    const cases = [{ ...CASE_DL, subject_party: { role: 'petitioner', ...REC } }, { ...CASE_UP, subject_party: { role: 'respondent', ...REC, address: 'Sector 62, Noida, Gautam Buddha Nagar, Uttar Pradesh' } }].map((c) => ({ ...c, match_confidence: conf, match_band: band, matched_on: on, ...(band === 'possible' && { severity: 'low' }) })).concat(others);
    report = band === 'possible' ? {
      risk: { score: 8, band_5: 'clear', headline: 'No court records confirmed for this subject; 4 cases with a similar name shown for review', rationale: [why], confidence: 0.86 },
      summary: { total_matches: 4, records_screened: 148, pending_matters: 0, by_band: { possible: 4 } }, matches: cases, completed_at: at(),
    } : {
      risk: { score: exact ? 62 : 41, band_5: exact ? 'elevated' : 'moderate', headline: `${exact ? 'Exact match' : 'Partial match'}: 1 pending commercial suit and 1 disposed cheque-bounce case`, rationale: [why, 'Pending civil suit in Delhi High Court', 'Disposed NI Act s.138 complaint (2021)'], confidence: exact ? 0.95 : 0.7 },
      summary: { total_matches: 4, records_screened: 148, pending_matters: 1, next_hearing_date: '2026-12-18', by_band: { [band]: 2, possible: 2 } }, matches: cases, completed_at: at(),
    };
  } else if (input.subject_type === 'individual' && name === 'rohit verma') {
    report = {
      risk: { score: 8, band_5: 'clear', headline: 'No court records confirmed for this subject; 2 cases with a similar name shown for review', rationale: ['Father\'s name, date of birth and address do not match the parties in these cases'], confidence: 0.86 },
      summary: { total_matches: 2, records_screened: 131, pending_matters: 0, by_band: { possible: 2 } },
      matches: [
        { ...CASE_DL, cause_title: 'Rohit Varma vs ABC Traders Pvt Ltd', subject_party: { role: 'petitioner', name: 'Rohit Varma', father_name: 'Dinesh Varma', address: 'Karol Bagh, New Delhi' }, match_confidence: 41, match_band: 'possible', severity: 'low', matched_on: { name: 'partial', father_name: false, date_of_birth: false, address: false } },
        { ...CASE_UP, cause_title: 'State Bank of India vs Rohit Verma S/o Suresh Verma', subject_party: { role: 'respondent', name: 'Rohit Verma', father_name: 'Suresh Verma', age: 52, address: 'Greater Noida, Uttar Pradesh' }, match_confidence: 35, match_band: 'possible', severity: 'low', matched_on: { name: true, father_name: false, date_of_birth: false, address: false } },
      ],
      completed_at: at(),
    };
  } else if (input.subject_type === 'company' && name === 'abc traders') {
    report = {
      risk: { score: 38, band_5: 'moderate', headline: '1 pending commercial suit against the company', rationale: ['Respondent in a pending commercial suit in Delhi High Court'], confidence: 0.88 },
      summary: { total_matches: 1, records_screened: 96, pending_matters: 1, next_hearing_date: '2026-12-18', by_band: { confirmed: 1 } },
      matches: [{ ...CASE_DL, subject_party: { role: 'respondent', name: 'ABC Traders Pvt Ltd', address: 'Connaught Place, New Delhi' }, match_confidence: 95, match_band: 'confirmed' }],
      completed_at: at(),
    };
  } else {
    report = { risk: { score: 4, band_5: 'clear', headline: 'No court records found for this subject', rationale: [], confidence: 0.9 }, summary: { total_matches: 0, records_screened: 112, pending_matters: 0 }, matches: [], completed_at: at() };
  }
  return { data: { id: `test_${Date.now().toString(36)}`, ...legalReportResult(report, input) } };
}
