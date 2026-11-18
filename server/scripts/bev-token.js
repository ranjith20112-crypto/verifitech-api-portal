// Prints a BharatEVerify JWT (valid 5 minutes) and a sample curl, to test or share with the vendor.
// Usage (from server/): node scripts/bev-token.js
import '../src/env.js';
import { randomInt } from 'node:crypto';
import jwt from 'jsonwebtoken';

const { BEV_PARTNER_ID: partnerId, BEV_JWT_KEY: key } = process.env;
const base = (process.env.BEV_BASE_URL || 'https://uat-api.bharateverify.com').replace(/\/+$/, '');
if (!partnerId || !key) { console.error('Set BEV_PARTNER_ID and BEV_JWT_KEY in server/.env'); process.exit(1); }

const payload = { timestamp: Math.floor(Date.now() / 1000), partnerId, reqid: String(randomInt(1, 2 ** 31)) };
const token = jwt.sign(payload, key, { algorithm: 'HS256', noTimestamp: true });

console.log('Header :', JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
console.log('Payload:', JSON.stringify(payload));
console.log('Signed with BEV_JWT_KEY using HS256\n');
console.log('jwt-token:', token, '\n');
console.log(`curl -X POST "${base}/api/v4/cibil-report-download" \\
  -H "jwt-token: ${token}" \\
  -H "User-Agent: ${partnerId}" \\
  -H "Accept: application/json" \\
  -H "Content-Type: application/json" \\
  -d '{"fullname":"Jitender kumar","pan":"EKRPR1234F","gender":"male","mobile":"9988776655"}'`);
