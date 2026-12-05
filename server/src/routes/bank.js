import { Router } from 'express';
import { verifyBank } from '../services/kyc.js';
import { sandboxBank } from '../services/sandbox.js';
import { validateRows, submitBulkTest, submitBulkLive, refreshBulk, bulkView, BULK_MAX } from '../services/bankBulk.js';
import BankBulk from '../models/BankBulk.js';
import User, { isLive } from '../models/User.js';

const router = Router();

// POST /api/bank/verify { account_number, ifsc, name? }  (portal, logged-in client)
router.post('/verify', async (req, res) => {
  if (!isLive(await User.findOne({ username: req.user }).lean())) {
    const t = sandboxBank(req.body);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await verifyBank(req.body, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

// POST /api/bank/bulk { file_name?, rows: [{ account_number, ifsc, name? }] }  → starts a bulk upload
router.post('/bulk', async (req, res) => {
  const { inputs, error } = validateRows(req.body?.rows);
  if (error) return res.status(error.status).json(error.body);
  const fileName = String(req.body?.file_name || '').slice(0, 120) || undefined;
  const live = isLive(await User.findOne({ username: req.user }).lean());
  const r = live ? await submitBulkLive(inputs, { createdBy: req.user, fileName }) : await submitBulkTest(inputs, { createdBy: req.user, fileName });
  res.status(r.status).json(r.body);
});

// A sub user without 'all history' sees only the uploads they made
const mine = (req) => (req.sub && !req.sub.canViewAllHistory ? { createdBy: req.user, runBy: req.sub.username } : { createdBy: req.user });

// GET /api/bank/bulk → this client's recent bulk uploads (summary only)
router.get('/bulk', async (req, res) => {
  const jobs = await BankBulk.find(mine(req)).sort({ createdAt: -1 }).limit(20);
  const fresh = await Promise.all(jobs.map((j) => refreshBulk(j)));
  res.json({ max_rows: BULK_MAX(), uploads: fresh.map((j) => { const { rows: _r, ...v } = bulkView(j); return v; }) });
});

// GET /api/bank/bulk/:id → one upload with every row (asks the bank for new results while it is processing)
router.get('/bulk/:id', async (req, res) => {
  const job = /^[0-9a-f]{24}$/.test(req.params.id) && await BankBulk.findOne({ _id: req.params.id, ...mine(req) });
  if (!job) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Bulk upload not found' } });
  res.json(bulkView(await refreshBulk(job)));
});

export default router;
