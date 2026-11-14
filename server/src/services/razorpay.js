// Razorpay online top-ups. Keys come from server/.env (or Render → Environment):
//   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET   (Dashboard → Account & Settings → API Keys)
//   RAZORPAY_WEBHOOK_SECRET                (Dashboard → Webhooks; optional but recommended)
import { createHmac, timingSafeEqual } from 'node:crypto';
import PaymentOrder from '../models/PaymentOrder.js';
import PaymentSettings from '../models/PaymentSettings.js';
import { adjustWallet } from './wallet.js';
import { createInvoiceForTopup } from './invoice.js';
import { notifyAdmins } from './push.js';

const API = 'https://api.razorpay.com/v1';
export const MIN_PAISE = 100;            // ₹1
export const MAX_PAISE = 50_000_000;     // ₹5,00,000 per payment

export const razorpayEnabled = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET); // keys are set
/** Shown to clients only when the keys are set AND the super admin switched it on (Wallet requests page). Off by default. */
export const razorpayOffered = async () => razorpayEnabled() && !!(await PaymentSettings.findById('default').lean())?.razorpayOn;
export const razorpayKeyId = () => process.env.RAZORPAY_KEY_ID || '';
export const razorpayTestMode = () => razorpayKeyId().startsWith('rzp_test_');

const hmac = (secret, data) => createHmac('sha256', secret).update(data).digest('hex');
const sameHex = (a, b) => {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Signature Razorpay Checkout returns after a successful payment. */
export const checkoutSignatureOk = (orderId, paymentId, signature) =>
  sameHex(hmac(process.env.RAZORPAY_KEY_SECRET || '', `${orderId}|${paymentId}`), signature);

/** Signature on webhook calls (X-Razorpay-Signature over the raw body). */
export const webhookSignatureOk = (rawBody, signature) =>
  !!process.env.RAZORPAY_WEBHOOK_SECRET && sameHex(hmac(process.env.RAZORPAY_WEBHOOK_SECRET, rawBody), signature);

/** Creates a Razorpay order for this client and remembers it. */
export async function createOrder(owner, amountPaise) {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
  let res, data;
  try {
    res = await fetch(`${API}/orders`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: `wallet_${owner}_${Date.now()}`.slice(0, 40), notes: { owner, purpose: 'wallet_topup' } }),
      signal: AbortSignal.timeout(15000),
    });
    data = await res.json();
  } catch (e) {
    console.error('[razorpay] order create failed:', e.message);
    return { error: 'Could not reach the payment gateway. Please try again.' };
  }
  if (!res.ok || !data?.id) {
    console.error('[razorpay] order create rejected:', res.status, data?.error?.description);
    return { error: res.status === 401 ? 'Online payment is not configured correctly. Please contact your administrator.' : 'The payment gateway rejected the request. Please try again.' };
  }
  await PaymentOrder.create({ owner, orderId: data.id, amountPaise });
  return { orderId: data.id, amountPaise };
}

/**
 * Credits the wallet for a paid order, exactly once (checkout callback and webhook may both arrive).
 * Returns { order, credited, balancePaise, switchedToLive } or { error }.
 */
export async function creditPaidOrder({ orderId, paymentId, amountPaise, via }) {
  const existing = await PaymentOrder.findOne({ orderId });
  if (!existing) return { error: 'Unknown order' };
  if (amountPaise != null && amountPaise !== existing.amountPaise) {
    console.error(`[razorpay] amount mismatch on ${orderId}: paid ${amountPaise}, expected ${existing.amountPaise}`);
    return { error: 'Payment amount does not match the order' };
  }
  // Claim: only one caller moves it from created → paid
  const order = await PaymentOrder.findOneAndUpdate(
    { orderId, status: { $in: ['created', 'failed'] } },
    { status: 'paid', paymentId, paidVia: via, error: undefined },
    { new: true }
  );
  if (!order) return { order: existing, credited: false };   // already credited

  const desc = `Online payment via Razorpay (${paymentId})`;
  const done = await adjustWallet(order.owner, 'credit', order.amountPaise, desc, 'razorpay');
  if (!done) {
    order.status = 'orphaned'; order.error = 'Client account no longer exists';
    await order.save();
    console.error(`[razorpay] paid order ${orderId} for missing account ${order.owner}. Refund it from the Razorpay dashboard.`);
    return { error: 'Account not found' };
  }
  order.txnId = done.txn._id;
  try {
    const inv = await createInvoiceForTopup(done.txn);
    if (inv) order.invoiceId = inv._id;
  } catch (e) { console.error('[invoice] create failed:', e.message); }
  await order.save();
  notifyAdmins({ title: `${(order.amountPaise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' })} paid online`, body: `${done.user.name ? `${done.user.name} (${order.owner})` : order.owner} topped up their wallet via Razorpay (${paymentId}).`, url: '/users', tag: `rzp-${orderId}` });
  return { order, credited: true, balancePaise: done.user.walletPaise, switchedToLive: done.switchedToLive };
}
