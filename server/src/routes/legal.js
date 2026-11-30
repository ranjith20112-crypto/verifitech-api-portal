import { Router } from 'express';
import mongoose from 'mongoose';
import { searchCourtCases, submitLegalCheck, getLegalCheck, sandboxCourtSearch, sandboxLegalCheck } from '../services/legal.js';
import User, { isLive } from '../models/User.js';

const live = async (req) => isLive(await User.findOne({ username: req.user }).lean());
const send = (res, r) => res.status(r.status).json(r.body);
const testOut = (res, t, status = 200) => (t.error ? res.status(t.error.status).json(t.error.body) : res.status(status).json({ mode: 'test', ...t.data }));

// POST /api/court-search/search { name, party?, match?, court_levels?, page?, page_size? }  (portal, logged-in client)
export const courtSearchRouter = Router();
courtSearchRouter.post('/search', async (req, res) => {
  if (!(await live(req))) return testOut(res, sandboxCourtSearch(req.body));
  send(res, await searchCourtCases(req.body, { createdBy: req.user, source: 'portal' }));
});

// POST /api/legal-check { subject_type, name, father_name | company_name, … } → 202 { id, status: queued }
// GET  /api/legal-check/:id → status, and the report once completed
export const legalCheckRouter = Router();
legalCheckRouter.post('/', async (req, res) => {
  if (!(await live(req))) return testOut(res, sandboxLegalCheck(req.body));
  send(res, await submitLegalCheck(req.body, { createdBy: req.user, source: 'portal' }));
});
legalCheckRouter.get('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No legal check with this id' } });
  send(res, await getLegalCheck(req.params.id, req.user));
});
