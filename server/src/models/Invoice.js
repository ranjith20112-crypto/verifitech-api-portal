import mongoose from 'mongoose';

const party = {
  name: String, address: String, gstin: String, state: String, stateCode: String, email: String, phone: String,
};

// One invoice per wallet top-up. Seller and buyer details are copied in at creation time,
// so later edits to settings never change an invoice that was already issued.
const invoiceSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true }, // e.g. INV/2026-27/0001
    fy: String,                                              // financial year, e.g. 2026-27
    seq: Number,
    owner: { type: String, required: true, index: true },    // client username
    walletTxnId: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletTxn', unique: true, sparse: true },
    issuedAt: { type: Date, required: true },
    seller: party,
    buyer: party,
    description: String,
    sac: String,
    gstRateBps: Number,       // 1800 = 18%
    gstInclusive: Boolean,
    taxablePaise: Number,
    cgstPaise: Number,
    sgstPaise: Number,
    igstPaise: Number,
    totalPaise: Number,
    note: String,
    emailLog: [{ to: String, cc: String, at: Date, by: String }], // every time the invoice was emailed
  },
  { timestamps: true }
);

export const Invoice = mongoose.model('Invoice', invoiceSchema);

// Per-financial-year counter for gap-free invoice numbers
export const Counter = mongoose.model('Counter', new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }));

// Seller details + tax settings, edited by the super admin (single document)
export const InvoiceSettings = mongoose.model('InvoiceSettings', new mongoose.Schema({
  _id: { type: String, default: 'default' },
  companyName: String, address: String, gstin: String, state: String, stateCode: String, email: String, phone: String,
  prefix: { type: String, default: 'INV' },
  gstRatePercent: { type: Number, default: 18 },
  gstInclusive: { type: Boolean, default: true },
  sac: { type: String, default: '998319' },
  footerNote: String,
  clientVisible: { type: Boolean, default: false }, // show the Invoices page to clients (hidden by default)
}, { timestamps: true }));
