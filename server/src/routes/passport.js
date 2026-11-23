import { Router } from 'express';
import { verifyPassport } from '../services/kyc.js';
import { sandboxPassport } from '../services/sandbox.js';
import User, { isLive } from '../models/User.js';

const router = Router();

// POST /api/passport/verify { file_number, dob, name? }  (portal, logged-in client)
router.post('/verify', async (req, res) => {
  if (!isLive(await User.findOne({ username: req.user }).lean())) {
    const t = sandboxPassport(req.body);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await verifyPassport(req.body, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

export default router;
