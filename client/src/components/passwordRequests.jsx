import { useEffect, useState } from 'react';
import { api, friendly, fmtDate } from '../api.js';
import { Alert, CopyButton } from './ui.jsx';

/** Tell the menu badges to refresh after a request is handled. */
export const notifyPasswordRequests = () => window.dispatchEvent(new Event('pwreq:changed'));

/** Number of open forgot-password requests at `path` (…/count), refreshed every 30 s, on focus and after a change. */
export function usePendingCount(path, enabled) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    const load = () => api(path).then((r) => setN(r.pending)).catch(() => {});
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
    window.addEventListener('pwreq:changed', load);
    window.addEventListener('focus', load);
    return () => { clearInterval(t); window.removeEventListener('pwreq:changed', load); window.removeEventListener('focus', load); };
  }, [path, enabled]);
  return n;
}

function RequestRow({ base, r, minLength, onDone }) {
  const [p, setP] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function reset(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { await api(`${base}/${r._id}/reset`, { password: p }); onDone({ username: r.username, name: r.name, password: p }); }
    catch (err) { setError(friendly(err)); setBusy(false); }
  }
  async function dismiss() {
    if (!window.confirm(`Dismiss the request from "${r.username}" without changing their password?`)) return;
    setBusy(true); setError('');
    try { await api(`${base}/${r._id}/dismiss`, {}); onDone(null); }
    catch (err) { setError(friendly(err)); setBusy(false); }
  }
  return (
    <tr>
      <td><div className="strong">{r.name || '—'}</div><div className="mono small muted">{r.username}</div>{!r.accountExists && <div className="hint err">Account no longer exists</div>}</td>
      <td className="small">{r.note || <span className="muted">—</span>}</td>
      <td className="small nowrap">{fmtDate(r.createdAt)}</td>
      <td>
        {r.status === 'pending' ? (
          <form className="inline-form" onSubmit={reset}>
            <input type="text" placeholder={`New password (${minLength}+ chars)`} maxLength={128} value={p} onChange={(e) => setP(e.target.value)} disabled={!r.accountExists} aria-label={`New password for ${r.username}`} />
            <button className="sm" disabled={busy || p.length < minLength || !r.accountExists}>{busy ? 'Saving…' : 'Set password'}</button>
            <button type="button" className="secondary sm" onClick={dismiss} disabled={busy}>Dismiss</button>
            {error && <span className="hint err">{error}</span>}
          </form>
        ) : (
          <span className={`pill ${r.status === 'done' ? 'verified' : 'pending'}`}>{r.status === 'done' ? 'Password set' : 'Dismissed'}</span>
        )}
      </td>
    </tr>
  );
}

/**
 * Forgot-password requests and the form to set a new password.
 * base = '/admin/password-requests' (super admin: client owners) or '/password-requests' (client owner: their sub users).
 */
export function PasswordRequestList({ base, minLength, emptyText }) {
  const [items, setItems] = useState(null);
  const [all, setAll] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const load = () => api(`${base}${all ? '?status=all' : ''}`).then(setItems).catch((e) => setError(friendly(e)));
  useEffect(() => { load(); }, [base, all]);
  const handled = (d) => { setDone(d); load(); notifyPasswordRequests(); };

  return (
    <>
      <div className="svc-bulk">
        <span className="small strong">{items ? `${items.filter((i) => i.status === 'pending').length} waiting` : ''}</span>
        <label className="check-row" style={{ margin: 0 }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show handled requests</label>
      </div>
      {error && <Alert>{error}</Alert>}
      {done && (() => {
        const details = `Login: ${window.location.origin}/login\nUsername: ${done.username}\nNew password: ${done.password}`;
        return (
          <div className="alert ok">
            <strong>New password set for {done.name || done.username}.</strong> Share these details with them:
            <pre className="creds">{details}</pre>
            <CopyButton text={details} label="Copy login details" />
          </div>
        );
      })()}
      {!items && !error && <p className="muted">Loading…</p>}
      {items?.length === 0 && <p className="muted">{emptyText}</p>}
      {items?.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Who</th><th>Note</th><th>Requested</th><th>New password</th></tr></thead>
            <tbody>{items.map((r) => <RequestRow key={r._id} base={base} r={r} minLength={minLength} onDone={handled} />)}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
