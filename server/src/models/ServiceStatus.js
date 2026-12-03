import mongoose from 'mongoose';

// Service status & announcement (single document, edited by the super admin on the Service status page)
const serviceSchema = new mongoose.Schema({
  product: { type: String, required: true }, // PAN, AADHAAR, … (see SERVICES in User.js)
  status: { type: String, enum: ['ok', 'slow', 'down', 'maintenance'], default: 'ok' },
  note: { type: String, maxlength: 300, default: '' }, // shown to clients
  until: { type: Date, default: null }, // expected back by; after this the status clears itself
  block: { type: Boolean, default: false }, // refuse new live checks (down / maintenance only)
}, { _id: false });

export default mongoose.model('ServiceStatus', new mongoose.Schema({
  _id: { type: String, default: 'default' },
  announcement: {
    active: { type: Boolean, default: false },
    level: { type: String, enum: ['info', 'warning', 'maintenance', 'resolved'], default: 'info' },
    title: { type: String, maxlength: 120, default: '' },
    message: { type: String, maxlength: 1000, default: '' },
    endsAt: { type: Date, default: null }, // hide automatically after this time
  },
  services: { type: [serviceSchema], default: [] },
  updatedBy: String,
}, { timestamps: true }));
