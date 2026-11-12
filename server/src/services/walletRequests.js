import { toRupees } from './wallet.js';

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
  invoiceId: r.invoiceId, createdAt: r.createdAt,
});
