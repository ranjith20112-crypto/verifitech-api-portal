import './env.js'; // must stay first: loads server/.env before other modules read process.env
import { zohoWebhook } from './routes/zohoWebhook.js';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import Layer from 'express/lib/router/layer.js';
import cors from 'cors';
import mongoose from 'mongoose';
import { InvoiceSettings } from './models/Invoice.js';
import rateLimit from 'express-rate-limit';
import panRoutes from './routes/pan.js';
import aadhaarRoutes from './routes/aadhaar.js';
import verificationRoutes from './routes/verifications.js';
import usersRoutes from './routes/users.js';
import keysRoutes from './routes/keys.js';
import walletRoutes from './routes/wallet.js';
import adminKeysRoutes from './routes/adminKeys.js';
import adminWalletRequestRoutes from './routes/adminWalletRequests.js';
import adminStatsRoutes from './routes/adminStats.js';
import adminApiSettingsRoutes from './routes/adminApiSettings.js';
import pushRoutes from './routes/push.js';
import { statusRouter, adminStatusRouter } from './routes/serviceStatus.js';
import invoiceRoutes from './routes/invoices.js';
import statementRoutes from './routes/statements.js';
import aadhaarPanRoutes from './routes/aadhaarPan.js';
import sanctionsRoutes from './routes/sanctions.js';
import cibilRoutes from './routes/cibil.js';
import gstRoutes from './routes/gst.js';
import bankRoutes from './routes/bank.js';
import dlRoutes from './routes/dl.js';
import voterRoutes from './routes/voter.js';
import passportRoutes from './routes/passport.js';
import aadhaarValidationRoutes from './routes/aadhaarValidation.js';
import { courtSearchRouter, legalCheckRouter } from './routes/legal.js';
import publicApi, { sandboxRouter } from './routes/publicApi.js';
import { authRouter, requireAuth, requireClient, requireSuperAdmin, requireService, requireOwner } from './auth.js';
import { ownerSubUsers } from './routes/subUsers.js';
import { forgotPassword, adminPasswordRequests, ownerPasswordRequests } from './routes/passwordRequests.js';
import { publicBase } from './services/sandbox.js';

const app = express();
app.set('trust proxy', 1);
// Zoho Payments webhook: needs the raw body to check the signature, so it comes before the JSON parser
app.post('/api/webhooks/zoho-payments', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }), express.raw({ type: '*/*', limit: '200kb' }), zohoWebhook);
app.use(express.json({ limit: '50kb' }));

// Copy-pasted URLs often end in an invisible space/newline (/v1/cibil/report%20): strip it so the route still matches
app.use((req, _res, next) => {
  const q = req.url.indexOf('?');
  const path = q < 0 ? req.url : req.url.slice(0, q);
  const clean = path.replace(/(?:%20|%0A|%0D|%09|\s)+$/i, '');
  if (clean !== path) req.url = clean + (q < 0 ? '' : req.url.slice(q));
  next();
});

// Public developer API: server-to-server, authenticated by API key (no browser CORS)
app.use('/v1/sandbox', sandboxRouter);
app.use('/v1', publicApi);

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));

const limiter = (limit) => rateLimit({ windowMs: 60_000, limit, standardHeaders: true, legacyHeaders: false });

app.get('/api/health', (req, res) => res.json({
  ok: true,
  db: mongoose.connection.readyState === 1,
  mode: String(process.env.APISATHI_KEY || '').startsWith('live_') ? 'live' : 'test',
  apiBase: publicBase(req),
}));
// Public: company details shown on the Terms and Privacy pages (from the invoice seller settings; no login needed)
app.get('/api/legal', limiter(60), async (_req, res) => {
  const s = await InvoiceSettings.findById('default').lean().catch(() => null);
  res.json({
    companyName: s?.companyName || 'Verifitech',
    address: s?.address || null,
    state: s?.state || null,
    email: s?.email || null,
    phone: s?.phone || null,
    website: process.env.CLIENT_URL || null,
  });
});
app.post('/api/auth/forgot-password', limiter(5), forgotPassword); // client → super admin, sub user → their account owner
app.use('/api/auth', limiter(20), authRouter); // 2 requests per login (challenge + login) → 10 logins/min

// Paid calls need login
app.use('/api/pan', requireClient, requireService('PAN'), limiter(30), panRoutes);
app.use('/api/aadhaar/init', requireClient, requireService('AADHAAR'), limiter(30));
app.use('/api/aadhaar-pan', requireClient, requireService('AADHAAR_PAN'), limiter(30), aadhaarPanRoutes);
app.use('/api/sanctions', requireClient, requireService('SANCTIONS'), limiter(30), sanctionsRoutes);
app.use('/api/court-search', requireClient, requireService('COURT_SEARCH'), limiter(30), courtSearchRouter);
app.use('/api/legal-check', requireClient, requireService('LEGAL_CHECK'), limiter(60), legalCheckRouter);
app.use('/api/cibil', requireClient, requireService('CIBIL'), limiter(10), cibilRoutes);
app.use('/api/gst', requireClient, requireService('GST'), limiter(30), gstRoutes);
app.use('/api/bank', requireClient, requireService('BANK'), limiter(30), bankRoutes);
app.use('/api/dl', requireClient, requireService('DL'), limiter(30), dlRoutes);
app.use('/api/voter', requireClient, requireService('VOTER'), limiter(30), voterRoutes);
app.use('/api/passport', requireClient, requireService('PASSPORT'), limiter(30), passportRoutes);
app.use('/api/aadhaar-validation', requireClient, requireService('AADHAAR_VAL'), limiter(30), aadhaarValidationRoutes);
// /api/aadhaar/fetch is public so the customer's return page works; it only returns details to logged-in users
app.use('/api/aadhaar/fetch', limiter(40));
app.use('/api/aadhaar', aadhaarRoutes);
app.use('/api/verifications', requireAuth, verificationRoutes); // clients see their own; the super admin sees all (filter by ?owner=)
app.use('/api/users', requireSuperAdmin, usersRoutes);
app.use('/api/admin/keys', requireSuperAdmin, adminKeysRoutes);
app.use('/api/admin/wallet-requests', requireSuperAdmin, adminWalletRequestRoutes);
app.use('/api/admin/stats', requireSuperAdmin, adminStatsRoutes);
app.use('/api/admin/api-settings', requireSuperAdmin, adminApiSettingsRoutes);
app.use('/api/admin/service-status', requireSuperAdmin, adminStatusRouter);
app.use('/api/admin/password-requests', requireSuperAdmin, adminPasswordRequests);
app.use('/api/status', requireAuth, limiter(60), statusRouter); // announcement + service status shown in the portal
app.use('/api/invoices', requireAuth, invoiceRoutes);
app.use('/api/statements', requireAuth, statementRoutes); // usage statements: the super admin creates them, clients see their own
app.use('/api/push', requireAuth, limiter(30), pushRoutes);
app.use('/api/keys', requireClient, keysRoutes);
app.use('/api/sub-users', requireOwner, limiter(60), ownerSubUsers);
app.use('/api/password-requests', requireOwner, limiter(60), ownerPasswordRequests); // sub users' forgot-password requests // client owner manages their sub users
app.use('/api/wallet', requireClient, limiter(30), walletRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown API endpoint' } }));

// Production: serve the built React app (client/dist) from this same server
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(path.join(clientDist, 'index.html'))) {
  app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
  // Any other GET (e.g. /login, /kyc-done, /docs) → the React app handles the route
  app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  console.log('Serving web app from', clientDist);
}

// Express 4 ignores errors thrown inside async handlers (the request hangs or the process crashes).
// Send them to the error handler below instead, so the caller gets a clean 500.
const handle = Layer.prototype.handle_request;
Layer.prototype.handle_request = function asyncSafe(req, res, next) {
  if (this.handle.length > 3) return handle.call(this, req, res, next); // error middleware
  try {
    const r = this.handle(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) { next(e); }
};

// Safety net: an error in an async route must never take the whole server down
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON' } });
  }
  console.error(err);
  res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Something went wrong' } });
});

// Refuse to run online with unsafe settings
if (process.env.NODE_ENV === 'production') {
  const problems = [];
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) problems.push('JWT_SECRET must be set (32+ random characters)');
  // Explain exactly why ADMIN_PASSWORD is rejected (never prints the value itself)
  const pw = process.env.ADMIN_PASSWORD;
  if (pw === undefined) {
    const similar = Object.keys(process.env).filter((k) => /admin|pass/i.test(k) && k !== 'ADMIN_USER');
    problems.push('ADMIN_PASSWORD is not set at all' + (similar.length ? ` (found similar variable name(s): ${similar.join(', ')} — the key must be exactly ADMIN_PASSWORD)` : ' (add a variable with key exactly ADMIN_PASSWORD)'));
  } else if (pw.trim() !== pw) {
    problems.push(`ADMIN_PASSWORD has spaces/newlines at the start or end — remove them (length with spaces: ${pw.length})`);
  } else if (pw === 'admin123') {
    problems.push('ADMIN_PASSWORD is still "admin123" — choose a different password');
  } else if (pw.length < 10) {
    problems.push(`ADMIN_PASSWORD is only ${pw.length} characters — it needs at least 10`);
  }
  if (!process.env.MONGO_URI || /127\.0\.0\.1|localhost/.test(process.env.MONGO_URI)) problems.push('MONGO_URI must point to a hosted database such as MongoDB Atlas');
  if (!process.env.APISATHI_KEY) problems.push('APISATHI_KEY must be set');
  if (problems.length) {
    console.error('Refusing to start in production:\n - ' + problems.join('\n - '));
    process.exit(1);
  }
}

const PORT = process.env.PORT || 5000;
mongoose
  .connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/kyc_app')
  .then(() => app.listen(PORT, () => console.log(`API running on port ${PORT}`)))
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  });
