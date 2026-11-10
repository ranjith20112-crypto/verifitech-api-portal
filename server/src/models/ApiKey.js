import mongoose from 'mongoose';

const apiKeySchema = new mongoose.Schema(
  {
    owner: { type: String, required: true, index: true }, // client username
    name: { type: String, required: true, trim: true },
    mode: { type: String, enum: ['test', 'live'], required: true },
    prefix: { type: String, required: true },       // first characters, shown in the UI to identify the key
    keyHash: { type: String, required: true, unique: true }, // sha256 of the full key; the key itself is never stored
    lastUsedAt: Date,
    revokedAt: Date,
  },
  { timestamps: true }
);

apiKeySchema.set('toJSON', { transform: (_d, r) => { delete r.keyHash; return r; } });

export default mongoose.model('ApiKey', apiKeySchema);
