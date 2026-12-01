const TOKEN_KEY = 'kyc_token';
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export const setToken = (t) => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } };

export async function api(path, body, method) {
  const token = getToken();
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, {
    method: method || (body ? 'POST' : 'GET'),
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && data.error?.code === 'UNAUTHORIZED') {
    setToken(null);
    window.dispatchEvent(new Event('kyc:logout'));
  }
  if (!res.ok) {
    const e = data.error || {};
    const err = new Error(e.message || `Request failed (${res.status})`);
    err.code = e.code;
    err.status = res.status;
    err.refunded = !!e.refunded;
    if (Array.isArray(e.rows)) err.rows = e.rows; // bulk uploads: which rows were rejected
    throw err;
  }
  return data;
}

const FRIENDLY = {
  INVALID_API_KEY: 'The verification service is not available right now. Please contact support.',
  INSUFFICIENT_BALANCE: 'The verification service is temporarily unavailable. Please try again later.',
  OUT_OF_SCOPE: 'Your API key is not enabled for this product.',
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  INVALID_INPUT: 'The details entered were rejected. Please check and try again.',
  TIMEOUT: 'The verification service timed out. Please try again.',
  VENDOR_ERROR: 'The verification service is temporarily unavailable. Try again shortly.',
  ROUTER_NO_VENDOR: 'The verification service is temporarily unavailable. Try again shortly.',
  VENDOR_AUTH_FAILED: 'The verification service is temporarily unavailable. Try again shortly.',
  NOT_FOUND: 'This verification could not be found.',
};
export const friendly = (err) => {
  if (err?.code === 'WALLET_LOW') return err.message;
  if (err?.code === 'NOT_FOUND' && /unknown api endpoint/i.test(err.message || '')) return 'This check is not available on the server yet. Please try again after the server is updated or restarted.';
  const msg = FRIENDLY[err?.code] || err?.message || 'Something went wrong';
  return err?.refunded ? `${msg} You were not charged for this check.` : msg;
};
export const inr = (n) => {
  const v = Number(n || 0);
  return `${v < 0 ? '−' : ''}₹${Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
/** Downloads a file from the API with the login token (e.g. invoice PDFs). */
export async function downloadFile(path, filename) {
  const res = await fetch(`/api${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try { msg = (await res.json()).error?.message || msg; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const notifyWallet = () => window.dispatchEvent(new Event('wallet:changed'));
export const fmtDay = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtDate = (d) => new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
