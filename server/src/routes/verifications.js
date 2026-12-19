import { vendorFor } from '../services/vendors.js';
import { Router } from 'express';
import mongoose from 'mongoose';
import ReportFile from '../models/ReportFile.js';
import Verification from '../models/Verification.js';

const router = Router();
// Normal users only see their own checks; the super admin sees everything.
// A sub user sees the whole account's checks only if the owner allowed it, otherwise just the ones they ran.
const scope = (req) => {
  if (req.role === 'superadmin') return {};
  if (req.sub && !req.sub.canViewAllHistory) return { createdBy: req.user, runBy: req.sub.username };
  return { createdBy: req.user };
};
// Clients never see what a check cost
const fields = (req) => (req.role === 'superadmin' ? {} : { chargedPaise: 0 });
// Account owner only: ?by=<sub username> narrows to one sub user's checks, ?by=_owner to the owner's own
const byFilter = (req) => {
  if (req.role !== 'user' || req.sub || !req.query.by) return {};
  const by = String(req.query.by).toLowerCase().slice(0, 60);
  return { runBy: by === '_owner' ? null : by };
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/verifications?type=PAN&status=VERIFIED&q=rohit&page=1
router.get('/', async (req, res) => {
  const { type, status, q } = req.query;
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = 20;
  const filter = { ...scope(req), ...byFilter(req) };
  if (req.role === 'superadmin' && req.query.owner) filter.createdBy = String(req.query.owner).toLowerCase().slice(0, 60);
  if (['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS', 'CIBIL', 'CIBIL_PDF', 'GST', 'BANK', 'DL', 'VOTER', 'PASSPORT', 'AADHAAR_VAL', 'COURT_SEARCH', 'COURT_CASE', 'LEGAL_CHECK'].includes(type)) filter.type = type;
  if (['PENDING', 'VERIFIED', 'NOT_VERIFIED', 'FAILED'].includes(status)) filter.status = status;
  if (q && String(q).trim()) {
    const re = new RegExp(esc(String(q).trim().slice(0, 50)), 'i');
    filter.$or = [{ reference: re }, { contact: re }, { transactionId: re }, { 'result.name': re }, { createdBy: re }, { runBy: re }];
  }
  const [items, total] = await Promise.all([
    Verification.find(filter, fields(req)).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Verification.countDocuments(filter),
  ]);
  // The super admin also sees which vendor ran each check (never shown to clients)
  res.json({ items: req.role === 'superadmin' ? items.map((v) => ({ ...v, vendor: vendorFor(v) })) : items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
});

// GET /api/verifications/stats
router.get('/stats', async (req, res) => {
  // Dashboard: a sub user always sees only their own checks (even with 'see all history')
  const mine = req.sub ? { createdBy: req.user, runBy: req.sub.username } : { ...scope(req), ...byFilter(req) };
  const rows = await Verification.aggregate([{ $match: mine }, { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 } } }]);
  const stats = { total: 0, PAN: {}, AADHAAR: {}, AADHAAR_PAN: {}, SANCTIONS: {}, CIBIL: {}, CIBIL_PDF: {}, GST: {}, BANK: {}, DL: {}, VOTER: {}, PASSPORT: {}, AADHAAR_VAL: {}, COURT_SEARCH: {}, COURT_CASE: {}, LEGAL_CHECK: {} };
  for (const r of rows) {
    (stats[r._id.type] ||= {})[r._id.status] = r.n;
    stats.total += r.n;
  }
  const recent = await Verification.find(mine, fields(req)).sort({ createdAt: -1 }).limit(5).lean();
  res.json({ ...stats, recent });
});

// GET /api/verifications/:id/pdf — stored CIBIL report PDF. Own checks only; the super admin can open any.
router.get('/:id/pdf', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  const v = await Verification.findOne({ _id: req.params.id, ...scope(req) }, { _id: 1 }).lean();
  const f = v && await ReportFile.findOne({ verificationId: v._id }).lean();
  if (!f) return res.status(404).json({ error: { code: 'NO_PDF', message: 'No PDF is stored for this check' } });
  res.set({ 'Content-Type': f.contentType, 'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${f.filename}"`, 'Cache-Control': 'private, no-store' });
  res.send(f.data.buffer ? Buffer.from(f.data.buffer) : f.data);
});

// GET /api/verifications/:id
router.get('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  const item = await Verification.findOne({ _id: req.params.id, ...scope(req) }, fields(req)).lean();
  if (!item) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  res.json(req.role === 'superadmin' ? { ...item, vendor: vendorFor(item) } : item);
});

export default router;
