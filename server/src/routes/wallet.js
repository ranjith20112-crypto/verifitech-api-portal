import { Router } from 'express';
import User from '../models/User.js';
import WalletTxn from '../models/WalletTxn.js';
import { toRupees, txnJSON, prices } from '../services/wallet.js';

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

export default router;
