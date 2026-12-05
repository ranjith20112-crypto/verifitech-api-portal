import { Router } from 'express';
import mongoose from 'mongoose';
import Statement from '../models/Statement.js';
import { requireSuperAdmin } from '../auth.js';
import { getSettings } from '../services/invoice.js';
import { createStatement, liveStatement, statementItems, statementJSON, statementCsv, renderStatementPdf, withAmounts } from '../services/statement.js';

// Usage statements: number of checks per service for a period, plus every check (counts only, no amounts).
// The super admin creates them; a client sees only their own.
const router = Router(); // mounted behind requireAuth
const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
// Sub users: only their own live usage (the checks they ran). The account's saved statements are for the owner.
const fileName = (st, ext) => `${st.number.replace(/\//g, '-')}.${ext}`;

async function load(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) { fail(res, 404, 'NOT_FOUND', 'Statement not found'); return null; }
  const st = await Statement.findById(req.params.id).lean();
  if (!st || req.sub || (req.role !== 'superadmin' && st.owner !== req.user)) { fail(res, 404, 'NOT_FOUND', 'Statement not found'); return null; }
  return withAmounts(st);
}

// GET /api/statements?owner=  (clients: their own)
router.get('/', async (req, res) => {
  if (req.sub) return res.json([]);
  const filter = req.role === 'superadmin' ? (req.query.owner ? { owner: String(req.query.owner).toLowerCase() } : {}) : { owner: req.user };
  const items = await Statement.find(filter).sort({ createdAt: -1 }).limit(500).lean();
  res.json((await Promise.all(items.map(withAmounts))).map(statementJSON));
});

// POST /api/statements { owner, from: 'YYYY-MM-DD', to: 'YYYY-MM-DD', note? }  (super admin)
router.post('/', requireSuperAdmin, async (req, res) => {
  const owner = String(req.body?.owner || '').trim().toLowerCase();
  if (!owner) return fail(res, 400, 'MISSING_CLIENT', 'Choose a client');
  const r = await createStatement({ owner, fromDay: String(req.body?.from || ''), toDay: String(req.body?.to || ''), note: req.body?.note, by: req.user });
  if (r.error) return fail(res, 400, 'BAD_STATEMENT', r.error);
  res.status(201).json(statementJSON(r.statement));
});

// Live usage for any period, not saved: GET /api/statements/usage?from=YYYY-MM-DD&to=YYYY-MM-DD[&owner=]  (+ /pdf, /csv)
// Clients always get their own usage; the super admin passes ?owner=.
async function usage(req, res) {
  const owner = req.role === 'superadmin' ? String(req.query.owner || '').trim().toLowerCase() : req.user;
  if (!owner) { fail(res, 400, 'MISSING_CLIENT', 'Choose a client'); return null; }
  const r = await liveStatement({ owner, fromDay: String(req.query.from || ''), toDay: String(req.query.to || ''), sub: req.sub });
  if (r.error) { fail(res, 400, 'BAD_PERIOD', r.error); return null; }
  return r.statement;
}
router.get('/usage', async (req, res) => {
  const st = await usage(req, res); if (!st) return;
  const items = await statementItems(st, 2000);
  res.json({ ...statementJSON(st), items, truncated: items.length < st.total });
});
router.get('/usage/pdf', async (req, res) => {
  const st = await usage(req, res); if (!st) return;
  const [items, seller] = await Promise.all([statementItems(st), getSettings()]);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName(st, 'pdf')}"`);
  renderStatementPdf(st, items, seller, res);
});
router.get('/usage/csv', async (req, res) => {
  const st = await usage(req, res); if (!st) return;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName(st, 'csv')}"`);
  res.send(statementCsv(st, await statementItems(st)));
});

// GET /api/statements/:id → statement + every check (first 2,000 on screen; the PDF/CSV has them all)
router.get('/:id', async (req, res) => {
  const st = await load(req, res); if (!st) return;
  const items = await statementItems(st, 2000);
  res.json({ ...statementJSON(st), items, truncated: items.length < st.total });
});

router.get('/:id/pdf', async (req, res) => {
  const st = await load(req, res); if (!st) return;
  const [items, seller] = await Promise.all([statementItems(st), getSettings()]);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName(st, 'pdf')}"`);
  renderStatementPdf(st, items, seller, res);
});

router.get('/:id/csv', async (req, res) => {
  const st = await load(req, res); if (!st) return;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName(st, 'csv')}"`);
  res.send(statementCsv(st, await statementItems(st)));
});

// DELETE /api/statements/:id  (super admin)
router.delete('/:id', requireSuperAdmin, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'NOT_FOUND', 'Statement not found');
  const st = await Statement.findByIdAndDelete(req.params.id);
  if (!st) return fail(res, 404, 'NOT_FOUND', 'Statement not found');
  res.json({ ok: true });
});

export default router;
