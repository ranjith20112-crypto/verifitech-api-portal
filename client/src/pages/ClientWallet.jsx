import { useEffect, useState } from 'react';
import { api, friendly, inr } from '../api.js';
import { TxnTable } from '../components/walletTxns.jsx';
import { RechargePanel } from '../components/recharge.jsx';
import { PayOnline } from '../components/payOnline.jsx';
import { useTestMode } from '../testmode.jsx';
import { Alert } from '../components/ui.jsx';

// Client: wallet balance and transactions. Only reachable when the super admin has switched on "Show wallet".
export default function ClientWallet() {
  const { wallet } = useTestMode();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    // Balance hidden by the administrator (403 WALLET_HIDDEN): the page still offers "Add money online"
    const load = () => api('/wallet/transactions').then((d) => { setData(d); setError(''); }).catch((e) => (e.code === 'WALLET_HIDDEN' ? setHidden(true) : setError(friendly(e))));
    load();
    window.addEventListener('wallet:changed', load);
    return () => window.removeEventListener('wallet:changed', load);
  }, []);

  const p = wallet?.prices;
  return (
    <>
      <div className="page-head"><h1>Wallet</h1></div>
      {error && <Alert>{error}</Alert>}
      {data && (
        <section className="card">
          <div className="wm-balance">
            <div><div className="wb-label">Current balance</div><div className="wb-value">{inr(data.balance)}</div></div>
            {p && <div className="muted small">Price per check: PAN {inr(p.PAN)} · Aadhaar {inr(p.AADHAAR)} · Aadhaar → PAN {inr(p.AADHAAR_PAN)} · Sanctions {inr(p.SANCTIONS)}{p.CIBIL != null && <> · CIBIL {inr(p.CIBIL)}</>}{p.CIBIL_PDF != null && <> · CIBIL PDF {inr(p.CIBIL_PDF)}</>}{p.GST != null && <> · GST {inr(p.GST)}</>}{p.BANK != null && <> · Bank account {inr(p.BANK)}</>}{p.BANK_BULK != null && <> · Bulk bank {inr(p.BANK_BULK)} per account</>}{p.DL != null && <> · Driving licence {inr(p.DL)}</>}{p.VOTER != null && <> · Voter ID {inr(p.VOTER)}</>}{p.PASSPORT != null && <> · Passport {inr(p.PASSPORT)}</>}{p.AADHAAR_VAL != null && <> · Aadhaar validation {inr(p.AADHAAR_VAL)}</>}{p.COURT_SEARCH != null && <> · Court case search {inr(p.COURT_SEARCH)}</>}{p.COURT_CASE != null && <> · Court case detail {inr(p.COURT_CASE)}</>}{p.LEGAL_CHECK != null && <> · Legal check {inr(p.LEGAL_CHECK)}</>}</div>}
          </div>
          {wallet && <RechargePanel wallet={wallet} text={wallet.empty ? 'Your balance is too low for some checks.' : 'Need more balance?'}
            sub={wallet.empty ? undefined : 'Send a request and your administrator will be notified to recharge your wallet.'} />}
          <h3>Transactions</h3>
          <TxnTable txns={data.txns} />
        </section>
      )}
      {hidden && (
        <section className="card narrow">
          <h3 style={{ marginTop: 0 }}>Add money to your wallet</h3>
          <PayOnline />
          <p className="muted small" style={{ marginBottom: 0 }}>Your administrator manages the balance display for this account. Payments are added to your wallet as soon as they are confirmed.</p>
        </section>
      )}
      {!data && !error && !hidden && <p className="muted">Loading…</p>}
    </>
  );
}
