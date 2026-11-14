import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import SVGtoPDF from 'svg-to-pdfkit';
import Statement from '../models/Statement.js';
import Verification from '../models/Verification.js';
import User from '../models/User.js';
import { Counter } from '../models/Invoice.js';
import { financialYear } from './invoice.js';

export const TYPES = ['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS'];
export const TYPE_NAMES = { PAN: 'PAN verification', AADHAAR: 'Aadhaar (DigiLocker)', AADHAAR_PAN: 'Aadhaar → PAN check', SANCTIONS: 'Sanctions screening' };
// How each outcome is worded per type
const OUTCOME = {
  PAN: { VERIFIED: 'Verified', NOT_VERIFIED: 'Not found' },
  AADHAAR: { VERIFIED: 'Verified', NOT_VERIFIED: 'Not verified', PENDING: 'Link sent' },
  AADHAAR_PAN: { VERIFIED: 'PAN linked', NOT_VERIFIED: 'No PAN' },
  SANCTIONS: { VERIFIED: 'Clear', NOT_VERIFIED: 'Possible match' },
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
// owner null = every client; from/to null = no limit on that side
const matchFor = (owner, from, to) => ({
  ...(owner ? { createdBy: owner } : {}), status: { $ne: 'FAILED' },
  ...(from || to ? { createdAt: { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } } : {}),
});

/** Counts per type for one client in [from, to). */
export async function countChecks(owner, from, to) {
  const rows = await Verification.aggregate([
    { $match: matchFor(owner, from, to) },
    { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 }, paise: { $sum: { $ifNull: ['$chargedPaise', 0] } } } },
  ]);
  // paise = what the wallet was charged. Admin only: statementJSON never sends it to clients.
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
  const rows = await Verification.find(matchFor(st.owner, st.from, st.to), { type: 1, status: 1, reference: 1, contact: 1, uid: 1, source: 1, createdAt: 1 })
    .sort({ createdAt: 1 }).limit(limit).lean();
  return rows.map((v) => ({
    _id: v._id, at: v.createdAt, type: v.type, service: TYPE_NAMES[v.type] || v.type,
    reference: v.reference || v.contact || v.uid || '—', result: outcomeOf(v), source: v.source === 'api' ? 'API' : 'Portal',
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

/** Live (unsaved) statement for owner over a period: same shape as a saved one, numbered USAGE. */
export async function liveStatement({ owner, fromDay, toDay }) {
  const r = parseRange(fromDay, toDay);
  if (r.error) return r;
  const user = await User.findOne({ username: owner }, { username: 1, name: 1, billing: 1 }).lean();
  if (!user) return { error: 'Client not found' };
  const { counts, total } = await countChecks(owner, r.from, r.to);
  const statement = {
    number: `USAGE/${fromDay}${fromDay === toDay ? '' : `_${toDay}`}`, owner, clientName: user.billing?.name || user.name || owner,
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
  const { counts, total } = await countChecks(owner, from, to);
  const fy = financialYear(new Date());
  const counter = await Counter.findOneAndUpdate({ _id: `STM/${fy}` }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  const statement = await Statement.create({
    number: `STM/${fy}/${String(counter.seq).padStart(4, '0')}`, fy, seq: counter.seq,
    owner, clientName: user.billing?.name || user.name || owner, fromDay, toDay, from, to, counts, total,
    note: String(note || '').trim().slice(0, 300), createdBy: by,
  });
  return { statement };
}

export const statementJSON = (s) => ({
  _id: s._id, number: s.number, owner: s.owner, clientName: s.clientName, fromDay: s.fromDay, toDay: s.toDay,
  counts: (s.counts || []).map((c) => ({ type: c.type, name: TYPE_NAMES[c.type], total: c.total, verified: c.verified, notVerified: c.notVerified, pending: c.pending })),
  total: s.total, note: s.note || '', createdAt: s.createdAt, createdBy: s.createdBy, ...(s.live ? { live: true } : {}),
});

// ---------- CSV ----------
const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function statementCsv(st, items) {
  const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const lines = [
    ['Statement', st.number], ['Client', st.clientName], ['Period', `${st.fromDay} to ${st.toDay}`], [],
    ['Service', 'Checks'], ...st.counts.map((c) => [TYPE_NAMES[c.type], c.total]), ['Total', st.total], [],
    ['#', 'Date and time (IST)', 'Service', 'Reference', 'Result', 'Channel'],
    ...items.map((it, i) => [i + 1, when(it.at), it.service, it.reference, it.result, it.source]),
  ];
  return '﻿' + lines.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

// ---------- PDF ----------
const logoPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../client/public/verifitech-logo.svg');
let logoSvg = null;
try { logoSvg = fs.readFileSync(logoPath, 'utf8'); } catch { /* logo optional */ }
const fmtDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
const pdfText = (s) => String(s ?? '').replace(/→/g, '->'); // built-in PDF fonts have no arrow glyph

/** Streams the statement (summary + every check) as a PDF into `out`. */
export function renderStatementPdf(st, items, seller, out) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `Usage statement ${st.number}`, Author: seller?.companyName || '' } });
  doc.pipe(out);
  const W = doc.page.width - 96; const L = 48;
  const teal = '#0d8b8a'; const grey = '#5b6b6b'; const line = '#d9e3e3'; const ink = '#102a2a';
  const bottom = doc.page.height - 70;

  if (logoSvg) { try { SVGtoPDF(doc, logoSvg, L, 40, { width: 150, height: 64, preserveAspectRatio: 'xMinYMid meet' }); } catch { /* ignore */ } }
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
  const sc = [{ t: 'Service', w: W * 0.4 }, { t: 'Checks', w: W * 0.15, r: true }, { t: 'Breakdown', w: W * 0.45 }];
  const headRow = (cols) => {
    doc.rect(L, y, W, 20).fill('#e7f8f7');
    let x = L; doc.fillColor(teal).font('Helvetica-Bold').fontSize(9);
    for (const c of cols) { doc.text(c.t, x + 6, y + 6, { width: c.w - 12, align: c.r ? 'right' : 'left' }); x += c.w; }
    y += 26;
  };
  headRow(sc);
  for (const c of st.counts) {
    const o = OUTCOME[c.type] || {};
    const parts = [c.verified && `${o.VERIFIED}: ${c.verified}`, c.notVerified && `${o.NOT_VERIFIED}: ${c.notVerified}`, c.pending && `${o.PENDING || 'Pending'}: ${c.pending}`].filter(Boolean);
    let x = L; doc.fillColor(ink).font('Helvetica').fontSize(10);
    [pdfText(TYPE_NAMES[c.type]), String(c.total), parts.join('  ·  ') || '-'].forEach((t, i) => {
      doc.font(i === 1 ? 'Helvetica-Bold' : 'Helvetica').fillColor(i === 2 ? grey : ink).fontSize(i === 2 ? 9 : 10)
        .text(t, x + 6, y, { width: sc[i].w - 12, align: sc[i].r ? 'right' : 'left' });
      x += sc[i].w;
    });
    y += 18;
  }
  doc.moveTo(L, y).lineTo(L + W, y).strokeColor(line).stroke(); y += 8;
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(11).text('Total checks', L + 6, y, { width: sc[0].w - 12 })
    .text(String(st.total), L + sc[0].w + 6, y, { width: sc[1].w - 12, align: 'right' });
  y += 24;
  if (st.note) { doc.fillColor(grey).font('Helvetica').fontSize(9).text(pdfText(`Note: ${st.note}`), L, y, { width: W }); y = doc.y + 10; }

  // Every check
  y += 6;
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(12).text(`All checks (${items.length})`, L, y); y += 20;
  const ic = [{ t: '#', w: W * 0.07 }, { t: 'Date & time (IST)', w: W * 0.24 }, { t: 'Service', w: W * 0.23 }, { t: 'Reference', w: W * 0.2 }, { t: 'Result', w: W * 0.15 }, { t: 'Via', w: W * 0.11 }];
  if (!items.length) { doc.fillColor(grey).font('Helvetica').fontSize(10).text('No checks in this period.', L, y); }
  else headRow(ic);
  const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  items.forEach((it, i) => {
    if (y > bottom) { doc.addPage(); y = 48; headRow(ic); }
    if (i % 2) doc.rect(L, y - 3, W, 16).fill('#f6fafa');
    let x = L; doc.font('Helvetica').fontSize(8.5).fillColor(ink);
    [String(i + 1), when(it.at), pdfText(it.service), pdfText(it.reference), it.result, it.source].forEach((t, k) => {
      doc.text(t, x + 6, y, { width: ic[k].w - 12, lineBreak: false, ellipsis: true }); x += ic[k].w;
    });
    y += 16;
  });

  const pages = doc.bufferedPageRange();
  for (let p = pages.start; p < pages.start + pages.count; p += 1) {
    doc.switchToPage(p);
    doc.page.margins.bottom = 0; // footer sits in the margin; don't let it start a new page
    doc.fontSize(8).fillColor(grey).text(`${st.number} · Page ${p + 1} of ${pages.count} · Counts only; this is not a tax invoice.`, L, doc.page.height - 50, { width: W, align: 'center', lineBreak: false });
  }
  doc.end();
}

export { istDay };
