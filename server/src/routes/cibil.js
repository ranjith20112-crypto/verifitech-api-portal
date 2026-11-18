import { Router } from 'express';
import { cibilReport, cibilPdfReport } from '../services/kyc.js';
import { sandboxCibil, sandboxCibilPdf } from '../services/sandbox.js';
import User, { isLive } from '../models/User.js';

const router = Router();

// POST /api/cibil/report { fullname, pan, gender, mobile }  (portal, logged-in client)
router.post('/report', async (req, res) => {
  if (!isLive(await User.findOne({ username: req.user }).lean())) {
    const t = sandboxCibil(req.body);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await cibilReport(req.body, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

// POST /api/cibil/pdf { fullname, pan, gender, mobile }  (portal) → score + stored PDF
router.post('/pdf', async (req, res) => {
  if (!isLive(await User.findOne({ username: req.user }).lean())) {
    const t = sandboxCibilPdf(req.body);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await cibilPdfReport(req.body, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

export default router;
