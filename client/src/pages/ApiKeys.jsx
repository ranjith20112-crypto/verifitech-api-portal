import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, friendly, fmtDate } from '../api.js';
import { Alert, CopyButton } from '../components/ui.jsx';
import { useTestMode } from '../testmode.jsx';

function NewKeyReveal({ k, onClose }) {
  return (
    <div className="modal-scrim">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="newkey-title">
        <h2 id="newkey-title">Your new {k.mode} API key</h2>
        <Alert kind="warn">Copy this key now. For your security it is shown <strong>only once</strong> and can't be viewed again.</Alert>
        <div className="linkbox key-reveal">
          <code className="mono">{k.key}</code>
          <CopyButton text={k.key} label="Copy key" />
        </div>
        <p className="muted small">Store it on your server, for example in an environment variable such as <code>VERIFITECH_API_KEY</code>. Never put it in browser or mobile app code.</p>
        <div className="form-actions">
          <button onClick={onClose}>I've saved my key</button>
          <Link className="btn secondary" to="/docs">Open integration guide</Link>
        </div>
      </div>
    </div>
  );
}

export default function ApiKeys() {
  const [keys, setKeys] = useState(null);
  const [name, setName] = useState('');
  const [mode, setMode] = useState('test');
  const { testMode: accountTest, ready } = useTestMode();
  const liveLocked = ready && accountTest;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);

  const load = () => api('/keys').then(setKeys).catch((e) => setError(friendly(e)));
  useEffect(() => { load(); }, []);

  async function create(e) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const k = await api('/keys', { name: name.trim(), mode });
      setCreated(k); setName(''); load();
    } catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  async function revoke(k) {
    if (!window.confirm(`Revoke "${k.name}"? Any application using this key will stop working immediately.`)) return;
    setError('');
    try { await api(`/keys/${k._id}`, undefined, 'DELETE'); load(); }
    catch (err) { setError(friendly(err)); }
  }

  const allActive = keys?.filter((k) => !k.revokedAt) || [];
  const active = allActive.filter((k) => k.mode === mode);
  const count = (m) => allActive.filter((k) => k.mode === m).length;
  const pick = (m) => { if (m === 'live' && liveLocked) return; setMode(m); };
  const revoked = keys?.filter((k) => k.revokedAt) || [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>API Keys</h1>
          <p className="muted page-sub">Use API keys to call PAN and Aadhaar verification from your own application.</p>
        </div>
        <Link className="btn secondary" to="/docs">Integration guide →</Link>
      </div>

      <div className="mode-explain" role="tablist" aria-label="Key mode">
        <button type="button" role="tab" aria-selected={mode === 'test'} className={`mode-card tab ${mode === 'test' ? 'selected test' : ''}`} onClick={() => pick('test')}>
          <span className="pill pending">Test</span>
          <span className="mc-text"><strong>Free sandbox.</strong> Returns sample data, never touches real records. Use while building.</span>
          <span className="mc-count">{count('test')} key{count('test') === 1 ? '' : 's'}</span>
        </button>
        <button type="button" role="tab" aria-selected={mode === 'live'} className={`mode-card tab ${mode === 'live' ? 'selected live' : ''} ${liveLocked ? 'locked' : ''}`} onClick={() => pick('live')}
          title={liveLocked ? 'Live mode is not enabled for your account yet' : ''}>
          <span className="pill verified">Live</span>
          <span className="mc-text">{liveLocked
            ? <><strong>Locked.</strong> Your account is in Test mode. Ask your administrator to enable Live mode.</>
            : <><strong>Real verifications.</strong> Every call checks real records and is billed. Use in production.</>}</span>
          <span className="mc-count">{liveLocked ? '🔒' : `${count('live')} key${count('live') === 1 ? '' : 's'}`}</span>
        </button>
      </div>

      <section className="card">
        <h2>Create a key</h2>
        <form onSubmit={create} className="key-form">
          <div className="key-name">
            <label htmlFor="kn">Key name</label>
            <input id="kn" value={name} maxLength={60} placeholder='e.g. "Production server"' onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label id="mode-label">Mode</label>
            <div className="segmented" role="radiogroup" aria-labelledby="mode-label">
              {['test', 'live'].map((m) => (
                <button type="button" key={m} role="radio" aria-checked={mode === m}
                  className={mode === m ? `on ${m}` : ''} disabled={m === 'live' && liveLocked} onClick={() => pick(m)}>
                  {m === 'test' ? 'Test' : 'Live'}
                </button>
              ))}
            </div>
          </div>
          <button className="key-submit" disabled={!name.trim() || busy}>{busy ? 'Creating…' : 'Create key'}</button>
        </form>
        {error && <Alert>{error}</Alert>}
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <h2>Active {mode} keys</h2>
        {!keys && !error && <p className="muted">Loading…</p>}
        {keys && active.length === 0 && <p className="muted">No active {mode} keys yet.{mode === 'test' ? ' Create one above to start building.' : ' Create one above when you are ready for production.'}</p>}
        {active.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Key</th><th>Mode</th><th>Created</th><th>Last used</th><th></th></tr></thead>
              <tbody>
                {active.map((k) => (
                  <tr key={k._id}>
                    <td className="strong">{k.name}</td>
                    <td className="mono small nowrap">{k.prefix}••••••••</td>
                    <td><span className={`pill ${k.mode === 'live' ? 'verified' : 'pending'}`}>{k.mode}</span></td>
                    <td className="small nowrap">{fmtDate(k.createdAt)}</td>
                    <td className="small nowrap">{k.lastUsedAt ? fmtDate(k.lastUsedAt) : 'Never'}</td>
                    <td className="row-actions"><button className="secondary sm danger" onClick={() => revoke(k)}>Revoke</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {revoked.length > 0 && (
          <details className="revoked">
            <summary>{revoked.length} revoked key{revoked.length > 1 ? 's' : ''}</summary>
            <ul>
              {revoked.map((k) => (
                <li key={k._id}><span className="mono small">{k.prefix}••••</span> {k.name} <span className="muted small">revoked {fmtDate(k.revokedAt)}</span></li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {created && <NewKeyReveal k={created} onClose={() => setCreated(null)} />}
    </>
  );
}
