import { randomInt } from 'node:crypto';
import jwt from 'jsonwebtoken';

// BharatEVerify (credit bureau reports). Settings come from server/.env:
//   BEV_BASE_URL   https://uat-api.bharateverify.com (UAT) or https://api.bharateverify.com (live)
//   BEV_PARTNER_ID partner code, e.g. ESP00018
//   BEV_JWT_KEY    secret used to sign the per-request JWT (HS256, valid 5 minutes)
//   CIBIL_REPORT_URL full URL of the CIBIL bureau report API, e.g. https://{endUrl}/api/v4/cibil-bureau-report
//   CIBIL_PDF_URL    full URL of the CIBIL report PDF API, e.g. https://api.bharateverify.com/api/v4/cibil-report-download
const BASE = () => (process.env.BEV_BASE_URL || 'https://uat-api.bharateverify.com').replace(/\/+$/, '');
export const CIBIL_REPORT_URL = () => process.env.CIBIL_REPORT_URL || `${BASE()}/api/v4/cibil-bureau-report`;
// Aadhaar validation V4 (DigiVerification): Aadhaar number → masked Aadhaar, age range, gender, state
export const AADHAAR_VALIDATION_URL = () => process.env.AADHAAR_VALIDATION_URL || 'https://api.digiverification.com/api/v4/aadhaar-validation';
export const CIBIL_PDF_URL = () => process.env.CIBIL_PDF_URL || 'https://api.bharateverify.com/api/v4/cibil-report-download';

/** A fresh token for one request: { timestamp (seconds), partnerId, reqid } signed with HS256. */
function token() {
  return jwt.sign(
    { timestamp: Math.floor(Date.now() / 1000), partnerId: process.env.BEV_PARTNER_ID, reqid: String(randomInt(1, 2 ** 31)) },
    process.env.BEV_JWT_KEY,
    { algorithm: 'HS256', noTimestamp: true },
  );
}

export const bevConfigured = () => !!(process.env.BEV_PARTNER_ID && process.env.BEV_JWT_KEY);

/** POSTs to a BharatEVerify endpoint: a path on BEV_BASE_URL, or a full https URL. Returns { ok, status, data } (never throws). */
export async function callBev(path, body) {
  const url = /^https:\/\//.test(path) ? path : `${BASE()}${path}`;
  const tag = url.replace(/^https:\/\/[^/]+/, '');
  if (!bevConfigured()) return { ok: false, status: 503, data: { status: false, message: 'Credit report service is not configured (BEV_PARTNER_ID / BEV_JWT_KEY missing in server/.env)' } };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'jwt-token': token(),
        'User-Agent': process.env.BEV_PARTNER_ID, // partner id, required in production
        ...(process.env.BEV_AUTHORISED_KEY && { authorisedkey: process.env.BEV_AUTHORISED_KEY }),
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000), // bureau reports can be slow
    });
    let data;
    try { data = await res.json(); } catch { data = {}; }
    const ok = res.ok && data?.status === true;
    if (!ok) console.warn(`[bev] ${tag} -> HTTP ${res.status}`, JSON.stringify(data).slice(0, 300));
    // Their 401/403 means OUR credentials are wrong, not that the client's login expired: send 502 so the app doesn't log them out.
    return { ok, status: [401, 403].includes(res.status) ? 502 : res.ok ? 422 : res.status, data };
  } catch (err) {
    const timeout = err.name === 'TimeoutError';
    return { ok: false, status: timeout ? 504 : 502, data: { status: false, message: timeout ? 'The credit bureau took too long to respond' : err.message, code: timeout ? 'TIMEOUT' : 'NETWORK_ERROR' } };
  }
}

/** Downloads a report PDF from the (short-lived) link the bureau returns. Returns a Buffer or null. */
export async function downloadPdf(url) {
  try {
    if (!/^https:\/\//.test(url || '')) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.subarray(0, 5).toString() === '%PDF-' && buf.length < 15 * 1024 * 1024 ? buf : null;
  } catch { return null; }
}
