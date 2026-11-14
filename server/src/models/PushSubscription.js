import mongoose from 'mongoose';

// A browser/device that asked for push notifications (e.g. the super admin's laptop and phone)
export default mongoose.model('PushSubscription', new mongoose.Schema({
  username: { type: String, required: true, index: true },
  role: { type: String, enum: ['superadmin', 'user'], required: true, index: true },
  endpoint: { type: String, required: true, unique: true },
  keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
  userAgent: String,
}, { timestamps: true }));
