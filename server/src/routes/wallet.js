import { Router } from 'express';
import User from '../models/User.js';
import WalletTxn from '../models/WalletTxn.js';
import WalletRequest from '../models/WalletRequest.js';
import { toRupees, txnJSON, prices } from '../services/wallet.js';
import { MAX_PENDING, parseAmount, requestJSON, billingMode, creditRequest } from '../services/walletRequests.js';
import PaymentOrder from '../models/PaymentOrder.js';
import { notifyAdmins } from '../services/push.js';
import {
  razorpayOffered, razorpayKeyId, razorpayTestMode, createOrder, creditPaidOrder, checkoutSignatureOk, MIN_PAISE, MAX_PAISE,
} from '../services/razorpay.js';

const router = Router();
const clientLabel = async (username) => { const u = await User.findOne({ username }, { name: 1 }).lean(); return u?.name ? `${u.name} (${username})` : username; };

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
    billingMode: await billingMode(), // prepaid: top-ups need approval · postpaid: added immediately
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

  // Postpaid: add it to the wallet straight away (the admin collects payment later)
  if (await billingMode() === 'postpaid') {
    const r = await WalletRequest.create({ owner: req.user, amountPaise, reference, note, postpaid: true, status: 'approved', reviewedBy: 'auto (postpaid)', reviewedAt: new Date() });
    const { done, gone } = await creditRequest(r, 'auto (postpaid)');
    if (gone) return fail('NOT_FOUND', 'Your account could not be found');
    notifyAdmins({ title: `${toRupees(amountPaise).toLocaleString('en-IN', { style: 'currency', currency: 'INR' })} added (postpaid)`, body: `${await clientLabel(req.user)} added funds to their wallet${reference ? ` · Ref ${reference}` : ''}. Collect payment.`, url: '/wallet-requests?status=approved', tag: `walletreq-${r._id}` });
    return res.status(201).json({ ...requestJSON(r), credited: true, balance: toRupees(done.user.walletPaise), switchedToLive: !!done.switchedToLive });
  }

  // Prepaid (default): the admin reviews and approves it first
  const pending = await WalletRequest.countDocuments({ owner: req.user, status: 'pending' });
  if (pending >= MAX_PENDING) return fail('TOO_MANY_PENDING', `You already have ${pending} requests waiting for review. Please wait for them to be reviewed.`);
  const r = await WalletRequest.create({ owner: req.user, amountPaise, reference, note });
  notifyAdmins({ title: `New top-up request: ${toRupees(amountPaise).toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}`, body: `${await clientLabel(req.user)} asked to add funds${reference ? ` · Ref ${reference}` : ''}. Tap to review.`, url: '/wallet-requests', tag: `walletreq-${r._id}` });
  res.status(201).json(requestJSON(r));
});

// ---- Online top-up with Razorpay ----
// GET /api/wallet/razorpay/config → { enabled, keyId, test, min, max }
router.get('/razorpay/config', async (_req, res) => {
  res.json({ enabled: await razorpayOffered(), keyId: razorpayKeyId(), test: razorpayTestMode(), min: MIN_PAISE / 100, max: MAX_PAISE / 100 });
});

// POST /api/wallet/razorpay/order { amount (₹) } → { orderId, amount (paise), keyId, name, username }
router.post('/razorpay/order', async (req, res) => {
  if (!(await razorpayOffered())) return res.status(503).json({ error: { code: 'PAYMENTS_OFF', message: 'Online payment is not available. Please send a top-up request instead.' } });
  const amountPaise = parseAmount(req.body?.amount);
  if (!amountPaise || amountPaise < MIN_PAISE || amountPaise > MAX_PAISE) {
    return res.status(400).json({ error: { code: 'BAD_AMOUNT', message: `Enter an amount between ₹${MIN_PAISE / 100} and ₹${(MAX_PAISE / 100).toLocaleString('en-IN')} (max 2 decimals)` } });
  }
  const r = await createOrder(req.user, amountPaise);
  if (r.error) return res.status(502).json({ error: { code: 'GATEWAY_ERROR', message: r.error } });
  const user = await User.findOne({ username: req.user }, { name: 1, billing: 1 }).lean();
  res.json({ orderId: r.orderId, amount: r.amountPaise, keyId: razorpayKeyId(), name: user?.name || req.user, email: user?.billing?.email || '', phone: user?.billing?.phone || '' });
});

// POST /api/wallet/razorpay/verify { razorpay_order_id, razorpay_payment_id, razorpay_signature }
router.post('/razorpay/verify', async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
  if (!orderId || !paymentId || !signature) return res.status(400).json({ error: { code: 'BAD_PAYMENT', message: 'Payment details are missing' } });
  const order = await PaymentOrder.findOne({ orderId, owner: req.user }).lean();
  if (!order) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Payment order not found' } });
  if (!checkoutSignatureOk(orderId, paymentId, signature)) {
    return res.status(400).json({ error: { code: 'BAD_SIGNATURE', message: 'Payment could not be verified. If money was deducted, it will be added automatically or refunded by Razorpay. Contact your administrator with the payment ID ' + paymentId } });
  }
  const r = await creditPaidOrder({ orderId, paymentId, via: 'checkout' });
  if (r.error) return res.status(400).json({ error: { code: 'PAYMENT_ERROR', message: r.error } });
  const fresh = await User.findOne({ username: req.user }).lean();
  res.json({ credited: true, amount: toRupees(order.amountPaise), balance: toRupees(fresh?.walletPaise || 0), switchedToLive: !!r.switchedToLive });
});

// GET /api/wallet/razorpay/payments — the client's online payments
router.get('/razorpay/payments', async (req, res) => {
  const items = await PaymentOrder.find({ owner: req.user, status: { $ne: 'created' } }).sort({ createdAt: -1 }).limit(50).lean();
  res.json(items.map((o) => ({ _id: o._id, orderId: o.orderId, paymentId: o.paymentId, amount: toRupees(o.amountPaise), status: o.status, error: o.error || '', createdAt: o.createdAt })));
});

export default router;
