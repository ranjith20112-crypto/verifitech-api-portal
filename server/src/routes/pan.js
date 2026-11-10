import { Router } from 'express';
import { verifyPan } from '../services/kyc.js';
import { sandboxPan } from '../services/sandbox.js';

const router = Router();

// POST /api/pan/verify  { pan }   (portal, logged-in client)
router.post('/verify', async (req, res) => {
  // Test mode: sample data, no apisathi call, no wallet charge
  if (req.body?.test === true) {
    const t = sandboxPan(req.body?.pan);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await verifyPan(req.body?.pan, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

export default router;
