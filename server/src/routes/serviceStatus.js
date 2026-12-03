import { Router } from 'express';
import ServiceStatus from '../models/ServiceStatus.js';
import { currentStatus, adminStatus, parseStatusInput, clearServiceStatusCache } from '../services/serviceStatus.js';

// GET /api/status → announcement + services not working normally (any logged-in user)
export const statusRouter = Router();
statusRouter.get('/', async (_req, res) => res.json(await currentStatus()));

// Super admin: /api/admin/service-status
export const adminStatusRouter = Router();
adminStatusRouter.get('/', async (_req, res) => res.json(await adminStatus()));
adminStatusRouter.put('/', async (req, res) => {
  const { value, error } = parseStatusInput(req.body);
  if (error) return res.status(400).json({ error: { code: 'BAD_STATUS', message: error } });
  await ServiceStatus.updateOne({ _id: 'default' }, { ...value, updatedBy: req.user }, { upsert: true });
  clearServiceStatusCache();
  res.json(await adminStatus());
});
