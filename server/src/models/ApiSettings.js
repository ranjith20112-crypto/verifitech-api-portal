import mongoose from 'mongoose';

// Developer API settings (single document, edited by the super admin)
export default mongoose.model('ApiSettings', new mongoose.Schema({
  _id: { type: String, default: 'default' },
  rateLimitPerMin: { type: Number, default: 65, min: 1, max: 1000 }, // requests per minute per API key, all /v1 endpoints together
  // Alert the super admin when a client's wallet falls below this (₹)
  lowBalanceInr: { type: Number, default: 100, min: 0, max: 1000000 },
  updatedBy: String,
}, { timestamps: true }));
