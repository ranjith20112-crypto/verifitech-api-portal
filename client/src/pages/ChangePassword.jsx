import { useState } from 'react';
import { useAuth } from '../auth.jsx';
import { friendly } from '../api.js';
import { Alert } from '../components/ui.jsx';

/** Client: change their own password (needs the current one). */
export default function ChangePassword() {
  const { changePassword } = useAuth();
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const longEnough = f.next.length >= 8;
  const matches = f.next === f.confirm;
  const different = f.next !== f.current;
  const ready = f.current && longEnough && matches && different && f.next.length <= 128;

  async function submit(e) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setError(''); setDone(false);
    try {
      await changePassword(f.current, f.next);
      setDone(true);
      setF({ current: '', next: '', confirm: '' });
    } catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  const type = show ? 'text' : 'password';
  return (
    <>
      <div className="page-head"><h1>Change password</h1></div>
      <section className="card narrow">
        <p className="muted">Enter your current password, then choose a new one. Use at least 8 characters; a mix of letters, numbers and symbols is safest.</p>
        <form onSubmit={submit}>
          <label htmlFor="pw-cur">Current password</label>
          <input id="pw-cur" type={type} autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />

          <label htmlFor="pw-new">New password</label>
          <input id="pw-new" type={type} autoComplete="new-password" maxLength={128} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
          {f.next && !longEnough && <div className="hint err">At least 8 characters</div>}
          {f.next && f.current && !different && <div className="hint err">Must be different from your current password</div>}

          <label htmlFor="pw-confirm">Confirm new password</label>
          <input id="pw-confirm" type={type} autoComplete="new-password" maxLength={128} value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
          {f.confirm && !matches && <div className="hint err">The passwords do not match</div>}

          <label className="check-row">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
          </label>

          <div className="form-actions">
            <button disabled={!ready || busy}>{busy ? 'Saving…' : 'Change password'}</button>
          </div>
        </form>
        {error && <Alert>{error}</Alert>}
        {done && <Alert kind="ok">Your password has been changed. Use the new password next time you sign in.</Alert>}
      </section>
    </>
  );
}
