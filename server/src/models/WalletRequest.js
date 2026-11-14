import mongoose from 'mongoose';

// A client's request to add funds. Prepaid: added when a super admin approves it. Postpaid: added immediately.
const walletRequestSchema = new mongoose.Schema(
  {
    owner: { type: String, required: true, index: true },     // client username
    amountPaise: { type: Number, required: true, min: 1 },
    reference: String,                                       // UTR / transaction id of the client's payment
    note: String,
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    reason: String,                                          // rejection reason shown to the client
    reviewedBy: String,
    reviewedAt: Date,
    txnId: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletTxn' },
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' },
    postpaid: { type: Boolean, default: false },               // added instantly because Postpaid was on (payment collected later)
  },
  { timestamps: true }
);

export default mongoose.model('WalletRequest', walletRequestSchema);
