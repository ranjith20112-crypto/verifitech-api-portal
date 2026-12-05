import { Router } from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import SubUser from '../models/SubUser.js';
import PasswordRequest, { passwordRequestJSON } from '../models/PasswordRequest.js';
import { hashPassword } from '../auth.js';
import { notifyAdmins } from '../services/push.js';

const fail = (res, code, message, status = 400) => res.status(status).json({ error: { code, message } });
const SENT = { ok: true, message: 'Your request has been sent. Your administrator or account owner will set a new password and share it with you.' };

/**
 * POST /api/auth/forgot-password { username, note? }  (public, rate limited with the login)
 * Client owner → request for the super admin. Sub user → request for their account owner.
 * Always gives the same answer, so it can't be used to find out which usernames exist.
 */
export async function forgotPassword(req, res) {
  const username = String(req.body?.username || '').trim().toLowerCase().slice(0, 30);
  const note = String(req.body?.note || '').trim().slice(0, 200);
  if (!username) return fail(res, 'MISSING_USERNAME', 'Enter your username');
  const [client, sub] = await Promise.all([
    User.findOne({ username }, { username: 1, name: 1 }).lean(),
    SubUser.findOne({ username }, { username: 1, name: 1, owner: 1 }).lean(),
  ]);
  const target = client ? { kind: 'client', owner: client.username } : sub ? { kind: 'sub', owner: sub.owner } : null;
  if (!target) return res.json(SENT);
  // One open request per person: a repeat just updates the note
  const existing = await PasswordRequest.findOne({ username, status: 'pending' });
  if (existing) {
    if (note) { existing.note = note; await existing.save(); }
    return res.json(SENT);
  }
  await PasswordRequest.create({ username, ...target, note });
  if (target.kind === 'client') {
    notifyAdmins({
      title: `Password reset requested: ${client.name ? `${client.name} (${username})` : username}`,
      body: `${note ? `Note: ${note}. ` : ''}Tap to set a new password.`,
      url: '/password-requests', tag: `pwreq-${username}`,
    });
  }
  res.json(SENT);
}

/** Routes to list and resolve requests. scope(req) = which requests this person handles. */
function requestRouter({ scope, findAccount, minLength }) {
  const router = Router();

  // GET /count → { pending } (menu badge)
  router.get('/count', async (req, res) => {
    res.json({ pending: await PasswordRequest.countDocuments({ ...scope(req), status: 'pending' }) });
  });

  // GET /?status=pending|all → requests, newest first, with the person's name
  router.get('/', async (req, res) => {
    const filter = { ...scope(req), ...(req.query.status === 'all' ? {} : { status: 'pending' }) };
    const items = await PasswordRequest.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    const names = {};
    await Promise.all(items.map(async (i) => { const a = await findAccount(req, i); names[i._id] = a ? { name: a.name || '', exists: true } : { name: '', exists: false }; }));
    res.json(items.map((i) => ({ ...passwordRequestJSON(i), name: names[i._id].name, accountExists: names[i._id].exists })));
  });

  // POST /:id/reset { password } → sets the new password and closes the request
  router.post('/:id/reset', async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'Request not found', 404);
    const password = req.body?.password;
    if (typeof password !== 'string' || password.length < minLength || password.length > 128) return fail(res, 'BAD_PASSWORD', `Password must be ${minLength} to 128 characters`);
    const r = await PasswordRequest.findOne({ _id: req.params.id, ...scope(req) });
    if (!r) return fail(res, 'NOT_FOUND', 'Request not found', 404);
    if (r.status !== 'pending') return fail(res, 'ALREADY_DONE', 'This request was already handled. Refresh the list.', 409);
    const account = await findAccount(req, r, { lean: false });
    if (!account) return fail(res, 'NOT_FOUND', 'This account no longer exists. Dismiss the request.', 404);
    account.passwordHash = await hashPassword(password);
    await account.save();
    r.status = 'done'; r.resolvedBy = req.user; r.resolvedAt = new Date();
    await r.save();
    res.json({ ...passwordRequestJSON(r), name: account.name || '' });
  });

  // POST /:id/dismiss → closes the request without changing anything
  router.post('/:id/dismiss', async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'Request not found', 404);
    const r = await PasswordRequest.findOneAndUpdate(
      { _id: req.params.id, ...scope(req), status: 'pending' },
      { status: 'dismissed', resolvedBy: req.user, resolvedAt: new Date() }, { new: true }
    );
    if (!r) return fail(res, 'NOT_FOUND', 'Request not found or already handled', 404);
    res.json(passwordRequestJSON(r));
  });

  return router;
}

/** /api/admin/password-requests — the super admin handles client owners' requests. */
export const adminPasswordRequests = requestRouter({
  scope: () => ({ kind: 'client' }),
  findAccount: (_req, r, { lean = true } = {}) => { const q = User.findOne({ username: r.username }); return lean ? q.lean() : q; },
  minLength: 6, // same as when the admin creates or resets a client password
});

/** /api/password-requests — a client owner handles their sub users' requests. */
export const ownerPasswordRequests = requestRouter({
  scope: (req) => ({ kind: 'sub', owner: req.user }),
  findAccount: (req, r, { lean = true } = {}) => { const q = SubUser.findOne({ username: r.username, owner: req.user }); return lean ? q.lean() : q; },
  minLength: 8, // same as sub user passwords
});
