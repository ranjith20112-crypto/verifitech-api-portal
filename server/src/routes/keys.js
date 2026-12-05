import { Router } from 'express';
import mongoose from 'mongoose';
import { randomBytes, createHash } from 'node:crypto';
import ApiKey from '../models/ApiKey.js';
import User, { isLive } from '../models/User.js';
import { rateLimitFor } from '../services/rateLimit.js';
import { requireSubPermission } from '../auth.js';

const router = Router();
// Sub users manage the account's API keys only if the owner allowed it (the rate limit shown in the guide stays open)
const keysAllowed = requireSubPermission('canManageKeys', 'You do not have access to API keys. Ask your account owner.');
router.use((req, res, next) => (req.method === 'GET' && req.path === '/limit' ? next() : keysAllowed(req, res, next)));
const MAX_ACTIVE = 10;
const B62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const randomB62 = (n) => Array.from(randomBytes(n), (b) => B62[b % 62]).join('');
export const hashKey = (k) => createHash('sha256').update(k).digest('hex');

// GET /api/keys  — the client's own keys (never the secret)
router.get('/', async (req, res) => {
  const keys = await ApiKey.find({ owner: req.user }).sort({ createdAt: -1 });
  res.json(keys.map((k) => k.toJSON()));
});

// GET /api/keys/limit → { perMin }  — this client's API rate limit (shown in the integration guide)
router.get('/limit', async (req, res) => {
  res.json({ perMin: await rateLimitFor(await User.findOne({ username: req.user }).lean()) });
});

// POST /api/keys { name, mode: 'test'|'live' } — returns the full key ONCE
router.post('/', async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 60);
  const mode = req.body?.mode;
  if (!name) return res.status(400).json({ error: { code: 'MISSING_NAME', message: 'Give the key a name, e.g. "Production server"' } });
  if (!['test', 'live'].includes(mode)) return res.status(400).json({ error: { code: 'BAD_MODE', message: 'mode must be test or live' } });
  if (mode === 'live' && !isLive(await User.findOne({ username: req.user }).lean())) {
    return res.status(403).json({ error: { code: 'LIVE_NOT_ENABLED', message: 'Your account is in Test mode. Ask your administrator to enable Live mode to create live keys.' } });
  }
  const active = await ApiKey.countDocuments({ owner: req.user, revokedAt: null });
  if (active >= MAX_ACTIVE) return res.status(400).json({ error: { code: 'LIMIT', message: `You can have up to ${MAX_ACTIVE} active keys. Revoke one first.` } });

  const key = `vt_${mode}_${randomB62(32)}`;
  const doc = await ApiKey.create({ owner: req.user, name, mode, prefix: key.slice(0, 12), keyHash: hashKey(key) });
  res.status(201).json({ ...doc.toJSON(), key });
});

// DELETE /api/keys/:id — revoke (stops working immediately)
router.delete('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Key not found' } });
  const k = await ApiKey.findOne({ _id: req.params.id, owner: req.user });
  if (!k) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Key not found' } });
  if (!k.revokedAt) { k.revokedAt = new Date(); await k.save(); }
  res.json(k.toJSON());
});

export default router;
