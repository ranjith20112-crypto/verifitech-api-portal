import { Router } from 'express';
import User from '../models/User.js';
import WalletTxn from '../models/WalletTxn.js';
import WalletRequest from '../models/WalletRequest.js';
import { toRupees, txnJSON, prices } from '../services/wallet.js';
import { MAX_PENDING, parseAmount, requestJSON } from '../services/walletRequests.js';

const router = Router();

// GET /api/wallet — the logged-in client's balance, prices and history
router.get('/', async (req, res) => {
  const user = await User.findOne({ username: req.user }).lean();
  const limit = req.query.summary ? 0 : 100;
  const txns = limit ? await WalletTxn.find({ owner: req.user }).sort({ createdAt: -1 }).limit(limit).lean() : [];
  const spent = limit ? await WalletTxn.aggregate([
    { $match: { owner: req.user, type: { $in: ['charge', 'refund'] } } },
    { $group: { _id: '$type', p: { $sum: '$amountPaise' } } },
  ]) : [];
  const by = Object.fromEntries(spent.map((s) => [s._id, s.p]));
  res.json({
    balance: toRupees(user?.walletPaise || 0),
    liveEnabled: user?.liveEnabled !== false,
    prices: prices(user),
    totalSpent: toRupees((by.charge || 0) - (by.refund || 0)),
    txns: txns.map(txnJSON),
  });
});

// GET /api/wallet/requests — the client's own top-up requests
router.get('/requests', async (req, res) => {
  const items = await WalletRequest.find({ owner: req.user }).sort({ createdAt: -1 }).limit(50).lean();
  res.json(items.map(requestJSON));
});

// POST /api/wallet/requests { amount (₹), reference?, note? } — ask the administrator to add funds
router.post('/requests', async (req, res) => {
  const fail = (code, message) => res.status(400).json({ error: { code, message } });
  const amountPaise = parseAmount(req.body?.amount);
  if (!amountPaise) return fail('BAD_AMOUNT', 'Enter an amount between ₹1 and ₹10,00,000 (max 2 decimals)');
  const reference = String(req.body?.reference || '').trim().slice(0, 60);
  const note = String(req.body?.note || '').trim().slice(0, 200);
  const pending = await WalletRequest.countDocuments({ owner: req.user, status: 'pending' });
  if (pending >= MAX_PENDING) return fail('TOO_MANY_PENDING', `You already have ${pending} requests waiting for review. Please wait for them to be reviewed.`);
  const r = await WalletRequest.create({ owner: req.user, amountPaise, reference, note });
  res.status(201).json(requestJSON(r));
});

export default router;
