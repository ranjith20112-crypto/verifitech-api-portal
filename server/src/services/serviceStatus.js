import ServiceStatus from '../models/ServiceStatus.js';
import { SERVICES } from '../models/User.js';

// Service status & announcement set by the super admin. Cached for 10 s; cleared when the admin saves.

export const SERVICE_LABELS = {
  PAN: 'PAN Verification', AADHAAR: 'Aadhaar (DigiLocker)', AADHAAR_VAL: 'Aadhaar Validation', AADHAAR_PAN: 'Aadhaar → PAN check',
  SANCTIONS: 'Sanctions Screening', COURT_SEARCH: 'Court Case Search', LEGAL_CHECK: 'Legal Check', CIBIL: 'Cibil Credit Report',
  GST: 'GST Verification', BANK: 'Bank Account Verification', DL: 'Driving License', VOTER: "Voter's ID", PASSPORT: 'Passport Verification',
};
export const STATUSES = ['ok', 'slow', 'down', 'maintenance'];
export const LEVELS = ['info', 'warning', 'maintenance', 'resolved'];

let cached = null; // { doc, at }
async function load() {
  if (cached && Date.now() - cached.at < 10_000) return cached.doc;
  const doc = await ServiceStatus.findById('default').lean().catch(() => null);
  cached = { doc, at: Date.now() };
  return doc;
}
export const clearServiceStatusCache = () => { cached = null; };

const live = (d) => !d || new Date(d).getTime() > Date.now(); // no end time, or not reached yet

/** What clients see: the announcement (if on and not expired) and every service that is not working normally. */
export async function currentStatus() {
  const doc = await load();
  const a = doc?.announcement;
  const announcement = a?.active && a.message && live(a.endsAt)
    ? { level: a.level, title: a.title || '', message: a.message, endsAt: a.endsAt || null, updatedAt: doc.updatedAt }
    : null;
  const services = {};
  for (const s of doc?.services || []) {
    if (s.status === 'ok' || !SERVICES.includes(s.product) || !live(s.until)) continue;
    services[s.product] = { status: s.status, note: s.note || '', until: s.until || null, block: !!s.block && (s.status === 'down' || s.status === 'maintenance') };
  }
  return { announcement, services, updatedAt: doc?.updatedAt || null };
}

/** Full settings for the admin editor (every service listed, expired entries shown as expired). */
export async function adminStatus() {
  const doc = await ServiceStatus.findById('default').lean().catch(() => null);
  const byProduct = Object.fromEntries((doc?.services || []).map((s) => [s.product, s]));
  return {
    announcement: { active: false, level: 'info', title: '', message: '', endsAt: null, ...(doc?.announcement || {}) },
    services: SERVICES.map((p) => {
      const s = byProduct[p] || {};
      return { product: p, label: SERVICE_LABELS[p] || p, status: s.status || 'ok', note: s.note || '', until: s.until || null, block: !!s.block, expired: !!s.until && !live(s.until) };
    }),
    updatedAt: doc?.updatedAt || null,
    updatedBy: doc?.updatedBy || null,
  };
}

const parseDate = (v) => {
  if (v === null || v === undefined || v === '') return { value: null };
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? { error: 'Invalid date/time' } : { value: d };
};

/** Validates the admin form. Returns { value } or { error }. */
export function parseStatusInput(body) {
  const a = body?.announcement || {};
  if (!LEVELS.includes(a.level || 'info')) return { error: `Announcement type must be one of: ${LEVELS.join(', ')}` };
  const message = String(a.message || '').trim();
  const title = String(a.title || '').trim();
  if (message.length > 1000) return { error: 'Announcement message is too long (1000 characters max)' };
  if (title.length > 120) return { error: 'Announcement title is too long (120 characters max)' };
  if (a.active && !message) return { error: 'Write a message before turning the announcement on' };
  const endsAt = parseDate(a.endsAt);
  if (endsAt.error) return { error: `Announcement "show until": ${endsAt.error}` };

  if (!Array.isArray(body?.services)) return { error: 'services must be a list' };
  const services = [];
  for (const s of body.services) {
    if (!SERVICES.includes(s?.product)) return { error: `Unknown service: ${s?.product}` };
    if (!STATUSES.includes(s.status)) return { error: `Status must be one of: ${STATUSES.join(', ')}` };
    if (s.status === 'ok') continue; // working normally: nothing to store
    const note = String(s.note || '').trim();
    if (note.length > 300) return { error: `${SERVICE_LABELS[s.product]}: note is too long (300 characters max)` };
    const until = parseDate(s.until);
    if (until.error) return { error: `${SERVICE_LABELS[s.product]}: ${until.error}` };
    if (until.value && until.value.getTime() <= Date.now()) return { error: `${SERVICE_LABELS[s.product]}: "Expected back by" time has already passed. Pick a future time or leave it empty.` };
    services.push({ product: s.product, status: s.status, note, until: until.value, block: !!s.block && (s.status === 'down' || s.status === 'maintenance') });
  }
  return { value: { announcement: { active: !!a.active, level: a.level || 'info', title, message, endsAt: endsAt.value }, services } };
}

const fmt = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' IST';

/**
 * If the admin has blocked this verification (down / maintenance), returns the error to send; else null.
 * Only live checks are blocked: test mode returns sample data and keeps working.
 */
export async function maintenanceError(product, { live: isLiveCheck } = {}) {
  if (!isLiveCheck) return null;
  const p = product === 'CIBIL_PDF' ? 'CIBIL' : product === 'BANK_BULK' ? 'BANK' : product === 'COURT_CASE' ? 'COURT_SEARCH' : product;
  const s = (await currentStatus()).services[p];
  if (!s?.block) return null;
  const why = s.status === 'maintenance' ? 'under maintenance' : 'temporarily unavailable';
  return {
    code: 'SERVICE_UNAVAILABLE',
    message: `${SERVICE_LABELS[p] || p} is ${why}.${s.note ? ` ${s.note}` : ''}${s.until ? ` Expected back by ${fmt(s.until)}.` : ''} You have not been charged. Please try again later.`,
    retry_after: s.until || null,
  };
}
