import { Router } from 'express';
import ApiSettings from '../models/ApiSettings.js';
import { defaultRateLimit, clearRateLimitCache, parseRateLimit, RATE_MIN, RATE_MAX } from '../services/rateLimit.js';

// Super admin: developer API settings (default rate limit for all clients)
const router = Router();

// GET /api/admin/api-settings → { rateLimitPerMin, min, max }
router.get('/', async (_req, res) => {
  res.json({ rateLimitPerMin: await defaultRateLimit(), min: RATE_MIN, max: RATE_MAX });
});

// PUT /api/admin/api-settings { rateLimitPerMin }
router.put('/', async (req, res) => {
  const { value, error } = parseRateLimit(req.body?.rateLimitPerMin);
  if (error) return res.status(400).json({ error: { code: 'BAD_RATE_LIMIT', message: error } });
  await ApiSettings.updateOne({ _id: 'default' }, { rateLimitPerMin: value, updatedBy: req.user }, { upsert: true });
  clearRateLimitCache();
  res.json({ rateLimitPerMin: value, min: RATE_MIN, max: RATE_MAX });
});

export default router;
