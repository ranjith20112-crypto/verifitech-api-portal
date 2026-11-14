import { Router } from 'express';
import mongoose from 'mongoose';
import { Invoice, InvoiceSettings } from '../models/Invoice.js';
import User from '../models/User.js';
import { renderInvoicePdf, invoiceJSON, backfillInvoices, getSettings, invoicePdfBuffer } from '../services/invoice.js';
import { sendMail, mailConfigured, mailFrom } from '../services/mail.js';
import { requireSuperAdmin } from '../auth.js';

const router = Router(); // mounted behind requireAuth
const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
const clean = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function parseParty(b = {}) {
  const p = {
    name: clean(b.name, 120), address: clean(b.address, 300), gstin: clean(b.gstin, 15).toUpperCase(),
    state: clean(b.state, 60), stateCode: clean(b.stateCode, 2), email: clean(b.email, 120), phone: clean(b.phone, 20),
  };
  if (p.gstin && !GSTIN_RE.test(p.gstin)) return { error: 'GSTIN must be 15 characters, e.g. 29ABCDE1234F1Z5' };
  if (p.stateCode && !/^\d{2}$/.test(p.stateCode)) return { error: 'State code must be 2 digits, e.g. 29 for Karnataka' };
  if (!p.stateCode && p.gstin) p.stateCode = p.gstin.slice(0, 2); // GSTIN starts with the state code
  return { party: p };
}

// Clients see their invoices only when the super admin switches it on (Admin → Invoices). Hidden by default.
const clientsCanSee = async () => !!(await InvoiceSettings.findById('default', { clientVisible: 1 }).lean())?.clientVisible;
const hiddenFromClient = async (req, res) => {
  if (req.role === 'superadmin' || await clientsCanSee()) return false;
  fail(res, 403, 'INVOICES_HIDDEN', 'Invoices are not available. Contact your administrator for a copy.');
  return true;
};

// GET /api/invoices/visibility → { visible }  (any logged-in user; drives the client menu)
router.get('/visibility', async (_req, res) => res.json({ visible: await clientsCanSee() }));
// PUT /api/invoices/visibility { visible }  (super admin)
router.put('/visibility', requireSuperAdmin, async (req, res) => {
  if (typeof req.body?.visible !== 'boolean') return fail(res, 400, 'BAD_INPUT', 'visible must be true or false');
  await InvoiceSettings.updateOne({ _id: 'default' }, { clientVisible: req.body.visible }, { upsert: true });
  res.json({ visible: req.body.visible });
});

// ----- Client & admin: list -----
// GET /api/invoices?owner=  (clients see only their own)
router.get('/', async (req, res) => {
  if (await hiddenFromClient(req, res)) return;
  const filter = req.role === 'superadmin' ? (req.query.owner ? { owner: String(req.query.owner).toLowerCase() } : {}) : { owner: req.user };
  const items = await Invoice.find(filter).sort({ issuedAt: -1 }).limit(500).lean();
  res.json(items.map(invoiceJSON));
});

// GET /api/invoices/:id/pdf
router.get('/:id/pdf', async (req, res) => {
  if (await hiddenFromClient(req, res)) return;
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'NOT_FOUND', 'Invoice not found');
  const inv = await Invoice.findById(req.params.id).lean();
  if (!inv || (req.role !== 'superadmin' && inv.owner !== req.user)) return fail(res, 404, 'NOT_FOUND', 'Invoice not found');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${inv.number.replace(/\//g, '-')}.pdf"`);
  renderInvoicePdf(inv, res);
});

// ----- Client billing details -----
router.get('/billing/me', async (req, res) => {
  const u = await User.findOne({ username: req.user }).lean();
  res.json(u?.billing || {});
});
router.put('/billing/me', async (req, res) => {
  if (req.role === 'superadmin') return fail(res, 400, 'NOT_CLIENT', 'Use client accounts to edit a client\'s billing details');
  const { party, error } = parseParty(req.body);
  if (error) return fail(res, 400, 'BAD_BILLING', error);
  await User.updateOne({ username: req.user }, { billing: party });
  res.json(party);
});

// ----- Super admin -----
router.put('/billing/:userId', requireSuperAdmin, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.userId)) return fail(res, 404, 'NOT_FOUND', 'User not found');
  const { party, error } = parseParty(req.body);
  if (error) return fail(res, 400, 'BAD_BILLING', error);
  const u = await User.findByIdAndUpdate(req.params.userId, { billing: party }, { new: true });
  if (!u) return fail(res, 404, 'NOT_FOUND', 'User not found');
  res.json(party);
});
router.get('/settings/seller', requireSuperAdmin, async (_req, res) => res.json(await getSettings()));
router.put('/settings/seller', requireSuperAdmin, async (req, res) => {
  const { party, error } = parseParty({ ...req.body, name: req.body?.companyName });
  if (error) return fail(res, 400, 'BAD_SETTINGS', error);
  const rate = Number(req.body?.gstRatePercent);
  if (!Number.isFinite(rate) || rate < 0 || rate > 28) return fail(res, 400, 'BAD_SETTINGS', 'GST rate must be between 0 and 28');
  const prefix = clean(req.body?.prefix, 10).replace(/[^A-Za-z0-9-]/g, '') || 'INV';
  const doc = await InvoiceSettings.findByIdAndUpdate('default', {
    companyName: party.name, address: party.address, gstin: party.gstin, state: party.state, stateCode: party.stateCode,
    email: party.email, phone: party.phone, prefix, gstRatePercent: rate, gstInclusive: req.body?.gstInclusive !== false,
    sac: clean(req.body?.sac, 8) || '998319',
  }, { new: true, upsert: true });
  res.json(doc);
});
// Email status (is SMTP set up?) for the admin screen
router.get('/settings/mail', requireSuperAdmin, (_req, res) => res.json({ configured: mailConfigured(), from: mailFrom() }));

// POST /api/invoices/:id/email { to, cc?, message? } — sends the PDF as an attachment
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const emailList = (v) => String(v || '').split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean);
router.post('/:id/email', requireSuperAdmin, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'NOT_FOUND', 'Invoice not found');
  const inv = await Invoice.findById(req.params.id);
  if (!inv) return fail(res, 404, 'NOT_FOUND', 'Invoice not found');
  const to = emailList(req.body?.to);
  const cc = emailList(req.body?.cc);
  if (!to.length) return fail(res, 400, 'MISSING_EMAIL', 'Enter at least one email address');
  const bad = [...to, ...cc].find((e) => !EMAIL_RE.test(e));
  if (bad) return fail(res, 400, 'BAD_EMAIL', `"${bad}" is not a valid email address`);
  if (to.length + cc.length > 5) return fail(res, 400, 'TOO_MANY', 'Send to at most 5 addresses at a time');
  if (!mailConfigured()) return fail(res, 400, 'MAIL_NOT_CONFIGURED', 'Email is not set up yet. Add the SMTP settings (SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM) on the server.');

  const seller = inv.seller?.name || 'Verifitech';
  const total = `₹${(inv.totalPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
  const date = new Date(inv.issuedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const note = String(req.body?.message || '').trim().slice(0, 1000);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lines = [
    `Dear ${inv.buyer?.name || 'Customer'},`,
    '',
    note || `Please find attached invoice ${inv.number} dated ${date} for ${total}.`,
    '',
    `Invoice: ${inv.number}`, `Date: ${date}`, `Amount: ${total}`,
    '',
    'Thank you,', seller,
  ];
  try {
    const pdf = await invoicePdfBuffer(inv.toObject());
    await sendMail({
      to: to.join(', '), cc: cc.length ? cc.join(', ') : undefined,
      subject: `Invoice ${inv.number} from ${seller}`,
      text: lines.join('\n'),
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#102a2a">${lines.map((l) => (l ? esc(l) : '&nbsp;')).join('<br>')}</div>`,
      attachments: [{ filename: `${inv.number.replace(/\//g, '-')}.pdf`, content: pdf, contentType: 'application/pdf' }],
    });
  } catch (e) {
    console.error('[invoice email]', e.message);
    return fail(res, 502, e.code === 'MAIL_NOT_CONFIGURED' ? 'MAIL_NOT_CONFIGURED' : 'MAIL_FAILED', e.code === 'MAIL_NOT_CONFIGURED' ? e.message : `The email could not be sent: ${e.message}`);
  }
  inv.emailLog.push({ to: to.join(', '), cc: cc.join(', ') || undefined, at: new Date(), by: req.user });
  await inv.save();
  res.json({ ok: true, invoice: invoiceJSON(inv.toObject()) });
});

router.post('/backfill', requireSuperAdmin, async (_req, res) => res.json({ created: await backfillInvoices() }));

export default router;
