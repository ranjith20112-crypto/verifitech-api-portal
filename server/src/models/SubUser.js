import mongoose from 'mongoose';

// A sub user (team member) of a client account. They log in with their own username and password and
// act on behalf of the owning client: checks are charged to the owner's wallet and saved under the owner.
// The owner (or the super admin) decides what each sub user may see and use.
const subUserSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, trim: true },
    passwordHash: { type: String, required: true },
    owner: { type: String, required: true, index: true }, // username of the client account this sub user belongs to
    active: { type: Boolean, default: true },
    // Permissions set by the owner / super admin
    canViewWallet: { type: Boolean, default: false },   // wallet balance, transactions, recharge requests and usage statements
    canViewAllHistory: { type: Boolean, default: false }, // false = only the checks this sub user ran
    canManageKeys: { type: Boolean, default: false },   // create / revoke the account's developer API keys
    // Verifications switched off for this sub user, on top of what the super admin switched off for the account
    disabledProducts: { type: [String], default: [] },
    createdBy: String,
    lastLoginAt: Date,
  },
  { timestamps: true }
);

subUserSchema.set('toJSON', {
  transform: (_d, r) => {
    delete r.passwordHash;
    r.disabledProducts = r.disabledProducts || [];
    return r;
  },
});

/** The permissions a logged-in sub user carries on req.sub. */
export const subInfo = (s) => ({
  username: s.username,
  name: s.name,
  canViewWallet: s.canViewWallet === true,
  canViewAllHistory: s.canViewAllHistory === true,
  canManageKeys: s.canManageKeys === true,
  disabledProducts: s.disabledProducts || [],
});

export default mongoose.model('SubUser', subUserSchema);
