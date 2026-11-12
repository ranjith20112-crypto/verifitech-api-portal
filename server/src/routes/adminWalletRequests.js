import { Router } from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import WalletRequest from '../models/WalletRequest.js';
import { adjustWallet } from '../services/wallet.js';
import { createInvoiceForTopup } from '../services/invoice.js';
import { requestJSON } from '../services/walletRequests.js';

// Super admin: review clients' wallet top-up requests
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
  res.json(items.map((i) => ({ ...requestJSON(i), clientName: byUser[i.owner]?.name || '', clientExists: !!byUser[i.owner] })));
});

// POST /api/admin/wallet-requests/:id/approve
router.post('/:id/approve', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'Request not found', 404);
  // Claim the request first so it can only ever be approved once, even if clicked twice.
  const r = await WalletRequest.findOneAndUpdate(
    { _id: req.params.id, status: 'pending' },
    { status: 'approved', reviewedBy: req.user, reviewedAt: new Date() },
    { new: true }
  );
  if (!r) return fail(res, 'ALREADY_REVIEWED', 'This request was already approved or rejected. Refresh the list.', 409);
  const desc = `Top-up request approved${r.reference ? ` (Ref: ${r.reference})` : ''}`;
  const done = await adjustWallet(r.owner, 'credit', r.amountPaise, desc, req.user);
  if (!done) {
    r.status = 'rejected'; r.reason = 'Client account no longer exists'; await r.save();
    return fail(res, 'NOT_FOUND', 'The client account no longer exists. The request was closed.', 404);
  }
  r.txnId = done.txn._id;
  try {
    const inv = await createInvoiceForTopup(done.txn);
    if (inv) r.invoiceId = inv._id;
  } catch (e) { console.error('[invoice] create failed:', e.message); }
  await r.save();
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
