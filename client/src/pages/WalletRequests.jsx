import { useEffect, useState } from 'react';
import { api, friendly, fmtDate, inr } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { RequestStatus } from '../components/walletRequests.jsx';
import { playCoin } from '../sound.js';

const FILTERS = [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']];
const notifyBadge = () => window.dispatchEvent(new Event('walletreq:changed'));

function Row({ r, onDone }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function act(path, body, okMsg) {
    setBusy(true); setError('');
    try { const res = await api(`/admin/wallet-requests/${r._id}/${path}`, body); if (path === 'approve') playCoin(); onDone(res.switchedToLive ? `${okMsg} The account was switched to Live mode automatically (first top-up).` : okMsg); }
    catch (e) { setError(friendly(e)); if (e.code === 'ALREADY_REVIEWED') onDone(); }
    finally { setBusy(false); }
  }
  const approve = () => {
    if (!window.confirm(`Add ${inr(r.amount)} to ${r.clientName || r.owner}'s wallet?${r.reference ? `\n\nPayment reference: ${r.reference}` : ''}\n\nCheck you've received the payment first. An invoice is created automatically.`)) return;
    act('approve', {}, `${inr(r.amount)} added to ${r.clientName || r.owner}'s wallet. Invoice created.`);
  };

  return (
    <>
      <tr>
        <td className="small nowrap">{fmtDate(r.createdAt)}</td>
        <td><div className="strong">{r.clientName || r.owner}</div><div className="muted small">{r.owner}{!r.clientExists && ' · deleted'}</div></td>
        <td className="num nowrap strong">{inr(r.amount)}</td>
        <td className="small">{r.reference || '—'}</td>
        <td className="small">{r.note || '—'}</td>
        <td>
          <RequestStatus status={r.status} postpaid={r.postpaid} />
          {r.status !== 'pending' && <div className="muted small" style={{ marginTop: 4 }}>{r.reviewedBy} · {fmtDate(r.reviewedAt)}</div>}
          {r.status === 'rejected' && r.reason && <div className="small" style={{ marginTop: 2 }}>{r.reason}</div>}
        </td>
        <td className="nowrap">
          {r.status === 'pending' && !rejecting && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="sm" onClick={approve} disabled={busy}>{busy ? '…' : 'Approve'}</button>
              <button className="secondary sm danger" onClick={() => setRejecting(true)} disabled={busy}>Reject</button>
            </div>
          )}
        </td>
      </tr>
      {(rejecting || error) && (
        <tr>
          <td colSpan={7}>
            {rejecting && (
              <form style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); act('reject', { reason }, `Request from ${r.clientName || r.owner} rejected.`); }}>
                <input style={{ flex: 1, minWidth: 220 }} autoFocus maxLength={200} placeholder="Reason shown to the client, e.g. Payment not received" value={reason} onChange={(e) => setReason(e.target.value)} />
                <button className="sm danger secondary" disabled={busy || !reason.trim()}>Reject request</button>
                <button type="button" className="secondary sm" onClick={() => { setRejecting(false); setReason(''); }}>Cancel</button>
              </form>
            )}
            {error && <Alert>{error}</Alert>}
          </td>
        </tr>
      )}
    </>
  );
}

// Which top-up methods clients see. Manual requests are always on; Razorpay is off until switched on here.
function PaymentMethods() {
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api('/admin/payment-settings').then(setCfg).catch((e) => setError(friendly(e))); }, []);

  async function setMode(mode) {
    if (mode === cfg?.billingMode) return;
    if (mode === 'postpaid' && !window.confirm('Switch to POSTPAID?\n\nEvery client\'s top-up request will be added to their wallet IMMEDIATELY, without your approval. You collect the payment afterwards.\n\nOnly use this if you trust all your clients to pay.')) return;
    setBusy(true); setError('');
    try { setCfg(await api('/admin/payment-settings', { billingMode: mode }, 'PUT')); }
    catch (e) { setError(friendly(e)); }
    finally { setBusy(false); }
  }

  async function toggle(on) {
    if (on && !window.confirm('Show "Add money online" (Razorpay) on every client\'s Wallet page?\n\nPayments are credited to the wallet automatically, with an invoice.')) return;
    setBusy(true); setError('');
    try { setCfg(await api('/admin/payment-settings', { razorpayOn: on }, 'PUT')); }
    catch (e) { setError(friendly(e)); }
    finally { setBusy(false); }
  }

  return (
    <section className="card">
      <h2>Payment methods</h2>
      <p className="muted small">Choose how clients can add money to their wallet.</p>
      <div className="pay-methods">
        <div className="pay-method">
          <div>
            <div className="strong">Top-up approval {cfg && <span className={`pill ${cfg.billingMode === 'postpaid' ? 'pending' : 'verified'}`} style={{ marginLeft: 6 }}>{cfg.billingMode === 'postpaid' ? 'Postpaid' : 'Prepaid'}</span>}</div>
            <div className="muted small">
              {cfg?.billingMode === 'postpaid'
                ? 'Postpaid: a client\'s top-up request is added to their wallet immediately. No approval needed; you collect payment afterwards. Requests appear below as "Added (postpaid)".'
                : 'Prepaid: the client pays you (UPI, bank transfer) and sends a request with the payment reference. Money is added only after you approve it here.'}
            </div>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Top-up approval">
            <button type="button" role="radio" aria-checked={cfg?.billingMode !== 'postpaid'} className={cfg && cfg.billingMode !== 'postpaid' ? 'on live' : ''} disabled={!cfg || busy} onClick={() => setMode('prepaid')}>Prepaid</button>
            <button type="button" role="radio" aria-checked={cfg?.billingMode === 'postpaid'} className={cfg?.billingMode === 'postpaid' ? 'on test' : ''} disabled={!cfg || busy} onClick={() => setMode('postpaid')}>Postpaid</button>
          </div>
        </div>
        <div className="pay-method">
          <div>
            <div className="strong">Online payment (Razorpay) {cfg?.razorpayTest && cfg?.razorpayKeysSet && <span className="pill pending" style={{ marginLeft: 6 }}>Test keys</span>}</div>
            <div className="muted small">
              {cfg && !cfg.razorpayKeysSet
                ? 'Not set up: add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the server environment, then restart.'
                : 'Client pays by UPI, card or net banking; the wallet is credited automatically.'}
            </div>
          </div>
          <label className={`test-toggle pay-toggle${cfg?.razorpayOn ? ' on' : ''}`}>
            <input type="checkbox" checked={!!cfg?.razorpayOn} disabled={!cfg || busy || (!cfg.razorpayKeysSet && !cfg.razorpayOn)} onChange={(e) => toggle(e.target.checked)} />
            <span className="switch" aria-hidden="true" />
            {cfg?.razorpayOn ? 'Shown to clients' : 'Hidden'}
          </label>
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
    </section>
  );
}

// Super admin: review clients' wallet top-up requests
export default function WalletRequests() {
  const [status, setStatus] = useState('pending');
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => api(`/admin/wallet-requests?status=${status}`).then(setItems).catch((e) => setError(friendly(e)));
  useEffect(() => { setItems(null); load(); }, [status]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
    return () => clearInterval(t);
  }, [status]);

  const done = (okMsg) => { if (okMsg) setMsg(okMsg); load(); notifyBadge(); };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Wallet requests</h1>
          <p className="muted page-sub">Clients ask for top-ups here. Approving adds the money to their wallet and creates an invoice.</p>
        </div>
      </div>
      <PaymentMethods />
      <section className="card">
        <div className="filters" style={{ gridTemplateColumns: '1fr' }}>
          <select value={status} onChange={(e) => { setMsg(''); setStatus(e.target.value); }} aria-label="Status">
            {FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {error && <Alert>{error}</Alert>}
        {msg && <Alert kind="ok">{msg}</Alert>}
        {!items && !error && <p className="muted">Loading…</p>}
        {items && !items.length && <p className="muted">{status === 'pending' ? 'No pending requests. You’re all caught up.' : 'No requests.'}</p>}
        {items && items.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Requested</th><th>Client</th><th className="num">Amount</th><th>Reference</th><th>Note</th><th>Status</th><th></th></tr></thead>
              <tbody>{items.map((r) => <Row key={r._id} r={r} onDone={done} />)}</tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
