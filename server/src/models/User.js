import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, trim: true },
    passwordHash: { type: String, required: true },
    active: { type: Boolean, default: true },
    // Live mode is switched on by the super admin (only after funds are added). Missing on older accounts = live.
    liveEnabled: { type: Boolean },
    // First time the account went live. Set once; the automatic switch to Live on the first top-up only happens while this is empty.
    liveSince: Date,
    walletPaise: { type: Number, default: 0, min: 0 }, // prepaid balance in paise (₹1 = 100)
    // Custom price per check for this client, in paise. null = use the default from server/.env
    pricePanPaise: { type: Number, default: null, min: 0 },
    priceAadhaarPaise: { type: Number, default: null, min: 0 },
    priceAadhaarPanPaise: { type: Number, default: null, min: 0 },
    // Billing details printed on invoices (filled by the client or the super admin)
    billing: { name: String, address: String, gstin: String, state: String, stateCode: String, email: String, phone: String },
    createdBy: String,
    lastLoginAt: Date,
  },
  { timestamps: true }
);

const rupeesOrNull = (p) => (p == null ? null : p / 100);
/** The client's custom ₹ price per product, or null where the default applies. */
export const customPriceOf = (u) => ({
  PAN: rupeesOrNull(u.pricePanPaise),
  AADHAAR: rupeesOrNull(u.priceAadhaarPaise),
  AADHAAR_PAN: rupeesOrNull(u.priceAadhaarPanPaise),
});

userSchema.set('toJSON', {
  transform: (_d, r) => {
    delete r.passwordHash;
    r.wallet = (r.walletPaise || 0) / 100;
    r.liveEnabled = r.liveEnabled !== false;
    r.customPrice = customPriceOf(r);
    delete r.walletPaise; delete r.pricePanPaise; delete r.priceAadhaarPaise; delete r.priceAadhaarPanPaise;
    return r;
  },
});

/** True when this client may run real (billed) checks. */
export const isLive = (u) => !!u && u.liveEnabled !== false;

export default mongoose.model('User', userSchema);
