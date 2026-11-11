import { randomUUID } from 'node:crypto';

const BASE = () => process.env.APISATHI_BASE || 'https://apisathi.in/gw/v1';

/**
 * Calls an apisathi product. Returns { ok, status, data }.
 * Trailing slash on the URL is required by apisathi (otherwise 404).
 */
export async function callApiSathi(product, body, ctx = {}) {
  const idempotencyKey = ctx.idempotencyKey || randomUUID();
  if (!process.env.APISATHI_KEY) throw new Error('APISATHI_KEY is not set in server/.env');
  try {
    const res = await fetch(`${BASE()}/${product}/`, {
      method: 'POST',
      headers: {
        'X-API-Key': process.env.APISATHI_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    let data;
    try { data = await res.json(); } catch { data = {}; }
    // apisathi's 401 means OUR API key is bad, not that the user's login expired.
    // Send it to the browser as 502 so the app doesn't log the user out.
    if (!res.ok) console.warn(`[apisathi] ${product} -> HTTP ${res.status}`, JSON.stringify(data?.error || data));
    const status = res.status === 401 ? 502 : res.status;
    return { ok: res.ok, status, data };
  } catch (err) {
    const timeout = err.name === 'TimeoutError';
    return {
      ok: false,
      status: timeout ? 504 : 502,
      data: { error: { code: timeout ? 'TIMEOUT' : 'NETWORK_ERROR', message: err.message } },
    };
  }
}

// Never show the provider's name to clients
const hideProvider = (s) => (typeof s === 'string' ? s.replace(/api[\s-]?sathi(\.in)?/gi, 'the verification service') : s);

/** Normalises a provider error body into { code, message, details } */
export function errorOf(data) {
  const e = data?.error || {};
  const details = Array.isArray(e.details) ? e.details.map((d) => ({ ...d, message: hideProvider(d?.message) })) : e.details;
  return { code: e.code || 'UNKNOWN', message: hideProvider(e.message || 'Unknown error'), details };
}
