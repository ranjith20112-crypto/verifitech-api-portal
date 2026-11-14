import mongoose from 'mongoose';

// Which wallet top-up methods clients see (single document, edited by the super admin).
// Manual top-up requests are always available; online payment (Razorpay) is off until switched on.
export default mongoose.model('PaymentSettings', new mongoose.Schema({
  _id: { type: String, default: 'default' },
  razorpayOn: { type: Boolean, default: false },
  // prepaid: a client's top-up request is added only after the admin approves it (default)
  // postpaid: the request is added to the wallet immediately; the admin collects payment afterwards
  billingMode: { type: String, enum: ['prepaid', 'postpaid'], default: 'prepaid' },
  updatedBy: String,
}, { timestamps: true }));
