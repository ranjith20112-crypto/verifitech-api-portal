import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, friendly, inr } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { WalletModal } from './Users.jsx';

export const TYPE_NAMES = {
  PAN: 'PAN verification',
  AADHAAR: 'Aadhaar (DigiLocker)',
  AADHAAR_PAN: 'Aadhaar → PAN check',
  SANCTIONS: 'Sanctions screening',
  CIBIL: 'CIBIL credit report',
  CIBIL_PDF: 'CIBIL report (PDF)',
  GST: 'GST verification',
  BANK: 'Bank account verification',
  DL: 'Driving licence verification',
  VOTER: 'Voter ID verification',
  PASSPORT: 'Passport application verification',
  AADHAAR_VAL: 'Aadhaar validation',
  COURT_SEARCH: 'Court case search',
  COURT_CASE: 'Court case detail',
  LEGAL_CHECK: 'Legal check',
};
const TYPES = Object.keys(TYPE_NAMES);
const PERIODS = [['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month'], ['all', 'All time']];
// How each type's outcomes are worded
const OUTCOME = {
  PAN: ['Verified', 'Not found'],
  AADHAAR: ['Verified', 'Not verified'],
  AADHAAR_PAN: ['PAN linked', 'No PAN'],
  SANCTIONS: ['Clear', 'Possible match'],
  CIBIL: ['Report with score', 'No credit history'],
  CIBIL_PDF: ['PDF report', 'No credit history'],
  GST: ['Active GSTIN', 'Inactive / not found'],
  BANK: ['Valid account', 'Invalid account'],
  DL: ['Active licence', 'Not active / not found'],
  VOTER: ['Voter ID found', 'Not found'],
  PASSPORT: ['Application found', 'Not found'],
  AADHAAR_VAL: ['Valid Aadhaar', 'Not found'],
  COURT_SEARCH: ['No cases', 'Cases found'],
  COURT_CASE: ['Case found', 'Not found'],
  LEGAL_CHECK: ['Clear', 'Matches found'],
};
const n = (v) => (v || 0).toLocaleString('en-IN');

// Every client's wallet, lowest first. Low = below the alert level (you get a push notification when a client drops below it).
function ClientWallets() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [level, setLevel] = useState('');
  const [adding, setAdding] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const load = () => api('/admin/stats/wallets').then(setD).catch((e) => setError(friendly(e)));
  useEffect(() => {
    load();
    window.addEventListener('walletreq:changed', load);
    return () => window.removeEventListener('walletreq:changed', load);
  }, []);
  useEffect(() => { if (window.location.hash === '#wallets') document.getElementById('wallets')?.scrollIntoView(); }, [d]);

  async function saveLevel(e) {
    e.preventDefault(); setError('');
    try { await api('/admin/stats/low-balance', { inr: level }, 'PUT'); setEditing(false); load(); }
    catch (err) { setError(friendly(err)); }
  }
  if (!d) return error ? <Alert>{error}</Alert> : null;
  const low = d.clients.filter((c) => c.low);
  const rows = showAll ? d.clients : low;

  return (
    <section className="card" id="wallets" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h2 style={{ margin: 0 }}>Client wallets {low.length > 0 && <span className="pill failed" style={{ marginLeft: 6 }}>{low.length} low</span>}</h2>
        <label className="check small" style={{ margin: 0 }}><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show all clients</label>
      </div>
      <div className="muted small" style={{ marginBottom: 10 }}>
        You add wallet here, and every check is deducted from it. Clients see their balance only if you switch on Show wallet for them.{' '}
        {editing ? (
          <form onSubmit={saveLevel} className="inline-form" style={{ display: 'inline-flex', marginTop: 6 }}>
            <span>Alert me below</span>
            <div className="amount-input sm"><span>₹</span><input autoFocus inputMode="decimal" aria-label="Low balance alert level" value={level} onChange={(e) => setLevel(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
            <button className="sm">Save</button><button type="button" className="ghost sm" onClick={() => setEditing(false)}>Cancel</button>
          </form>
        ) : (
          <>Low-balance alert below <strong>{inr(d.threshold)}</strong>. <button className="linkish" onClick={() => { setLevel(String(d.threshold)); setEditing(true); }}>Change</button></>
        )}
      </div>
      {error && <Alert>{error}</Alert>}
      {rows.length === 0 ? <p className="muted">{d.clients.length ? 'All clients are above the alert level.' : 'No client accounts yet.'}</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Client</th><th>Mode</th><th className="num">Balance</th><th></th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c._id}>
                  <td>
                    <div className="strong">{c.name || c.username}</div>
                    <div className="muted small">{c.username}{!c.active && ' · disabled'}</div>
                  </td>
                  <td>
                    <span className={`pill ${c.live ? 'live-pill' : 'pending'}`}>{c.live ? 'Live' : 'Test'}</span>
                    {c.rechargeRequested && <Link to="/wallet-requests" className="pill pending" style={{ marginLeft: 6 }}>Recharge requested</Link>}
                  </td>
                  <td className={`num nowrap strong ${c.empty ? 'err-text' : c.low ? 'warn-text' : ''}`}>{inr(c.balance)}{c.empty ? ' · empty' : c.low ? ' · low' : ''}</td>
                  <td className="nowrap" style={{ textAlign: 'right' }}><button className="sm" onClick={() => setAdding(c)}>Add wallet</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && <WalletModal user={adding} onClose={() => setAdding(null)} onChanged={load} />}
    </section>
  );
}

// Super admin home: how many checks of each type were run, by all clients
export default function AdminDashboard() {
  const [period, setPeriod] = useState('30d');
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [vendors, setVendors] = useState(null);
  useEffect(() => { api('/admin/stats/vendors').then(setVendors).catch(() => {}); }, []);

  useEffect(() => {
    setD(null); setError('');
    api(`/admin/stats?period=${period}`).then(setD).catch((e) => setError(friendly(e)));
  }, [period]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted page-sub">Live checks run by all clients, from the portal and the API. Test-mode checks are free and not counted.</p>
        </div>
        <select className="period-select" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period">
          {PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <ClientWallets />
      {error && <Alert>{error}</Alert>}
      {!d && !error && <p className="muted">Loading…</p>}
      {d && (
        <>
          <div className="stats stats-4">
            <div className="stat"><div className="stat-value">{n(d.all.total)}</div><div className="stat-label">Total checks</div></div>
            <div className="stat"><div className="stat-value">{inr(d.all.revenue)}</div><div className="stat-label">Charged to clients</div></div>
            <div className="stat"><div className="stat-value">{n(d.all.api)}</div><div className="stat-label">Through the API</div></div>
            <div className="stat"><div className="stat-value">{n(d.all.portal)}</div><div className="stat-label">From the portal</div></div>
          </div>

          <section className="card">
            <h2>Checks by type</h2>
            <div className="type-grid">
              {TYPES.map((t) => {
                const s = d.byType[t];
                const [good, bad] = OUTCOME[t];
                return (
                  <div className="type-card" key={t}>
                    <div className="tc-head"><span className="strong">{TYPE_NAMES[t]}</span><span className="tc-total">{n(s.total)}</span></div>
                    <div className="tc-rows">
                      <div><span>{good}</span><span className="ok-text">{n(s.verified)}</span></div>
                      <div><span>{bad}</span><span className={t === 'SANCTIONS' ? 'err-text' : ''}>{n(s.notVerified)}</span></div>
                      {t === 'AADHAAR' && <div><span>Waiting on customer</span><span>{n(s.pending)}</span></div>}
                      <div><span>Failed (refunded)</span><span className="muted">{n(s.failed)}</span></div>
                    </div>
                    <div className="tc-foot muted small">{inr(s.revenue)} charged · {n(s.api)} API · {n(s.portal)} portal</div>
                    {vendors?.byType?.[t] && <div className="tc-vendor small">via <Link to="/vendors" className="vendor-chip">{vendors.byType[t].vendorName}</Link></div>}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card" style={{ marginTop: 16 }}>
            <div className="card-head"><h2>By client</h2><Link to="/users">Client accounts →</Link></div>
            <p className="muted small" style={{ marginTop: 0 }}>For each check type: number of checks, amount deducted from the wallet, and the client's price per check. Click a client to open their account.</p>
            {d.byClient.length === 0 ? <p className="muted">No clients yet.</p> : (
              <div className="table-wrap">
                <table className="by-client">
                  <thead><tr><th>Client</th>{TYPES.map((t) => <th key={t} className="num">{TYPE_NAMES[t].replace(' verification', '')}</th>)}<th className="num">Total checks</th><th className="num">Total deducted</th></tr></thead>
                  <tbody>
                    {d.byClient.map((c) => (
                      <tr key={c.owner}>
                        <td>
                          {c.prices ? <Link className="strong" to={`/users?client=${encodeURIComponent(c.owner)}`} title="Open in Client accounts">{c.name || c.owner}</Link> : <span className="strong">{c.name || c.owner}</span>}
                          {c.name && <div className="muted small">{c.owner}</div>}
                          {!c.prices && <div className="muted small">deleted account</div>}
                        </td>
                        {TYPES.map((t) => (
                          <td key={t} className="num nowrap">
                            <div className={c[t] ? 'strong' : 'muted'}>{n(c[t])} {c[t] === 1 ? 'check' : 'checks'}</div>
                            <div className="small">{inr(c.charged?.[t] || 0)} deducted</div>
                            {c.prices && <div className="muted small">{inr(c.prices[t])} / check</div>}
                          </td>
                        ))}
                        <td className="num strong">{n(c.total)}</td>
                        <td className="num nowrap strong">{inr(c.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className="strong">All clients</td>
                      {TYPES.map((t) => <td key={t} className="num nowrap"><div className="strong">{n(d.byType[t].total)} checks</div><div className="small">{inr(d.byType[t].revenue)} deducted</div></td>)}
                      <td className="num strong">{n(d.all.total)}</td>
                      <td className="num nowrap strong">{inr(d.all.revenue)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
