import mongoose from 'mongoose';

// Developer API settings (single document, edited by the super admin)
export default mongoose.model('ApiSettings', new mongoose.Schema({
  _id: { type: String, default: 'default' },
  rateLimitPerMin: { type: Number, default: 65, min: 1, max: 1000 }, // requests per minute per API key, all /v1 endpoints together
  updatedBy: String,
}, { timestamps: true }));
