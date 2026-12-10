import mongoose from 'mongoose';

// One online wallet top-up through Zoho Payments. The wallet is credited once, when Zoho confirms the payment.
const walletTopupSchema = new mongoose.Schema(
  {
    owner: { type: String, required: true, index: true },        // client username (whose wallet)
    by: String,                                                   // sub user who paid, when not the owner
    amountPaise: { type: Number, required: true, min: 1 },
    sessionId: { type: String, required: true, unique: true },   // Zoho payments_session_id
    paymentId: String,                                            // Zoho payment_id, once paid
    status: { type: String, enum: ['created', 'paid', 'failed', 'expired'], default: 'created', index: true },
    sandbox: { type: Boolean, default: false },
    method: String,                                               // upi / card / net_banking …
    failure: String,
    txnId: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletTxn' },
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' },
    paidAt: Date,
  },
  { timestamps: true }
);
walletTopupSchema.index({ paymentId: 1 }, { unique: true, partialFilterExpression: { paymentId: { $type: 'string' } } });

export default mongoose.model('WalletTopup', walletTopupSchema);
