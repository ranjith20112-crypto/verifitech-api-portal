import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, friendly, fmtDate, fmtDay } from '../api.js';
import { Alert } from '../components/ui.jsx';

export default function AdminKeys() {
  const [params, setParams] = useSearchParams();
  const owner = params.get('owner') || '';
  const mode = params.get('mode') || '';
  const status = params.get('status') || 'active';
  const [keys, setKeys] = useState(null);
  const [clients, setClients] = useState([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const setFilter = (k, v) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); setParams(p, { replace: true }); };

  const load = () => {
    const qs = new URLSearchParams(Object.entries({ owner, mode, status: status === 'all' ? '' : status }).filter(([, v]) => v));
    api(`/admin/keys?${qs}`).then(setKeys).catch((e) => setError(friendly(e)));
  };
  useEffect(() => { load(); }, [owner, mode, status]);
  useEffect(() => { api('/users').then((u) => setClients(u.map((x) => ({ username: x.username, name: x.name })))).catch(() => {}); }, []);

  async function revoke(k) {
    if (!window.confirm(`Revoke "${k.name}" (${k.prefix}…) for ${k.owner}? Their application will stop working with this key immediately.`)) return;
    setError(''); setMsg('');
    try { await api(`/admin/keys/${k._id}`, undefined, 'DELETE'); setMsg(`Key "${k.name}" for ${k.owner} revoked.`); load(); }
    catch (e) { setError(friendly(e)); }
  }

  const live = keys?.filter((k) => !k.revokedAt && k.mode === 'live').length || 0;
  const test = keys?.filter((k) => !k.revokedAt && k.mode === 'test').length || 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>API keys</h1>
          <p className="muted page-sub">Every key your clients have created. Full keys are never stored, so only the first characters are shown.</p>
        </div>
      </div>

      <section className="card">
        <div className="filters">
          <select value={owner} onChange={(e) => setFilter('owner', e.target.value)} aria-label="Client">
            <option value="">All clients</option>
            {clients.map((c) => <option key={c.username} value={c.username}>{c.name ? `${c.name} (${c.username})` : c.username}</option>)}
          </select>
          <select value={mode} onChange={(e) => setFilter('mode', e.target.value)} aria-label="Mode">
            <option value="">Test and live</option><option value="live">Live only</option><option value="test">Test only</option>
          </select>
          <select value={status} onChange={(e) => setFilter('status', e.target.value === 'active' ? '' : e.target.value)} aria-label="Status">
            <option value="active">Active</option><option value="revoked">Revoked</option><option value="all">All</option>
          </select>
        </div>
        {keys && status !== 'revoked' && <p className="muted small">{live} live · {test} test active key{live + test === 1 ? '' : 's'} shown</p>}
        {error && <Alert>{error}</Alert>}
        {msg && <Alert kind="ok">{msg}</Alert>}
        {!keys && !error && <p className="muted">Loading…</p>}
        {keys && keys.length === 0 && <p className="muted">No keys match.</p>}
        {keys && keys.length > 0 && (
          <div className="table-wrap">
            <table className="compact">
              <thead><tr><th>Client name</th><th>Username</th><th>Key name</th><th>Key</th><th>Mode</th><th>Created</th><th>Last used</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {keys.map((k) => (
                  <tr key={k._id}>
                    <td>
                      <div className="strong">{k.ownerName || '—'}</div>
                      {k.ownerDeleted && <div className="small neg-val">account deleted</div>}
                      {!k.ownerDeleted && !k.ownerActive && <div className="small neg-val">account disabled</div>}
                    </td>
                    <td className="nowrap">
                      <button className="link-plain mono small" title="Show only this client's keys" onClick={() => setFilter('owner', k.owner)}>{k.owner}</button>
                    </td>
                    <td className="strong">{k.name}</td>
                    <td className="mono small nowrap">{k.prefix}••••</td>
                    <td><span className={`pill ${k.mode === 'live' ? 'verified' : 'pending'}`}>{k.mode}</span></td>
                    <td className="small nowrap" title={fmtDate(k.createdAt)}>{fmtDay(k.createdAt)}</td>
                    <td className="small">{k.lastUsedAt ? fmtDate(k.lastUsedAt) : 'Never'}</td>
                    <td>{k.revokedAt ? <span className="pill failed" title={`Revoked ${fmtDate(k.revokedAt)}`}>revoked</span> : <span className="pill verified">active</span>}</td>
                    <td className="row-actions">{!k.revokedAt && <button className="secondary sm danger" onClick={() => revoke(k)}>Revoke</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
