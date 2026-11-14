import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { friendly } from '../api.js';
import { Alert, Brand, ProductOf } from '../components/ui.jsx';

export default function Login() {
  const { loggedIn, login, isSuper } = useAuth();
  const loc = useLocation();
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
      <form className="auth-form" onSubmit={submit}>
        <Brand size="lg" />
        <h1>Sign in</h1>
        <p className="muted">Use the username and password from your administrator.</p>
        <label htmlFor="u">Username</label>
        <input id="u" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} autoFocus />
        <label htmlFor="p">Password</label>
        <input id="p" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} />
        <button className="block" disabled={!u || !p || busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {error && <Alert>{error}</Alert>}
        <ProductOf />
      </form>
      </div>
    </div>
  );
}
