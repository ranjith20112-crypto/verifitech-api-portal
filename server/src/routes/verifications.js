import { Router } from 'express';
import mongoose from 'mongoose';
import Verification from '../models/Verification.js';

const router = Router();
// Normal users only see their own checks; the super admin sees everything
const scope = (req) => (req.role === 'superadmin' ? {} : { createdBy: req.user });
// Clients never see what a check cost
const fields = (req) => (req.role === 'superadmin' ? {} : { chargedPaise: 0 });
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/verifications?type=PAN&status=VERIFIED&q=rohit&page=1
router.get('/', async (req, res) => {
  const { type, status, q } = req.query;
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = 20;
  const filter = scope(req);
  if (req.role === 'superadmin' && req.query.owner) filter.createdBy = String(req.query.owner).toLowerCase().slice(0, 60);
  if (['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS'].includes(type)) filter.type = type;
  if (['PENDING', 'VERIFIED', 'NOT_VERIFIED', 'FAILED'].includes(status)) filter.status = status;
  if (q && String(q).trim()) {
    const re = new RegExp(esc(String(q).trim().slice(0, 50)), 'i');
    filter.$or = [{ reference: re }, { contact: re }, { transactionId: re }, { 'result.name': re }, { createdBy: re }];
  }
  const [items, total] = await Promise.all([
    Verification.find(filter, fields(req)).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Verification.countDocuments(filter),
  ]);
  res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
});

// GET /api/verifications/stats
router.get('/stats', async (req, res) => {
  const rows = await Verification.aggregate([{ $match: scope(req) }, { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 } } }]);
  const stats = { total: 0, PAN: {}, AADHAAR: {}, AADHAAR_PAN: {}, SANCTIONS: {} };
  for (const r of rows) {
    (stats[r._id.type] ||= {})[r._id.status] = r.n;
    stats.total += r.n;
  }
  const recent = await Verification.find(scope(req), fields(req)).sort({ createdAt: -1 }).limit(5).lean();
  res.json({ ...stats, recent });
});

// GET /api/verifications/:id
router.get('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  const item = await Verification.findOne({ _id: req.params.id, ...scope(req) }, fields(req)).lean();
  if (!item) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  res.json(item);
});

export default router;
