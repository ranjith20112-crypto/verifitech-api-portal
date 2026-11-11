import { Router } from 'express';
import mongoose from 'mongoose';
import { Invoice, InvoiceSettings } from '../models/Invoice.js';
import User from '../models/User.js';
import { renderInvoicePdf, invoiceJSON, backfillInvoices, getSettings } from '../services/invoice.js';
import { requireSuperAdmin } from '../auth.js';

const router = Router(); // mounted behind requireAuth
const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
const clean = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function parseParty(b = {}) {
  const p = {
    name: clean(b.name, 120), address: clean(b.address, 300), gstin: clean(b.gstin, 15).toUpperCase(),
    state: clean(b.state, 60), stateCode: clean(b.stateCode, 2), email: clean(b.email, 120), phone: clean(b.phone, 20),
  };
  if (p.gstin && !GSTIN_RE.test(p.gstin)) return { error: 'GSTIN must be 15 characters, e.g. 29ABCDE1234F1Z5' };
  if (p.stateCode && !/^\d{2}$/.test(p.stateCode)) return { error: 'State code must be 2 digits, e.g. 29 for Karnataka' };
  if (!p.stateCode && p.gstin) p.stateCode = p.gstin.slice(0, 2); // GSTIN starts with the state code
  return { party: p };
}

// ----- Client & admin: list -----
// GET /api/invoices?owner=  (clients see only their own)
router.get('/', async (req, res) => {
  const filter = req.role === 'superadmin' ? (req.query.owner ? { owner: String(req.query.owner).toLowerCase() } : {}) : { owner: req.user };
  const items = await Invoice.find(filter).sort({ issuedAt: -1 }).limit(500).lean();
  res.json(items.map(invoiceJSON));
});

// GET /api/invoices/:id/pdf
router.get('/:id/pdf', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'NOT_FOUND', 'Invoice not found');
  const inv = await Invoice.findById(req.params.id).lean();
  if (!inv || (req.role !== 'superadmin' && inv.owner !== req.user)) return fail(res, 404, 'NOT_FOUND', 'Invoice not found');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${inv.number.replace(/\//g, '-')}.pdf"`);
  renderInvoicePdf(inv, res);
});

// ----- Client billing details -----
router.get('/billing/me', async (req, res) => {
  const u = await User.findOne({ username: req.user }).lean();
  res.json(u?.billing || {});
});
router.put('/billing/me', async (req, res) => {
  if (req.role === 'superadmin') return fail(res, 400, 'NOT_CLIENT', 'Use client accounts to edit a client\'s billing details');
  const { party, error } = parseParty(req.body);
  if (error) return fail(res, 400, 'BAD_BILLING', error);
  await User.updateOne({ username: req.user }, { billing: party });
  res.json(party);
});

// ----- Super admin -----
router.put('/billing/:userId', requireSuperAdmin, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.userId)) return fail(res, 404, 'NOT_FOUND', 'User not found');
  const { party, error } = parseParty(req.body);
  if (error) return fail(res, 400, 'BAD_BILLING', error);
  const u = await User.findByIdAndUpdate(req.params.userId, { billing: party }, { new: true });
  if (!u) return fail(res, 404, 'NOT_FOUND', 'User not found');
  res.json(party);
});
router.get('/settings/seller', requireSuperAdmin, async (_req, res) => res.json(await getSettings()));
router.put('/settings/seller', requireSuperAdmin, async (req, res) => {
  const { party, error } = parseParty({ ...req.body, name: req.body?.companyName });
  if (error) return fail(res, 400, 'BAD_SETTINGS', error);
  const rate = Number(req.body?.gstRatePercent);
  if (!Number.isFinite(rate) || rate < 0 || rate > 28) return fail(res, 400, 'BAD_SETTINGS', 'GST rate must be between 0 and 28');
  const prefix = clean(req.body?.prefix, 10).replace(/[^A-Za-z0-9-]/g, '') || 'INV';
  const doc = await InvoiceSettings.findByIdAndUpdate('default', {
    companyName: party.name, address: party.address, gstin: party.gstin, state: party.state, stateCode: party.stateCode,
    email: party.email, phone: party.phone, prefix, gstRatePercent: rate, gstInclusive: req.body?.gstInclusive !== false,
    sac: clean(req.body?.sac, 8) || '998319',
  }, { new: true, upsert: true });
  res.json(doc);
});
router.post('/backfill', requireSuperAdmin, async (_req, res) => res.json({ created: await backfillInvoices() }));

export default router;
