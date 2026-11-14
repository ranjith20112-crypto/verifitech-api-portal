import { Router } from 'express';
import { screenSanctions } from '../services/kyc.js';
import { sandboxSanctions } from '../services/sandbox.js';
import User, { isLive } from '../models/User.js';

const router = Router();

// POST /api/sanctions/screen { name, type?, dob?, threshold? }  (portal, logged-in client)
router.post('/screen', async (req, res) => {
  if (!isLive(await User.findOne({ username: req.user }).lean())) {
    const t = sandboxSanctions(req.body);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await screenSanctions(req.body, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

export default router;
