import { Router } from 'express';
import Verification from '../models/Verification.js';
import User from '../models/User.js';

// Super admin: how many checks of each type were run, across all clients (live checks only; Test mode isn't recorded)
const router = Router();
const TYPES = ['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS'];
const STATUS_KEY = { VERIFIED: 'verified', NOT_VERIFIED: 'notVerified', FAILED: 'failed', PENDING: 'pending' };

/** Start of the selected period in India time (the business runs on IST). */
function since(period) {
  const IST = 330 * 60_000;
  const now = new Date(Date.now() + IST);
  const day = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - IST; // today 00:00 IST
  if (period === 'today') return new Date(day);
  if (period === '7d') return new Date(day - 6 * 86_400_000);
  if (period === '30d') return new Date(day - 29 * 86_400_000);
  if (period === 'month') return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - IST);
  return null; // all time
}

// GET /api/admin/stats?period=today|7d|30d|month|all
router.get('/', async (req, res) => {
  const period = ['today', '7d', '30d', 'month', 'all'].includes(req.query.period) ? req.query.period : 'all';
  const from = since(period);
  const match = from ? { createdAt: { $gte: from } } : {};

  const [rows, clientRows] = await Promise.all([
    Verification.aggregate([
      { $match: match },
      { $group: { _id: { type: '$type', status: '$status', source: '$source' }, n: { $sum: 1 }, paise: { $sum: '$chargedPaise' } } },
    ]),
    Verification.aggregate([
      { $match: match },
      { $group: { _id: { owner: '$createdBy', type: '$type' }, n: { $sum: 1 }, paise: { $sum: '$chargedPaise' } } },
    ]),
  ]);

  const blank = () => ({ total: 0, verified: 0, notVerified: 0, failed: 0, pending: 0, portal: 0, api: 0, revenue: 0 });
  const byType = Object.fromEntries(TYPES.map((t) => [t, blank()]));
  const all = blank();
  for (const r of rows) {
    const t = byType[r._id.type] ||= blank();
    for (const o of [t, all]) {
      o.total += r.n;
      o[STATUS_KEY[r._id.status] || 'failed'] += r.n;
      o[r._id.source === 'api' ? 'api' : 'portal'] += r.n;
      o.revenue += r.paise / 100;
    }
  }

  const clients = {};
  for (const r of clientRows) {
    const c = clients[r._id.owner || '—'] ||= { owner: r._id.owner || '—', total: 0, revenue: 0, ...Object.fromEntries(TYPES.map((t) => [t, 0])) };
    c[r._id.type] = (c[r._id.type] || 0) + r.n;
    c.total += r.n;
    c.revenue += r.paise / 100;
  }
  const names = await User.find({ username: { $in: Object.keys(clients) } }, { username: 1, name: 1 }).lean();
  for (const u of names) clients[u.username].name = u.name || '';
  const byClient = Object.values(clients).sort((a, b) => b.total - a.total);

  res.json({ period, from, all, byType, byClient });
});

export default router;
