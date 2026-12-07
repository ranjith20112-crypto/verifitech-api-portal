import SanctionsBulk from '../models/SanctionsBulk.js';
import { validateSanctions, screenSanctions } from './kyc.js';
import { sandboxSanctions } from './sandbox.js';

export const SANCTIONS_BULK_MAX = () => Math.max(1, Math.min(1000, Number(process.env.SANCTIONS_BULK_MAX) || 100));
const CONCURRENCY = 3;          // rows screened at the same time
const STALE_MS = 10 * 60 * 1000; // a job with no progress for this long was cut off (e.g. server restart)

/**
 * Checks every row of an upload. Returns { rows } (validated inputs) or { errors: [{ row, message }] }.
 * match_type and threshold apply to the whole file.
 */
export function validateBulk(body = {}) {
  const raw = Array.isArray(body.rows) ? body.rows : null;
  if (!raw || !raw.length) return { errors: [{ row: 0, message: 'rows must be a non-empty list' }] };
  if (raw.length > SANCTIONS_BULK_MAX()) return { errors: [{ row: 0, message: `At most ${SANCTIONS_BULK_MAX()} rows per file: split the file` }] };
  const errors = [];
  const rows = raw.map((r, i) => {
    const { input, error } = validateSanctions({ ...r, match_type: body.match_type, threshold: body.threshold });
    if (error) errors.push({ row: i + 1, message: error.body.error.message });
    return input;
  });
  return errors.length ? { errors } : { rows };
}

/** Starts the job and returns it at once; rows are screened in the background. */
export async function startBulk({ rows, fileName, matchType, threshold, live, meta }) {
  const job = await SanctionsBulk.create({
    createdBy: meta.createdBy, source: meta.source, mode: live ? 'live' : 'test', fileName: fileName ? String(fileName).slice(0, 120) : undefined,
    matchType: matchType === 'exact' ? 'exact' : 'comprehensive', threshold,
    rows: rows.map((r, i) => ({ row: i + 1, name: r.name, type: r.type, dob: r.dob, id_number: r.id_number, nationality: r.nationality })),
  });
  runBulk(job._id, rows, live, meta).catch((e) => console.error('[sanctions-bulk]', job._id, e));
  return job;
}

async function runBulk(jobId, inputs, live, meta) {
  let next = 0;
  let stopped = null;
  const one = async (i) => {
    const input = inputs[i];
    let set;
    if (!live) {
      const t = sandboxSanctions(input);
      const d = t.data;
      set = { status: d.result === 'clear' ? 'CLEAR' : 'MATCH', hitCount: d.hit_count, topScore: d.hits[0]?.score, topName: d.hits[0]?.listed_name, result: d };
    } else {
      const r = await screenSanctions(input, { ...meta, bulkId: jobId });
      const e = r.body?.error;
      if (e) {
        if (e.code === 'WALLET_LOW') stopped = e.message;
        set = { status: 'FAILED', error: { code: e.code, message: e.message } };
      } else {
        const b = r.body;
        set = { status: b.result === 'clear' ? 'CLEAR' : 'MATCH', hitCount: b.hit_count, topScore: b.hits?.[0]?.score, topName: b.hits?.[0]?.listed_name, verificationId: b.id };
      }
    }
    await SanctionsBulk.updateOne({ _id: jobId }, { $set: Object.fromEntries(Object.entries(set).map(([k, v]) => [`rows.${i}.${k}`, v])) });
  };
  const worker = async () => {
    while (next < inputs.length && !stopped) await one(next++);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (stopped) {
    // Wallet ran out: the rows not started are marked, nothing was charged for them
    const job = await SanctionsBulk.findById(jobId, { rows: 1 }).lean();
    const set = {};
    job.rows.forEach((r, i) => { if (r.status === 'PENDING') { set[`rows.${i}.status`] = 'FAILED'; set[`rows.${i}.error`] = { code: 'NOT_RUN', message: 'Not screened: the account balance ran out. Nothing was charged for this row.' }; } });
    await SanctionsBulk.updateOne({ _id: jobId }, { $set: { ...set, stoppedReason: stopped } });
  }
  await SanctionsBulk.updateOne({ _id: jobId }, { $set: { status: 'COMPLETED' } });
}

/** Marks a job that stopped moving (server restarted mid-way) as finished; unscreened rows were never charged. */
export async function settleStale(job) {
  if (job.status !== 'PROCESSING' || Date.now() - new Date(job.updatedAt).getTime() < STALE_MS) return job;
  const set = { status: 'COMPLETED', stoppedReason: 'Processing was interrupted. Rows marked "Not screened" were not charged: upload them again.' };
  job.rows.forEach((r, i) => { if (r.status === 'PENDING') { set[`rows.${i}.status`] = 'FAILED'; set[`rows.${i}.error`] = { code: 'NOT_RUN', message: 'Not screened (interrupted). Nothing was charged for this row.' }; } });
  await SanctionsBulk.updateOne({ _id: job._id, status: 'PROCESSING' }, { $set: set });
  return SanctionsBulk.findById(job._id).lean();
}

/** What the portal sees. withRows = false for the list of uploads. */
export function bulkView(j, withRows = true) {
  const c = { CLEAR: 0, MATCH: 0, FAILED: 0, PENDING: 0 };
  for (const r of j.rows || []) c[r.status] = (c[r.status] || 0) + 1;
  return {
    id: String(j._id), file_name: j.fileName || null, mode: j.mode, status: j.status, match_type: j.matchType, threshold: j.threshold ?? null,
    created_at: j.createdAt, stopped_reason: j.stoppedReason || null,
    total: (j.rows || []).length, clear: c.CLEAR, matches: c.MATCH, failed: c.FAILED, pending: c.PENDING,
    ...(withRows && {
      rows: (j.rows || []).map((r) => ({
        row: r.row, name: r.name, type: r.type || null, dob: r.dob || null, id_number: r.id_number || null, nationality: r.nationality?.length ? r.nationality : null,
        status: r.status, hit_count: r.hitCount ?? null, top_score: r.topScore ?? null, top_name: r.topName || null,
        verification_id: r.verificationId ? String(r.verificationId) : null, error: r.error?.code ? r.error : null,
        ...(r.result && { result: r.result }),
      })),
    }),
  };
}
