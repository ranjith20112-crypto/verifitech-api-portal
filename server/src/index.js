import './env.js'; // must stay first: loads server/.env before other modules read process.env
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import panRoutes from './routes/pan.js';
import aadhaarRoutes from './routes/aadhaar.js';
import verificationRoutes from './routes/verifications.js';
import usersRoutes from './routes/users.js';
import keysRoutes from './routes/keys.js';
import walletRoutes from './routes/wallet.js';
import adminKeysRoutes from './routes/adminKeys.js';
import adminWalletRequestRoutes from './routes/adminWalletRequests.js';
import adminPaymentSettingsRoutes from './routes/adminPaymentSettings.js';
import adminStatsRoutes from './routes/adminStats.js';
import adminApiSettingsRoutes from './routes/adminApiSettings.js';
import pushRoutes from './routes/push.js';
import razorpayWebhook from './routes/razorpayWebhook.js';
import invoiceRoutes from './routes/invoices.js';
import aadhaarPanRoutes from './routes/aadhaarPan.js';
import sanctionsRoutes from './routes/sanctions.js';
import publicApi, { sandboxRouter } from './routes/publicApi.js';
import { authRouter, requireAuth, requireClient, requireSuperAdmin } from './auth.js';
import { publicBase } from './services/sandbox.js';

const app = express();
app.set('trust proxy', 1);
// Razorpay webhook needs the raw body to check its signature, so it comes before express.json()
app.use('/api/razorpay/webhook', razorpayWebhook);
app.use(express.json({ limit: '50kb' }));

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
app.use('/api/auth', limiter(20), authRouter); // 2 requests per login (challenge + login) → 10 logins/min

// Paid calls need login
app.use('/api/pan', requireClient, limiter(30), panRoutes);
app.use('/api/aadhaar/init', requireClient, limiter(30));
app.use('/api/aadhaar-pan', requireClient, limiter(30), aadhaarPanRoutes);
app.use('/api/sanctions', requireClient, limiter(30), sanctionsRoutes);
// /api/aadhaar/fetch is public so the customer's return page works; it only returns details to logged-in users
app.use('/api/aadhaar/fetch', limiter(40));
app.use('/api/aadhaar', aadhaarRoutes);
app.use('/api/verifications', requireAuth, verificationRoutes); // clients see their own; the super admin sees all (filter by ?owner=)
app.use('/api/users', requireSuperAdmin, usersRoutes);
app.use('/api/admin/keys', requireSuperAdmin, adminKeysRoutes);
app.use('/api/admin/wallet-requests', requireSuperAdmin, adminWalletRequestRoutes);
app.use('/api/admin/payment-settings', requireSuperAdmin, adminPaymentSettingsRoutes);
app.use('/api/admin/stats', requireSuperAdmin, adminStatsRoutes);
app.use('/api/admin/api-settings', requireSuperAdmin, adminApiSettingsRoutes);
app.use('/api/invoices', requireAuth, invoiceRoutes);
app.use('/api/push', requireAuth, limiter(30), pushRoutes);
app.use('/api/keys', requireClient, keysRoutes);
app.use('/api/wallet/razorpay', requireClient, limiter(20));
app.use('/api/wallet', requireClient, walletRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown API endpoint' } }));

// Production: serve the built React app (client/dist) from this same server
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(path.join(clientDist, 'index.html'))) {
  app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
  // Any other GET (e.g. /login, /kyc-done, /docs) → the React app handles the route
  app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  console.log('Serving web app from', clientDist);
}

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
