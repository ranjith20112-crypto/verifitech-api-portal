import { toRupees, adjustWallet } from './wallet.js';
import { createInvoiceForTopup } from './invoice.js';
import PaymentSettings from '../models/PaymentSettings.js';

export const MAX_PENDING = 5;

/** Parses a ₹ amount (₹1 – ₹10,00,000, max 2 decimals) to paise, or null if invalid. */
export function parseAmount(v) {
  const s = String(v ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const paise = Math.round(Number(s) * 100);
  return paise >= 100 && paise <= 100_000_000 ? paise : null;
}

export const requestJSON = (r) => ({
  _id: r._id, owner: r.owner, amount: toRupees(r.amountPaise), reference: r.reference || '', note: r.note || '',
  status: r.status, reason: r.reason || '', reviewedBy: r.reviewedBy, reviewedAt: r.reviewedAt,
  invoiceId: r.invoiceId, createdAt: r.createdAt, postpaid: !!r.postpaid,
});

/** 'prepaid' (default: admin approves each top-up) or 'postpaid' (top-ups are added immediately). Set on the Wallet requests page. */
export const billingMode = async () => (await PaymentSettings.findById('default', { billingMode: 1 }).lean())?.billingMode || 'prepaid';

/**
 * Adds an approved request's amount to the client's wallet and creates the invoice.
 * The request must already be claimed as 'approved'. Returns { done } or { gone: true } if the account no longer exists.
 */
export async function creditRequest(r, by) {
  const desc = r.postpaid
    ? `Top-up added (postpaid)${r.reference ? ` (Ref: ${r.reference})` : ''}`
    : `Top-up request approved${r.reference ? ` (Ref: ${r.reference})` : ''}`;
  const done = await adjustWallet(r.owner, 'credit', r.amountPaise, desc, by);
  if (!done) {
    r.status = 'rejected'; r.reason = 'Client account no longer exists'; await r.save();
    return { gone: true };
  }
  r.txnId = done.txn._id;
  try {
    const inv = await createInvoiceForTopup(done.txn);
    if (inv) r.invoiceId = inv._id;
  } catch (e) { console.error('[invoice] create failed:', e.message); }
  await r.save();
  return { done };
}
