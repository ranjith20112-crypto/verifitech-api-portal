import mongoose from 'mongoose';

// Usage statement for a client: how many checks of each type they ran in a period, and what they cost.
// Created by the super admin. The list of individual checks is read live from Verification for the same period.
const statementSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true }, // e.g. STM/2026-27/0001
    fy: String,
    seq: Number,
    owner: { type: String, required: true, index: true },    // client username
    clientName: String,                                      // snapshot at creation
    fromDay: { type: String, required: true },               // YYYY-MM-DD (India time), inclusive
    toDay: { type: String, required: true },                 // YYYY-MM-DD (India time), inclusive
    from: Date,                                              // fromDay 00:00 IST
    to: Date,                                                // the day after toDay, 00:00 IST (exclusive)
    counts: [{ _id: false, type: { type: String }, total: Number, verified: Number, notVerified: Number, pending: Number, paise: Number }],
    total: Number,
    paise: Number, // total charged for these checks (older statements don't have it; it is then read from the checks)
    note: String,
    createdBy: String,
  },
  { timestamps: true }
);

export default mongoose.model('Statement', statementSchema);
