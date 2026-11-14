import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, friendly, inr } from '../api.js';
import { Alert } from '../components/ui.jsx';

export const TYPE_NAMES = {
  PAN: 'PAN verification',
  AADHAAR: 'Aadhaar (DigiLocker)',
  AADHAAR_PAN: 'Aadhaar → PAN check',
  SANCTIONS: 'Sanctions screening',
};
const TYPES = Object.keys(TYPE_NAMES);
const PERIODS = [['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month'], ['all', 'All time']];
// How each type's outcomes are worded
const OUTCOME = {
  PAN: ['Verified', 'Not found'],
  AADHAAR: ['Verified', 'Not verified'],
  AADHAAR_PAN: ['PAN linked', 'No PAN'],
  SANCTIONS: ['Clear', 'Possible match'],
};
const n = (v) => (v || 0).toLocaleString('en-IN');

// Super admin home: how many checks of each type were run, by all clients
export default function AdminDashboard() {
  const [period, setPeriod] = useState('30d');
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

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
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card" style={{ marginTop: 16 }}>
            <div className="card-head"><h2>By client</h2><Link to="/users">Client accounts →</Link></div>
            {d.byClient.length === 0 ? <p className="muted">No live checks in this period.</p> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Client</th>{TYPES.map((t) => <th key={t} className="num">{TYPE_NAMES[t].replace(' verification', '').replace(' screening', '')}</th>)}<th className="num">Total</th><th className="num">Charged</th></tr></thead>
                  <tbody>
                    {d.byClient.map((c) => (
                      <tr key={c.owner}>
                        <td><div className="strong">{c.name || c.owner}</div>{c.name && <div className="muted small">{c.owner}</div>}</td>
                        {TYPES.map((t) => <td key={t} className="num">{c[t] ? n(c[t]) : <span className="muted">0</span>}</td>)}
                        <td className="num strong">{n(c.total)}</td>
                        <td className="num nowrap">{inr(c.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
