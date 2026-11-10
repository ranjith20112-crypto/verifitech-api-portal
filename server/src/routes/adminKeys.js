// Super admin: view and revoke every client's API keys (secrets are never stored, only a hash + prefix)
import { Router } from 'express';
import mongoose from 'mongoose';
import ApiKey from '../models/ApiKey.js';
import User from '../models/User.js';

const router = Router();

// GET /api/admin/keys?owner=&mode=&status=active|revoked
router.get('/', async (req, res) => {
  const filter = {};
  if (req.query.owner) filter.owner = String(req.query.owner).toLowerCase();
  if (['test', 'live'].includes(req.query.mode)) filter.mode = req.query.mode;
  if (req.query.status === 'active') filter.revokedAt = null;
  if (req.query.status === 'revoked') filter.revokedAt = { $ne: null };
  const [keys, users] = await Promise.all([
    ApiKey.find(filter).sort({ createdAt: -1 }).limit(500),
    User.find({}, { username: 1, name: 1, active: 1 }).lean(),
  ]);
  const byName = Object.fromEntries(users.map((u) => [u.username, u]));
  res.json(keys.map((k) => {
    const u = byName[k.owner];
    return { ...k.toJSON(), ownerName: u?.name || null, ownerActive: u ? u.active : false, ownerDeleted: !u };
  }));
});

// DELETE /api/admin/keys/:id — revoke any client's key
router.delete('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Key not found' } });
  const k = await ApiKey.findById(req.params.id);
  if (!k) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Key not found' } });
  if (!k.revokedAt) { k.revokedAt = new Date(); await k.save(); }
  res.json(k.toJSON());
});

export default router;
