import mongoose from 'mongoose';

// A client's request to recharge their wallet. The super admin approves it by entering the amount to add.
const walletRequestSchema = new mongoose.Schema(
  {
    owner: { type: String, required: true, index: true },     // client username
    amountPaise: { type: Number, min: 1 },                   // set by the super admin on approval (older requests: asked by the client)
    reference: String,                                       // payment reference noted by the admin
    note: String,
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    reason: String,                                          // rejection reason shown to the client
    reviewedBy: String,
    reviewedAt: Date,
    txnId: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletTxn' },
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' },
    postpaid: { type: Boolean, default: false },             // older requests only (the Postpaid mode was removed)
  },
  { timestamps: true }
);

export default mongoose.model('WalletRequest', walletRequestSchema);
