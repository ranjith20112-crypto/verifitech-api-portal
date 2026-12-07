import { Router } from 'express';
import { screenSanctions, lowerKeys } from '../services/kyc.js';
import { sandboxSanctions } from '../services/sandbox.js';
import { getFinchHitInfo, finchErrorOf, inlineImages, normalizeProfile, PROFILE_VERSION } from '../finchscan.js';
import { renderSanctionsPdf } from '../services/sanctionsPdf.js';
import User, { isLive } from '../models/User.js';
import Verification from '../models/Verification.js';
import SanctionsBulk from '../models/SanctionsBulk.js';
import { validateBulk, startBulk, settleStale, bulkView, SANCTIONS_BULK_MAX } from '../services/sanctionsBulk.js';

const router = Router();

// POST /api/sanctions/screen { name, type?, dob?, threshold?, match_type? }  (portal, logged-in client)
router.post('/screen', async (req, res) => {
  if (!isLive(await User.findOne({ username: req.user }).lean())) {
    const t = sandboxSanctions(req.body);
    return t.error ? res.status(t.error.status).json(t.error.body) : res.json({ mode: 'test', ...t.data });
  }
  const r = await screenSanctions(req.body, { createdBy: req.user, source: 'portal' });
  res.status(r.status).json(r.body);
});

// Same rule as History: a sub user only reaches the checks they may see.
const scope = (req) => (req.sub && !req.sub.canViewAllHistory ? { createdBy: req.user, runBy: req.sub.username } : { createdBy: req.user });

// ---------- Bulk name screening ----------
// POST /api/sanctions/bulk { file_name?, match_type?, threshold?, rows: [{ name, type?, dob?, id_number?, nationality? }] }
// Starts at once and screens in the background; each live row is charged like a single screening.
router.post('/bulk', async (req, res) => {
  const v = validateBulk(req.body);
  if (v.errors) return res.status(400).json({ error: { code: 'INVALID_ROWS', message: v.errors[0].row ? `${v.errors.length} row(s) need fixing` : v.errors[0].message, rows: v.errors.slice(0, 100) } });
  const live = isLive(await User.findOne({ username: req.user }).lean());
  const job = await startBulk({
    rows: v.rows, fileName: req.body.file_name, matchType: req.body.match_type, threshold: v.rows[0]?.threshold,
    live, meta: { createdBy: req.user, source: 'portal' },
  });
  res.status(202).json(bulkView(job.toObject()));
});

// GET /api/sanctions/bulk → recent uploads (summary only)
router.get('/bulk', async (req, res) => {
  const jobs = await SanctionsBulk.find(scope(req)).sort({ createdAt: -1 }).limit(20).lean();
  const fresh = await Promise.all(jobs.map(settleStale));
  res.json({ max_rows: SANCTIONS_BULK_MAX(), uploads: fresh.map((j) => bulkView(j, false)) });
});

// GET /api/sanctions/bulk/:id → one upload with every row
router.get('/bulk/:id', async (req, res) => {
  if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'This upload could not be found.' } });
  const job = await SanctionsBulk.findOne({ _id: req.params.id, ...scope(req) }).lean();
  if (!job) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'This upload could not be found.' } });
  res.json(bulkView(await settleStale(job)));
});
const notFound = (res, message = 'This match could not be found.') => res.status(404).json({ error: { code: 'NOT_FOUND', message } });
const findCheck = (req) => (/^[a-f0-9]{24}$/i.test(req.params.id)
  ? Verification.findOne({ _id: req.params.id, type: 'SANCTIONS', ...scope(req) }, { result: 1, reference: 1, createdAt: 1 }).lean()
  : null);

/** The id FinchSCAN wants for a hit: its blacklistid (checks saved before this fix stored the entity number instead). */
const profileIdOf = (hit) => {
  const L = lowerKeys(hit?.details);
  return String(L.blacklistid ?? hit?.profile_id ?? '') || null;
};

/**
 * Full profile of hit i of a saved check: served from the check when already fetched, otherwise fetched
 * from the provider and saved. Returns { profile } or { error, status }.
 */
async function loadProfile(v, i) {
  const hit = v?.result?.hits?.[i];
  if (!hit) return { status: 404, error: { code: 'NOT_FOUND', message: 'This match could not be found.' } };
  if (hit.profile?.version === PROFILE_VERSION) return { profile: hit.profile };
  const id = profileIdOf(hit);
  if (!id) return { status: 404, error: { code: 'NO_PROFILE', message: 'No further details are available for this match.' } };
  const { ok, status, data } = await getFinchHitInfo(id);
  if (!ok) return { status: status === 404 ? 404 : 502, error: finchErrorOf(data, status) };
  const profile = await inlineImages(normalizeProfile(data));
  // Save only real profiles, so a temporary problem never sticks to the check
  if (profile.sections.length || Object.keys(profile.summary).length) {
    await Verification.updateOne({ _id: v._id }, { $set: { [`result.hits.${i}.profile`]: profile } });
  }
  return { profile };
}

// GET /api/sanctions/:id/hits/:index/profile → full profile of one hit (profile details, associations,
// sanctions, other datasets, evidence).
router.get('/:id/hits/:index/profile', async (req, res) => {
  const i = Number(req.params.index);
  if (!Number.isInteger(i) || i < 0 || i > 49) return notFound(res);
  const v = await findCheck(req);
  if (!v) return notFound(res);
  const r = await loadProfile(v, i);
  return r.error ? res.status(r.status).json({ error: r.error }) : res.json({ profile: r.profile });
});

// GET /api/sanctions/:id/pdf[?hit=i] → PDF report of the whole check (each match with its full profile),
// or of one match only. Profiles not fetched yet are fetched first (at most 10 matches).
router.get('/:id/pdf', async (req, res) => {
  const v = await findCheck(req);
  if (!v?.result) return notFound(res, 'This check could not be found.');
  const hits = v.result.hits || [];
  const only = req.query.hit != null ? Number(req.query.hit) : null;
  if (only != null && (!Number.isInteger(only) || !hits[only])) return notFound(res);
  const picks = only != null ? [only] : hits.slice(0, 10).map((_, i) => i);
  const profiles = {};
  for (const i of picks) {
    const r = await loadProfile(v, i);
    if (r.profile) profiles[i] = r.profile;
  }
  const safe = String(v.result.name || 'screening').replace(/[^\w-]+/g, '_').slice(0, 40);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="sanctions_${safe}${only != null ? `_match${only + 1}` : ''}.pdf"`,
    'Cache-Control': 'private, no-store',
  });
  renderSanctionsPdf({ check: v, picks, profiles, single: only != null }, res);
});

export default router;
