import mongoose from 'mongoose';

// "Forgot password" request from the login page.
//   kind 'client' → a client account owner forgot: the super admin sets a new password
//   kind 'sub'    → a sub user forgot: their account owner (owner) sets a new password
const passwordRequestSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, index: true },
    kind: { type: String, enum: ['client', 'sub'], required: true },
    owner: { type: String, required: true, index: true }, // the client account (= username for kind 'client')
    note: String,                                         // message typed by the person, e.g. how to reach them
    status: { type: String, enum: ['pending', 'done', 'dismissed'], default: 'pending', index: true },
    resolvedBy: String,
    resolvedAt: Date,
  },
  { timestamps: true }
);

export const passwordRequestJSON = (r) => ({
  _id: r._id, username: r.username, kind: r.kind, owner: r.owner, note: r.note || '', status: r.status,
  createdAt: r.createdAt, resolvedBy: r.resolvedBy, resolvedAt: r.resolvedAt,
});

export default mongoose.model('PasswordRequest', passwordRequestSchema);
