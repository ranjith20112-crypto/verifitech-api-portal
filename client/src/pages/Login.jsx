import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { api, friendly } from '../api.js';
import { Alert, Brand, ProductOf } from '../components/ui.jsx';

/** Forgot password: client owners' requests go to the super admin, sub users' to their account owner. */
function ForgotPassword({ initialUser, onBack }) {
  const [u, setU] = useState(initialUser || '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { const r = await api('/auth/forgot-password', { username: u.trim(), note: note.trim() }); setSent(r.message); }
    catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }
  return (
    <form className="auth-form" onSubmit={submit}>
      <Brand size="lg" />
      <h1>Forgot password</h1>
      {sent ? (
        <>
          <Alert kind="ok">{sent}</Alert>
          <button type="button" className="block" onClick={onBack}>Back to sign in</button>
        </>
      ) : (
        <>
          <p className="muted">Enter your username. Client accounts: your administrator is notified. Sub users: your account owner is notified. They will set a new password and share it with you.</p>
          <label htmlFor="fu">Username</label>
          <input id="fu" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} autoFocus />
          <label htmlFor="fn">Message (optional)</label>
          <input id="fn" maxLength={200} placeholder="e.g. call me on 98xxxxxx10" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="block" disabled={!u.trim() || busy}>{busy ? 'Sending…' : 'Send request'}</button>
          <button type="button" className="ghost block" onClick={onBack}>← Back to sign in</button>
          {error && <Alert>{error}</Alert>}
        </>
      )}
      <ProductOf />
    </form>
  );
}

export default function Login() {
  const { loggedIn, login, isSuper } = useAuth();
  const loc = useLocation();
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [forgot, setForgot] = useState(false);

  if (loggedIn) return <Navigate to={isSuper ? '/users' : (loc.state?.from || '/')} replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { await login(u, p); }
    catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  return (
    <div className="auth-split">
      <aside className="auth-hero">
        <div className="hero-inner">
          <div className="hero-kicker">Verify First. Build Trust.</div>
          <h2>Identity verification APIs, in one portal.</h2>
          <ul className="hero-list">
            <li>PAN verification against Income Tax records</li>
            <li>Aadhaar KYC through DigiLocker consent</li>
            <li>Full audit history for every check</li>
          </ul>
        </div>
      </aside>
      <div className="auth-form-wrap">
      {forgot ? <ForgotPassword initialUser={u} onBack={() => setForgot(false)} /> : (
      <form className="auth-form" onSubmit={submit}>
        <Brand size="lg" />
        <h1>Sign in</h1>
        <p className="muted">Use the username and password from your administrator.</p>
        <label htmlFor="u">Username</label>
        <input id="u" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} autoFocus />
        <label htmlFor="p">Password</label>
        <input id="p" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} />
        <button className="block" disabled={!u || !p || busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" className="ghost block" onClick={() => setForgot(true)}>Forgot password?</button>
        {error && <Alert>{error}</Alert>}
        <ProductOf />
      </form>
      )}
      </div>
    </div>
  );
}
