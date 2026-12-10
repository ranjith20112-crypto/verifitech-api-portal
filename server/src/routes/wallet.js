import { Router } from 'express';
import User from '../models/User.js';
import WalletRequest from '../models/WalletRequest.js';
import { requestJSON } from '../services/walletRequests.js';
import { notifyAdmins } from '../services/push.js';
import WalletTxn from '../models/WalletTxn.js';
import { PRODUCTS, pricePaise, prices, toRupees, txnJSON } from '../services/wallet.js';
import WalletTopup from '../models/WalletTopup.js';
import { zohoPayConfigured, widgetConfig, topupLimitsPaise } from '../zohoPay.js';
import { parseTopupAmount, startTopup, recheckTopup, topupJSON } from '../services/walletTopups.js';

// Client side of the wallet. Clients see their own price per check. Their balance and transactions are shown
// only when the super admin has switched on "Show wallet" for that client (off by default).
const router = Router();
const clientLabel = (u, username) => (u?.name ? `${u.name} (${username})` : username);

// GET /api/wallet → { liveEnabled, walletVisible, balance?, prices: { PAN: ₹, … }, blocked: { PAN: bool, … }, empty, recharge }
// prices = this client's own ₹ per check (custom price if set, else the default from .env).
// blocked[type] = the balance can't cover the next check of that type. Only yes/no is shared, never amounts.
// A sub user sees the wallet only if the super admin shows it to the client AND the owner allows this sub user.
const walletShown = (user, req) => user?.walletVisible === true && (!req.sub || req.sub.canViewWallet);

router.get('/', async (req, res) => {
  const user = await User.findOne({ username: req.user }).lean();
  const bal = user?.walletPaise || 0;
  const blocked = Object.fromEntries(PRODUCTS.map((p) => { const price = pricePaise(p, user); return [p, price > 0 && bal < price]; }));
  const pending = await WalletRequest.findOne({ owner: req.user, status: 'pending' }).sort({ createdAt: -1 }).lean();
  const visible = walletShown(user, req);
  // Verifications off for this login: switched off by the super admin for the account, plus (sub users) by the owner
  const disabled = [...new Set([...(user?.disabledProducts || []), ...(req.sub?.disabledProducts || [])])];
  res.json({
    liveEnabled: user?.liveEnabled !== false,
    walletVisible: visible,
    ...(visible && { balance: toRupees(bal) }),
    prices: prices(user),
    disabledProducts: disabled,
    blocked,
    empty: Object.values(blocked).some(Boolean),
    recharge: pending ? requestJSON(pending, { forClient: true }) : null,
    // Who is logged in: the owner (sub = null, and whether they can manage sub users) or a sub user and what they may use
    subUsersEnabled: !req.sub && user?.subUsersEnabled === true,
    sub: req.sub ? { username: req.sub.username, name: req.sub.name, canViewWallet: req.sub.canViewWallet, canViewAllHistory: req.sub.canViewAllHistory, canManageKeys: req.sub.canManageKeys } : null,
  });
});

// GET /api/wallet/transactions → { balance, txns } — only when the wallet is shown to this client
router.get('/transactions', async (req, res) => {
  const user = await User.findOne({ username: req.user }, { walletPaise: 1, walletVisible: 1 }).lean();
  if (!walletShown(user, req)) return res.status(403).json({ error: { code: 'WALLET_HIDDEN', message: req.sub ? 'You do not have access to the wallet. Ask your account owner.' : 'Your wallet is not available. Contact your administrator.' } });
  const txns = await WalletTxn.find({ owner: req.user }).sort({ createdAt: -1 }).limit(200).lean();
  res.json({ balance: toRupees(user.walletPaise || 0), txns: txns.map(({ by: _by, ...t }) => txnJSON(t)) });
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

// ---------- Online recharge (Zoho Payments) ----------
// Who may pay: the account owner, or a sub user the owner lets see the wallet.
const canPay = (req) => !req.sub || req.sub.canViewWallet;
const payOff = (res) => res.status(403).json({ error: { code: 'ONLINE_PAYMENT_OFF', message: 'Online payment is not available. Request a recharge from your administrator instead.' } });

// GET /api/wallet/pay/config → { canPay, enabled, min, max, account_id?, api_key?, sandbox? }
// canPay: this login may add money (the form is shown); enabled: Zoho Payments is set up (else the form explains).
router.get('/pay/config', (req, res) => {
  if (!canPay(req)) return res.json({ canPay: false, enabled: false });
  const { min, max } = topupLimitsPaise();
  const on = zohoPayConfigured();
  res.json({ canPay: true, enabled: on, min: toRupees(min), max: toRupees(max), ...(on && widgetConfig()) });
});

// POST /api/wallet/pay { amount } → starts a top-up: { topup, payments_session_id }
router.post('/pay', async (req, res) => {
  if (!zohoPayConfigured() || !canPay(req)) return payOff(res);
  const a = parseTopupAmount(req.body?.amount);
  if (a.error) return res.status(400).json({ error: { code: 'INVALID_AMOUNT', message: a.error } });
  try {
    const t = await startTopup({ owner: req.user, by: req.sub?.username, amountPaise: a.paise });
    res.status(201).json({ topup: topupJSON(t), payments_session_id: t.sessionId });
  } catch (e) {
    console.error('[zoho-pay] start failed:', e.message);
    res.status(502).json({ error: { code: e.code || 'PAYMENT_ERROR', message: 'Could not start the payment. Please try again in a moment.' } });
  }
});

// POST /api/wallet/pay/:id/confirm { payment_id? } → asks Zoho how the payment went and credits the wallet when paid.
// The browser's word is never enough: the payment is always confirmed with Zoho first.
router.post('/pay/:id/confirm', async (req, res) => {
  if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Payment not found' } });
  const t = await WalletTopup.findOne({ _id: req.params.id, owner: req.user }).lean();
  if (!t) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Payment not found' } });
  try {
    const now = await recheckTopup(t, req.body?.payment_id ? String(req.body.payment_id) : null);
    res.json({ topup: topupJSON(now) });
  } catch (e) {
    console.error('[zoho-pay] confirm failed:', e.message);
    res.status(502).json({ error: { code: 'PAYMENT_CHECK_FAILED', message: 'Could not confirm the payment yet. If money was taken, it is added automatically within a few minutes.' }, topup: topupJSON(t) });
  }
});

// GET /api/wallet/pay → this account's recent online payments
router.get('/pay', async (req, res) => {
  if (!canPay(req)) return res.json({ topups: [] });
  const list = await WalletTopup.find({ owner: req.user }).sort({ createdAt: -1 }).limit(20).lean();
  res.json({ topups: list.map(topupJSON) });
});

export default router;
