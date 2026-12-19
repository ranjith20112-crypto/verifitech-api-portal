import mongoose from 'mongoose';
import { trackRunBy } from '../services/requestContext.js';

const verificationSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS', 'CIBIL', 'CIBIL_PDF', 'GST', 'BANK', 'DL', 'VOTER', 'PASSPORT', 'AADHAAR_VAL', 'COURT_SEARCH', 'COURT_CASE', 'LEGAL_CHECK'], required: true },
    // CIBIL: VERIFIED = report with a score, NOT_VERIFIED = report returned but no score (no credit history)
    // SANCTIONS: VERIFIED = clear (no match), NOT_VERIFIED = possible match (needs manual review)
    status: { type: String, enum: ['PENDING', 'VERIFIED', 'NOT_VERIFIED', 'FAILED'], required: true },
    // PAN: masked PAN (e.g. ABCXXXX34F). AADHAAR: masked aadhaar from DigiLocker. SANCTIONS: the name screened.
    reference: String,
    uid: String,              // our unique reference sent to DigiLocker init
    transactionId: { type: String, index: true },
    kycUrl: String,
    contact: String,          // masked mobile / email used to start DigiLocker
    inputName: String,        // name entered when starting Aadhaar (for the name-match check)
    view: { type: String, enum: ['full', 'status'], default: 'full' }, // Aadhaar: full details or verified-status only
    result: mongoose.Schema.Types.Mixed, // stored response (photo & documents stripped)
    error: { code: String, message: String },
    createdBy: { type: String, index: true }, // username who ran the check
    source: { type: String, enum: ['portal', 'api'], default: 'portal' },
    apiKeyId: { type: mongoose.Schema.Types.ObjectId, ref: 'ApiKey' },
    bulkId: { type: mongoose.Schema.Types.ObjectId, ref: 'BankBulk', index: true }, // bank checks run as part of a bulk upload
    chargedPaise: { type: Number, default: 0 }, // what the client's wallet paid for this check (0 if refunded)
  },
  { timestamps: true }
);

trackRunBy(verificationSchema); // which sub user ran the check (empty = the account owner)

export default mongoose.model('Verification', verificationSchema);
