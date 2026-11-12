import { useEffect, useState } from 'react';
import { api, friendly, fmtDate, inr } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { RequestStatus } from '../components/walletRequests.jsx';

const FILTERS = [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']];
const notifyBadge = () => window.dispatchEvent(new Event('walletreq:changed'));

function Row({ r, onDone }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function act(path, body, okMsg) {
    setBusy(true); setError('');
    try { const res = await api(`/admin/wallet-requests/${r._id}/${path}`, body); onDone(res.switchedToLive ? `${okMsg} The account was switched to Live mode automatically (first top-up).` : okMsg); }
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
          <RequestStatus status={r.status} />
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
