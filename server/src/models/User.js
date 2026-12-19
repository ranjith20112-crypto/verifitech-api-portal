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
    walletPaise: { type: Number, default: 0, min: 0 }, // prepaid balance in paise (₹1 = 100).
    // Show the wallet (balance + transactions) to the client. Off by default: only the super admin sees it.
    walletVisible: { type: Boolean, default: false },
    // Last low-balance alert sent to the super admin: 'low' | 'empty'. Cleared when funds are added.
    lowBalanceAlert: { type: String, default: null },
    // Custom price per check for this client, in paise. null = use the default from server/.env
    pricePanPaise: { type: Number, default: null, min: 0 },
    priceAadhaarPaise: { type: Number, default: null, min: 0 },
    priceAadhaarPanPaise: { type: Number, default: null, min: 0 },
    priceSanctionsPaise: { type: Number, default: null, min: 0 },
    priceCibilPaise: { type: Number, default: null, min: 0 },
    priceCibilPdfPaise: { type: Number, default: null, min: 0 },
    priceGstPaise: { type: Number, default: null, min: 0 },
    priceBankPaise: { type: Number, default: null, min: 0 },
    priceBankBulkPaise: { type: Number, default: null, min: 0 }, // per account in a bulk bank upload
    priceDlPaise: { type: Number, default: null, min: 0 },
    priceVoterPaise: { type: Number, default: null, min: 0 },
    pricePassportPaise: { type: Number, default: null, min: 0 },
    priceAadhaarValPaise: { type: Number, default: null, min: 0 },
    priceCourtSearchPaise: { type: Number, default: null, min: 0 },
    priceCourtCasePaise: { type: Number, default: null, min: 0 }, // full case detail by CNR
    priceLegalCheckPaise: { type: Number, default: null, min: 0 },
    // Verifications the super admin has switched off for this client (empty = all on). CIBIL also covers CIBIL_PDF, COURT_SEARCH also covers COURT_CASE.
    disabledProducts: { type: [String], default: [] },
    // API requests per minute per key for this client. null = the default set on the Client accounts page
    rateLimitPerMin: { type: Number, default: null, min: 1, max: 1000 },
    // Sub users (team logins under this client). Switched on by the super admin; the client then manages them.
    subUsersEnabled: { type: Boolean, default: false },
    subUserLimit: { type: Number, default: 5, min: 1, max: 100 }, // most sub users this client may have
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
  SANCTIONS: rupeesOrNull(u.priceSanctionsPaise),
  CIBIL: rupeesOrNull(u.priceCibilPaise),
  CIBIL_PDF: rupeesOrNull(u.priceCibilPdfPaise),
  GST: rupeesOrNull(u.priceGstPaise),
  BANK: rupeesOrNull(u.priceBankPaise),
  BANK_BULK: rupeesOrNull(u.priceBankBulkPaise),
  DL: rupeesOrNull(u.priceDlPaise),
  VOTER: rupeesOrNull(u.priceVoterPaise),
  PASSPORT: rupeesOrNull(u.pricePassportPaise),
  AADHAAR_VAL: rupeesOrNull(u.priceAadhaarValPaise),
  COURT_SEARCH: rupeesOrNull(u.priceCourtSearchPaise),
  COURT_CASE: rupeesOrNull(u.priceCourtCasePaise),
  LEGAL_CHECK: rupeesOrNull(u.priceLegalCheckPaise),
});

userSchema.set('toJSON', {
  transform: (_d, r) => {
    delete r.passwordHash;
    r.wallet = (r.walletPaise || 0) / 100;
    r.liveEnabled = r.liveEnabled !== false;
    r.walletVisible = r.walletVisible === true;
    r.customPrice = customPriceOf(r);
    r.disabledProducts = r.disabledProducts || [];
    r.subUsersEnabled = r.subUsersEnabled === true;
    r.subUserLimit = r.subUserLimit || 5;
    delete r.walletPaise; delete r.pricePanPaise; delete r.priceAadhaarPaise; delete r.priceAadhaarPanPaise; delete r.priceSanctionsPaise; delete r.priceCibilPaise; delete r.priceCibilPdfPaise; delete r.priceGstPaise; delete r.priceBankPaise; delete r.priceBankBulkPaise; delete r.priceDlPaise; delete r.priceVoterPaise; delete r.pricePassportPaise; delete r.priceAadhaarValPaise; delete r.priceCourtSearchPaise; delete r.priceCourtCasePaise; delete r.priceLegalCheckPaise;
    return r;
  },
});

/** Verifications the super admin can switch on/off per client. */
export const SERVICES = ['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS', 'CIBIL', 'GST', 'BANK', 'DL', 'VOTER', 'PASSPORT', 'AADHAAR_VAL', 'COURT_SEARCH', 'LEGAL_CHECK'];
/** True when this verification is switched on for the client. */
export const productEnabled = (u, product) => !(u?.disabledProducts || []).includes(product === 'CIBIL_PDF' ? 'CIBIL' : product === 'COURT_CASE' ? 'COURT_SEARCH' : product);
export const disabledError = { code: 'SERVICE_DISABLED', message: 'This verification is not enabled for your account. Contact your administrator to enable it.' };

/** True when this client may run real (billed) checks. */
export const isLive = (u) => !!u && u.liveEnabled !== false;

export default mongoose.model('User', userSchema);
