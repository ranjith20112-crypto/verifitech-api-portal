import User from '../models/User.js';
import WalletTxn from '../models/WalletTxn.js';

const inr = (v, def) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : def;
};
/** Default price per check in paise, from server/.env (PRICE_PAN_INR / PRICE_AADHAAR_INR / PRICE_AADHAAR_PAN_INR / PRICE_SANCTIONS_INR). */
export const defaultPricePaise = (product) => {
  if (product === 'PAN') return inr(process.env.PRICE_PAN_INR, 400);
  if (product === 'AADHAAR_PAN') return inr(process.env.PRICE_AADHAAR_PAN_INR, 300);
  if (product === 'SANCTIONS') return inr(process.env.PRICE_SANCTIONS_INR, 500);
  return inr(process.env.PRICE_AADHAAR_INR, 400);
};

/** Price for a specific client: their custom price if the super admin set one, else the default. */
export const pricePaise = (product, user) => {
  const custom = { PAN: user?.pricePanPaise, AADHAAR: user?.priceAadhaarPaise, AADHAAR_PAN: user?.priceAadhaarPanPaise, SANCTIONS: user?.priceSanctionsPaise }[product];
  return custom == null ? defaultPricePaise(product) : custom;
};

export const toRupees = (paise) => Math.round(paise) / 100;
export const PRODUCTS = ['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS'];
export const prices = (user) => Object.fromEntries(PRODUCTS.map((p) => [p, toRupees(pricePaise(p, user))]));
export const defaultPrices = () => Object.fromEntries(PRODUCTS.map((p) => [p, toRupees(defaultPricePaise(p))]));

/**
 * Atomically takes the price of one check from the client's wallet.
 * Returns { txn, pricePaise } or { error: { status, body } } when the balance is too low.
 */
export async function chargeForCheck(username, product, description) {
  const client = await User.findOne({ username }).lean();
  const price = pricePaise(product, client);
  if (price === 0) return { txn: null, pricePaise: 0 };
  const user = await User.findOneAndUpdate(
    { username, walletPaise: { $gte: price } },
    { $inc: { walletPaise: -price } },
    { new: true }
  );
  if (!user) {
    const u = await User.findOne({ username }).lean();
    const bal = toRupees(u?.walletPaise || 0);
    return {
      error: {
        status: 402,
        body: { error: {
          code: 'WALLET_LOW',
          message: `Wallet balance ₹${bal.toFixed(2)} is too low. This check costs ₹${toRupees(price).toFixed(2)}. Please add funds.`,
          balance: bal,
          price: toRupees(price),
        } },
      },
    };
  }
  const txn = await WalletTxn.create({
    owner: username, type: 'charge', amountPaise: price, balanceAfterPaise: user.walletPaise, description, product,
  });
  return { txn, pricePaise: price, balancePaise: user.walletPaise };
}

/** Gives the money back for a check that failed upstream (not billed by the source). */
export async function refundCheck(txn, reason) {
  if (!txn) return null;
  const user = await User.findOneAndUpdate({ username: txn.owner }, { $inc: { walletPaise: txn.amountPaise } }, { new: true });
  if (!user) return null; // account deleted meanwhile
  await WalletTxn.create({
    owner: txn.owner, type: 'refund', amountPaise: txn.amountPaise, balanceAfterPaise: user.walletPaise,
    description: reason, product: txn.product, verificationId: txn.verificationId,
  });
  return user.walletPaise;
}

/** Super admin adds (credit) or removes (debit) funds. amountPaise > 0. */
export async function adjustWallet(username, type, amountPaise, note, by) {
  const filter = type === 'debit' ? { username, walletPaise: { $gte: amountPaise } } : { username };
  const inc = type === 'debit' ? -amountPaise : amountPaise;
  const user = await User.findOneAndUpdate(filter, { $inc: { walletPaise: inc } }, { new: true });
  if (!user) return null;
  const txn = await WalletTxn.create({
    owner: username, type, amountPaise, balanceAfterPaise: user.walletPaise,
    description: note || (type === 'credit' ? 'Funds added by administrator' : 'Funds deducted by administrator'), by,
  });
  const switchedToLive = type === 'credit' ? await autoEnableLive(username) : false;
  return { user, txn, switchedToLive };
}

/**
 * The first time funds are added to a Test-mode account, switch it to Live automatically.
 * Only once per account (liveSince is set): if the admin later switches it back to Test, top-ups don't override that.
 */
export async function autoEnableLive(username) {
  const r = await User.updateOne(
    { username, liveEnabled: false, liveSince: { $exists: false }, walletPaise: { $gt: 0 } },
    { $set: { liveEnabled: true, liveSince: new Date() } }
  );
  return r.modifiedCount === 1;
}

export const txnJSON = (t) => ({
  _id: t._id, type: t.type, amount: toRupees(t.amountPaise), balanceAfter: toRupees(t.balanceAfterPaise),
  description: t.description, product: t.product, by: t.by, createdAt: t.createdAt,
});
