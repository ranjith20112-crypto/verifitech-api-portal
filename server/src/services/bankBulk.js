// Bulk bank account verification (Eko bulk penny drop: https://eps.eko.in/docs/bulk-bank-account-verification).
// Live: every row is charged up front. Valid and invalid results are both completed checks and stay charged;
// only rows that fail (server, Eko or bank error, or no answer within 24 hours) are refunded.
// Test: every row is answered from the sandbox list at once and nothing is charged.
import BankBulk from '../models/BankBulk.js';
import User from '../models/User.js';
import Verification from '../models/Verification.js';
import WalletTxn from '../models/WalletTxn.js';
import { callEko } from '../eko.js';
import { chargeAmount, refundAmount, pricePaise } from './wallet.js';
import { validateBank, bankResult, bankSyncCheck } from './kyc.js';
import { sandboxBank, DUMMY_BANK_ACCOUNTS } from './sandbox.js';
import { lookupIfsc, withBranch } from './ifsc.js';

const SUBMIT_PATH = () => process.env.EKO_BANK_BULK_PATH || '/v3/tools/kyc/bank-account/bulk';
const STATUS_PATH = () => process.env.EKO_BANK_BULK_STATUS_PATH || '/v3/tools/kyc/bank-account/bulk/status';
export const BULK_MAX = () => Math.max(1, Number(process.env.BANK_BULK_MAX) || 100);
const POLL_EVERY_MS = 5000;
const RETRIES_PER_POLL = 5; // rejected rows re-checked through the single route per poll (each can take up to 30 s)
const GIVE_UP_AFTER_MS = 24 * 3600 * 1000; // rows still pending after a day are marked failed and refunded

const text = (v) => (v == null || v === '' ? null : String(v).trim() || null);
const err = (status, code, message, extra) => ({ status, body: { error: { code, message, ...extra } } });

/** Checks every row; returns { inputs } or an error listing the bad rows (row numbers start at 1). */
export function validateRows(rows) {
  if (!Array.isArray(rows) || !rows.length) return { error: err(400, 'NO_ROWS', 'Upload at least one row (account_number, ifsc, name)') };
  if (rows.length > BULK_MAX()) return { error: err(400, 'TOO_MANY_ROWS', `A bulk upload can have at most ${BULK_MAX()} rows; this one has ${rows.length}. Split it into smaller files.`) };
  const inputs = [];
  const bad = [];
  const seen = new Set();
  const firstRow = new Map(); // account|ifsc → first row number, to refuse repeats
  rows.forEach((r, i) => {
    const { input, error } = validateBank(r || {});
    if (error) { bad.push({ row: i + 1, code: error.body.error.code, message: error.body.error.message }); return; }
    // The same account twice in one file would send two ₹1 penny drops (and repeats get accounts flagged by the bank)
    const key = `${input.account}|${input.ifsc}`;
    if (firstRow.has(key)) {
      bad.push({ row: i + 1, code: 'DUPLICATE_ROW', message: `Same account and IFSC as row ${firstRow.get(key)} (${input.account}, ${input.ifsc}). Remove the duplicate.` });
      return;
    }
    firstRow.set(key, i + 1);
    // Optional developer reference per row (API), echoed back so they can match results to their own records
    const ref = r.reference_id == null || r.reference_id === '' ? null : String(r.reference_id).trim();
    if (ref != null && (!/^[A-Za-z0-9._:\/-]{1,40}$/.test(ref) || seen.has(ref))) {
      bad.push({ row: i + 1, code: 'INVALID_REFERENCE_ID', message: seen.has(ref) ? `reference_id "${ref}" is used twice` : 'reference_id must be 1 to 40 letters, digits or . _ : / -' });
      return;
    }
    if (ref != null) seen.add(ref);
    inputs.push({ ...input, ...(ref != null && { clientRef: ref }) });
  });
  if (bad.length) return { error: err(400, 'INVALID_ROWS', `${bad.length} row(s) have mistakes. Fix them and upload again.`, { rows: bad.slice(0, 50) }) };
  return { inputs };
}

const rowOut = (r, i) => {
  // The bank's own reference is renamed so it never clashes with the developer's reference_id
  const { reference_id: bankRef, ...result } = r.result || {};
  return {
    row: i + 1, ...(r.clientRef && { reference_id: r.clientRef }),
    account_number: r.account, ifsc: r.ifsc, name_entered: r.name || null, status: r.status,
    ...result, ...(bankRef != null && { bank_reference_id: bankRef }),
  };
};

/** What the portal sees for a bulk upload. */
export function bulkView(job) {
  const rows = job.rows.map(rowOut);
  const count = (s) => job.rows.filter((r) => r.status === s).length;
  return {
    id: String(job._id),
    mode: job.mode,
    source: job.source || 'portal',
    file_name: job.fileName || null,
    status: job.status,
    error: job.error?.code ? job.error : null,
    created_at: job.createdAt,
    total: rows.length,
    pending: count('PENDING'),
    valid: count('VERIFIED'),
    invalid: count('NOT_VERIFIED'),
    failed: count('FAILED'),
    ...(job.mode === 'live' && {
      price_per_account: (job.unitPaise || 0) / 100,
      amount_charged: (job.chargedPaise || 0) / 100,
      amount_refunded: (job.refundedPaise || 0) / 100,
    }),
    rows,
  };
}

// ---------- Test mode ----------
export async function submitBulkTest(inputs, { createdBy, fileName, source = 'portal', apiKeyId }) {
  const rows = inputs.map((input, i) => {
    const { data } = sandboxBank({ account_number: input.account, ifsc: input.ifsc, name: input.name });
    const { account_number: _a, ifsc: _i, name_entered: _n, ...result } = data;
    return { ref: String(i + 1), clientRef: input.clientRef, account: input.account, ifsc: input.ifsc, name: input.name, status: data.valid ? 'VERIFIED' : 'NOT_VERIFIED', result };
  });
  const job = await BankBulk.create({ createdBy, mode: 'test', fileName, source, apiKeyId, status: 'COMPLETED', rows });
  return { status: 200, body: bulkView(job) };
}

// ---------- Live mode ----------
export async function submitBulkLive(inputs, { createdBy, fileName, source = 'portal', apiKeyId }) {
  const testRow = inputs.findIndex((x) => x.account in DUMMY_BANK_ACCOUNTS);
  if (testRow >= 0) return err(400, 'TEST_DATA_ON_LIVE', `Row ${testRow + 1} uses the test account ${inputs[testRow].account}. Live mode checks real accounts only, so nothing was charged. Remove the test rows and upload again.`);

  // IFSCs that do not exist would still pass the penny drop (IMPS routes on the bank code only): refuse the file first
  const codes = [...new Set(inputs.map((x) => x.ifsc))];
  const looked = new Map(await Promise.all(codes.map(async (c) => [c, await lookupIfsc(c)])));
  const badIfsc = inputs.map((x, i) => ({ row: i + 1, ifsc: x.ifsc })).filter((x) => looked.get(x.ifsc)?.found === false);
  if (badIfsc.length) {
    return err(400, 'INVALID_ROWS', `${badIfsc.length} row(s) have an IFSC that does not exist in the RBI IFSC list. Fix them and upload again; nothing was charged.`,
      { rows: badIfsc.slice(0, 50).map((x) => ({ row: x.row, code: 'IFSC_NOT_FOUND', message: `IFSC ${x.ifsc} does not exist` })) });
  }

  // One charge for the whole file: bulk price per account × number of accounts (e.g. ₹5 × 6 = ₹30)
  const client = await User.findOne({ username: createdBy }).lean();
  const unit = pricePaise('BANK_BULK', client);
  const total = unit * inputs.length;
  const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const charge = await chargeAmount(createdBy, 'BANK_BULK', total,
    `Bulk bank verification${fileName ? ` (${fileName})` : ''}: ${inputs.length} account${inputs.length === 1 ? '' : 's'} × ${rupees(unit)} = ${rupees(total)}`);
  if (charge.error) return charge.error;

  const job = await BankBulk.create({ createdBy, mode: 'live', fileName, source, apiKeyId, rows: [], unitPaise: unit, chargedPaise: total, chargeTxnId: charge.txn?._id });
  const records = await Verification.insertMany(inputs.map((input) => ({
    type: 'BANK', status: 'PENDING', reference: `${input.account} · ${input.ifsc}`, inputName: input.name,
    createdBy, source, ...(apiKeyId && { apiKeyId }), bulkId: job._id, chargedPaise: unit,
  })));
  const rows = inputs.map((input, i) => ({ ref: String(i + 1), clientRef: input.clientRef, account: input.account, ifsc: input.ifsc, name: input.name, verificationId: records[i]._id }));

  const entries = rows.map((r) => ({ reference_id: r.ref, bank_account: r.account, ifsc: r.ifsc }));
  const { ok, status, data } = await callEko(SUBMIT_PATH(), { entries });

  const ref = data?.data?.bulk_reference_id;
  if (!ok || ref == null) {
    // Eko warns that a timed-out bulk call may still have gone through; we refund anyway and log it for reconciliation.
    if (status === 504) console.warn(`[bank-bulk] submit timed out for job ${job._id}: check the Eko dashboard before re-sending`);
    const e = {
      code: status === 502 && [2483, 2484, 2485, 2486, 2487].includes(data?.status) ? 'PROVIDER_AUTH' : status === 504 ? 'TIMEOUT' : status >= 500 ? 'PROVIDER_ERROR' : 'BANK_BULK_FAILED',
      message: String(data?.message || 'The bank verification service did not accept the file').trim(),
    };
    job.set({ status: 'FAILED', error: e, refundedPaise: total, rows: rows.map((r) => ({ ...r, status: 'FAILED', result: { valid: false, reason: e.message } })) });
    await job.save();
    await refundAmount(createdBy, 'BANK_BULK', total, `Refund: bulk bank verification${fileName ? ` (${fileName})` : ''} failed (${e.code}): ${rupees(total)}`);
    await Verification.updateMany({ bulkId: job._id }, { status: 'FAILED', error: e, chargedPaise: 0 });
    return { status: status === 422 ? 422 : status, body: { error: { ...e, refunded: true } } };
  }

  job.set({ ekoBulkRefId: String(ref), ekoTid: data?.data?.tid != null ? String(data.data.tid) : undefined, rows });
  await job.save();
  return { status: 200, body: bulkView(job) };
}

/** One entry from Eko's status call → { status, result } once it is final, or null while still pending. */
async function settle(entry, row) {
  const input = { account: row.account, ifsc: row.ifsc, name: row.name };
  // Eko first answers RECEIVED / VALIDATION_IN_PROGRESS while the bank is still checking: not a result yet
  const state = `${entry.account_status || ''} ${entry.account_status_code || ''} ${entry.status || ''}`;
  if (/RECEIVED|PENDING|PROGRESS|INITIATED|PROCESSING|QUEUED|SUBMITTED/i.test(state) && !/ACCOUNT_IS_VALID/i.test(state)) return null;
  // REJECTED / FAILED / ERROR (no UTR: no ₹1 was sent) means the provider turned the request down before the bank
  // answered. That is an error, not an invalid account, so the row fails and is refunded.
  if (!/ACCOUNT_IS_VALID/i.test(state) && /REJECT|FAIL|ERROR|TIMEOUT|UNAVAILABLE|NOT_PROCESSED|CANCEL/i.test(state)) {
    // Not a bank answer: re-check this row through Eko's single route (see refreshBulk) before giving up
    if (!row.retry) return { retry: true };
    const reason = entry.message || (/REJECT/i.test(state)
      ? 'The verification service rejected this check before it reached the bank (this can happen when the same account is checked many times in a short period). Try again later.'
      : 'The bank could not verify this account right now. Try again later.');
    return { status: 'FAILED', result: { valid: false, account_status: text(entry.account_status), account_status_code: text(entry.account_status_code), reason: String(reason) } };
  }
  if (entry.account_status || entry.account_status_code || entry.name_at_bank) {
    const { account_number: _a, ifsc: _i, name_entered: _n, ...result } = withBranch(bankResult({ ...entry, reference_id: entry.reference_id, utr: undefined }, input), await lookupIfsc(row.ifsc));
    if (entry.utr) result.utr = String(entry.utr);
    if (!result.valid) result.reason = String(entry.message || entry.account_status || 'The bank reported this account as invalid');
    return { status: result.valid ? 'VERIFIED' : 'NOT_VERIFIED', result };
  }
  if (/INVALID/i.test(state)) return { status: 'NOT_VERIFIED', result: { valid: false, account_status: 'INVALID', reason: String(entry.message || 'The bank reported this account as invalid') } };
  return null;
}

/** Asks Eko for results (at most every few seconds per upload) and settles finished rows. */
export async function refreshBulk(job) {
  if (job.mode !== 'live' || job.status !== 'PROCESSING' || !job.ekoBulkRefId) return job;
  if (job.lastPolledAt && Date.now() - job.lastPolledAt.getTime() < POLL_EVERY_MS) return job;
  // Claim this poll so two open browser tabs don't settle (and refund) the same rows twice
  const claimed = await BankBulk.findOneAndUpdate(
    { _id: job._id, status: 'PROCESSING', $or: [{ lastPolledAt: null }, { lastPolledAt: { $lt: new Date(Date.now() - POLL_EVERY_MS) } }] },
    // Hold the claim for 3 minutes (single-route re-checks can be slow); released when this poll finishes
    { lastPolledAt: new Date(Date.now() + 3 * 60 * 1000) },
    { new: true }
  );
  if (!claimed) return BankBulk.findById(job._id);

  const { ok, data } = await callEko(STATUS_PATH(), { bulk_reference_id: claimed.ekoBulkRefId }, { method: 'GET' });
  const entries = ok && Array.isArray(data?.data?.entries) ? data.data.entries : [];
  // Eko's docs say each entry echoes our reference_id, but production returns its own id there.
  // So match by our reference_id if it is echoed, else by account number + IFSC, else by position in the batch.
  const byRef = new Map(entries.map((e) => [String(e.reference_id), e]));
  const byAcct = new Map();
  for (const e of entries) {
    const k = `${String(e.bank_account || '').toUpperCase()}|${String(e.ifsc || '').toUpperCase()}`;
    if (!byAcct.has(k)) byAcct.set(k, []);
    byAcct.get(k).push(e);
  }
  const used = new Set();
  const take = (row, i) => {
    let e = byRef.get(row.ref);
    if (!e || used.has(e)) e = (byAcct.get(`${row.account}|${row.ifsc}`) || []).find((x) => !used.has(x));
    if (!e && entries.length === claimed.rows.length && !used.has(entries[i])) e = entries[i];
    if (e) used.add(e);
    return e;
  };
  const expired = Date.now() - claimed.createdAt.getTime() > GIVE_UP_AFTER_MS;

  let retries = 0;
  for (const [i, row] of claimed.rows.entries()) {
    if (row.status !== 'PENDING') continue;
    const entry = row.retry ? null : take(row, i);
    let done = entry ? await settle(entry, row) : null;
    if (done?.retry) { row.retry = true; done = null; }
    if (row.retry && !done) {
      if (retries >= RETRIES_PER_POLL) continue; // the rest are re-checked on the next poll
      retries += 1;
      const r = await bankSyncCheck({ account: row.account, ifsc: row.ifsc, name: row.name });
      done = r.status === 'FAILED'
        ? { status: 'FAILED', result: { valid: false, reason: r.reason } }
        : { status: r.status, result: r.result };
    }
    if (!done && expired) done = { status: 'FAILED', result: { valid: false, reason: 'No result from the bank within 24 hours' } };
    if (!done) continue;
    row.status = done.status;
    row.result = done.result;
    const free = done.status === 'FAILED'; // only errors are refunded: an invalid account is a completed check
    await Verification.updateOne({ _id: row.verificationId }, {
      status: done.status,
      result: { account_number: row.account, ifsc: row.ifsc, name_entered: row.name || null, ...done.result, name: done.result.name_at_bank || null },
      ...(done.status === 'FAILED' && { error: { code: 'BANK_CHECK_FAILED', message: done.result.reason } }),
      ...(free && { chargedPaise: 0 }),
    });
    if (free) {
      // Give back this row's share of the file's single charge (old uploads charged each row separately)
      const share = claimed.unitPaise || (row.txnId && (await WalletTxn.findById(row.txnId).lean())?.amountPaise) || 0;
      if (share && await refundAmount(claimed.createdBy, 'BANK_BULK', share, `Refund: bulk bank check ${row.account} ${row.ifsc} failed`) != null) {
        claimed.refundedPaise = (claimed.refundedPaise || 0) + share;
      }
    }
  }
  if (claimed.rows.every((r) => r.status !== 'PENDING')) claimed.status = 'COMPLETED';
  claimed.lastPolledAt = new Date(); // release the claim
  claimed.markModified('rows');
  await claimed.save();
  return claimed;
}
