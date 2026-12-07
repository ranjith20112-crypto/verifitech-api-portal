import mongoose from 'mongoose';
import { trackRunBy } from '../services/requestContext.js';

// One bulk sanctions-screening upload. Each live row also gets its own Verification record (bulkId → this),
// charged and refunded exactly like a single screening.
const rowSchema = new mongoose.Schema(
  {
    row: Number,                // line number in the file (1 = first data row)
    name: String,
    type: String,               // individual | entity | (empty = both)
    dob: String,
    id_number: String,
    nationality: [String],
    status: { type: String, enum: ['PENDING', 'CLEAR', 'MATCH', 'FAILED'], default: 'PENDING' },
    hitCount: Number,
    topScore: Number,
    topName: String,
    result: mongoose.Schema.Types.Mixed,  // test mode only (no Verification is saved for test rows)
    verificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Verification' },
    error: { code: String, message: String },
  },
  { _id: false }
);

const sanctionsBulkSchema = new mongoose.Schema(
  {
    createdBy: { type: String, index: true },
    mode: { type: String, enum: ['test', 'live'], required: true },
    fileName: String,
    source: { type: String, enum: ['portal', 'api'], default: 'portal' },
    matchType: { type: String, enum: ['exact', 'comprehensive'], default: 'comprehensive' },
    threshold: Number,
    status: { type: String, enum: ['PROCESSING', 'COMPLETED'], default: 'PROCESSING' },
    stoppedReason: String,      // e.g. the wallet ran out part-way: the remaining rows were not run
    rows: [rowSchema],
  },
  { timestamps: true }
);

trackRunBy(sanctionsBulkSchema);

export default mongoose.model('SanctionsBulk', sanctionsBulkSchema);
