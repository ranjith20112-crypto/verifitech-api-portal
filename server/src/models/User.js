import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, trim: true },
    passwordHash: { type: String, required: true },
    active: { type: Boolean, default: true },
    walletPaise: { type: Number, default: 0, min: 0 }, // prepaid balance in paise (₹1 = 100)
    // Custom price per check for this client, in paise. null = use the default from server/.env
    pricePanPaise: { type: Number, default: null, min: 0 },
    priceAadhaarPaise: { type: Number, default: null, min: 0 },
    // Billing details printed on invoices (filled by the client or the super admin)
    billing: { name: String, address: String, gstin: String, state: String, stateCode: String, email: String, phone: String },
    createdBy: String,
    lastLoginAt: Date,
  },
  { timestamps: true }
);

userSchema.set('toJSON', {
  transform: (_d, r) => {
    delete r.passwordHash;
    r.wallet = (r.walletPaise || 0) / 100;
    r.customPrice = { PAN: r.pricePanPaise == null ? null : r.pricePanPaise / 100, AADHAAR: r.priceAadhaarPaise == null ? null : r.priceAadhaarPaise / 100 };
    delete r.walletPaise; delete r.pricePanPaise; delete r.priceAadhaarPaise;
    return r;
  },
});

export default mongoose.model('User', userSchema);
