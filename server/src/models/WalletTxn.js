import mongoose from 'mongoose';

// Every change to a client's wallet. Amounts are in paise (₹1 = 100) to avoid rounding errors.
const walletTxnSchema = new mongoose.Schema(
  {
    owner: { type: String, required: true, index: true },      // client username
    type: { type: String, enum: ['credit', 'debit', 'charge', 'refund'], required: true },
    amountPaise: { type: Number, required: true },            // always positive
    balanceAfterPaise: { type: Number, required: true },
    description: String,
    product: { type: String, enum: ['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS', 'CIBIL', 'CIBIL_PDF', 'GST', 'BANK', 'BANK_BULK', 'DL', 'VOTER', 'PASSPORT', 'AADHAAR_VAL', 'COURT_SEARCH', 'COURT_CASE', 'LEGAL_CHECK'] },
    verificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Verification' },
    by: String,                                                // super admin username for credit/debit
  },
  { timestamps: true }
);

export default mongoose.model('WalletTxn', walletTxnSchema);
