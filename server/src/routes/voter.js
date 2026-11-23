import { Router } from 'express';
import { verifyVoter } from '../services/kyc.js';
import { sandboxVoter } from '../services/sandbox.js';
import User, { isLive } from '../models/User.js';

const router = Router();

// POST /api/voter/verify { epic_number, name? }  (portal, logged-in client)
router.post('/verify', async (req, res) => {
  if (!isLive(await User.findOne({ username: req.user }).lean())) {
    const t = sandboxVoter(req.body);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await verifyVoter(req.body, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

export default router;
