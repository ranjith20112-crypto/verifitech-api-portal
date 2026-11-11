import { useEffect, useState } from 'react';
import { api, friendly, fmtDate, inr } from '../api.js';
import { Alert } from '../components/ui.jsx';

const TYPE = {
  credit: { label: 'Added', sign: '+', tone: 'pos' },
  refund: { label: 'Refund', sign: '+', tone: 'pos' },
  charge: { label: 'Charge', sign: '−', tone: 'neg' },
  debit: { label: 'Deducted', sign: '−', tone: 'neg' },
};

export function TxnTable({ txns, showBy }) {
  if (!txns.length) return <p className="muted">No transactions yet.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Date</th><th>Type</th><th>Description</th><th className="num">Amount</th><th className="num">Balance</th>{showBy && <th>By</th>}</tr></thead>
        <tbody>
          {txns.map((t) => {
            const m = TYPE[t.type] || TYPE.charge;
            return (
              <tr key={t._id}>
                <td className="small nowrap">{fmtDate(t.createdAt)}</td>
                <td><span className={`txn-type ${m.tone}`}>{m.label}</span></td>
                <td>{t.description || '—'}</td>
                <td className={`num nowrap amt ${m.tone}`}>{m.sign}{inr(t.amount)}</td>
                <td className="num nowrap">{inr(t.balanceAfter)}</td>
                {showBy && <td className="small">{t.by || '—'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function Wallet() {
  const [w, setW] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/wallet').then(setW).catch((e) => setError(friendly(e))); }, []);

  return (
    <>
      <div className="page-head"><h1>Wallet</h1></div>
      {error && <Alert>{error}</Alert>}
      {w && (
        <>
          <div className="wallet-grid">
            <div className={`wallet-hero ${w.balance < Math.max(w.prices.PAN, w.prices.AADHAAR) ? 'low' : ''}`}>
              <div className="wb-label">Available balance</div>
              <div className="wh-value">{inr(w.balance)}</div>
              <div className="wh-note">To add funds, contact your Verifitech administrator.</div>
            </div>
            <div className="price-card">
              <div className="wb-label">PAN verification</div>
              <div className="pc-value">{inr(w.prices.PAN)}<span> / check</span></div>
              <div className="muted small">Charged per completed check, including PANs with no record.</div>
            </div>
            <div className="price-card">
              <div className="wb-label">Aadhaar → PAN check</div>
              <div className="pc-value">{inr(w.prices.AADHAAR_PAN)}<span> / check</span></div>
              <div className="muted small">Charged per completed check, including Aadhaars with no linked PAN.</div>
            </div>
            <div className="price-card">
              <div className="wb-label">Aadhaar (DigiLocker)</div>
              <div className="pc-value">{inr(w.prices.AADHAAR)}<span> / verification</span></div>
              <div className="muted small">Charged when the link is created. Checking the result is free.</div>
            </div>
          </div>
          <div className="callout">
            Charges apply to the portal and to <strong>live</strong> API keys. Test keys are free. If a check fails because of a problem on the verification service's side, the charge is refunded automatically. Total spent so far: <strong>{inr(w.totalSpent)}</strong>.
          </div>
          <section className="card" style={{ marginTop: 16 }}>
            <h2>Transactions</h2>
            <TxnTable txns={w.txns} />
          </section>
        </>
      )}
    </>
  );
}
