// Zoho Payments (India): online wallet top-up. Settings come from server/.env:
//   ZOHO_PAY_ACCOUNT_ID       Zoho Payments account ID (Settings > Account Details)
//   ZOHO_PAY_CLIENT_ID        OAuth client (api-console.zoho.in, ORG client type)
//   ZOHO_PAY_CLIENT_SECRET
//   ZOHO_PAY_REFRESH_TOKEN    long-lived refresh token (scopes ZohoPay.payments.CREATE, ZohoPay.payments.READ;
//                             sandbox: ZohoPaySandbox.payments.CREATE / .READ)
//   ZOHO_PAY_API_KEY          widget API key (Settings > Developer Space), sent to the browser checkout
//   ZOHO_PAY_SIGNING_KEY      optional: signing key (Developer Space), checks the checkout's payment signature
//   ZOHO_PAY_WEBHOOK_KEY      optional: the webhook's signing_key, checks webhook calls
//   ZOHO_PAY_SANDBOX          true = sandbox account (test payments)
//   ZOHO_PAY_API_BASE         optional: API root (default https://payments.zoho.in/api/v1,
//                             sandbox https://paymentssandbox.zoho.in/api/v1)
//   ZOHO_ACCOUNTS_URL         optional: OAuth server (default https://accounts.zoho.in)
//   ZOHO_PAY_REDIRECT_URI     optional: the redirect URI registered with the OAuth client (some setups need it on refresh)
//   ZOHO_PAY_MIN_INR / ZOHO_PAY_MAX_INR  optional: smallest / largest top-up (default ₹100 / ₹2,00,000)
import { createHmac, timingSafeEqual } from 'node:crypto';

const env = (k) => (process.env[k] || '').trim();
export const zohoSandbox = () => /^(1|true|yes|on)$/i.test(env('ZOHO_PAY_SANDBOX'));
const API_BASE = () => (env('ZOHO_PAY_API_BASE') || (zohoSandbox() ? 'https://paymentssandbox.zoho.in/api/v1' : 'https://payments.zoho.in/api/v1')).replace(/\/+$/, '');
const ACCOUNTS = () => (env('ZOHO_ACCOUNTS_URL') || 'https://accounts.zoho.in').replace(/\/+$/, '');

export const zohoPayConfigured = () => !!(env('ZOHO_PAY_ACCOUNT_ID') && env('ZOHO_PAY_CLIENT_ID') && env('ZOHO_PAY_CLIENT_SECRET') && env('ZOHO_PAY_REFRESH_TOKEN') && env('ZOHO_PAY_API_KEY'));
export const topupLimitsPaise = () => ({
  min: Math.max(1, Math.round((Number(env('ZOHO_PAY_MIN_INR')) || 100) * 100)),
  max: Math.round((Number(env('ZOHO_PAY_MAX_INR')) || 200000) * 100),
});

/** What the browser checkout needs. The API key is meant for the browser; the OAuth secrets never leave the server. */
export const widgetConfig = () => ({ account_id: env('ZOHO_PAY_ACCOUNT_ID'), api_key: env('ZOHO_PAY_API_KEY'), sandbox: zohoSandbox() });

// ---------- OAuth: access token from the refresh token, cached until shortly before it expires ----------
let token = { value: null, until: 0, pending: null };
async function accessToken(force = false) {
  if (!force && token.value && Date.now() < token.until) return token.value;
  if (token.pending) return token.pending;
  token.pending = (async () => {
    const params = new URLSearchParams({
      refresh_token: env('ZOHO_PAY_REFRESH_TOKEN'), client_id: env('ZOHO_PAY_CLIENT_ID'), client_secret: env('ZOHO_PAY_CLIENT_SECRET'), grant_type: 'refresh_token',
      ...(env('ZOHO_PAY_REDIRECT_URI') && { redirect_uri: env('ZOHO_PAY_REDIRECT_URI') }),
    });
    const res = await fetch(`${ACCOUNTS()}/oauth/v2/token`, { method: 'POST', body: params, signal: AbortSignal.timeout(15000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      console.warn('[zoho-pay] token refresh failed', res.status, data.error || '');
      throw Object.assign(new Error('Could not sign in to the payment service'), { code: 'PAYMENT_AUTH' });
    }
    token = { value: data.access_token, until: Date.now() + Math.max(60, (Number(data.expires_in) || 3600) - 120) * 1000, pending: null };
    return token.value;
  })().finally(() => { token.pending = null; });
  return token.pending;
}

/** Calls the Zoho Payments API. Returns { ok, status, data }; throws only when sign-in fails. */
async function zoho(method, path, body) {
  const url = `${API_BASE()}${path}${path.includes('?') ? '&' : '?'}account_id=${encodeURIComponent(env('ZOHO_PAY_ACCOUNT_ID'))}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Zoho-oauthtoken ${await accessToken(attempt > 0)}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && attempt === 0) continue; // token expired early: refresh once and retry
    if (!res.ok) console.warn(`[zoho-pay] ${method} ${path} -> HTTP ${res.status}`, JSON.stringify(data).slice(0, 300));
    return { ok: res.ok, status: res.status, data };
  }
  return { ok: false, status: 401, data: {} };
}

/** Creates a payment session (valid 15 minutes). Returns the session object. */
export async function createPaymentSession({ amountPaise, reference, description, notes = [] }) {
  const r = await zoho('POST', '/paymentsessions', {
    amount: Number((amountPaise / 100).toFixed(2)),
    currency: 'INR',
    description: String(description).slice(0, 500),
    reference_number: String(reference).slice(0, 50),
    invoice_number: String(reference).slice(0, 50),
    expires_in: 900,
    meta_data: notes.slice(0, 5).map(([key, value]) => ({ key: String(key).slice(0, 20), value: String(value).slice(0, 500) })),
  });
  const s = r.data?.payments_session;
  if (!r.ok || !s?.payments_session_id) throw Object.assign(new Error(r.data?.message || 'The payment service could not start this payment'), { code: 'PAYMENT_SESSION' });
  return s;
}

/** One payment, or null. */
export async function getPayment(paymentId) {
  if (!/^[\w-]{1,40}$/.test(String(paymentId || ''))) return null;
  const r = await zoho('GET', `/payments/${encodeURIComponent(paymentId)}`);
  return r.ok ? r.data?.payment || null : null;
}

/** A payment session with its payment attempts ({ payment_id, status }), or null. */
export async function getPaymentSession(sessionId) {
  if (!/^[\w-]{1,40}$/.test(String(sessionId || ''))) return null;
  const r = await zoho('GET', `/paymentsessions/${encodeURIComponent(sessionId)}`);
  return r.ok ? r.data?.payments_session || null : null;
}

// ---------- Signatures ----------
const safeEq = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
const hmacMatches = (key, message, given) => {
  const mac = createHmac('sha256', key).update(message);
  const digest = mac.digest();
  return safeEq(digest.toString('hex'), String(given).toLowerCase()) || safeEq(digest.toString('base64'), given);
};

/**
 * Checks the signature the checkout returns (HMAC-SHA256 of "payment_id|payments_session_id" with the signing key).
 * Returns true / false, or null when no signing key is set (the payment is still confirmed with Zoho).
 */
export function checkoutSignatureOk(paymentId, sessionId, signature) {
  const key = env('ZOHO_PAY_SIGNING_KEY');
  if (!key) return null;
  return !!signature && hmacMatches(key, `${paymentId}|${sessionId}`, signature);
}

/**
 * Checks a webhook: header X-Zoho-Webhook-Signature = "t=<timestamp>,v=<HMAC-SHA256 of '<t>.<raw body>'>".
 * Returns true / false, or null when no webhook key is set.
 */
export function webhookSignatureOk(rawBody, header) {
  const key = env('ZOHO_PAY_WEBHOOK_KEY');
  if (!key) return null;
  const parts = Object.fromEntries(String(header || '').split(',').map((p) => p.trim().split('=')).filter((p) => p.length >= 2).map(([k, ...v]) => [k, v.join('=')]));
  if (!parts.t || !parts.v) return false;
  return hmacMatches(key, `${parts.t}.${rawBody}`, parts.v);
}
