// Public developer API: clients call this from their own backend with a vt_test_ / vt_live_ key.
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import rateLimit from 'express-rate-limit';
import ApiKey from '../models/ApiKey.js';
import User, { isLive, productEnabled, disabledError } from '../models/User.js';
import ReportFile from '../models/ReportFile.js';
import Verification from '../models/Verification.js';
import { hashKey } from './keys.js';
import { searchCourtCases, getCourtCase, submitLegalCheck, getLegalCheck, legalCheckForPdf, sandboxCourtSearch, sandboxCourtCase, sandboxLegalCheck } from '../services/legal.js';
import { rateLimitFor } from '../services/rateLimit.js';
import { maintenanceError, currentStatus } from '../services/serviceStatus.js';
import { renderLegalPdf } from '../services/legalPdf.js';
import { validateRows, submitBulkTest, submitBulkLive, refreshBulk, bulkView, BULK_MAX } from '../services/bankBulk.js';
import BankBulk from '../models/BankBulk.js';
import { TXN_RE, verifyPan, validateAadhaarInit, initAadhaar, fetchAadhaar, aadhaarToMaskedPan, screenSanctions, cibilReport, cibilPdfReport, verifyGst, verifyBank, verifyDl, verifyVoter, verifyPassport, verifyAadhaarVal } from '../services/kyc.js';
import { sandboxPan, sandboxInit, sandboxFetch, isSandboxTxn, sandboxAadhaarPan, sandboxSanctions, sandboxCibil, sandboxCibilPdf, sandboxGst, sandboxBank, sandboxDl, sandboxVoter, sandboxPassport, sandboxAadhaarVal } from '../services/sandbox.js';

const router = Router();
const fail = (res, status, code, message) => res.status(status).json({ error: { code, message, request_id: res.locals.requestId } });

// Every response carries a request id for support/debugging
router.use((req, res, next) => {
  res.locals.requestId = randomUUID();
  res.set('X-Request-Id', res.locals.requestId);
  next();
});

// --- Auth: X-API-Key header (or Authorization: Bearer <key>)
async function apiKeyAuth(req, res, next) {
  const h = req.get('x-api-key') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const key = String(h || '').trim();
  if (!/^vt_(test|live)_[A-Za-z0-9]{32}$/.test(key)) return fail(res, 401, 'INVALID_API_KEY', 'Missing or malformed API key. Send it in the X-API-Key header.');
  try {
    const k = await ApiKey.findOne({ keyHash: hashKey(key) });
    if (!k) return fail(res, 401, 'INVALID_API_KEY', `This API key is not recognised on this server (${req.get('host')}). Check you copied the whole key and are calling the same site where it was created.`);
    if (k.revokedAt) return fail(res, 401, 'API_KEY_REVOKED', `This API key (${k.prefix}…) was revoked on ${k.revokedAt.toISOString().slice(0, 10)}. Create a new key on the API Keys page.`);
    const owner = await User.findOne({ username: k.owner, active: true }).lean();
    if (!owner) return fail(res, 403, 'ACCOUNT_DISABLED', 'The account that owns this key is disabled.');
    if (k.mode === 'live' && !isLive(owner)) return fail(res, 403, 'LIVE_NOT_ENABLED', 'Live mode is not enabled for this account. Use a test key, or ask your administrator to enable Live mode.');
    req.apiKey = k;
    req.apiOwner = owner;
    req.apiMode = k.mode;
    req.apiUser = k.owner;
    // Record usage at most once a minute per key
    if (!k.lastUsedAt || Date.now() - k.lastUsedAt.getTime() > 60_000) {
      ApiKey.updateOne({ _id: k._id }, { lastUsedAt: new Date() }).catch(() => {});
    }
    next();
  } catch (e) { next(e); }
}

const perKeyLimit = rateLimit({
  windowMs: 60_000,
  limit: (req) => rateLimitFor(req.apiOwner), // admin-set: the client's own limit, else the default
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.apiKey?._id),
  handler: (req, res) => fail(res, 429, 'RATE_LIMITED', `Too many requests: ${req.rateLimit?.limit} per minute per key. Retry after the Retry-After header.`),
});

router.use(apiKeyAuth, perKeyLimit);

// Verifications the super admin switched off for this client are refused (fetching a stored CIBIL PDF stays allowed)
const SERVICE_OF = { 'pan/verify': 'PAN', 'aadhaar/init': 'AADHAAR', 'aadhaar-pan/check': 'AADHAAR_PAN', 'sanctions/screen': 'SANCTIONS', 'cibil/report': 'CIBIL', 'cibil/pdf': 'CIBIL', 'gst/verify': 'GST', 'bank/verify': 'BANK', 'bank/bulk': 'BANK', 'dl/verify': 'DL', 'voter/verify': 'VOTER', 'passport/verify': 'PASSPORT', 'aadhaar-validation/verify': 'AADHAAR_VAL', 'court/search': 'COURT_SEARCH', 'legal-check': 'LEGAL_CHECK' };
router.use(async (req, res, next) => {
  const product = req.method === 'POST' && SERVICE_OF[req.path.replace(/^\/+|\/+$/g, '')];
  if (product && !productEnabled(req.apiOwner, product)) return fail(res, 403, disabledError.code, disabledError.message);
  // Down / under maintenance (blocked by the super admin): live keys get 503, test keys keep returning sample data
  if (product) {
    try {
      const m = await maintenanceError(product, { live: req.apiMode === 'live' });
      if (m) {
        if (m.retry_after) res.set('Retry-After', String(Math.max(60, Math.ceil((new Date(m.retry_after) - Date.now()) / 1000))));
        return fail(res, 503, m.code, m.message);
      }
    } catch (e) { return next(e); }
  }
  next();
});

// GET /v1/status → current announcement and any verification that is slow, down or under maintenance
router.get('/status', async (_req, res) => {
  const s = await currentStatus();
  res.json({
    announcement: s.announcement,
    services: Object.fromEntries(Object.entries(s.services).map(([p, v]) => [p, { status: v.status, note: v.note, until: v.until, accepting_requests: !v.block }])),
    request_id: res.locals.requestId,
  });
});

const meta = (req) => ({ createdBy: req.apiUser, source: 'api', apiKeyId: req.apiKey._id });

// POST /v1/pan/verify { pan, name, dob }
router.post('/pan/verify', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxPan(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await verifyPan(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// POST /v1/aadhaar/init { firstName, lastName, mobile | emailId, redirectionUrl? }
router.post('/aadhaar/init', async (req, res) => {
  const id = res.locals.requestId;
  const { error, input } = validateAadhaarInit(req.body);
  if (error) return res.status(error.status).json({ error: { ...error.body.error, request_id: id } });

  if (req.apiMode === 'test') return res.json({ request_id: id, mode: 'test', ...sandboxInit(input, { req }) });
  const r = await initAadhaar(input, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// POST /v1/aadhaar/fetch { transaction_id }
router.post('/aadhaar/fetch', async (req, res) => {
  const id = res.locals.requestId;
  const txn = String(req.body?.transaction_id || '').trim();
  if (!TXN_RE.test(txn)) return fail(res, 400, 'INVALID_TXN', 'transaction_id must be the numeric id returned by /v1/aadhaar/init');

  if (req.apiMode === 'test') {
    if (!isSandboxTxn(txn)) return fail(res, 404, 'NOT_FOUND', 'Unknown sandbox transaction. Test keys can only fetch ids from a test /v1/aadhaar/init.');
    const r = sandboxFetch(txn);
    if (r.state === 'PENDING') return res.json({ request_id: id, mode: 'test', status: 'pending', message: 'Customer has not finished DigiLocker yet. Poll again.' });
    if (r.state === 'FAILED') return res.json({ request_id: id, mode: 'test', status: 'failed', error: r.error });
    return res.json({ request_id: id, mode: 'test', status: 'verified', data: r.data });
  }

  const record = await Verification.findOne({ type: 'AADHAAR', transactionId: txn, createdBy: req.apiUser });
  if (!record) return fail(res, 404, 'NOT_FOUND', 'No Aadhaar verification with this transaction_id was started from your account.');
  const r = await fetchAadhaar(record);
  const body = { request_id: id, mode: 'live', status: r.state.toLowerCase() };
  if (r.state === 'VERIFIED') body.data = r.data;
  if (r.state === 'PENDING') { body.message = 'Customer has not finished DigiLocker yet. Poll again.'; if (r.retryAfter) body.retry_after = r.retryAfter; }
  if (r.state === 'FAILED') body.error = r.error;
  res.json(body);
});

// POST /v1/aadhaar-pan/check { aadhaar }  → is a PAN linked to this Aadhaar? (masked PAN only)
router.post('/aadhaar-pan/check', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxAadhaarPan(req.body?.aadhaar);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await aadhaarToMaskedPan(req.body?.aadhaar, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// POST /v1/sanctions/screen { name, type?, dob?, threshold? } → UN / OFAC / EU sanctions lists
router.post('/sanctions/screen', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxSanctions(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await screenSanctions(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// POST /v1/cibil/report { fullname, pan, gender, mobile } → CIBIL score, credit summary, accounts and a link to the full report
router.post('/cibil/report', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxCibil(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await cibilReport(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: reportId, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', report_id: reportId, ...data });
});

// POST /v1/cibil/pdf { fullname, pan, gender, mobile } → CIBIL score + report_pdf_url (download the PDF with the same API key)
router.post('/cibil/pdf', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxCibilPdf(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    const { has_pdf: _pdf, ...sample } = r.data;
    return res.json({ request_id: id, mode: 'test', ...sample, report_pdf_url: null });
  }
  const r = await cibilPdfReport(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: reportId, has_pdf: hasPdf, ...data } = r.body;
  const base = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  res.json({ request_id: id, mode: 'live', report_id: reportId, ...data, report_pdf_url: hasPdf ? `${base}/v1/cibil/pdf/${reportId}` : null });
});

// POST /v1/gst/verify { gstin, business_name } → GSTIN status, legal and trade name, registration and address details
router.post('/gst/verify', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxGst(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await verifyGst(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// POST /v1/bank/verify { account_number, ifsc, name? } → penny drop: is the account valid, and the holder's name at the bank
router.post('/bank/verify', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxBank(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await verifyBank(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// POST /v1/bank/bulk { entries: [{ reference_id?, account_number, ifsc, name? }] } → starts a bulk check; poll GET /v1/bank/bulk/:bulk_id
const bulkOut = (v) => {
  const { id, source: _s, file_name: _f, created_at, ...rest } = v;
  return { bulk_id: id, created_at, ...rest };
};
router.post('/bank/bulk', async (req, res) => {
  const id = res.locals.requestId;
  const { inputs, error } = validateRows(req.body?.entries ?? req.body?.rows);
  if (error) return res.status(error.status).json({ error: { ...error.body.error, request_id: id } });
  const opts = { createdBy: req.apiUser, source: 'api', apiKeyId: req.apiKey._id };
  const r = req.apiMode === 'test' ? await submitBulkTest(inputs, opts) : await submitBulkLive(inputs, opts);
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  res.status(r.body.status === 'PROCESSING' ? 202 : 200).json({ request_id: id, ...bulkOut(r.body) });
});

// GET /v1/bank/bulk/:bulkId → progress and per-row results (free; poll every 5–10 seconds while status is PROCESSING)
router.get('/bank/bulk/:bulkId', async (req, res) => {
  const id = res.locals.requestId;
  const job = /^[0-9a-f]{24}$/.test(req.params.bulkId) && await BankBulk.findOne({ _id: req.params.bulkId, createdBy: req.apiUser, mode: req.apiMode });
  if (!job) return fail(res, 404, 'NOT_FOUND', `No bulk bank check with this bulk_id for this account and ${req.apiMode} key`);
  res.json({ request_id: id, ...bulkOut(bulkView(await refreshBulk(job))) });
});

// POST /v1/dl/verify { dl_number, dob } → licence holder, status, validity, vehicle classes, address and photo
router.post('/dl/verify', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxDl(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await verifyDl(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// POST /v1/voter/verify { epic_number, name? } → voter's name, relative, age, address, constituency and polling station
router.post('/voter/verify', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxVoter(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await verifyVoter(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// POST /v1/aadhaar-validation/verify { aadhaar_number } → whether the Aadhaar exists: masked number, age range, gender, state, mobile linked
router.post('/aadhaar-validation/verify', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxAadhaarVal(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await verifyAadhaarVal(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// POST /v1/court/search { name, party?, match?, court_levels?, page?, page_size? } → court cases where the name is a party
router.post('/court/search', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxCourtSearch(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await searchCourtCases(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// GET /v1/court/case/:cnr → the full record of one case: parties, advocates, judges, hearings, orders, FIR. Billed per case.
router.get('/court/case/:cnr', async (req, res) => {
  const id = res.locals.requestId;
  if (!productEnabled(req.apiOwner, 'COURT_CASE')) return fail(res, 403, disabledError.code, disabledError.message);
  const m = await maintenanceError('COURT_CASE', { live: req.apiMode === 'live' });
  if (m) return fail(res, 503, m.code, m.message);
  if (req.apiMode === 'test') {
    const r = sandboxCourtCase(req.params.cnr);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await getCourtCase(req.params.cnr, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// POST /v1/legal-check { subject_type, name, father_name | company_name, … } → 202 { check_id, status: queued }. Test keys complete at once.
router.post('/legal-check', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxLegalCheck(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    const { id: checkId, ...data } = r.data;
    return res.json({ request_id: id, mode: 'test', check_id: checkId, ...data });
  }
  const r = await submitLegalCheck(req.body, meta(req));
  if (r.status !== 202) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: checkId, ...data } = r.body;
  res.status(202).json({ request_id: id, mode: 'live', check_id: checkId, ...data });
});

// GET /v1/legal-check/:check_id/pdf → the finished report as a PDF (free; 409 NOT_READY until completed)
router.get('/legal-check/:checkId/pdf', async (req, res) => {
  const id = res.locals.requestId;
  if (/^test_/.test(req.params.checkId)) return fail(res, 404, 'NOT_FOUND', 'Test-key legal checks are not stored, so they have no PDF. Run the check with a live key, or download a sample from the portal in Test mode.');
  if (!/^[0-9a-f]{24}$/.test(req.params.checkId)) return fail(res, 404, 'NOT_FOUND', 'No legal check with this id');
  const r = await legalCheckForPdf(req.params.checkId, req.apiUser);
  if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
  const safe = String(r.report.subject || 'report').replace(/[^\w-]+/g, '_').slice(0, 40);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="legal-check_${safe}.pdf"`, 'Cache-Control': 'private, no-store' });
  renderLegalPdf(r.report, r.input, r.meta, res);
});

// GET /v1/legal-check/:check_id → { status: queued | running | completed | failed, report fields once completed }
router.get('/legal-check/:checkId', async (req, res) => {
  const id = res.locals.requestId;
  if (/^test_/.test(req.params.checkId)) return fail(res, 404, 'NOT_FOUND', 'Test-key legal checks complete immediately: the report is in the POST /v1/legal-check response.');
  if (!/^[0-9a-f]{24}$/.test(req.params.checkId)) return fail(res, 404, 'NOT_FOUND', 'No legal check with this id');
  const r = await getLegalCheck(req.params.checkId, req.apiUser);
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: checkId, ...data } = r.body;
  if (['queued', 'running'].includes(data.status)) res.set('Retry-After', '5');
  res.json({ request_id: id, mode: 'live', check_id: checkId, ...data });
});

// POST /v1/passport/verify { file_number, dob, name? } → passport application holder, type and received date
router.post('/passport/verify', async (req, res) => {
  const id = res.locals.requestId;
  if (req.apiMode === 'test') {
    const r = sandboxPassport(req.body);
    if (r.error) return res.status(r.error.status).json({ error: { ...r.error.body.error, request_id: id } });
    return res.json({ request_id: id, mode: 'test', ...r.data });
  }
  const r = await verifyPassport(req.body, meta(req));
  if (r.status !== 200) return res.status(r.status).json({ error: { ...r.body.error, request_id: id } });
  const { id: _internal, ...data } = r.body;
  res.json({ request_id: id, mode: 'live', ...data });
});

// GET /v1/cibil/pdf/:report_id → the stored report PDF (same API key owner only)
router.get('/cibil/pdf/:id', async (req, res) => {
  const v = /^[a-f0-9]{24}$/.test(req.params.id) && await Verification.findOne({ _id: req.params.id, type: 'CIBIL_PDF', createdBy: req.apiUser }, { _id: 1 }).lean();
  const f = v && await ReportFile.findOne({ verificationId: v._id }).lean();
  if (!f) return fail(res, 404, 'NOT_FOUND', 'No report PDF with this id for your account.');
  res.set({ 'Content-Type': f.contentType, 'Content-Disposition': `attachment; filename="${f.filename}"`, 'Cache-Control': 'private, no-store' });
  res.send(f.data.buffer ? Buffer.from(f.data.buffer) : f.data);
});

router.use((_req, res) => fail(res, 404, 'NOT_FOUND', 'Unknown endpoint. See the integration guide in the API Portal.'));

export default router;

// Sandbox DigiLocker page (no key needed; it's what a test kyc_url opens)
export const sandboxRouter = Router();
sandboxRouter.get('/digilocker/:txn', (req, res) => {
  const txn = isSandboxTxn(req.params.txn) ? req.params.txn : 'invalid';
  const portal = req.query.return === 'portal' && txn !== 'invalid';
  const back = `${process.env.CLIENT_URL || 'http://localhost:5173'}/kyc-done?txnId=${txn}`;
  const btn = 'display:inline-block;padding:10px 16px;border-radius:10px;font-weight:600;text-decoration:none;margin:6px 6px 0 0';
  res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sandbox DigiLocker</title>
<body style="font-family:system-ui,sans-serif;background:#f4f8f8;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px">
<div style="background:#fff;border:1px solid #e3ebeb;border-radius:14px;padding:28px;max-width:440px">
<div style="font-size:12px;font-weight:700;color:#8a5a00;background:#fff5d9;display:inline-block;padding:3px 8px;border-radius:6px">SANDBOX</div>
<h1 style="font-size:20px;margin:12px 0 8px">Simulated DigiLocker consent</h1>
<p style="color:#3d5555">This is a test link. No real Aadhaar data is used. In live mode your customer would sign in to DigiLocker here.</p>
${portal
  ? `<p style="color:#3d5555">Choose what the customer does:</p>
<a style="${btn};background:#0d8b8a;color:#fff" href="${back}&success=true">Approve (share Aadhaar)</a>
<a style="${btn};background:#fff;color:#b42318;border:1px solid #f6cfcb" href="${back}&error_code=DG1001&errMsg=${encodeURIComponent('Customer declined consent (test)')}">Decline</a>`
  : `<p style="color:#3d5555">Now call <code>POST /v1/aadhaar/fetch</code> with transaction_id <code>${txn}</code>.</p>`}</div></body>`);
});
