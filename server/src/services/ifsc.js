// IFSC directory lookup (RBI list, served by Razorpay's free open-source IFSC API: https://ifsc.razorpay.com).
// Needed because IMPS penny drops route on the bank code only (first 4 letters): a wrong branch code still
// "verifies" the account, so we check that the full IFSC exists before charging.
//   IFSC_LOOKUP_URL  optional, defaults to https://ifsc.razorpay.com
//   IFSC_CHECK=off   optional, turns the check off
const BASE = () => (process.env.IFSC_LOOKUP_URL || 'https://ifsc.razorpay.com').replace(/\/+$/, '');
const cache = new Map(); // ifsc → { at, value }
const TTL = 24 * 3600 * 1000;

/**
 * { found: true, bank, branch, city, micr } when the IFSC exists, { found: false } when the directory says it does not,
 * or null when the directory could not be reached (callers then carry on without the check).
 */
export async function lookupIfsc(ifsc) {
  if (/^(off|false|0)$/i.test(process.env.IFSC_CHECK || '')) return null;
  const hit = cache.get(ifsc);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  let value = null;
  try {
    const res = await fetch(`${BASE()}/${encodeURIComponent(ifsc)}`, { signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } });
    if (res.status === 404) value = { found: false };
    else if (res.ok) {
      const d = await res.json();
      value = d?.IFSC ? { found: true, bank: d.BANK || null, branch: d.BRANCH || null, city: d.CITY || null, micr: d.MICR || null } : null;
    }
  } catch { value = null; }
  if (value) cache.set(ifsc, { at: Date.now(), value });
  return value;
}

export const ifscNotFoundMessage = (ifsc) =>
  `IFSC ${ifsc} does not exist in the RBI IFSC list. Check the branch IFSC (it is printed on the cheque book or passbook) and try again. You were not charged.`;

/** Values Eko sends when it has no data ("NOT_AVAILABLE", "NA", "0") → null. */
export const blank = (v) => (v == null || /^(not[_\s]?available|na|n\/a|null|0|-)$/i.test(String(v).trim()) ? null : v);

/** Fills bank / branch / city / MICR from the IFSC directory where the bank's answer has none. */
export function withBranch(result, info) {
  const out = { ...result };
  for (const k of ['bank_name', 'branch', 'city', 'micr']) out[k] = blank(out[k]);
  if (info?.found) {
    out.bank_name ||= info.bank;
    out.branch ||= info.branch;
    out.city ||= info.city;
    out.micr ||= info.micr;
  }
  return out;
}
