import { Router } from 'express';
import { aadhaarToMaskedPan } from '../services/kyc.js';
import { sandboxAadhaarPan } from '../services/sandbox.js';
import User, { isLive } from '../models/User.js';

const router = Router();

// POST /api/aadhaar-pan/check { aadhaar }  (portal, logged-in client)
router.post('/check', async (req, res) => {
  if (!isLive(await User.findOne({ username: req.user }).lean())) {
    const t = sandboxAadhaarPan(req.body?.aadhaar);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await aadhaarToMaskedPan(req.body?.aadhaar, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

export default router;
