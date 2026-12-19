import { Router } from 'express';
import Verification from '../models/Verification.js';
import User from '../models/User.js';
import WalletRequest from '../models/WalletRequest.js';
import ApiSettings from '../models/ApiSettings.js';
import { lowBalancePaise, clearLowBalanceCache, prices } from '../services/wallet.js';
import { vendorReport } from '../services/vendors.js';

// Super admin: how many checks of each type were run, across all clients (live checks only; Test mode isn't recorded)
const router = Router();
const TYPES = ['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS', 'CIBIL', 'CIBIL_PDF', 'GST', 'BANK', 'DL', 'VOTER', 'PASSPORT', 'AADHAAR_VAL', 'COURT_SEARCH', 'COURT_CASE', 'LEGAL_CHECK'];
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

// GET /api/admin/stats/vendors → which vendor runs each verification, and whether its keys are set (no secrets)
router.get('/vendors', (_req, res) => res.json(vendorReport()));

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

  // Per client: checks and ₹ deducted per type, plus the client's current price per check. Every client is listed.
  const clients = {};
  const blankClient = (owner) => ({ owner, name: '', total: 0, revenue: 0, ...Object.fromEntries(TYPES.map((t) => [t, 0])), charged: Object.fromEntries(TYPES.map((t) => [t, 0])) });
  for (const r of clientRows) {
    const owner = r._id.owner || '—';
    const c = clients[owner] ||= blankClient(owner);
    c[r._id.type] = (c[r._id.type] || 0) + r.n;
    c.charged[r._id.type] = (c.charged[r._id.type] || 0) + r.paise / 100;
    c.total += r.n;
    c.revenue += r.paise / 100;
  }
  const users = await User.find({}, { username: 1, name: 1, pricePanPaise: 1, priceAadhaarPaise: 1, priceAadhaarPanPaise: 1, priceSanctionsPaise: 1, priceCibilPaise: 1, priceCibilPdfPaise: 1, priceGstPaise: 1, priceBankPaise: 1, priceDlPaise: 1, priceVoterPaise: 1, pricePassportPaise: 1 }).lean();
  for (const u of users) {
    const c = clients[u.username] ||= blankClient(u.username);
    c.name = u.name || '';
    c.prices = prices(u);
  }
  const byClient = Object.values(clients).sort((a, b) => b.total - a.total || b.revenue - a.revenue || a.owner.localeCompare(b.owner));

  res.json({ period, from, all, byType, byClient });
});

// GET /api/admin/stats/wallets — every client's balance (lowest first) and the low-balance threshold
router.get('/wallets', async (_req, res) => {
  const [users, threshold, open] = await Promise.all([
    User.find({}, { username: 1, name: 1, walletPaise: 1, liveEnabled: 1, active: 1 }).sort({ walletPaise: 1, username: 1 }).lean(),
    lowBalancePaise(),
    WalletRequest.find({ status: 'pending' }, { owner: 1 }).lean(),
  ]);
  const asked = new Set(open.map((r) => r.owner));
  res.json({
    threshold: threshold / 100,
    clients: users.map((u) => ({
      _id: u._id, username: u.username, name: u.name || '', active: u.active !== false, live: u.liveEnabled !== false,
      balance: (u.walletPaise || 0) / 100, low: (u.walletPaise || 0) < threshold, empty: !(u.walletPaise > 0), rechargeRequested: asked.has(u.username),
    })),
  });
});

// PUT /api/admin/stats/low-balance { inr } — alert when a client's wallet falls below this
router.put('/low-balance', async (req, res) => {
  const v = String(req.body?.inr ?? '').trim();
  const n = Number(v);
  if (!/^\d+(\.\d{1,2})?$/.test(v) || n > 1000000) return res.status(400).json({ error: { code: 'BAD_INPUT', message: 'Enter an amount between ₹0 and ₹10,00,000' } });
  await ApiSettings.updateOne({ _id: 'default' }, { lowBalanceInr: n, updatedBy: req.user }, { upsert: true });
  clearLowBalanceCache();
  res.json({ threshold: n });
});

export default router;
