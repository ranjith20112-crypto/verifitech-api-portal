import { Router } from 'express';
import Verification from '../models/Verification.js';
import { optionalAuth } from '../auth.js';
import User, { isLive } from '../models/User.js';
import { TXN_RE, validateAadhaarInit, initAadhaar, fetchAadhaar, aadhaarSummary } from '../services/kyc.js';
import { sandboxInit, sandboxFetch, isSandboxTxn } from '../services/sandbox.js';

const router = Router();

// POST /api/aadhaar/init  (portal, logged-in client). Portal links always return to our /kyc-done page.
router.post('/init', async (req, res) => {
  const { error, input } = validateAadhaarInit({ ...req.body, redirectionUrl: undefined });
  if (error) return res.status(error.status).json(error.body);
  const view = req.body?.view === 'status' ? 'status' : 'full';
  if (!isLive(await User.findOne({ username: req.user }).lean())) return res.json({ mode: 'test', view, ...sandboxInit(input, { portal: true, req }) });
  const r = await initAadhaar(input, { createdBy: req.user, source: 'portal', view });
  if (r.status === 200) r.body.view = view;
  res.status(r.status).json(r.body);
});

// POST /api/aadhaar/fetch  { transaction_id, fallback_id? }
// Public so the customer's return page works; Aadhaar details only go to the owner.
router.post('/fetch', optionalAuth, async (req, res) => {
  const candidates = [req.body?.transaction_id, req.body?.fallback_id]
    .map((v) => String(v || '').trim())
    .filter((v) => TXN_RE.test(v));
  if (!candidates.length) {
    return res.status(400).json({ error: { code: 'INVALID_TXN', message: 'Invalid transaction id' } });
  }

  // Test-mode transactions: answered from sample data
  const test = candidates.find(isSandboxTxn);
  if (test) {
    const r = sandboxFetch(test);
    if (r.state !== 'VERIFIED') return res.json({ ...r, mode: 'test' });
    if (!req.user) return res.json({ state: 'VERIFIED', mode: 'test' });
    return res.json(req.body?.view === 'status'
      ? { state: 'VERIFIED', mode: 'test', view: 'status', summary: aadhaarSummary(r.data, null) }
      : { state: 'VERIFIED', mode: 'test', view: 'full', data: r.data });
  }

  let record = null;
  for (const id of candidates) {
    record = await Verification.findOne({ type: 'AADHAAR', transactionId: id });
    if (record) break;
  }
  if (!record) {
    console.warn('[aadhaar/fetch] no matching record for', candidates);
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown transaction' } });
  }

  const canSee = req.role === 'superadmin' || (req.user && record.createdBy === req.user
    && (!req.sub || req.sub.canViewAllHistory || record.runBy === req.sub.username)); // sub users: their own checks unless allowed all
  const r = await fetchAadhaar(record);
  // The portal only ever gets verified / not verified, the masked number and a name match: never the full Aadhaar
  if (r.state === 'VERIFIED') {
    if (!canSee) return res.json({ state: 'VERIFIED' });
    // "Aadhaar Verify Status" module: never send the full Aadhaar, only the result
    return res.json(record.view === 'status'
      ? { state: 'VERIFIED', view: 'status', summary: aadhaarSummary(r.data, record.inputName) }
      : { state: 'VERIFIED', view: 'full', data: r.data, summary: aadhaarSummary(r.data, record.inputName) });
  }
  res.json({ state: r.state, view: record.view, error: r.error, retryAfter: r.retryAfter });
});

export default router;
