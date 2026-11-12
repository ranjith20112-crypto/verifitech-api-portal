import mongoose from 'mongoose';

// A client's request to add funds. Money is only added when a super admin approves it.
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
  },
  { timestamps: true }
);

export default mongoose.model('WalletRequest', walletRequestSchema);
