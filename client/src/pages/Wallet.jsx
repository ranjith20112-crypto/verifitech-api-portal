import { useEffect, useState } from 'react';
import { api, friendly, fmtDate, inr, notifyWallet } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { MyRequests } from '../components/walletRequests.jsx';
import { playCoin } from '../sound.js';

const MAX_PENDING = 5;

let checkoutScript;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  checkoutScript ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = resolve;
    s.onerror = () => { checkoutScript = null; reject(new Error('Could not load the payment window. Check your internet connection and try again.')); };
    document.body.appendChild(s);
  });
  return checkoutScript;
}

function PayOnline({ cfg, onPaid }) {
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const n = Number(amount);
  const valid = /^\d+(\.\d{1,2})?$/.test(amount) && n >= cfg.min && n <= cfg.max;

  async function pay(e) {
    e.preventDefault(); if (!valid) return;
    setBusy(true); setError(''); setMsg('');
    try {
      await loadCheckout();
      const o = await api('/wallet/razorpay/order', { amount });
      const rzp = new window.Razorpay({
        key: o.keyId, order_id: o.orderId, amount: o.amount, currency: 'INR',
        name: 'Verifitech', description: 'Wallet top-up',
        prefill: { name: o.name, email: o.email, contact: o.phone },
        theme: { color: '#0d8b8a' },
        handler: async (resp) => {
          try {
            const r = await api('/wallet/razorpay/verify', resp);
            setMsg(`Payment successful. ${inr(r.amount)} added to your wallet. New balance ${inr(r.balance)}.${r.switchedToLive ? ' Your account is now in Live mode.' : ''}`);
            playCoin(); setAmount(''); notifyWallet(); onPaid();
          } catch (err) { setError(friendly(err)); }
          finally { setBusy(false); }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rzp.on('payment.failed', (r) => { setError(`Payment failed: ${r.error?.description || 'please try again'}. No money was added.`); setBusy(false); });
      rzp.open();
    } catch (err) { setError(friendly(err)); setBusy(false); }
  }

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <div className="card-head">
        <h2 style={{ margin: 0 }}>Add money online</h2>
        {cfg.test && <span className="pill pending">Razorpay test mode</span>}
      </div>
      <p className="muted small">Pay by UPI, card, net banking or wallet. The money is added to your wallet as soon as the payment succeeds, and an invoice is created.</p>
      <form onSubmit={pay} className="pay-form">
        <div className="amount-input"><span>₹</span><input inputMode="decimal" aria-label="Amount" placeholder="e.g. 500" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        <button disabled={busy || !valid}>{busy ? 'Processing…' : valid ? `Pay ${inr(n)}` : 'Pay'}</button>
      </form>
      <div className="quick-amts">
        {[500, 1000, 2000, 5000].map((v) => <button key={v} type="button" className="secondary sm" onClick={() => setAmount(String(v))}>{inr(v)}</button>)}
      </div>
      {error && <Alert>{error}</Alert>}
      {msg && <Alert kind="ok">{msg}</Alert>}
    </section>
  );
}

function RequestTopup({ online, postpaid, onAdded }) {
  const [items, setItems] = useState(null);
  const [f, setF] = useState({ amount: '', reference: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => api('/wallet/requests').then(setItems).catch((e) => setError(friendly(e)));
  useEffect(() => { load(); }, []);
  const pending = items ? items.filter((r) => r.status === 'pending').length : 0;

  async function submit(e) {
    e.preventDefault(); setBusy(true); setError(''); setMsg('');
    try {
      const r = await api('/wallet/requests', f);
      setMsg(r.credited
        ? `${inr(r.amount)} added to your wallet. New balance ${inr(r.balance)}.${r.switchedToLive ? ' Your account is now in Live mode.' : ''} Your administrator will bill you for it.`
        : `Request for ${inr(r.amount)} sent. Your administrator will review it, and the money is added once it's approved.`);
      if (r.credited) { playCoin(); onAdded?.(); notifyWallet(); }
      setF({ amount: '', reference: '', note: '' });
      load();
    } catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <h2>{postpaid ? 'Add funds' : online ? 'Paid another way? Request a top-up' : 'Request a top-up'}</h2>
      <p className="muted small">{postpaid
        ? 'The amount is added to your wallet immediately. Your administrator will bill you for it.'
        : <>{online ? 'For bank transfers or other payments made outside the website. ' : ''}Ask your administrator to add funds. Money is added only after approval.</>}</p>
      <form onSubmit={submit}>
        <div className="grid3">
          <div><label htmlFor="tu-amt">Amount (₹) *</label><input id="tu-amt" inputMode="decimal" placeholder="e.g. 500" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^0-9.]/g, '') })} required /></div>
          {/* <div><label htmlFor="tu-ref">Payment reference</label><input id="tu-ref" maxLength={60} placeholder="UTR / transaction ID" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></div>
       */}
          
          <div><label htmlFor="tu-note">Note</label><input id="tu-note" maxLength={200} placeholder="Optional" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
        </div>
        
        <div className="form-actions">
          <button disabled={busy || !f.amount || (!postpaid && pending >= MAX_PENDING)}>{busy ? (postpaid ? 'Adding…' : 'Sending…') : postpaid ? 'Add to wallet' : 'Send request'}</button>
          {!postpaid && pending >= MAX_PENDING && <span className="muted small" style={{ alignSelf: 'center' }}>You have {pending} requests waiting for review.</span>}
        </div>
      </form>
      {error && <Alert>{error}</Alert>}
      {msg && <Alert kind="ok">{msg}</Alert>}
      <h3 style={{ marginTop: 20 }}>Your requests</h3>
      {items ? <MyRequests items={items} /> : <p className="muted">Loading…</p>}
    </section>
  );
}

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
  const [pay, setPay] = useState(null);
  const loadWallet = () => api('/wallet').then(setW).catch((e) => setError(friendly(e)));
  useEffect(() => { loadWallet(); api('/wallet/razorpay/config').then(setPay).catch(() => {}); }, []);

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
              <div className="wh-note">{w.billingMode === 'postpaid' ? 'Add funds below: they are added immediately and billed to you later.' : pay?.enabled ? 'Add money online below, or send a top-up request.' : 'To add funds, send a top-up request below.'}</div>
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
              <div className="wb-label">Sanctions screening</div>
              <div className="pc-value">{inr(w.prices.SANCTIONS)}<span> / check</span></div>
              <div className="muted small">Charged per completed screening, clear or possible match.</div>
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
          {pay?.enabled && <PayOnline cfg={pay} onPaid={loadWallet} />}
          <RequestTopup online={!!pay?.enabled} postpaid={w.billingMode === 'postpaid'} onAdded={loadWallet} />
          <section className="card" style={{ marginTop: 16 }}>
            <h2>Transactions</h2>
            <TxnTable txns={w.txns} />
          </section>
        </>
      )}
    </>
  );
}
