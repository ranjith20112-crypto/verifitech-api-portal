import { toRupees, adjustWallet } from './wallet.js';
import { createInvoiceForTopup } from './invoice.js';

/** Parses a ₹ amount (₹1 – ₹10,00,000, max 2 decimals) to paise, or null if invalid. */
export function parseAmount(v) {
  const s = String(v ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const paise = Math.round(Number(s) * 100);
  return paise >= 100 && paise <= 100_000_000 ? paise : null;
}

/** forClient: leave out amounts and admin notes (clients never see money figures). */
export const requestJSON = (r, { forClient = false } = {}) => ({
  _id: r._id, owner: r.owner, note: r.note || '', status: r.status, reason: r.reason || '',
  reviewedAt: r.reviewedAt, createdAt: r.createdAt,
  ...(!forClient && {
    amount: r.amountPaise ? toRupees(r.amountPaise) : null, reference: r.reference || '',
    reviewedBy: r.reviewedBy, invoiceId: r.invoiceId, postpaid: !!r.postpaid,
  }),
});

/**
 * Adds the approved amount to the client's wallet and creates the (admin-side) top-up invoice.
 * The request must already be claimed as 'approved' with amountPaise set. Returns { done } or { gone: true }.
 */
export async function creditRequest(r, by) {
  const done = await adjustWallet(r.owner, 'credit', r.amountPaise, `Recharge request approved${r.reference ? ` (Ref: ${r.reference})` : ''}`, by);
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
