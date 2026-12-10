import { useState } from 'react';
import { api, friendly, fmtDate, notifyWallet } from '../api.js';
import { PayOnline, usePayConfig } from './payOnline.jsx';

/**
 * Client: shown when the account balance can't cover a check.
 * No amounts are shown; the client just asks the administrator to recharge.
 */
export function RechargePanel({ wallet, text, sub }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const req = wallet?.recharge;
  const pay = usePayConfig();
  const online = !!pay?.canPay;

  async function send(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await api('/wallet/recharge-request', { note }); setNote(''); notifyWallet(); }
    catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  return (
    <div className="recharge" role="status">
      <div className="strong">{text || 'Your account balance is used up.'}</div>
      {online && <PayOnline compact />}
      {online && <div className="small muted" style={{ margin: '10px 0 4px' }}>Or ask your administrator to recharge:</div>}
      {req ? (
        <p className="small" style={{ margin: '6px 0 0' }}>
          ✓ Recharge requested on {fmtDate(req.createdAt)}. Your administrator has been notified, and checks start working again once it's added.
        </p>
      ) : (
        <>
          <p className="muted small" style={{ margin: '4px 0 10px' }}>{sub || 'Checks can\'t run until your administrator recharges your account. Send a request and they\'ll be notified.'}</p>
          <form className="recharge-form" onSubmit={send}>
            <input maxLength={200} placeholder="Note for your administrator (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
            <button disabled={busy}>{busy ? 'Sending…' : 'Request recharge'}</button>
          </form>
        </>
      )}
      {error && <div className="alert err small" style={{ marginTop: 8 }}>{error}</div>}
    </div>
  );
}
