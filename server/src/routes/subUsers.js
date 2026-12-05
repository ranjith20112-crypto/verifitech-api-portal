import { Router } from 'express';
import mongoose from 'mongoose';
import User, { SERVICES } from '../models/User.js';
import SubUser from '../models/SubUser.js';
import Verification from '../models/Verification.js';
import { hashPassword } from '../auth.js';

// Sub users of one client account. The same routes serve two places:
//   /api/sub-users                 the client owner manages their own team (needs "Sub users" switched on by the super admin)
//   /api/users/:id/sub-users       the super admin manages any client's sub users
const USER_RE = /^[a-z0-9._-]{3,30}$/;
const pwError = (p) => (typeof p !== 'string' || p.length < 8 || p.length > 128 ? 'Password must be 8 to 128 characters' : null);
const fail = (res, code, message, status = 400) => res.status(status).json({ error: { code, message } });

/** Checks the permission fields of a create / update body. Returns { set } or { error }. */
function parsePermissions(body = {}) {
  const set = {};
  for (const k of ['canViewWallet', 'canViewAllHistory', 'canManageKeys', 'active']) {
    if (body[k] === undefined) continue;
    if (typeof body[k] !== 'boolean') return { error: `${k} must be true or false` };
    set[k] = body[k];
  }
  if (body.disabledProducts !== undefined) {
    if (!Array.isArray(body.disabledProducts) || body.disabledProducts.some((p) => !SERVICES.includes(p))) return { error: `disabledProducts must be a list of: ${SERVICES.join(', ')}` };
    set.disabledProducts = [...new Set(body.disabledProducts)];
  }
  if (typeof body.name === 'string') set.name = body.name.trim().slice(0, 60);
  return { set };
}

/**
 * @param {(req, res) => Promise<object|null>} loadOwner returns the owning client (lean User) or sends an error and returns null
 */
export function subUserRouter(loadOwner) {
  const router = Router({ mergeParams: true });

  // GET → { enabled, limit, ownerDisabledProducts, items: [sub user + checks count] }
  router.get('/', async (req, res) => {
    const owner = await loadOwner(req, res); if (!owner) return;
    const subs = await SubUser.find({ owner: owner.username }).sort({ createdAt: -1 });
    const counts = await Verification.aggregate([
      { $match: { createdBy: owner.username, runBy: { $in: subs.map((s) => s.username) } } },
      { $group: {
        _id: '$runBy', n: { $sum: 1 },
        verified: { $sum: { $cond: [{ $eq: ['$status', 'VERIFIED'] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
        last: { $max: '$createdAt' },
      } },
    ]);
    const byRun = Object.fromEntries(counts.map((c) => [c._id, c]));
    res.json({
      owner: owner.username,
      enabled: owner.subUsersEnabled === true,
      limit: owner.subUserLimit || 5,
      ownerDisabledProducts: owner.disabledProducts || [],
      items: subs.map((s) => { const c = byRun[s.username]; return { ...s.toJSON(), checks: c?.n || 0, verified: c?.verified || 0, failed: c?.failed || 0, lastCheckAt: c?.last || null }; }),
    });
  });

  // POST { username, password, name, canViewWallet?, canViewAllHistory?, canManageKeys?, disabledProducts? }
  router.post('/', async (req, res) => {
    const owner = await loadOwner(req, res); if (!owner) return;
    const username = String(req.body?.username || '').trim().toLowerCase();
    const { password } = req.body || {};
    const name = String(req.body?.name || '').trim().slice(0, 60);
    if (name.length < 2) return fail(res, 'MISSING_NAME', 'Name is required');
    if (!USER_RE.test(username)) return fail(res, 'BAD_USERNAME', 'Username: 3–30 characters, letters, numbers, . _ - only');
    if (username === String(process.env.ADMIN_USER || '').toLowerCase()) return fail(res, 'TAKEN', 'That username is reserved');
    const pe = pwError(password); if (pe) return fail(res, 'BAD_PASSWORD', pe);
    const { set, error } = parsePermissions(req.body);
    if (error) return fail(res, 'BAD_PERMISSIONS', error);
    const limit = owner.subUserLimit || 5;
    if (await SubUser.countDocuments({ owner: owner.username }) >= limit) return fail(res, 'LIMIT', `This account can have up to ${limit} sub users. Delete one first, or ask your administrator to raise the limit.`);
    // Usernames are shared by client accounts and sub users: one login name, one person
    if (await User.exists({ username }) || await SubUser.exists({ username })) return fail(res, 'TAKEN', 'That username already exists', 409);
    try {
      const sub = await SubUser.create({ ...set, username, name, active: true, owner: owner.username, passwordHash: await hashPassword(password), createdBy: req.sub?.username || req.user });
      res.status(201).json({ ...sub.toJSON(), checks: 0 });
    } catch (e) {
      if (e?.code === 11000) return fail(res, 'TAKEN', 'That username already exists', 409);
      throw e;
    }
  });

  // PATCH /:subId { name?, password?, active?, canViewWallet?, canViewAllHistory?, canManageKeys?, disabledProducts? }
  router.patch('/:subId', async (req, res) => {
    const owner = await loadOwner(req, res); if (!owner) return;
    if (!mongoose.isValidObjectId(req.params.subId)) return fail(res, 'NOT_FOUND', 'Sub user not found', 404);
    const sub = await SubUser.findOne({ _id: req.params.subId, owner: owner.username });
    if (!sub) return fail(res, 'NOT_FOUND', 'Sub user not found', 404);
    const { set, error } = parsePermissions(req.body);
    if (error) return fail(res, 'BAD_PERMISSIONS', error);
    if (set.name !== undefined && set.name.length < 2) return fail(res, 'MISSING_NAME', 'Name is required');
    Object.assign(sub, set);
    if (req.body?.password !== undefined) {
      const pe = pwError(req.body.password); if (pe) return fail(res, 'BAD_PASSWORD', pe);
      sub.passwordHash = await hashPassword(req.body.password);
    }
    await sub.save();
    res.json({ ...sub.toJSON(), checks: await Verification.countDocuments({ createdBy: owner.username, runBy: sub.username }) });
  });

  // DELETE /:subId — their checks stay in the account's history
  router.delete('/:subId', async (req, res) => {
    const owner = await loadOwner(req, res); if (!owner) return;
    if (!mongoose.isValidObjectId(req.params.subId)) return fail(res, 'NOT_FOUND', 'Sub user not found', 404);
    const sub = await SubUser.findOneAndDelete({ _id: req.params.subId, owner: owner.username });
    if (!sub) return fail(res, 'NOT_FOUND', 'Sub user not found', 404);
    res.json({ ok: true });
  });

  return router;
}

/** Client owner: their own account, only while the super admin has switched sub users on. */
export const ownerSubUsers = subUserRouter(async (req, res) => {
  const owner = await User.findOne({ username: req.user }).lean();
  if (!owner) { fail(res, 'NOT_FOUND', 'Account not found', 404); return null; }
  if (!owner.subUsersEnabled && req.method !== 'GET') { fail(res, 'SUB_USERS_OFF', 'Sub users are not enabled for your account. Contact your administrator.', 403); return null; }
  return owner;
});

/** Super admin: any client, by id (/api/users/:id/sub-users). */
export const adminSubUsers = subUserRouter(async (req, res) => {
  const owner = mongoose.isValidObjectId(req.params.id) && await User.findById(req.params.id).lean();
  if (!owner) { fail(res, 'NOT_FOUND', 'User not found', 404); return null; }
  return owner;
});
