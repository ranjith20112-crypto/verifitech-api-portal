import mongoose from 'mongoose';

// One bulk bank-account upload (Eko bulk penny drop). Each row also has its own Verification record (bulkId → this).
const rowSchema = new mongoose.Schema(
  {
    ref: String,                // reference_id sent to Eko ("1", "2", …)
    clientRef: String,          // the developer's own reference_id for this row (API uploads), echoed back
    account: String,            // full account number, as uploaded
    ifsc: String,
    name: String,               // name entered (optional), for the name-match check
    status: { type: String, enum: ['PENDING', 'VERIFIED', 'NOT_VERIFIED', 'FAILED'], default: 'PENDING' },
    result: mongoose.Schema.Types.Mixed,
    verificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Verification' },
    txnId: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletTxn' },
  },
  { _id: false }
);

const bankBulkSchema = new mongoose.Schema(
  {
    createdBy: { type: String, index: true },
    mode: { type: String, enum: ['test', 'live'], required: true },
    fileName: String,
    source: { type: String, enum: ['portal', 'api'], default: 'portal' },
    apiKeyId: { type: mongoose.Schema.Types.ObjectId, ref: 'ApiKey' },
    status: { type: String, enum: ['PROCESSING', 'COMPLETED', 'FAILED'], default: 'PROCESSING' },
    error: { code: String, message: String },
    ekoBulkRefId: String,       // bulk_reference_id from Eko, used to poll the status
    ekoTid: String,
    lastPolledAt: Date,
    rows: [rowSchema],
  },
  { timestamps: true }
);

export default mongoose.model('BankBulk', bankBulkSchema);
