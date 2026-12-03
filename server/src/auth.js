import { Router } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { timingSafeEqual, createHash, generateKeyPairSync, privateDecrypt, createDecipheriv, randomBytes, constants } from 'node:crypto';
import User, { productEnabled, disabledError, isLive } from './models/User.js';
import { maintenanceError } from './services/serviceStatus.js';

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

// ---- Encrypted login ----
// The browser never sends the username/password as readable JSON. It asks for a
// one-time challenge, encrypts { u, p, n } with a fresh AES-GCM key, wraps that key
// with this server's RSA public key, and posts only ciphertext. Each challenge works
// once and expires after 2 minutes, so a copied payload cannot be replayed.
const { publicKey: LOGIN_PUB, privateKey: LOGIN_PRIV } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const LOGIN_PUB_B64 = LOGIN_PUB.export({ type: 'spki', format: 'der' }).toString('base64');
const CHALLENGE_TTL = 2 * 60_000;
const MAX_CHALLENGES = 5000;
const challenges = new Map(); // nonce -> expiresAt

function newChallenge() {
  const now = Date.now();
  if (challenges.size >= MAX_CHALLENGES) {
    for (const [n, exp] of challenges) if (exp <= now) challenges.delete(n);
    while (challenges.size >= MAX_CHALLENGES) challenges.delete(challenges.keys().next().value);
  }
  const nonce = randomBytes(16).toString('hex');
  challenges.set(nonce, now + CHALLENGE_TTL);
  return nonce;
}

function useChallenge(nonce) {
  const exp = challenges.get(nonce);
  if (!exp) return false;
  challenges.delete(nonce);
  return exp > Date.now();
}

/** Returns { username, password } or null if the payload is invalid, expired or reused. */
function openLogin(body) {
  try {
    const { k, iv, c } = body || {};
    if (typeof k !== 'string' || typeof iv !== 'string' || typeof c !== 'string') return null;
    const aesKey = privateDecrypt({ key: LOGIN_PRIV, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(k, 'base64'));
    const data = Buffer.from(c, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', aesKey, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]);
    const { u, p, n, np } = JSON.parse(plain.toString('utf8'));
    if (typeof n !== 'string' || !useChallenge(n)) return null;
    // np = new password, only sent when changing the password
    return { username: String(u || '').trim().toLowerCase(), password: String(p || ''), ...(np != null && { newPassword: String(np) }) };
  } catch {
    return null;
  }
}

authRouter.get('/challenge', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ key: LOGIN_PUB_B64, nonce: newChallenge() });
});

authRouter.post('/login', async (req, res) => {
  const bad = () => res.status(401).json({ error: { code: 'BAD_LOGIN', message: 'Wrong username or password' } });
  const creds = openLogin(req.body);
  if (!creds) return res.status(400).json({ error: { code: 'LOGIN_EXPIRED', message: 'Login session expired. Please try again.' } });
  const { username, password } = creds;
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

// POST /api/auth/change-password  (logged-in client) body: { k, iv, c } sealed like the login, holding
// { u: username, p: current password, np: new password, n: challenge }. The super admin's password lives in .env.
authRouter.post('/change-password', (req, res, next) => requireClient(req, res, async () => {
  try {
    const creds = openLogin(req.body);
    if (!creds) return res.status(400).json({ error: { code: 'LOGIN_EXPIRED', message: 'The form expired. Please try again.' } });
    const { username, password, newPassword } = creds;
    if (username !== req.user) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You can only change your own password' } });
    const user = await User.findOne({ username });
    if (!user || !password || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(400).json({ error: { code: 'WRONG_PASSWORD', message: 'Your current password is not correct' } });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ error: { code: 'BAD_PASSWORD', message: 'The new password must be 8 to 128 characters' } });
    }
    if (newPassword === password) return res.status(400).json({ error: { code: 'SAME_PASSWORD', message: 'The new password must be different from the current one' } });
    user.passwordHash = await hashPassword(newPassword);
    await user.save();
    res.json({ ok: true });
  } catch (e) { next(e); }
}));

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

/** Portal: refuses a verification the super admin has switched off for this client (runs after requireClient). */
export const requireService = (product) => async (req, res, next) => {
  try {
    const u = await User.findOne({ username: req.user }, { disabledProducts: 1, liveEnabled: 1 }).lean();
    if (!productEnabled(u, product)) return res.status(403).json({ error: disabledError });
    // Super admin marked this verification down / under maintenance with "block new checks": refuse new live checks
    if (req.method !== 'GET') {
      const m = await maintenanceError(product, { live: isLive(u) });
      if (m) return res.status(503).json({ error: m });
    }
    next();
  } catch (e) { next(e); }
};

export const hashPassword = (p) => bcrypt.hash(p, 10);
