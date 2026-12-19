import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import PDFDocument from 'pdfkit';
import { Invoice, Counter, InvoiceSettings } from '../models/Invoice.js';
import User from '../models/User.js';
import WalletTxn from '../models/WalletTxn.js';

// ---------- Settings ----------
export async function getSettings() {
  return (await InvoiceSettings.findById('default').lean()) || { prefix: 'INV', gstRatePercent: 18, gstInclusive: false, sac: '998319' };
}

// ---------- Helpers ----------
/** Indian financial year (April–March), e.g. 2026-27 */
export function financialYear(d = new Date()) {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}
const sameState = (a, b) => {
  const n = (s) => String(s || '').trim().toLowerCase();
  return (a?.stateCode && b?.stateCode) ? n(a.stateCode) === n(b.stateCode) : (!n(b?.state) || n(a?.state) === n(b?.state));
};
/** Splits an amount into taxable value + GST. Intra-state → CGST+SGST, inter-state → IGST. */
export function computeTax(amountPaise, rateBps, inclusive, intraState) {
  const taxable = inclusive ? Math.round((amountPaise * 10000) / (10000 + rateBps)) : amountPaise;
  const gst = inclusive ? amountPaise - taxable : Math.round((amountPaise * rateBps) / 10000);
  const cgst = intraState ? Math.floor(gst / 2) : 0;
  const sgst = intraState ? gst - cgst : 0;
  return { taxablePaise: taxable, cgstPaise: cgst, sgstPaise: sgst, igstPaise: intraState ? 0 : gst, totalPaise: taxable + gst };
}

// ---------- Create ----------
/** Creates the invoice for a wallet top-up (idempotent: one invoice per transaction). */
export async function createInvoiceForTopup(txn) {
  if (!txn || txn.type !== 'credit') return null;
  const existing = await Invoice.findOne({ walletTxnId: txn._id });
  if (existing) return existing;

  const [settings, user] = await Promise.all([getSettings(), User.findOne({ username: txn.owner }).lean()]);
  const issuedAt = txn.createdAt || new Date();
  const fy = financialYear(issuedAt);
  const prefix = (settings.prefix || 'INV').replace(/[^A-Za-z0-9-]/g, '') || 'INV';
  const counter = await Counter.findOneAndUpdate({ _id: `${prefix}/${fy}` }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  const seller = {
    name: settings.companyName, address: settings.address, gstin: settings.gstin, state: settings.state,
    stateCode: settings.stateCode, email: settings.email, phone: settings.phone,
  };
  const b = user?.billing || {};
  const buyer = {
    name: b.name || user?.name || txn.owner, address: b.address, gstin: b.gstin, state: b.state,
    stateCode: b.stateCode, email: b.email, phone: b.phone,
  };
  const rateBps = Math.round((Number(settings.gstRatePercent ?? 18)) * 100);
  const tax = computeTax(txn.amountPaise, rateBps, settings.gstInclusive === true, sameState(seller, buyer));
  try {
    return await Invoice.create({
      number: `${prefix}/${fy}/${String(counter.seq).padStart(4, '0')}`, fy, seq: counter.seq,
      owner: txn.owner, walletTxnId: txn._id, issuedAt, seller, buyer,
      description: 'Prepaid wallet recharge: identity verification API services',
      sac: settings.sac || '998319', gstRateBps: rateBps, gstInclusive: settings.gstInclusive === true,
      ...tax, note: txn.description,
    });
  } catch (e) {
    if (e.code === 11000) return Invoice.findOne({ walletTxnId: txn._id }); // created concurrently
    throw e;
  }
}

/** Creates invoices for any past top-ups that don't have one yet (oldest first). */
export async function backfillInvoices() {
  const credits = await WalletTxn.find({ type: 'credit' }).sort({ createdAt: 1 });
  const have = new Set((await Invoice.find({}, { walletTxnId: 1 }).lean()).map((i) => String(i.walletTxnId)));
  let created = 0;
  for (const t of credits) if (!have.has(String(t._id))) { await createInvoiceForTopup(t); created += 1; }
  return created;
}

// ---------- Amount in words (Indian system) ----------
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`);
const three = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', n % 100 ? two(n % 100) : ''].filter(Boolean).join(' ');
export function inWords(paise) {
  let r = Math.floor(paise / 100); const p = paise % 100;
  if (r === 0 && p === 0) return 'Zero Rupees Only';
  const parts = [];
  const crore = Math.floor(r / 1e7); r %= 1e7;
  const lakh = Math.floor(r / 1e5); r %= 1e5;
  const thousand = Math.floor(r / 1e3); r %= 1e3;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (r) parts.push(three(r));
  const rupees = parts.join(' ');
  return `${rupees ? rupees + ' Rupees' : ''}${p ? `${rupees ? ' and ' : ''}${two(p)} Paise` : ''} Only`;
}

// ---------- PDF ----------
const money = (p) => `Rs. ${(p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDay = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const logoPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../client/public/veverify-logo.png');
let logoPng = null;
try { logoPng = fs.readFileSync(logoPath); } catch { /* logo optional */ }

/** Streams the invoice as a PDF into `out` (an HTTP response or any writable stream). */
const SERVICE = { PAN: 'PAN verification', AADHAAR: 'Aadhaar (DigiLocker)', AADHAAR_PAN: 'Aadhaar -> PAN check', SANCTIONS: 'Sanctions screening', CIBIL: 'CIBIL credit report', CIBIL_PDF: 'CIBIL report (PDF)', GST: 'GST verification', BANK: 'Bank account verification', DL: 'Driving licence verification', VOTER: 'Voter ID verification', PASSPORT: 'Passport application verification', AADHAAR_VAL: 'Aadhaar validation', COURT_SEARCH: 'Court case search', COURT_CASE: 'Court case detail', LEGAL_CHECK: 'Legal check' };

/** usage (optional) = { counts: [{ type, total, paise }], total, paise, from, to, untilNext } — checks paid from this recharge. */
export function renderInvoicePdf(inv, out, usage) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Invoice ${inv.number}`, Author: inv.seller?.name || '' } });
  doc.pipe(out);
  const W = doc.page.width - 96;
  const teal = '#0d8b8a'; const grey = '#5b6b6b'; const line = '#d9e3e3';

  // Header
  if (logoPng) { try { doc.image(logoPng, 48, 48, { fit: [160, 34] }); } catch { /* ignore */ } }
  const title = inv.seller?.gstin ? 'TAX INVOICE' : 'INVOICE';
  doc.fillColor(teal).font('Helvetica-Bold').fontSize(20).text(title, 48, 48, { width: W, align: 'right' });
  doc.fillColor('#102a2a').font('Helvetica').fontSize(10)
    .text(`Invoice No: ${inv.number}`, 48, 76, { width: W, align: 'right' })
    .text(`Date: ${fmtDay(inv.issuedAt)}`, { width: W, align: 'right' });

  // Parties
  const top = 128;
  doc.moveTo(48, top - 8).lineTo(48 + W, top - 8).strokeColor(line).stroke();
  const block = (label, p, x) => {
    doc.fillColor(grey).font('Helvetica-Bold').fontSize(8).text(label, x, top, { width: W / 2 - 12 });
    doc.fillColor('#102a2a').font('Helvetica-Bold').fontSize(11).text(p?.name || '-', x, top + 12, { width: W / 2 - 12 });
    doc.font('Helvetica').fontSize(9).fillColor('#3d5555');
    const lines = [p?.address, p?.state && `State: ${p.state}${p.stateCode ? ` (${p.stateCode})` : ''}`, p?.gstin && `GSTIN: ${p.gstin}`, p?.email, p?.phone].filter(Boolean);
    doc.text(lines.join('\n') || ' ', x, doc.y + 2, { width: W / 2 - 12 });
    return doc.y;
  };
  const yA = block('FROM', inv.seller, 48);
  const yB = block('BILL TO', inv.buyer, 48 + W / 2 + 12);
  let y = Math.max(yA, yB) + 18;

  // Items table
  const cols = [{ t: 'Description', w: W * 0.52 }, { t: 'SAC', w: W * 0.13 }, { t: 'Qty', w: W * 0.08 }, { t: 'Amount', w: W * 0.27, right: true }];
  doc.rect(48, y, W, 22).fill('#e7f8f7');
  let x = 48;
  doc.fillColor(teal).font('Helvetica-Bold').fontSize(9);
  for (const c of cols) { doc.text(c.t, x + 8, y + 7, { width: c.w - 16, align: c.right ? 'right' : 'left' }); x += c.w; }
  y += 30;
  x = 48;
  doc.fillColor('#102a2a').font('Helvetica').fontSize(10);
  const cells = [inv.description, inv.sac || '-', '1', money(inv.taxablePaise)];
  cols.forEach((c, i) => { doc.text(cells[i], x + 8, y, { width: c.w - 16, align: c.right ? 'right' : 'left' }); x += c.w; });
  y = Math.max(doc.y, y + 14) + 10;
  doc.moveTo(48, y).lineTo(48 + W, y).strokeColor(line).stroke();
  y += 10;

  // Totals
  const rate = (inv.gstRateBps || 0) / 100;
  const rows = [['Taxable value', money(inv.taxablePaise)]];
  if (inv.igstPaise) rows.push([`IGST @ ${rate}%`, money(inv.igstPaise)]);
  else { rows.push([`CGST @ ${rate / 2}%`, money(inv.cgstPaise)], [`SGST @ ${rate / 2}%`, money(inv.sgstPaise)]); }
  const tx = 48 + W * 0.5; const tw = W * 0.5;
  doc.fontSize(10);
  for (const [k, v] of rows) {
    doc.fillColor(grey).font('Helvetica').text(k, tx, y, { width: tw * 0.55 });
    doc.fillColor('#102a2a').text(v, tx + tw * 0.55, y, { width: tw * 0.45 - 8, align: 'right' });
    y += 18;
  }
  doc.rect(tx, y, tw, 26).fill(teal);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(11).text('Total', tx + 8, y + 8, { width: tw * 0.5 });
  doc.text(money(inv.totalPaise), tx + tw * 0.5, y + 8, { width: tw * 0.5 - 8, align: 'right' });
  y += 40;

  doc.fillColor(grey).font('Helvetica').fontSize(9).text('Amount in words', 48, y);
  doc.fillColor('#102a2a').font('Helvetica-Bold').fontSize(10).text(inWords(inv.totalPaise), 48, y + 12, { width: W });
  y = doc.y + 14;
  doc.fillColor(grey).font('Helvetica').fontSize(9)
    .text(inv.gstInclusive ? 'The recharge amount is inclusive of GST.' : 'GST is charged in addition to the recharge amount.', 48, y, { width: W });
  if (inv.note) doc.text(`Reference: ${inv.note}`, { width: W });

  // Usage of this recharge: checks per service and the amount charged for them
  if (usage) {
    y = doc.y + 22;
    doc.fillColor('#102a2a').font('Helvetica-Bold').fontSize(12).text('Usage of this recharge', 48, y);
    doc.fillColor(grey).font('Helvetica').fontSize(8.5)
      .text(`Checks from ${fmtDay(usage.from)} to ${fmtDay(usage.to)}${usage.untilNext ? ' (next recharge)' : ' (today)'}. Failed checks were refunded and are not counted.`, 48, doc.y + 2, { width: W });
    y = doc.y + 8;
    const uc = [{ t: 'Service', w: W * 0.4 }, { t: 'Price per check', w: W * 0.2, right: true }, { t: 'Checks done', w: W * 0.18, right: true }, { t: 'Total deducted', w: W * 0.22, right: true }];
    doc.rect(48, y, W, 20).fill('#e7f8f7');
    x = 48; doc.fillColor(teal).font('Helvetica-Bold').fontSize(9);
    for (const c of uc) { doc.text(c.t, x + 8, y + 6, { width: c.w - 16, align: c.right ? 'right' : 'left' }); x += c.w; }
    y += 26;
    const urow = (cells, bold) => {
      x = 48; doc.fillColor('#102a2a').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
      uc.forEach((c, i) => { doc.text(cells[i], x + 8, y, { width: c.w - 16, align: c.right ? 'right' : 'left' }); x += c.w; });
      y += 18;
    };
    if (!usage.total) urow(['No checks yet', '-', '-', '-']);
    for (const c of usage.counts.filter((x) => x.total)) urow([SERVICE[c.type] || c.type, c.total ? money(Math.round(c.paise / c.total)) : '-', c.total.toLocaleString('en-IN'), money(c.paise)]);
    doc.moveTo(48, y - 4).lineTo(48 + W, y - 4).strokeColor(line).stroke(); y += 4;
    urow(['Total', '', usage.total.toLocaleString('en-IN'), money(usage.paise)], true);
    y += 4;
    // Wallet credit = the recharge amount (GST added on top is not wallet money)
    const credited = inv.gstInclusive ? inv.totalPaise : inv.taxablePaise;
    const left = credited - usage.paise;
    doc.fillColor(grey).font('Helvetica').fontSize(9)
      .text(`Wallet credit ${money(credited)}  ·  Used ${money(usage.paise)}  ·  ${left >= 0 ? `Unused ${money(left)}` : `Over by ${money(-left)} (paid from earlier balance)`}`, 48, y, { width: W });
  }

  // Footer
  doc.page.margins.bottom = 0;
  doc.fontSize(8).fillColor(grey).text('This is a computer-generated invoice and does not require a signature.  ·  Tech eVerify, a product of Verifitech.', 48, doc.page.height - 50, { width: W, align: 'center', lineBreak: false });
  doc.end();
}

/** Renders the invoice PDF into a Buffer (for email attachments). */
export function invoicePdfBuffer(inv, usage) {
  return new Promise((resolve, reject) => {
    const out = new PassThrough();
    const chunks = [];
    out.on('data', (c) => chunks.push(c));
    out.on('end', () => resolve(Buffer.concat(chunks)));
    out.on('error', reject);
    renderInvoicePdf(inv, out, usage);
  });
}

export const invoiceJSON = (i) => ({
  _id: i._id, number: i.number, owner: i.owner, issuedAt: i.issuedAt, buyerName: i.buyer?.name,
  taxable: i.taxablePaise / 100, gst: (i.cgstPaise + i.sgstPaise + i.igstPaise) / 100, total: i.totalPaise / 100,
  gstType: i.igstPaise ? 'IGST' : 'CGST+SGST', description: i.description,
  buyerEmail: i.buyer?.email || null,
  lastEmail: i.emailLog?.length ? i.emailLog[i.emailLog.length - 1] : null,
  emailCount: i.emailLog?.length || 0,
});
