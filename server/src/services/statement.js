import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import Statement from '../models/Statement.js';
import Verification from '../models/Verification.js';
import User from '../models/User.js';
import { Counter } from '../models/Invoice.js';
import { financialYear } from './invoice.js';

export const TYPES = ['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS', 'CIBIL', 'CIBIL_PDF', 'GST', 'BANK', 'DL', 'VOTER', 'PASSPORT', 'AADHAAR_VAL', 'COURT_SEARCH', 'COURT_CASE', 'LEGAL_CHECK'];
export const TYPE_NAMES = { PAN: 'PAN verification', AADHAAR: 'Aadhaar (DigiLocker)', AADHAAR_PAN: 'Aadhaar → PAN check', SANCTIONS: 'Sanctions screening', CIBIL: 'CIBIL credit report', CIBIL_PDF: 'CIBIL report (PDF)', GST: 'GST verification', BANK: 'Bank account verification', DL: 'Driving licence verification', VOTER: 'Voter ID verification', PASSPORT: 'Passport application verification', AADHAAR_VAL: 'Aadhaar validation', COURT_SEARCH: 'Court case search', COURT_CASE: 'Court case detail', LEGAL_CHECK: 'Legal check' };
// How each outcome is worded per type
const OUTCOME = {
  PAN: { VERIFIED: 'Verified', NOT_VERIFIED: 'Not found' },
  AADHAAR: { VERIFIED: 'Verified', NOT_VERIFIED: 'Not verified', PENDING: 'Link sent' },
  AADHAAR_PAN: { VERIFIED: 'PAN linked', NOT_VERIFIED: 'No PAN' },
  SANCTIONS: { VERIFIED: 'Clear', NOT_VERIFIED: 'Possible match' },
  CIBIL: { VERIFIED: 'Report with score', NOT_VERIFIED: 'No credit history' },
  CIBIL_PDF: { VERIFIED: 'PDF report', NOT_VERIFIED: 'No credit history' },
  GST: { VERIFIED: 'Active GSTIN', NOT_VERIFIED: 'Inactive / not found' },
  BANK: { VERIFIED: 'Valid account', NOT_VERIFIED: 'Invalid account' },
  DL: { VERIFIED: 'Active licence', NOT_VERIFIED: 'Not active / not found' },
  VOTER: { VERIFIED: 'Voter ID found', NOT_VERIFIED: 'Not found' },
  PASSPORT: { VERIFIED: 'Application found', NOT_VERIFIED: 'Not found' },
  AADHAAR_VAL: { VERIFIED: 'Valid Aadhaar', NOT_VERIFIED: 'Not found' },
  COURT_SEARCH: { VERIFIED: 'No cases', NOT_VERIFIED: 'Cases found' },
  COURT_CASE: { VERIFIED: 'Case found', NOT_VERIFIED: 'Not found' },
  LEGAL_CHECK: { VERIFIED: 'Clear', NOT_VERIFIED: 'Matches found', PENDING: 'In progress' },
};
export const outcomeOf = (v) => OUTCOME[v.type]?.[v.status] || v.status;
export const MAX_ITEMS = 20000;

const IST = 330 * 60_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** 'YYYY-MM-DD' (India time) → Date at 00:00 IST, or null. */
export function dayStart(day) {
  if (!DAY_RE.test(day || '')) return null;
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(t) ? null : new Date(t - IST);
}
const istDay = (d) => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 10);

// Completed checks only: failed checks were refunded and are not counted
// owner null = every client; from/to null = no limit on that side; runBy = only this sub user's checks
const matchFor = (owner, from, to, runBy) => ({
  ...(owner ? { createdBy: owner } : {}), ...(runBy ? { runBy } : {}), status: { $ne: 'FAILED' },
  ...(from || to ? { createdAt: { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } } : {}),
});

/** Counts per type for one client in [from, to). */
export async function countChecks(owner, from, to, runBy) {
  const rows = await Verification.aggregate([
    { $match: matchFor(owner, from, to, runBy) },
    { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 }, paise: { $sum: { $ifNull: ['$chargedPaise', 0] } } } },
  ]);
  // paise = what the wallet was charged for these checks
  const counts = TYPES.map((type) => ({ type, total: 0, verified: 0, notVerified: 0, pending: 0, paise: 0 }));
  for (const r of rows) {
    const c = counts.find((x) => x.type === r._id.type);
    if (!c) continue;
    c.total += r.n; c.paise += r.paise;
    if (r._id.status === 'VERIFIED') c.verified += r.n;
    else if (r._id.status === 'NOT_VERIFIED') c.notVerified += r.n;
    else c.pending += r.n;
  }
  return { counts, total: counts.reduce((a, c) => a + c.total, 0), paise: counts.reduce((a, c) => a + c.paise, 0) };
}

/** Every check in the statement's period, oldest first. */
export async function statementItems(st, limit = MAX_ITEMS) {
  const rows = await Verification.find(matchFor(st.owner, st.from, st.to, st.runBy), { type: 1, status: 1, reference: 1, contact: 1, uid: 1, source: 1, createdAt: 1, chargedPaise: 1, bulkId: 1, runBy: 1 })
    .sort({ createdAt: 1 }).limit(limit).lean();
  return rows.map((v) => ({
    _id: v._id, at: v.createdAt, type: v.type, service: v.bulkId ? 'Bulk bank verification' : TYPE_NAMES[v.type] || v.type,
    reference: v.reference || v.contact || v.uid || '—', result: outcomeOf(v), source: v.source === 'api' ? 'API' : 'Portal', amount: (v.chargedPaise || 0) / 100,
    by: v.runBy || null, // sub user who ran it; null = the account owner
  }));
}

/** Creates a statement for owner from fromDay to toDay (inclusive, India time). Returns { statement } or { error }. */
/** fromDay..toDay (inclusive, India time) → { from, to } with `to` exclusive, or { error }. */
export function parseRange(fromDay, toDay) {
  const from = dayStart(fromDay); const toStart = dayStart(toDay);
  if (!from || !toStart) return { error: 'Pick a valid From and To date' };
  if (toStart < from) return { error: 'The To date must be on or after the From date' };
  if (toStart.getTime() - from.getTime() > 366 * 86_400_000) return { error: 'A statement can cover at most one year' };
  return { from, to: new Date(toStart.getTime() + 86_400_000) };
}

/** Live (unsaved) statement for owner over a period: same shape as a saved one, numbered USAGE. sub = { username, name } limits it to that sub user's checks. */
export async function liveStatement({ owner, fromDay, toDay, sub }) {
  const r = parseRange(fromDay, toDay);
  if (r.error) return r;
  const user = await User.findOne({ username: owner }, { username: 1, name: 1, billing: 1 }).lean();
  if (!user) return { error: 'Client not found' };
  const { counts, total, paise } = await countChecks(owner, r.from, r.to, sub?.username);
  const account = user.billing?.name || user.name || owner;
  const statement = {
    paise, ...(sub && { runBy: sub.username }),
    number: `USAGE/${fromDay}${fromDay === toDay ? '' : `_${toDay}`}`, owner, clientName: sub ? `${sub.name || sub.username} (${sub.username}) · ${account}` : account,
    fromDay, toDay, from: r.from, to: r.to, counts, total, note: '', createdAt: new Date(), live: true,
  };
  return { statement };
}

export async function createStatement({ owner, fromDay, toDay, note, by }) {
  const r = parseRange(fromDay, toDay);
  if (r.error) return r;
  const { from, to } = r;
  const user = await User.findOne({ username: owner }, { username: 1, name: 1, billing: 1 }).lean();
  if (!user) return { error: 'Client not found' };
  const { counts, total, paise } = await countChecks(owner, from, to);
  const fy = financialYear(new Date());
  const counter = await Counter.findOneAndUpdate({ _id: `STM/${fy}` }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  const statement = await Statement.create({
    number: `STM/${fy}/${String(counter.seq).padStart(4, '0')}`, fy, seq: counter.seq,
    owner, clientName: user.billing?.name || user.name || owner, fromDay, toDay, from, to, counts, total, paise,
    note: String(note || '').trim().slice(0, 300), createdBy: by,
  });
  return { statement };
}

/** Older saved statements have counts only: fill in the amounts from the checks of the same period. */
export async function withAmounts(st) {
  if (st.paise != null && (st.counts || []).every((c) => c.paise != null)) return st;
  const { counts, paise } = await countChecks(st.owner, st.from, st.to);
  const byType = Object.fromEntries(counts.map((c) => [c.type, c.paise]));
  return { ...st, paise, counts: (st.counts || []).map((c) => ({ ...c, paise: byType[c.type] ?? 0 })) };
}

const rupees = (p) => Math.round(p || 0) / 100;
/** Average price per check for a row (₹, 2 decimals), or null when there were no checks. */
const perCheck = (paise, n) => (n ? Math.round((paise || 0) / n) / 100 : null);

export const statementJSON = (s) => ({
  _id: s._id, number: s.number, owner: s.owner, clientName: s.clientName, fromDay: s.fromDay, toDay: s.toDay,
  counts: (s.counts || []).map((c) => ({ type: c.type, name: TYPE_NAMES[c.type], total: c.total, verified: c.verified, notVerified: c.notVerified, pending: c.pending, amount: rupees(c.paise), perCheck: perCheck(c.paise, c.total) })),
  total: s.total, amount: rupees(s.paise), note: s.note || '', createdAt: s.createdAt, createdBy: s.createdBy, ...(s.live ? { live: true } : {}),
});

// ---------- CSV ----------
const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const inr = (v) => (v == null ? '' : Number(v).toFixed(2));
export function statementCsv(st, items) {
  const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const lines = [
    ['Statement', st.number], ['Client', st.clientName], ['Period', `${st.fromDay} to ${st.toDay}`], [],
    ['Service', 'Price per check (INR)', 'Checks done', 'Total deducted (INR)'],
    ...st.counts.filter((c) => c.total).map((c) => [TYPE_NAMES[c.type], inr(perCheck(c.paise, c.total)), c.total, inr(rupees(c.paise))]),
    ['Total', '', st.total, inr(rupees(st.paise))], [],
    ['#', 'Date and time (IST)', 'Service', 'Reference', 'Result', 'Channel', 'Run by', 'Amount (INR)'],
    ...items.map((it, i) => [i + 1, when(it.at), it.service, it.reference, it.result, it.source, it.by || 'Owner', inr(it.amount)]),
  ];
  return '﻿' + lines.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

// ---------- PDF ----------
const logoPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../client/public/veverify-logo.png');
let logoPng = null;
try { logoPng = fs.readFileSync(logoPath); } catch { /* logo optional */ }
const fmtDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
const pdfText = (s) => String(s ?? '').replace(/→/g, '->'); // built-in PDF fonts have no arrow glyph

/** Streams the statement (summary + every check) as a PDF into `out`. */
export function renderStatementPdf(st, items, seller, out) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `Usage statement ${st.number}`, Author: seller?.companyName || '' } });
  doc.pipe(out);
  const W = doc.page.width - 96; const L = 48;
  const teal = '#0d8b8a'; const grey = '#5b6b6b'; const line = '#d9e3e3'; const ink = '#102a2a';
  const bottom = doc.page.height - 70;

  if (logoPng) { try { doc.image(logoPng, L, 48, { fit: [160, 34] }); } catch { /* ignore */ } }
  doc.fillColor(teal).font('Helvetica-Bold').fontSize(18).text('USAGE STATEMENT', L, 48, { width: W, align: 'right' });
  doc.fillColor(ink).font('Helvetica').fontSize(10)
    .text(`Statement No: ${st.number}`, L, 74, { width: W, align: 'right' })
    .text(`Period: ${fmtDay(st.fromDay)} to ${fmtDay(st.toDay)}`, { width: W, align: 'right' })
    .text(`${st.live ? 'Generated' : 'Issued'}: ${new Date(st.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}`, { width: W, align: 'right' });

  let y = 132;
  doc.moveTo(L, y - 8).lineTo(L + W, y - 8).strokeColor(line).stroke();
  doc.fillColor(grey).font('Helvetica-Bold').fontSize(8).text('FROM', L, y).text('CLIENT', L + W / 2 + 12, y);
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(11).text(pdfText(seller?.companyName || 'Verifitech'), L, y + 12, { width: W / 2 - 12 });
  doc.text(pdfText(st.clientName), L + W / 2 + 12, y + 12, { width: W / 2 - 12 });
  doc.font('Helvetica').fontSize(9).fillColor('#3d5555').text(st.owner, L + W / 2 + 12, doc.y + 2, { width: W / 2 - 12 });
  y = Math.max(doc.y, y + 40) + 18;

  // Summary
  const money = (v) => `Rs. ${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const sc = [{ t: 'Service', w: W * 0.4 }, { t: 'Price per check', w: W * 0.2, r: true }, { t: 'Checks done', w: W * 0.18, r: true }, { t: 'Total deducted', w: W * 0.22, r: true }];
  const headRow = (cols) => {
    doc.rect(L, y, W, 20).fill('#e7f8f7');
    let x = L; doc.fillColor(teal).font('Helvetica-Bold').fontSize(9);
    for (const c of cols) { doc.text(c.t, x + 6, y + 6, { width: c.w - 12, align: c.r ? 'right' : 'left' }); x += c.w; }
    y += 26;
  };
  headRow(sc);
  const rows = st.counts.filter((c) => c.total);
  if (!rows.length) { doc.fillColor(grey).font('Helvetica').fontSize(10).text('No checks in this period.', L + 6, y); y += 18; }
  for (const c of rows) {
    let x = L;
    [pdfText(TYPE_NAMES[c.type]), money(perCheck(c.paise, c.total)), String(c.total), money(rupees(c.paise))].forEach((t, i) => {
      doc.font(i === 3 ? 'Helvetica-Bold' : 'Helvetica').fillColor(ink).fontSize(10).text(t, x + 6, y, { width: sc[i].w - 12, align: sc[i].r ? 'right' : 'left' });
      x += sc[i].w;
    });
    y += 18;
  }
  doc.moveTo(L, y).lineTo(L + W, y).strokeColor(line).stroke(); y += 8;
  const amtX = L + sc[0].w + sc[1].w + sc[2].w + 6;
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(11).text('Total', L + 6, y, { width: sc[0].w + sc[1].w - 12 })
    .text(String(st.total), L + sc[0].w + sc[1].w + 6, y, { width: sc[2].w - 12, align: 'right' })
    .text(money(rupees(st.paise)), amtX, y, { width: sc[3].w - 12, align: 'right' });
  y += 28;
  if (st.note) { doc.fillColor(grey).font('Helvetica').fontSize(9).text(pdfText(`Note: ${st.note}`), L, y, { width: W }); y = doc.y + 10; }

  // Every check
  y += 6;
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(12).text(`All checks (${items.length})`, L, y); y += 20;
  // 'By' column (who ran each check) only when sub users ran some of them
  const showBy = items.some((it) => it.by);
  const ic = showBy
    ? [{ t: '#', w: W * 0.05 }, { t: 'Date & time (IST)', w: W * 0.19 }, { t: 'Service', w: W * 0.18 }, { t: 'Reference', w: W * 0.15 }, { t: 'Result', w: W * 0.15 }, { t: 'Via', w: W * 0.07 }, { t: 'By', w: W * 0.1 }, { t: 'Amount', w: W * 0.11, r: true }]
    : [{ t: '#', w: W * 0.05 }, { t: 'Date & time (IST)', w: W * 0.21 }, { t: 'Service', w: W * 0.2 }, { t: 'Reference', w: W * 0.16 }, { t: 'Result', w: W * 0.19 }, { t: 'Via', w: W * 0.07 }, { t: 'Amount', w: W * 0.12, r: true }];
  if (!items.length) { doc.fillColor(grey).font('Helvetica').fontSize(10).text('No checks in this period.', L, y); }
  else headRow(ic);
  const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  items.forEach((it, i) => {
    if (y > bottom) { doc.addPage(); y = 48; headRow(ic); }
    if (i % 2) doc.rect(L, y - 3, W, 16).fill('#f6fafa');
    let x = L; doc.font('Helvetica').fontSize(8.5).fillColor(ink);
    [String(i + 1), when(it.at), pdfText(it.service), pdfText(it.reference), it.result, it.source, ...(showBy ? [it.by || 'Owner'] : []), money(it.amount)].forEach((t, k) => {
      doc.text(t, x + 4, y, { width: ic[k].w - 8, height: 11, lineBreak: false, ellipsis: true, align: ic[k].r ? 'right' : 'left' }); x += ic[k].w;
    });
    y += 16;
  });

  const pages = doc.bufferedPageRange();
  for (let p = pages.start; p < pages.start + pages.count; p += 1) {
    doc.switchToPage(p);
    doc.page.margins.bottom = 0; // footer sits in the margin; don't let it start a new page
    doc.fontSize(8).fillColor(grey).text(`${st.number} · Page ${p + 1} of ${pages.count} · This is not a tax invoice. · Tech eVerify, a product of Verifitech.`, L, doc.page.height - 50, { width: W, align: 'center', lineBreak: false });
  }
  doc.end();
}

export { istDay };
