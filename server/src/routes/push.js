import { Router } from 'express';
import PushSubscription from '../models/PushSubscription.js';
import { pushPublicKey, sendTest } from '../services/push.js';

// Push notification sign-up for the logged-in user's browser (mounted behind requireAuth)
const router = Router();

// GET /api/push/key → { publicKey }
router.get('/key', async (_req, res) => res.json({ publicKey: await pushPublicKey() }));

// POST /api/push/subscribe { endpoint, keys: { p256dh, auth } }
router.post('/subscribe', async (req, res) => {
  const { endpoint, keys } = req.body || {};
  if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !keys?.p256dh || !keys?.auth) {
    return res.status(400).json({ error: { code: 'BAD_SUBSCRIPTION', message: 'Invalid push subscription' } });
  }
  await PushSubscription.findOneAndUpdate(
    { endpoint },
    { username: req.user, role: req.role, endpoint, keys: { p256dh: String(keys.p256dh), auth: String(keys.auth) }, userAgent: String(req.get('user-agent') || '').slice(0, 200) },
    { upsert: true }
  );
  res.json({ ok: true });
});

// POST /api/push/test → { devices, results }  — sends a test notification to this account's devices
router.post('/test', async (req, res) => {
  const results = await sendTest(req.user);
  res.json({ devices: results.length, results });
});

// POST /api/push/unsubscribe { endpoint }
router.post('/unsubscribe', async (req, res) => {
  await PushSubscription.deleteOne({ endpoint: String(req.body?.endpoint || ''), username: req.user });
  res.json({ ok: true });
});

export default router;
