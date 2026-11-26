import { Router } from 'express';
import { verifyAadhaarVal } from '../services/kyc.js';
import { sandboxAadhaarVal } from '../services/sandbox.js';
import User, { isLive } from '../models/User.js';

const router = Router();

// POST /api/aadhaar-validation/verify { aadhaar_number }  (portal, logged-in client)
router.post('/verify', async (req, res) => {
  if (!isLive(await User.findOne({ username: req.user }).lean())) {
    const t = sandboxAadhaarVal(req.body);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await verifyAadhaarVal(req.body, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

export default router;
