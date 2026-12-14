import WalletTopup from '../models/WalletTopup.js';
import User from '../models/User.js';
import { adjustWallet } from './wallet.js';
import { createInvoiceForTopup } from './invoice.js';
import { notifyAdmins } from './push.js';
import { createPaymentSession, getPayment, getPaymentSession, topupLimitsPaise, zohoSandbox } from '../zohoPay.js';

const SESSION_MS = 15 * 60 * 1000; // Zoho payment sessions last 15 minutes
const inr = (paise) => (paise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

/** Rupee amount typed by the client → paise, or { error }. */
export function parseTopupAmount(v) {
  const n = Number(String(v ?? '').replace(/[,₹\s]/g, ''));
  const { min, max } = topupLimitsPaise();
  if (!Number.isFinite(n) || n <= 0) return { error: 'Enter the amount to add, in rupees' };
  const paise = Math.round(n * 100);
  if (Math.abs(n * 100 - paise) > 1e-6) return { error: 'Use at most 2 decimals (paise)' };
  if (paise < min || paise > max) return { error: `Enter an amount from ${inr(min)} to ${inr(max)}` };
  return { paise };
}

/** Starts a top-up: saves it and opens a Zoho payment session. */
export async function startTopup({ owner, by, amountPaise }) {
  const user = await User.findOne({ username: owner }, { name: 1 }).lean();
  const ref = `VT-${Date.now().toString(36).toUpperCase()}`;
  const session = await createPaymentSession({
    amountPaise, reference: ref,
    description: `Tech eVerify wallet recharge${user?.name ? ` for ${user.name}` : ''}`,
    notes: [['client', owner], ...(by ? [['sub_user', by]] : [])],
  });
  return WalletTopup.create({ owner, by, amountPaise, sessionId: session.payments_session_id, sandbox: zohoSandbox() });
}

/**
 * Credits the wallet for a top-up once Zoho says its payment succeeded for the right amount.
 * Safe to call many times and from several places (checkout return, webhook, recheck): only one credit happens.
 * Returns the (updated) top-up.
 */
export async function settleTopup(topup, payment) {
  if (!topup || topup.status === 'paid') return topup;
  const ok = payment && payment.status === 'succeeded'
    && String(payment.payments_session_id || topup.sessionId) === topup.sessionId
    && String(payment.currency || 'INR').toUpperCase() === 'INR'
    && Math.round(Number(payment.amount) * 100) === topup.amountPaise;
  if (!ok) {
    if (payment && ['failed', 'canceled', 'blocked'].includes(payment.status)) {
      await WalletTopup.updateOne({ _id: topup._id, status: 'created' }, { $set: { status: 'failed', failure: payment.failure_code || payment.failure_reason || payment.status } });
    } else if (payment?.status === 'succeeded') {
      console.error('[zoho-pay] payment does not match the top-up: NOT credited', String(topup._id), payment.payment_id, payment.amount, payment.currency);
    }
    return WalletTopup.findById(topup._id).lean();
  }
  // Claim it: only one caller moves it to paid, so the wallet is credited once
  const claimed = await WalletTopup.findOneAndUpdate(
    { _id: topup._id, status: { $in: ['created', 'failed', 'expired'] } },
    { $set: { status: 'paid', paymentId: payment.payment_id, paidAt: new Date(), method: payment.payment_method?.type || null, failure: null } },
    { new: true }
  );
  if (!claimed) return WalletTopup.findById(topup._id).lean();
  const done = await adjustWallet(claimed.owner, 'credit', claimed.amountPaise, `Online recharge${claimed.sandbox ? ' (sandbox)' : ''}, payment ${payment.payment_id}`, 'Zoho Payments');
  if (!done) { console.error('[zoho-pay] paid but the client account is gone', claimed.owner, payment.payment_id); return claimed.toObject(); }
  claimed.txnId = done.txn._id;
  try { const inv = await createInvoiceForTopup(done.txn); if (inv) claimed.invoiceId = inv._id; } catch (e) { console.error('[invoice] create failed:', e.message); }
  await claimed.save();
  const u = await User.findOne({ username: claimed.owner }, { name: 1 }).lean();
  notifyAdmins({
    title: `Online recharge: ${u?.name ? `${u.name} (${claimed.owner})` : claimed.owner}`,
    body: `${inr(claimed.amountPaise)} paid${claimed.sandbox ? ' (sandbox)' : ''}. New balance ${inr(done.user.walletPaise)}.`,
    url: '/wallet-requests', tag: `topup-${claimed._id}`,
  });
  return claimed.toObject();
}

/**
 * Asks Zoho how a top-up's payment went and settles it. paymentId (from the checkout) is optional:
 * without it the session's payment attempts are looked up.
 */
export async function recheckTopup(topup, paymentId) {
  if (!topup || topup.status === 'paid') return topup;
  let payment = paymentId ? await getPayment(paymentId) : null;
  if (!payment) {
    const s = await getPaymentSession(topup.sessionId);
    const attempt = (s?.payments || []).find((p) => p.status === 'succeeded') || (s?.payments || []).at(-1);
    if (attempt?.payment_id) payment = await getPayment(attempt.payment_id);
  }
  if (payment && String(payment.payments_session_id || topup.sessionId) !== topup.sessionId) payment = null; // a payment of another session
  const t = await settleTopup(topup, payment);
  if (t?.status === 'created' && Date.now() - new Date(topup.createdAt).getTime() > SESSION_MS + 5 * 60 * 1000) {
    await WalletTopup.updateOne({ _id: topup._id, status: 'created' }, { $set: { status: 'expired' } });
    return WalletTopup.findById(topup._id).lean();
  }
  return t;
}

export const topupJSON = (t) => ({
  id: String(t._id), amount: t.amountPaise / 100, status: t.status, sandbox: !!t.sandbox,
  payment_id: t.paymentId || null, method: t.method || null, failure: t.failure || null,
  created_at: t.createdAt, paid_at: t.paidAt || null, invoice_id: t.invoiceId ? String(t.invoiceId) : null,
});
