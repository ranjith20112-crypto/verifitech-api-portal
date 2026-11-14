import ApiSettings from '../models/ApiSettings.js';

// API rate limit: requests per minute per key. Default for everyone is set by the super admin
// (Client accounts page); a client can have their own limit that overrides it.
export const RATE_DEFAULT = 65;
export const RATE_MIN = 1;
export const RATE_MAX = 1000;

let cached = null; // { value, at }
/** The default limit for all clients (cached for 15 s; cleared when the admin changes it). */
export async function defaultRateLimit() {
  if (cached && Date.now() - cached.at < 15_000) return cached.value;
  const s = await ApiSettings.findById('default').lean().catch(() => null);
  cached = { value: s?.rateLimitPerMin || RATE_DEFAULT, at: Date.now() };
  return cached.value;
}
export const clearRateLimitCache = () => { cached = null; };

/** The limit that applies to this client: their own if set, else the default. */
export const rateLimitFor = async (user) => user?.rateLimitPerMin || defaultRateLimit();

/** Parses a limit from the admin form. null/'' = use the default (for a client). */
export function parseRateLimit(v, { allowNull = false } = {}) {
  if (allowNull && (v === null || v === '' || v === undefined)) return { value: null };
  const n = Number(v);
  if (!Number.isInteger(n) || n < RATE_MIN || n > RATE_MAX) return { error: `Rate limit must be a whole number from ${RATE_MIN} to ${RATE_MAX} requests per minute` };
  return { value: n };
}
