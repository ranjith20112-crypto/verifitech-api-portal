import mongoose from 'mongoose';

// An online wallet top-up through Razorpay. The wallet is credited once, when the payment is verified.
const paymentOrderSchema = new mongoose.Schema(
  {
    owner: { type: String, required: true, index: true },       // client username
    orderId: { type: String, required: true, unique: true },    // Razorpay order_…
    amountPaise: { type: Number, required: true },
    status: { type: String, enum: ['created', 'paid', 'failed', 'orphaned'], default: 'created', index: true },
    paymentId: String,                                          // Razorpay pay_…
    paidVia: { type: String, enum: ['checkout', 'webhook'] },
    error: String,
    txnId: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletTxn' },
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' },
  },
  { timestamps: true }
);

export default mongoose.model('PaymentOrder', paymentOrderSchema);
