import { Router } from 'express';
import mongoose from 'mongoose';
import User, { customPriceOf, SERVICES } from '../models/User.js';
import Verification from '../models/Verification.js';
import ApiKey from '../models/ApiKey.js';
import { hashPassword } from '../auth.js';
import WalletTxn from '../models/WalletTxn.js';
import WalletRequest from '../models/WalletRequest.js';
import { adjustWallet, toRupees, txnJSON, prices, defaultPrices } from '../services/wallet.js';
import { createInvoiceForTopup } from '../services/invoice.js';

import { rateLimitFor, defaultRateLimit, parseRateLimit } from '../services/rateLimit.js';
import SubUser from '../models/SubUser.js';
import { adminSubUsers } from './subUsers.js';

const router = Router();

// /api/users/:id/sub-users — the super admin manages a client's sub users
router.use('/:id/sub-users', adminSubUsers);
const USER_RE = /^[a-z0-9._-]{3,30}$/;
const pwError = (p) => (typeof p !== 'string' || p.length < 6 ? 'Password must be at least 6 characters' : null);
const fail = (res, code, message, status = 400) => res.status(status).json({ error: { code, message } });

// GET /api/users
router.get('/', async (_req, res) => {
  const users = await User.find().sort({ createdAt: -1 });
  // Live checks per client, split by type (PAN, AADHAAR, AADHAAR_PAN, SANCTIONS)
  const counts = await Verification.aggregate([{ $group: { _id: { owner: '$createdBy', type: '$type' }, n: { $sum: 1 } } }]);
  const byUser = {};
  for (const c of counts) {
    const u = byUser[c._id.owner] ||= { total: 0, PAN: 0, AADHAAR: 0, AADHAAR_PAN: 0, SANCTIONS: 0, CIBIL: 0, CIBIL_PDF: 0, GST: 0, BANK: 0, DL: 0, VOTER: 0, PASSPORT: 0, AADHAAR_VAL: 0, COURT_SEARCH: 0, COURT_CASE: 0, LEGAL_CHECK: 0 };
    u[c._id.type] = (u[c._id.type] || 0) + c.n;
    u.total += c.n;
  }
  const keyCounts = await ApiKey.aggregate([
    { $match: { revokedAt: null } },
    { $group: { _id: { owner: '$owner', mode: '$mode' }, n: { $sum: 1 } } },
  ]);
  const keys = {};
  for (const k of keyCounts) (keys[k._id.owner] ||= { test: 0, live: 0 })[k._id.mode] = k.n;
  const subCounts = await SubUser.aggregate([{ $group: { _id: '$owner', n: { $sum: 1 } } }]);
  const subs = Object.fromEntries(subCounts.map((c) => [c._id, c.n]));
  const defLimit = await defaultRateLimit();
  res.json(users.map((u) => ({ ...u.toJSON(), rateLimit: { custom: u.rateLimitPerMin ?? null, effective: u.rateLimitPerMin || defLimit }, prices: prices(u), verifications: byUser[u.username]?.total || 0, checks: byUser[u.username] || { total: 0, PAN: 0, AADHAAR: 0, AADHAAR_PAN: 0, SANCTIONS: 0, CIBIL: 0, CIBIL_PDF: 0, GST: 0, BANK: 0, DL: 0, VOTER: 0, PASSPORT: 0, AADHAAR_VAL: 0, COURT_SEARCH: 0, COURT_CASE: 0, LEGAL_CHECK: 0 }, keys: keys[u.username] || { test: 0, live: 0 }, subUserCount: subs[u.username] || 0 })));
});

// POST /api/users { username, password, name, address? }
router.post('/', async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const { password } = req.body || {};
  const name = String(req.body?.name || '').trim().slice(0, 60);
  const address = String(req.body?.address || '').trim().slice(0, 300);
  if (name.length < 2) return fail(res, 'MISSING_NAME', 'Client name is required');
  if (!USER_RE.test(username)) return fail(res, 'BAD_USERNAME', 'Username: 3–30 characters, letters, numbers, . _ - only');
  if (username === String(process.env.ADMIN_USER || '').toLowerCase()) return fail(res, 'TAKEN', 'That username is reserved');
  const pe = pwError(password); if (pe) return fail(res, 'BAD_PASSWORD', pe);
  if (await User.exists({ username }) || await SubUser.exists({ username })) return fail(res, 'TAKEN', 'That username already exists', 409);
  const user = await User.create({ username, name, passwordHash: await hashPassword(password), createdBy: req.user, liveEnabled: false, ...(address && { billing: { address } }) });
  res.status(201).json(user.toJSON());
});

// PATCH /api/users/:id { password?, active?, name?, liveEnabled?, walletVisible?, address?, disabledProducts?, subUsersEnabled?, subUserLimit? }
router.patch('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'User not found', 404);
  const user = await User.findById(req.params.id);
  if (!user) return fail(res, 'NOT_FOUND', 'User not found', 404);
  const { password, active, name, liveEnabled, walletVisible, address, disabledProducts, subUsersEnabled, subUserLimit } = req.body || {};
  if (typeof subUsersEnabled === 'boolean') user.subUsersEnabled = subUsersEnabled;
  if (subUserLimit !== undefined) {
    const n = Number(subUserLimit);
    if (!Number.isInteger(n) || n < 1 || n > 100) return fail(res, 'BAD_LIMIT', 'Sub user limit must be a whole number from 1 to 100');
    user.subUserLimit = n;
  }
  if (disabledProducts !== undefined) {
    if (!Array.isArray(disabledProducts) || disabledProducts.some((p) => !SERVICES.includes(p))) return fail(res, 'BAD_SERVICES', `disabledProducts must be a list of: ${SERVICES.join(', ')}`);
    user.disabledProducts = [...new Set(disabledProducts)];
  }
  if (typeof walletVisible === 'boolean') user.walletVisible = walletVisible;
  if (typeof address === 'string') user.set('billing.address', address.trim().slice(0, 300));
  if (typeof liveEnabled === 'boolean') {
    if (liveEnabled && !(user.walletPaise > 0)) return fail(res, 'NO_FUNDS', 'Add funds to this client\'s wallet before enabling Live mode');
    user.liveEnabled = liveEnabled;
    if (liveEnabled && !user.liveSince) user.liveSince = new Date();
  }
  if (password !== undefined) {
    const pe = pwError(password); if (pe) return fail(res, 'BAD_PASSWORD', pe);
    user.passwordHash = await hashPassword(password);
  }
  if (typeof active === 'boolean') user.active = active;
  if (typeof name === 'string') user.name = name.trim().slice(0, 60);
  await user.save();
  res.json(user.toJSON());
});

// GET /api/users/:id/wallet — balance + recent transactions
router.get('/:id/wallet', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'User not found', 404);
  const user = await User.findById(req.params.id).lean();
  if (!user) return fail(res, 'NOT_FOUND', 'User not found', 404);
  const txns = await WalletTxn.find({ owner: user.username }).sort({ createdAt: -1 }).limit(100).lean();
  res.json({
    username: user.username, balance: toRupees(user.walletPaise || 0), liveEnabled: user.liveEnabled !== false, walletVisible: user.walletVisible === true,
    prices: prices(user), defaultPrices: defaultPrices(),
    customPrice: customPriceOf(user),
    rateLimit: { custom: user.rateLimitPerMin ?? null, effective: await rateLimitFor(user), default: await defaultRateLimit() },
    txns: txns.map(txnJSON),
  });
});

// POST /api/users/:id/wallet { type: 'credit'|'debit', amount (₹), note? }
router.post('/:id/wallet', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'User not found', 404);
  const user = await User.findById(req.params.id).lean();
  if (!user) return fail(res, 'NOT_FOUND', 'User not found', 404);
  const type = req.body?.type === 'debit' ? 'debit' : 'credit';
  const amount = Number(req.body?.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000 || Math.round(amount * 100) !== Math.round(amount * 100 * 1e6) / 1e6) {
    return fail(res, 'BAD_AMOUNT', 'Enter an amount between ₹0.01 and ₹10,00,000 (max 2 decimals)');
  }
  const note = String(req.body?.note || '').trim().slice(0, 120);
  const r = await adjustWallet(user.username, type, Math.round(amount * 100), note, req.user);
  if (!r) return fail(res, 'INSUFFICIENT', `Cannot deduct more than the current balance (₹${toRupees(user.walletPaise || 0).toFixed(2)})`);
  let invoice = null; let closedRequests = 0;
  if (type === 'credit') {
    try { invoice = await createInvoiceForTopup(r.txn); } catch (e) { console.error('[invoice] create failed:', e.message); }
    // Funds added: close the client's open recharge request, if any
    closedRequests = (await WalletRequest.updateMany({ owner: user.username, status: 'pending' }, {
      status: 'approved', amountPaise: r.txn.amountPaise, txnId: r.txn._id, invoiceId: invoice?._id,
      reviewedBy: req.user, reviewedAt: new Date(), reference: note || undefined,
    })).modifiedCount;
  }
  res.json({ balance: toRupees(r.user.walletPaise), txn: txnJSON(r.txn), invoice: invoice && { _id: invoice._id, number: invoice.number }, switchedToLive: !!r.switchedToLive, closedRequests });
});

// PUT /api/users/:id/rate-limit { perMin }  — API requests per minute per key; null/empty = use the default
router.put('/:id/rate-limit', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'User not found', 404);
  const { value, error } = parseRateLimit(req.body?.perMin, { allowNull: true });
  if (error) return fail(res, 'BAD_RATE_LIMIT', error);
  const user = await User.findByIdAndUpdate(req.params.id, { rateLimitPerMin: value }, { new: true }).lean();
  if (!user) return fail(res, 'NOT_FOUND', 'User not found', 404);
  res.json({ custom: user.rateLimitPerMin ?? null, effective: await rateLimitFor(user), default: await defaultRateLimit() });
});

// PUT /api/users/:id/pricing { PAN, AADHAAR, AADHAAR_PAN, SANCTIONS, CIBIL, CIBIL_PDF, GST, BANK, BANK_BULK, DL, VOTER, PASSPORT, AADHAAR_VAL, COURT_SEARCH, COURT_CASE, LEGAL_CHECK } — custom ₹ per check; null/empty = default. A product left out keeps its current price.
router.put('/:id/pricing', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'User not found', 404);
  const user = await User.findById(req.params.id);
  if (!user) return fail(res, 'NOT_FOUND', 'User not found', 404);
  const parse = (v) => {
    if (v === null || v === '' || v === undefined) return { value: null };
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 10000 || !/^\d+(\.\d{1,2})?$/.test(String(v).trim())) return { error: true };
    return { value: Math.round(n * 100) };
  };
  const FIELDS = { PAN: 'pricePanPaise', AADHAAR: 'priceAadhaarPaise', AADHAAR_PAN: 'priceAadhaarPanPaise', SANCTIONS: 'priceSanctionsPaise', CIBIL: 'priceCibilPaise', CIBIL_PDF: 'priceCibilPdfPaise', GST: 'priceGstPaise', BANK: 'priceBankPaise', BANK_BULK: 'priceBankBulkPaise', DL: 'priceDlPaise', VOTER: 'priceVoterPaise', PASSPORT: 'pricePassportPaise', AADHAAR_VAL: 'priceAadhaarValPaise', COURT_SEARCH: 'priceCourtSearchPaise', COURT_CASE: 'priceCourtCasePaise', LEGAL_CHECK: 'priceLegalCheckPaise' };
  const updates = {};
  for (const [product, field] of Object.entries(FIELDS)) {
    if (!(product in (req.body || {}))) continue;
    const p = parse(req.body[product]);
    if (p.error) return fail(res, 'BAD_PRICE', 'Price must be between ₹0 and ₹10,000 with at most 2 decimals');
    updates[field] = p.value;
  }
  Object.assign(user, updates);
  await user.save();
  res.json({ prices: prices(user), customPrice: user.toJSON().customPrice });
});

// DELETE /api/users/:id  (their verification history is kept)
router.delete('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 'NOT_FOUND', 'User not found', 404);
  const user = await User.findByIdAndDelete(req.params.id);
  if (!user) return fail(res, 'NOT_FOUND', 'User not found', 404);
  await ApiKey.updateMany({ owner: user.username, revokedAt: null }, { revokedAt: new Date() });
  await SubUser.deleteMany({ owner: user.username }); // their logins go with the account
  await WalletRequest.updateMany({ owner: user.username, status: 'pending' }, { status: 'rejected', reason: 'Client account deleted', reviewedBy: req.user, reviewedAt: new Date() });
  res.json({ ok: true });
});

export default router;
