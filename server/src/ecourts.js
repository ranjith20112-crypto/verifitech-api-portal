// eCourts India partner API (https://ecourtsindia.com/api/docs): court case search and legal (litigation) checks.
// Settings come from server/.env:
//   ECOURTS_API_KEY   partner key, eci_live_… (sent as Authorization: Bearer)
//   ECOURTS_BASE_URL  optional, defaults to https://webapi.ecourtsindia.com
const BASE = () => (process.env.ECOURTS_BASE_URL || 'https://webapi.ecourtsindia.com').replace(/\/+$/, '');

export const ecourtsConfigured = () => !!process.env.ECOURTS_API_KEY;

/** Builds a query string; array values repeat the key (litigants=a&litigants=b). */
function qs(query = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v == null || v === '') continue;
    for (const x of Array.isArray(v) ? v : [v]) p.append(k, String(x));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

/**
 * Calls the eCourts partner API. Returns { ok, status, data, code, message, retryAfter } and never throws.
 * status is what we pass on to our own clients: 401/403 (our key) → 502, 402 (our credits) → 503.
 */
export async function callEcourts(method, path, { query, body, idempotencyKey, timeout = 30000 } = {}) {
  if (!ecourtsConfigured()) return { ok: false, status: 503, code: 'NOT_CONFIGURED', message: 'Court records service is not configured (ECOURTS_API_KEY missing in server/.env)' };
  try {
    const res = await fetch(`${BASE()}${path}${qs(query)}`, {
      method,
      headers: {
        Authorization: `Bearer ${process.env.ECOURTS_API_KEY}`,
        Accept: 'application/json',
        ...(body && { 'Content-Type': 'application/json' }),
        ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
    let json;
    try { json = await res.json(); } catch { json = {}; }
    const retryAfter = Number(res.headers.get('retry-after')) || null;
    if (res.ok) return { ok: true, status: res.status, data: json?.data ?? json, retryAfter };
    const e = json?.error || {};
    const code = String(e.code || `HTTP_${res.status}`);
    console.warn(`[ecourts] ${method} ${path} -> HTTP ${res.status}`, JSON.stringify(json).slice(0, 300));
    const status = [401, 403].includes(res.status) ? 502 : res.status === 402 ? 503 : res.status >= 500 ? 502 : res.status;
    return { ok: false, status, code, message: String(e.message || `Court records service error (HTTP ${res.status})`), retryAfter };
  } catch (err) {
    const t = err.name === 'TimeoutError';
    return { ok: false, status: t ? 504 : 502, code: t ? 'TIMEOUT' : 'NETWORK_ERROR', message: t ? 'The court records service took too long to respond' : err.message };
  }
}
