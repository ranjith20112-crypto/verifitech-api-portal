import { Router } from 'express';
import Verification from '../models/Verification.js';
import { optionalAuth } from '../auth.js';
import { TXN_RE, validateAadhaarInit, initAadhaar, fetchAadhaar, aadhaarSummary } from '../services/kyc.js';
import { sandboxInit, sandboxFetch, isSandboxTxn } from '../services/sandbox.js';

const router = Router();

// POST /api/aadhaar/init  (portal, logged-in client). Portal links always return to our /kyc-done page.
router.post('/init', async (req, res) => {
  const { error, input } = validateAadhaarInit({ ...req.body, redirectionUrl: undefined });
  if (error) return res.status(error.status).json(error.body);
  if (req.body?.test === true) return res.json({ mode: 'test', ...sandboxInit(input, { portal: true }) });
  const r = await initAadhaar(input, { createdBy: req.user, source: 'portal' });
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
    return res.json(req.user ? { state: 'VERIFIED', mode: 'test', summary: aadhaarSummary(r.data, null) } : { state: 'VERIFIED', mode: 'test' });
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

  const canSee = req.role === 'superadmin' || (req.user && record.createdBy === req.user);
  const r = await fetchAadhaar(record);
  // The portal only ever gets verified / not verified, the masked number and a name match: never the full Aadhaar
  if (r.state === 'VERIFIED') return res.json(canSee ? { state: 'VERIFIED', summary: aadhaarSummary(r.data, record.inputName) } : { state: 'VERIFIED' });
  res.json({ state: r.state, error: r.error, retryAfter: r.retryAfter });
});

export default router;
