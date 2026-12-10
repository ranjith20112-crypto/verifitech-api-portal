import { Router } from 'express';
import { verifyPan } from '../services/kyc.js';
import { sandboxPan } from '../services/sandbox.js';
import User, { isLive } from '../models/User.js';

const router = Router();

// POST /api/pan/verify  { pan, name, dob }   (portal, logged-in client)
router.post('/verify', async (req, res) => {
  // Test mode (set by the super admin): sample data, no provider call, no wallet charge
  if (!isLive(await User.findOne({ username: req.user }).lean())) {
    const t = sandboxPan(req.body);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await verifyPan(req.body, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

export default router;
