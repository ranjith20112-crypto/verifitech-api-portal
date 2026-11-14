import { useEffect, useState } from 'react';
import { api, friendly, fmtDate, inr } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { RequestStatus } from '../components/walletRequests.jsx';
import { playCoin } from '../sound.js';

const FILTERS = [['pending', 'Waiting'], ['approved', 'Added'], ['rejected', 'Rejected'], ['all', 'All']];
const notifyBadge = () => window.dispatchEvent(new Event('walletreq:changed'));

function Row({ r, onDone }) {
  const [mode, setMode] = useState(null); // 'add' | 'reject'
  const [amount, setAmount] = useState(r.amount ? String(r.amount) : '');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const who = r.clientName || r.owner;
  const amtOk = /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) >= 1 && Number(amount) <= 1000000;

  async function act(path, body, okMsg) {
    setBusy(true); setError('');
    try {
      const res = await api(`/admin/wallet-requests/${r._id}/${path}`, body);
      if (path === 'approve') playCoin();
      onDone(res.switchedToLive ? `${okMsg} The account was switched to Live mode automatically (first recharge).` : okMsg);
    } catch (e) { setError(friendly(e)); if (e.code === 'ALREADY_REVIEWED') onDone(); }
    finally { setBusy(false); }
  }

  return (
    <>
      <tr>
        <td className="small nowrap">{fmtDate(r.createdAt)}</td>
        <td><div className="strong">{who}</div><div className="muted small">{r.owner}{!r.clientExists && ' · deleted'}</div></td>
        <td className={`num nowrap ${r.balance != null && r.balance <= 0 ? 'err-text' : ''}`}>{r.balance == null ? '—' : inr(r.balance)}</td>
        <td className="small">{r.note || '—'}</td>
        <td>
          <RequestStatus status={r.status} postpaid={r.postpaid} />
          {r.status === 'approved' && r.amount != null && <div className="small strong" style={{ marginTop: 4 }}>{inr(r.amount)} added</div>}
          {r.status !== 'pending' && <div className="muted small" style={{ marginTop: 2 }}>{r.reviewedBy} · {fmtDate(r.reviewedAt)}</div>}
          {r.status === 'rejected' && r.reason && <div className="small" style={{ marginTop: 2 }}>{r.reason}</div>}
        </td>
        <td className="nowrap">
          {r.status === 'pending' && !mode && r.clientExists && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="sm" onClick={() => setMode('add')} disabled={busy}>Add wallet</button>
              <button className="secondary sm danger" onClick={() => setMode('reject')} disabled={busy}>Reject</button>
            </div>
          )}
        </td>
      </tr>
      {(mode || error) && (
        <tr>
          <td colSpan={6}>
            {mode === 'add' && (
              <form className="inline-form" onSubmit={(e) => { e.preventDefault(); if (amtOk) act('approve', { amount, reference }, `${inr(Number(amount))} added to ${who}'s wallet. Invoice created.`); }}>
                <div className="amount-input"><span>₹</span><input autoFocus inputMode="decimal" aria-label="Amount to add" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
                <input style={{ flex: 1, minWidth: 180 }} maxLength={60} placeholder="Payment reference (optional)" value={reference} onChange={(e) => setReference(e.target.value)} />
                <button className="sm" disabled={busy || !amtOk}>{busy ? 'Adding…' : amtOk ? `Add ${inr(Number(amount))}` : 'Add'}</button>
                <button type="button" className="secondary sm" onClick={() => setMode(null)}>Cancel</button>
              </form>
            )}
            {mode === 'reject' && (
              <form className="inline-form" onSubmit={(e) => { e.preventDefault(); act('reject', { reason }, `Request from ${who} rejected.`); }}>
                <input style={{ flex: 1, minWidth: 220 }} autoFocus maxLength={200} placeholder="Reason, e.g. Payment not received" value={reason} onChange={(e) => setReason(e.target.value)} />
                <button className="sm danger secondary" disabled={busy || !reason.trim()}>Reject request</button>
                <button type="button" className="secondary sm" onClick={() => { setMode(null); setReason(''); }}>Cancel</button>
              </form>
            )}
            {error && <Alert>{error}</Alert>}
          </td>
        </tr>
      )}
    </>
  );
}

// Super admin: clients ask for a recharge here; you enter the amount and it's added to their wallet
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
          <h1>Recharge requests</h1>
          <p className="muted page-sub">Clients ask for a recharge when their balance runs out. Enter the amount to add it to their wallet. Clients never see amounts. You can also add wallet any time from Client accounts or the Dashboard.</p>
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
        {items && !items.length && <p className="muted">{status === 'pending' ? 'No recharge requests waiting. You’re all caught up.' : 'No requests.'}</p>}
        {items && items.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Requested</th><th>Client</th><th className="num">Balance now</th><th>Note</th><th>Status</th><th></th></tr></thead>
              <tbody>{items.map((r) => <Row key={r._id} r={r} onDone={done} />)}</tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
