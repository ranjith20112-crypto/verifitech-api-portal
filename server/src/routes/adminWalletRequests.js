import { Router } from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import WalletRequest from '../models/WalletRequest.js';
import { requestJSON, creditRequest, parseAmount } from '../services/walletRequests.js';

// Super admin: review clients' recharge requests
const router = Router();
const fail = (res, code, message, status = 400) => res.status(status).json({ error: { code, message } });

// GET /api/admin/wallet-requests/count → { pending } (for the menu badge)
router.get('/count', async (_req, res) => {
  res.json({ pending: await WalletRequest.countDocuments({ status: 'pending' }) });
});

// GET /api/admin/wallet-requests?status=pending|approved|rejected|all
router.get('/', async (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : null;
  const items = await WalletRequest.find(status ? { status } : {}).sort({ createdAt: -1 }).limit(500).lean();
  const users = await User.find({ username: { $in: [...new Set(items.map((i) => i.owner))] } }, { username: 1, name: 1, walletPaise: 1 }).lean();
  const byUser = Object.fromEntries(users.map((u) => [u.username, u]));
  res.json(items.map((i) => ({
    ...requestJSON(i), clientName: byUser[i.owner]?.name || '', clientExists: !!byUser[i.owner],
    balance: byUser[i.owner] ? (byUser[i.owner].walletPaise || 0) / 100 : null, userId: byUser[i.owner]?._id,
  })));
});

// POST /api/admin/wallet-requests/:id/approve { amount (₹), reference? } — adds the amount to the client's wallet
router.post('/:id/approve', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'Request not found', 404);
  const amountPaise = parseAmount(req.body?.amount);
  if (!amountPaise) return fail(res, 'BAD_AMOUNT', 'Enter the amount to add: ₹1 to ₹10,00,000 (max 2 decimals)');
  const reference = String(req.body?.reference || '').trim().slice(0, 60);
  // Claim the request first so it can only ever be approved once, even if clicked twice.
  const r = await WalletRequest.findOneAndUpdate(
    { _id: req.params.id, status: 'pending' },
    { status: 'approved', amountPaise, ...(reference && { reference }), reviewedBy: req.user, reviewedAt: new Date() },
    { new: true }
  );
  if (!r) return fail(res, 'ALREADY_REVIEWED', 'This request was already approved or rejected. Refresh the list.', 409);
  const { done, gone } = await creditRequest(r, req.user);
  if (gone) return fail(res, 'NOT_FOUND', 'The client account no longer exists. The request was closed.', 404);
  res.json({ request: requestJSON(r), balance: done.user.walletPaise / 100, switchedToLive: !!done.switchedToLive });
});

// POST /api/admin/wallet-requests/:id/reject { reason }
router.post('/:id/reject', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'Request not found', 404);
  const reason = String(req.body?.reason || '').trim().slice(0, 200);
  if (!reason) return fail(res, 'MISSING_REASON', 'Enter a reason so the client knows why');
  const r = await WalletRequest.findOneAndUpdate(
    { _id: req.params.id, status: 'pending' },
    { status: 'rejected', reason, reviewedBy: req.user, reviewedAt: new Date() },
    { new: true }
  );
  if (!r) return fail(res, 'ALREADY_REVIEWED', 'This request was already approved or rejected. Refresh the list.', 409);
  res.json({ request: requestJSON(r) });
});

export default router;
