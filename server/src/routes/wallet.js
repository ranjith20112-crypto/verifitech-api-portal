import { Router } from 'express';
import User from '../models/User.js';
import WalletRequest from '../models/WalletRequest.js';
import { requestJSON } from '../services/walletRequests.js';
import { notifyAdmins } from '../services/push.js';
import { PRODUCTS, pricePaise, prices } from '../services/wallet.js';

// Client side of the wallet. Clients see their own price per check, but never their balance or transactions:
// the super admin adds funds and every check is deducted in the background.
const router = Router();
const clientLabel = (u, username) => (u?.name ? `${u.name} (${username})` : username);

// GET /api/wallet → { liveEnabled, prices: { PAN: ₹, … }, blocked: { PAN: bool, … }, empty, recharge }
// prices = this client's own ₹ per check (custom price if set, else the default from .env).
// blocked[type] = the balance can't cover the next check of that type. Only yes/no is shared, never amounts.
router.get('/', async (req, res) => {
  const user = await User.findOne({ username: req.user }).lean();
  const bal = user?.walletPaise || 0;
  const blocked = Object.fromEntries(PRODUCTS.map((p) => { const price = pricePaise(p, user); return [p, price > 0 && bal < price]; }));
  const pending = await WalletRequest.findOne({ owner: req.user, status: 'pending' }).sort({ createdAt: -1 }).lean();
  res.json({
    liveEnabled: user?.liveEnabled !== false,
    prices: prices(user),
    blocked,
    empty: Object.values(blocked).some(Boolean),
    recharge: pending ? requestJSON(pending, { forClient: true }) : null,
  });
});

// POST /api/wallet/recharge-request { note? } — ask the administrator to recharge (one open request at a time)
router.post('/recharge-request', async (req, res) => {
  const note = String(req.body?.note || '').trim().slice(0, 200);
  const open = await WalletRequest.findOne({ owner: req.user, status: 'pending' }).lean();
  if (open) return res.json({ ...requestJSON(open, { forClient: true }), already: true });
  const r = await WalletRequest.create({ owner: req.user, note });
  const u = await User.findOne({ username: req.user }, { name: 1, walletPaise: 1 }).lean();
  const bal = ((u?.walletPaise || 0) / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
  notifyAdmins({
    title: `Recharge requested: ${clientLabel(u, req.user)}`,
    body: `Wallet balance ${bal}.${note ? ` Note: ${note}` : ''} Tap to add wallet.`,
    url: '/wallet-requests', tag: `walletreq-${r._id}`,
  });
  res.status(201).json(requestJSON(r, { forClient: true }));
});

export default router;
