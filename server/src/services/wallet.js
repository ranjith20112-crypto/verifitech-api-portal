import User from '../models/User.js';
import WalletTxn from '../models/WalletTxn.js';
import ApiSettings from '../models/ApiSettings.js';
import { notifyAdmins } from './push.js';

const inr = (v, def) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : def;
};
/** Default price per check in paise, from server/.env (PRICE_PAN_INR / PRICE_AADHAAR_INR / PRICE_AADHAAR_PAN_INR / PRICE_SANCTIONS_INR / PRICE_CIBIL_INR / PRICE_CIBIL_PDF_INR / PRICE_GST_INR / PRICE_BANK_INR / PRICE_BANK_BULK_INR / PRICE_DL_INR / PRICE_VOTER_INR / PRICE_PASSPORT_INR / PRICE_AADHAAR_VAL_INR / PRICE_COURT_SEARCH_INR / PRICE_COURT_CASE_INR / PRICE_LEGAL_CHECK_INR). */
export const defaultPricePaise = (product) => {
  if (product === 'PAN') return inr(process.env.PRICE_PAN_INR, 400);
  if (product === 'AADHAAR_PAN') return inr(process.env.PRICE_AADHAAR_PAN_INR, 300);
  if (product === 'SANCTIONS') return inr(process.env.PRICE_SANCTIONS_INR, 500);
  if (product === 'CIBIL') return inr(process.env.PRICE_CIBIL_INR, 5000);
  if (product === 'CIBIL_PDF') return inr(process.env.PRICE_CIBIL_PDF_INR, 5000);
  if (product === 'GST') return inr(process.env.PRICE_GST_INR, 300);
  if (product === 'BANK') return inr(process.env.PRICE_BANK_INR, 600);
  if (product === 'BANK_BULK') return inr(process.env.PRICE_BANK_BULK_INR, 2000); // per account in a bulk upload
  if (product === 'DL') return inr(process.env.PRICE_DL_INR, 500);
  if (product === 'VOTER') return inr(process.env.PRICE_VOTER_INR, 500);
  if (product === 'PASSPORT') return inr(process.env.PRICE_PASSPORT_INR, 500);
  if (product === 'AADHAAR_VAL') return inr(process.env.PRICE_AADHAAR_VAL_INR, 500);
  if (product === 'COURT_SEARCH') return inr(process.env.PRICE_COURT_SEARCH_INR, 200);
  if (product === 'COURT_CASE') return inr(process.env.PRICE_COURT_CASE_INR, 300); // full detail of one case (by CNR)
  if (product === 'LEGAL_CHECK') return inr(process.env.PRICE_LEGAL_CHECK_INR, 15000);
  return inr(process.env.PRICE_AADHAAR_INR, 400);
};

/** Price for a specific client: their custom price if the super admin set one, else the default. */
export const pricePaise = (product, user) => {
  const custom = { PAN: user?.pricePanPaise, AADHAAR: user?.priceAadhaarPaise, AADHAAR_PAN: user?.priceAadhaarPanPaise, SANCTIONS: user?.priceSanctionsPaise, CIBIL: user?.priceCibilPaise, CIBIL_PDF: user?.priceCibilPdfPaise, GST: user?.priceGstPaise, BANK: user?.priceBankPaise, BANK_BULK: user?.priceBankBulkPaise, DL: user?.priceDlPaise, VOTER: user?.priceVoterPaise, PASSPORT: user?.pricePassportPaise, AADHAAR_VAL: user?.priceAadhaarValPaise, COURT_SEARCH: user?.priceCourtSearchPaise, COURT_CASE: user?.priceCourtCasePaise, LEGAL_CHECK: user?.priceLegalCheckPaise }[product];
  return custom == null ? defaultPricePaise(product) : custom;
};

export const toRupees = (paise) => Math.round(paise) / 100;
export const PRODUCTS = ['PAN', 'AADHAAR', 'AADHAAR_PAN', 'SANCTIONS', 'CIBIL', 'CIBIL_PDF', 'GST', 'BANK', 'BANK_BULK', 'DL', 'VOTER', 'PASSPORT', 'AADHAAR_VAL', 'COURT_SEARCH', 'COURT_CASE', 'LEGAL_CHECK'];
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
    alertLowBalance(client, 0, 'empty');
    // Clients never see their balance or prices: just tell them to ask for a recharge
    return {
      error: {
        status: 402,
        body: { error: {
          code: 'WALLET_LOW',
          message: 'Your account balance is used up, so this check was not run. Request a recharge from your administrator.',
        } },
      },
    };
  }
  let txn;
  try {
    txn = await WalletTxn.create({
      owner: username, type: 'charge', amountPaise: price, balanceAfterPaise: user.walletPaise, description, product,
    });
  } catch (e) {
    // Couldn't record the charge: give the money back so the wallet never loses funds without a transaction
    await User.updateOne({ username }, { $inc: { walletPaise: price } });
    throw e;
  }
  if (user.walletPaise < await lowBalancePaise()) alertLowBalance(user, user.walletPaise, user.walletPaise < price ? 'empty' : 'low');
  return { txn, pricePaise: price, balancePaise: user.walletPaise };
}

/**
 * Takes one amount for a batch (e.g. a bulk upload: price per account × number of accounts) as a single wallet
 * transaction. Returns { txn, amountPaise, balancePaise } or { error } like chargeForCheck when the balance is too low.
 */
export async function chargeAmount(username, product, amountPaise, description) {
  if (amountPaise <= 0) return { txn: null, amountPaise: 0 };
  const user = await User.findOneAndUpdate({ username, walletPaise: { $gte: amountPaise } }, { $inc: { walletPaise: -amountPaise } }, { new: true });
  if (!user) {
    return { error: { status: 402, body: { error: { code: 'WALLET_LOW', message: 'Your account balance is not enough for this upload, so nothing was run. Request a recharge from your administrator, or upload fewer rows.' } } } };
  }
  let txn;
  try {
    txn = await WalletTxn.create({ owner: username, type: 'charge', amountPaise, balanceAfterPaise: user.walletPaise, description, product });
  } catch (e) {
    await User.updateOne({ username }, { $inc: { walletPaise: amountPaise } });
    throw e;
  }
  if (user.walletPaise < await lowBalancePaise()) alertLowBalance(user, user.walletPaise, 'low');
  return { txn, amountPaise, balancePaise: user.walletPaise };
}

/** Gives back part (or all) of a batch charge, e.g. one failed row of a bulk upload. Returns the new balance or null. */
export async function refundAmount(owner, product, amountPaise, reason) {
  if (!(amountPaise > 0)) return null;
  const user = await User.findOneAndUpdate({ username: owner }, { $inc: { walletPaise: amountPaise } }, { new: true });
  if (!user) return null;
  await WalletTxn.create({ owner, type: 'refund', amountPaise, balanceAfterPaise: user.walletPaise, description: reason, product });
  return user.walletPaise;
}

// ---------- Low-balance alerts for the super admin ----------
let thresholdCache = { at: 0, paise: 10000 };
/** Low-balance threshold in paise (Dashboard → Client wallets; default ₹100). Cached for 15 s. */
export async function lowBalancePaise() {
  if (Date.now() - thresholdCache.at < 15_000) return thresholdCache.paise;
  const s = await ApiSettings.findById('default', { lowBalanceInr: 1 }).lean();
  thresholdCache = { at: Date.now(), paise: Math.round((s?.lowBalanceInr ?? 100) * 100) };
  return thresholdCache.paise;
}
export const clearLowBalanceCache = () => { thresholdCache.at = 0; };

/** Push one alert per level ('low', then 'empty') until funds are added again. Fire-and-forget. */
function alertLowBalance(user, balancePaise, level) {
  if (!user || user.lowBalanceAlert === level || (level === 'low' && user.lowBalanceAlert === 'empty')) return;
  User.updateOne({ username: user.username, lowBalanceAlert: { $ne: level } }, { lowBalanceAlert: level })
    .then((r) => {
      if (!r.modifiedCount) return; // already alerted (another request got there first)
      const who = user.name ? `${user.name} (${user.username})` : user.username;
      const bal = toRupees(balancePaise).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
      notifyAdmins(level === 'empty'
        ? { title: `Wallet empty: ${who}`, body: `${who} can't run checks until you add funds. Balance ${bal}.`, url: '/dashboard#wallets', tag: `lowbal-${user.username}` }
        : { title: `Low wallet: ${who}`, body: `Balance is down to ${bal}. Add wallet before it runs out.`, url: '/dashboard#wallets', tag: `lowbal-${user.username}` });
    })
    .catch(() => {});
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
  if (type === 'credit' && user.lowBalanceAlert && user.walletPaise >= await lowBalancePaise()) {
    await User.updateOne({ username }, { lowBalanceAlert: null }); // topped up: alert again next time it runs low
  }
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
