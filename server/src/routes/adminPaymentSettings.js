import { Router } from 'express';
import PaymentSettings from '../models/PaymentSettings.js';
import { razorpayEnabled, razorpayTestMode } from '../services/razorpay.js';

// Super admin: choose which top-up methods clients see
const router = Router();

const view = (s) => ({
  billingMode: s?.billingMode || 'prepaid',
  razorpayOn: !!s?.razorpayOn,
  razorpayKeysSet: razorpayEnabled(),
  razorpayTest: razorpayTestMode(),
  updatedBy: s?.updatedBy || null,
  updatedAt: s?.updatedAt || null,
});

// GET /api/admin/payment-settings
router.get('/', async (_req, res) => {
  res.json(view(await PaymentSettings.findById('default').lean()));
});

// PUT /api/admin/payment-settings { razorpayOn?, billingMode? }  — send either or both
router.put('/', async (req, res) => {
  const bad = (code, message) => res.status(400).json({ error: { code, message } });
  const set = { updatedBy: req.user };
  const { razorpayOn: on, billingMode } = req.body || {};
  if (on !== undefined) {
    if (typeof on !== 'boolean') return bad('BAD_INPUT', 'razorpayOn must be true or false');
    if (on && !razorpayEnabled()) return bad('RAZORPAY_KEYS_MISSING', 'Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the server environment first, then restart the server.');
    set.razorpayOn = on;
  }
  if (billingMode !== undefined) {
    if (!['prepaid', 'postpaid'].includes(billingMode)) return bad('BAD_INPUT', 'billingMode must be "prepaid" or "postpaid"');
    set.billingMode = billingMode;
  }
  if (Object.keys(set).length === 1) return bad('BAD_INPUT', 'Nothing to change');
  const s = await PaymentSettings.findByIdAndUpdate('default', set, { new: true, upsert: true, setDefaultsOnInsert: true }).lean();
  res.json(view(s));
});

export default router;
