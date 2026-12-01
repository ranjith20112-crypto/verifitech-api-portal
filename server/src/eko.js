import { createHmac, randomInt } from 'node:crypto';

// Eko (eps.eko.in): GSTIN verification. Settings come from server/.env:
//   EKO_BASE_URL       https://api.eko.in:25002/ekoicici (production) or https://staging.eko.in/ekoapi (UAT)
//   EKO_DEVELOPER_KEY  sent as the developer_key header
//   EKO_ACCESS_KEY     the "Authenticator Key": used only to sign requests, never sent
//   EKO_INITIATOR_ID   registered mobile number of the Eko account
//   EKO_GSTIN_PATH     optional, defaults to /v3/tools/kyc/gstin
const BASE = () => (process.env.EKO_BASE_URL || 'https://api.eko.in:25002/ekoicici').replace(/\/+$/, '');
export const EKO_GSTIN_PATH = () => process.env.EKO_GSTIN_PATH || '/v3/tools/kyc/gstin';

export const ekoConfigured = () => !!(process.env.EKO_DEVELOPER_KEY && process.env.EKO_ACCESS_KEY && process.env.EKO_INITIATOR_ID);

/**
 * Per-request signature (https://eps.eko.in/docs/how-auth-works):
 * secret-key = base64(HMAC-SHA256(key = base64(access_key) as a string, message = timestamp in ms)).
 */
export function ekoSignature(accessKey, timestamp = Date.now().toString()) {
  const key = Buffer.from(accessKey).toString('base64');
  return { timestamp, secretKey: createHmac('sha256', key).update(timestamp).digest('base64') };
}

/** 10-20 character reference for client_ref_id, unique per call. */
export const clientRefId = () => `VT${Date.now()}${randomInt(100, 999)}`;

/**
 * POSTs to an Eko endpoint with fresh security headers. Returns { ok, status, data } and never throws.
 * ok = HTTP 200 and body status 0 (Eko reports business errors as 200 with a non-zero status).
 */
export async function callEko(path, body, { method = 'POST' } = {}) {
  if (!ekoConfigured()) return { ok: false, status: 503, data: { status: -1, message: 'GST verification is not configured (EKO_DEVELOPER_KEY / EKO_ACCESS_KEY / EKO_INITIATOR_ID missing in server/.env)' } };
  const { timestamp, secretKey } = ekoSignature(process.env.EKO_ACCESS_KEY);
  const params = { initiator_id: process.env.EKO_INITIATOR_ID, client_ref_id: clientRefId(), ...body };
  // GET calls (e.g. bulk status) send the parameters as a query string instead of a JSON body
  const url = method === 'GET' ? `${BASE()}${path}?${new URLSearchParams(params)}` : `${BASE()}${path}`;
  try {
    const res = await fetch(url, {
      method,
      headers: {
        developer_key: process.env.EKO_DEVELOPER_KEY,
        'secret-key': secretKey,
        'secret-key-timestamp': timestamp,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      ...(method !== 'GET' && { body: JSON.stringify(params) }),
      signal: AbortSignal.timeout(30000),
    });
    let data;
    try { data = await res.json(); } catch { data = {}; }
    const ok = res.ok && data?.status === 0;
    if (!ok) console.warn(`[eko] ${path} -> HTTP ${res.status}`, JSON.stringify(data).slice(0, 300));
    // Their 401 means OUR credentials are wrong, not that the client's login expired: send 502 so the app doesn't log them out.
    return { ok, status: ok ? 200 : res.status === 401 || res.status === 403 ? 502 : res.ok ? 422 : res.status >= 500 ? 502 : res.status, data };
  } catch (err) {
    const timeout = err.name === 'TimeoutError';
    return { ok: false, status: timeout ? 504 : 502, data: { status: -1, message: timeout ? 'The GST service took too long to respond' : err.message, code: timeout ? 'TIMEOUT' : 'NETWORK_ERROR' } };
  }
}
