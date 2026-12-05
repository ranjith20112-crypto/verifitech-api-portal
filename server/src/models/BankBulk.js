import mongoose from 'mongoose';
import { trackRunBy } from '../services/requestContext.js';

// One bulk bank-account upload (Eko bulk penny drop). Each row also has its own Verification record (bulkId → this).
const rowSchema = new mongoose.Schema(
  {
    ref: String,                // reference_id sent to Eko ("1", "2", …)
    clientRef: String,          // the developer's own reference_id for this row (API uploads), echoed back
    account: String,            // full account number, as uploaded
    ifsc: String,
    name: String,               // name entered (optional), for the name-match check
    status: { type: String, enum: ['PENDING', 'VERIFIED', 'NOT_VERIFIED', 'FAILED'], default: 'PENDING' },
    retry: { type: Boolean, default: false }, // the bulk route rejected it: re-check through the single route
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
    unitPaise: { type: Number, default: 0 },     // price per account (bulk bank price) at upload time
    chargedPaise: { type: Number, default: 0 },  // one wallet charge for the file: unitPaise × rows
    refundedPaise: { type: Number, default: 0 }, // given back for rows that failed (errors only)
    chargeTxnId: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletTxn' },
    ekoBulkRefId: String,       // bulk_reference_id from Eko, used to poll the status
    ekoTid: String,
    lastPolledAt: Date,
    rows: [rowSchema],
  },
  { timestamps: true }
);

trackRunBy(bankBulkSchema);

export default mongoose.model('BankBulk', bankBulkSchema);
