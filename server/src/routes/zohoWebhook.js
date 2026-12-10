import WalletTopup from '../models/WalletTopup.js';
import { webhookSignatureOk } from '../zohoPay.js';
import { recheckTopup } from '../services/walletTopups.js';

/**
 * POST /api/webhooks/zoho-payments: Zoho calls this for payment.succeeded / payment.failed.
 * Mounted with express.raw (the signature covers the exact body). Credits a top-up even when the customer
 * closed the browser before the portal could confirm it. The payment is always re-read from Zoho before crediting.
 */
export async function zohoWebhook(req, res) {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  const sig = webhookSignatureOk(raw, req.get('x-zoho-webhook-signature'));
  if (sig === false) return res.status(401).json({ error: 'invalid signature' });
  let event;
  try { event = JSON.parse(raw); } catch { return res.status(400).json({ error: 'invalid JSON' }); }
  res.status(200).json({ received: true }); // answer within Zoho's 15 seconds; work continues below

  try {
    const p = event?.event_object?.payment;
    if (!/^payment\./.test(event?.event_type || '') || !p?.payments_session_id) return;
    const t = await WalletTopup.findOne({ sessionId: String(p.payments_session_id) }).lean();
    if (!t) return; // not one of ours (e.g. a payment link)
    await recheckTopup(t, p.payment_id ? String(p.payment_id) : null);
  } catch (e) {
    console.error('[zoho-pay] webhook handling failed:', e.message);
  }
}
