import { Router } from 'express';
import mongoose from 'mongoose';
import { searchCourtCases, getCourtCase, submitLegalCheck, getLegalCheck, legalCheckForPdf, validateLegalCheck, sandboxCourtSearch, sandboxCourtCase, sandboxLegalCheck } from '../services/legal.js';
import { maintenanceError } from '../services/serviceStatus.js';
import { renderLegalPdf } from '../services/legalPdf.js';
import User, { isLive } from '../models/User.js';

const live = async (req) => isLive(await User.findOne({ username: req.user }).lean());
const send = (res, r) => res.status(r.status).json(r.body);
const testOut = (res, t, status = 200) => (t.error ? res.status(t.error.status).json(t.error.body) : res.status(status).json({ mode: 'test', ...t.data }));

// POST /api/court-search/search { name, party?, match?, court_levels?, page?, page_size? }  (portal, logged-in client)
export const courtSearchRouter = Router();
courtSearchRouter.post('/search', async (req, res) => {
  if (!(await live(req))) return testOut(res, sandboxCourtSearch(req.body));
  send(res, await searchCourtCases(req.body, { createdBy: req.user, source: 'portal' }));
});

// GET /api/court-search/case/:cnr → full case detail (billed per case, refunded if it fails)
courtSearchRouter.get('/case/:cnr', async (req, res) => {
  if (!(await live(req))) return testOut(res, sandboxCourtCase(req.params.cnr));
  const m = await maintenanceError('COURT_CASE', { live: true });
  if (m) return res.status(503).json({ error: { code: m.code, message: m.message } });
  send(res, await getCourtCase(req.params.cnr, { createdBy: req.user, source: 'portal' }));
});

// POST /api/legal-check { subject_type, name, father_name | company_name, … } → 202 { id, status: queued }
// GET  /api/legal-check/:id → status, and the report once completed
export const legalCheckRouter = Router();
legalCheckRouter.post('/', async (req, res) => {
  if (!(await live(req))) return testOut(res, sandboxLegalCheck(req.body));
  send(res, await submitLegalCheck(req.body, { createdBy: req.user, source: 'portal' }));
});
const pdfName = (subject) => `legal-check_${String(subject || 'report').replace(/[^\w-]+/g, '_').slice(0, 40)}.pdf`;
const pdfHeaders = (res, subject) => res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${pdfName(subject)}"`, 'Cache-Control': 'private, no-store' });

// POST /api/legal-check/sample-pdf { same body as the submit } → the Test mode sample report as a PDF (marked SAMPLE)
legalCheckRouter.post('/sample-pdf', async (req, res) => {
  if (await live(req)) return res.status(403).json({ error: { code: 'LIVE_ACCOUNT', message: 'Sample reports are for Test mode only. Download the PDF of a real check from its report.' } });
  const t = sandboxLegalCheck(req.body);
  if (t.error) return res.status(t.error.status).json(t.error.body);
  const { input } = validateLegalCheck(req.body);
  pdfHeaders(res, t.data.subject);
  renderLegalPdf(t.data, input, { id: t.data.id, createdAt: new Date(), sample: true }, res);
});

// GET /api/legal-check/:id/pdf → the finished report as a PDF (only the client who ran it)
legalCheckRouter.get('/:id/pdf', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No legal check with this id' } });
  const r = await legalCheckForPdf(req.params.id, req.user);
  if (r.error) return send(res, r.error);
  pdfHeaders(res, r.report.subject);
  renderLegalPdf(r.report, r.input, r.meta, res);
});

legalCheckRouter.get('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No legal check with this id' } });
  send(res, await getLegalCheck(req.params.id, req.user));
});
