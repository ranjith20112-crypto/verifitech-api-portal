import { Router } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { timingSafeEqual, createHash } from 'node:crypto';
import User from './models/User.js';

const secret = () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set in server/.env');
  return process.env.JWT_SECRET;
};
const same = (a, b) => timingSafeEqual(
  createHash('sha256').update(String(a)).digest(),
  createHash('sha256').update(String(b)).digest()
);
const sign = (username, role) => jwt.sign({ sub: username, role }, secret(), { expiresIn: '12h' });

export const authRouter = Router();

authRouter.post('/login', async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const bad = () => res.status(401).json({ error: { code: 'BAD_LOGIN', message: 'Wrong username or password' } });
  if (!username || !password) return bad();

  // Super admin comes from server/.env
  const superUser = String(process.env.ADMIN_USER || '').toLowerCase();
  if (superUser && same(username, superUser)) {
    if (!process.env.ADMIN_PASSWORD || !same(password, process.env.ADMIN_PASSWORD)) return bad();
    return res.json({ token: sign(superUser, 'superadmin'), user: { username: superUser, role: 'superadmin' } });
  }

  const user = await User.findOne({ username });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return bad();
  if (!user.active) return res.status(403).json({ error: { code: 'DISABLED', message: 'Your account is disabled. Contact the administrator.' } });
  user.lastLoginAt = new Date();
  await user.save();
  res.json({ token: sign(user.username, 'user'), user: { username: user.username, name: user.name, role: 'user' } });
});

/** Sets req.user / req.role if a valid token is present and the account is still active. */
export async function optionalAuth(req, _res, next) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return next();
  let payload;
  try { payload = jwt.verify(h.slice(7), secret()); } catch { return next(); }
  if (payload.role === 'superadmin') {
    if (payload.sub === String(process.env.ADMIN_USER || '').toLowerCase()) { req.user = payload.sub; req.role = 'superadmin'; }
    return next();
  }
  try {
    // Re-check every request so disabling/deleting a user takes effect immediately
    const user = await User.findOne({ username: payload.sub, active: true }).lean();
    if (user) { req.user = user.username; req.role = 'user'; }
  } catch { /* DB error → treat as logged out */ }
  next();
}

export function requireAuth(req, res, next) {
  optionalAuth(req, res, () => {
    if (!req.user) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Please log in again' } });
    next();
  });
}

export function requireSuperAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.role !== 'superadmin') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Super admin only' } });
    next();
  });
}

export function requireClient(req, res, next) {
  requireAuth(req, res, () => {
    if (req.role !== 'user') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only client accounts can run verifications' } });
    next();
  });
}

export const hashPassword = (p) => bcrypt.hash(p, 10);
