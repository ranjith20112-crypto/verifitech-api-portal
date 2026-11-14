import express, { Router } from 'express';
import { creditPaidOrder, webhookSignatureOk } from '../services/razorpay.js';
import PaymentOrder from '../models/PaymentOrder.js';

// POST /api/razorpay/webhook — Razorpay calls this when a payment is captured, so the wallet is
// credited even if the client closed the browser before the checkout finished.
// Needs the raw body for the signature, so it is mounted before express.json().
const router = Router();

router.post('/', express.raw({ type: '*/*', limit: '200kb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!webhookSignatureOk(raw, req.get('x-razorpay-signature'))) return res.status(400).json({ ok: false });
  let event;
  try { event = JSON.parse(raw); } catch { return res.status(400).json({ ok: false }); }

  const payment = event?.payload?.payment?.entity;
  try {
    if ((event.event === 'payment.captured' || event.event === 'order.paid') && payment?.order_id) {
      await creditPaidOrder({ orderId: payment.order_id, paymentId: payment.id, amountPaise: payment.amount, via: 'webhook' });
    } else if (event.event === 'payment.failed' && payment?.order_id) {
      await PaymentOrder.updateOne({ orderId: payment.order_id, status: 'created' }, { status: 'failed', error: payment.error_description || 'Payment failed' });
    }
  } catch (e) {
    console.error('[razorpay] webhook error:', e.message);
    return res.status(500).json({ ok: false });   // Razorpay retries
  }
  res.json({ ok: true });
});

export default router;
