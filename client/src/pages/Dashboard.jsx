import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, friendly, fmtDate, inr } from '../api.js';
import { useTestMode } from '../testmode.jsx';
import { RechargePanel } from '../components/recharge.jsx';
import { PayOnline, usePayConfig } from '../components/payOnline.jsx';
import { useWallet } from '../hooks.js';
import { typeLabel } from './History.jsx';
import { Alert, StatusPill } from '../components/ui.jsx';
import { useAuth } from '../auth.jsx';
import { usePendingCount } from '../components/passwordRequests.jsx';

function Stat({ label, value, tone }) {
  return <div className={`stat ${tone || ''}`}><div className="stat-value">{value ?? 0}</div><div className="stat-label">{label}</div></div>;
}

/** Account owner: every sub user with their activity, and a button to open their dashboard. */
function SubUsersCard({ subs, view, onView }) {
  return (
    <section className="card" style={{ marginTop: 16 }}>
      <div className="card-head"><h2>Sub users</h2><Link to="/sub-users">Manage →</Link></div>
      {subs.length === 0 ? <p className="muted">No sub users yet. <Link to="/sub-users">Create one</Link> to give your team their own login.</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Username</th><th>Status</th><th className="num">Checks</th><th className="num">Verified</th><th className="num">Failed</th><th>Last check</th><th>Last login</th><th></th></tr></thead>
            <tbody>
              {subs.map((u) => (
                <tr key={u._id} className={view === u.username ? 'row-focus' : ''}>
                  <td className="strong">{u.name || '—'}</td>
                  <td className="mono small nowrap">{u.username}</td>
                  <td><span className={`pill ${u.active ? 'verified' : 'failed'}`}>{u.active ? 'Active' : 'Disabled'}</span></td>
                  <td className="num strong">{u.checks}</td>
                  <td className="num">{u.verified}</td>
                  <td className="num">{u.failed}</td>
                  <td className="small nowrap">{u.lastCheckAt ? fmtDate(u.lastCheckAt) : <span className="muted">None yet</span>}</td>
                  <td className="small nowrap">{u.lastLoginAt ? fmtDate(u.lastLoginAt) : <span className="muted">Never</span>}</td>
                  <td><div className="row-actions">
                    <button className="sm" onClick={() => onView(u.username)} disabled={view === u.username}>{view === u.username ? 'Viewing' : 'View dashboard'}</button>
                    <Link className="btn secondary sm" to={`/history?by=${encodeURIComponent(u.username)}`}>History</Link>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function Dashboard() {
  const { isSub } = useAuth();
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  // Owner: whose dashboard to show. '' = whole account, '_owner' = the owner's own checks, or a sub user's username
  const [view, setView] = useState('');
  const [subs, setSubs] = useState(null);
  useEffect(() => { if (!isSub) api('/sub-users').then((d) => setSubs(d.items)).catch(() => setSubs(null)); }, [isSub]);
  useEffect(() => { api(`/verifications/stats${view ? `?by=${encodeURIComponent(view)}` : ''}`).then(setS).catch((e) => setError(friendly(e))); }, [view]);
  const showView = (v) => { setView(v); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const viewing = subs?.find((u) => u.username === view);
  const hasSubs = !isSub && subs?.length > 0;
  const pwRequests = usePendingCount('/password-requests/count', !isSub);
  const pay = usePayConfig();
  const lowPanel = !testMode && wallet?.empty;

  const sum = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);

  return (
    <>
      <div className="page-head">
        <h1>Dashboard</h1>
        <div className="actions">
          <Link className="btn" to="/pan">Verify PAN</Link>
          <Link className="btn secondary" to="/aadhaar">Verify Aadhaar</Link>
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
      {pwRequests > 0 && <div className="alert warn" role="status">{pwRequests} sub user{pwRequests > 1 ? 's have' : ' has'} forgotten their password. <Link to="/sub-users">Set a new password →</Link></div>}
      {hasSubs && (
        <div className="dash-view">
          <label htmlFor="dash-view" className="strong">View dashboard</label>
          <select id="dash-view" value={view} onChange={(e) => showView(e.target.value)}>
            <option value="">Whole account (everyone)</option>
            <option value="_owner">Me only (account owner)</option>
            {subs.map((u) => <option key={u.username} value={u.username}>{u.name ? `${u.name} (${u.username})` : u.username}{u.active ? '' : ' · disabled'}</option>)}
          </select>
          {view && <span className="muted small">Showing {view === '_owner' ? 'only the checks you ran yourself' : <>the dashboard of sub user <strong>{viewing?.name || view}</strong></>}. <button className="ghost sm" onClick={() => showView('')}>Show whole account</button></span>}
        </div>
      )}
      {pay?.canPay && !lowPanel && (
        // Wallet: balance (when the administrator shows it) and "Add money online" (Zoho Payments)
        <section className="card dash-wallet">
          <div className="card-head">
            <h2>Wallet</h2>
            <Link to="/wallet">{wallet?.walletVisible ? 'Transactions →' : 'Open wallet →'}</Link>
          </div>
          <div className="dash-wallet-body">
            {wallet?.walletVisible && wallet.balance != null && (
              <div className="dash-wallet-bal">
                <div className="wb-label">Current balance</div>
                <div className="wb-value">{inr(wallet.balance)}</div>
              </div>
            )}
            <PayOnline compact />
          </div>
        </section>
      )}
      {lowPanel && (
        <RechargePanel wallet={wallet} text={Object.values(wallet.blocked).every(Boolean) ? 'Your account balance is used up.' : 'Your account balance is too low for some checks.'} />
      )}
      {s && (
        <>
          <div className="stats">
            {wallet?.walletVisible && !view && <Link to="/wallet" className="stat-link"><Stat label="Wallet balance" value={inr(wallet.balance)} tone={wallet.empty ? 'err' : 'ok'} /></Link>}
            <Stat label="Total verifications" value={s.total} />
            <Stat label="PAN checks" value={sum(s.PAN)} />
            <Stat label="Aadhaar checks" value={sum(s.AADHAAR) + sum(s.AADHAAR_PAN)} />
            <Stat label="Sanctions screenings" value={sum(s.SANCTIONS)} />
            <Stat label="CIBIL reports" value={sum(s.CIBIL) + sum(s.CIBIL_PDF)} />
            <Stat label="GST verifications" value={sum(s.GST)} />
            <Stat label="Bank account checks" value={sum(s.BANK)} />
            <Stat label="Driving licence checks" value={sum(s.DL)} />
            <Stat label="Voter ID checks" value={sum(s.VOTER)} />
            <Stat label="Passport checks" value={sum(s.PASSPORT)} />
            <Stat label="Aadhaar validations" value={sum(s.AADHAAR_VAL)} />
            <Stat label="Court case searches" value={sum(s.COURT_SEARCH) + sum(s.COURT_CASE)} />
            <Stat label="Legal checks" value={sum(s.LEGAL_CHECK)} />
            <Stat label="Possible sanctions matches" value={s.SANCTIONS?.NOT_VERIFIED} tone={s.SANCTIONS?.NOT_VERIFIED ? 'err' : ''} />
            <Stat label="Verified" value={(s.PAN.VERIFIED || 0) + (s.AADHAAR.VERIFIED || 0) + (s.AADHAAR_PAN?.VERIFIED || 0)} tone="ok" />
            <Stat label="Waiting on customer" value={s.AADHAAR.PENDING} tone="warn" />
            <Stat label="Failed / not found" value={(s.PAN.FAILED || 0) + (s.PAN.NOT_VERIFIED || 0) + (s.AADHAAR.FAILED || 0) + (s.AADHAAR_PAN?.FAILED || 0) + (s.AADHAAR_PAN?.NOT_VERIFIED || 0) + (s.SANCTIONS?.FAILED || 0) + (s.CIBIL?.FAILED || 0) + (s.CIBIL_PDF?.FAILED || 0) + (s.GST?.FAILED || 0) + (s.BANK?.FAILED || 0) + (s.DL?.FAILED || 0) + (s.VOTER?.FAILED || 0) + (s.PASSPORT?.FAILED || 0) + (s.AADHAAR_VAL?.FAILED || 0) + (s.COURT_SEARCH?.FAILED || 0) + (s.COURT_CASE?.FAILED || 0) + (s.COURT_CASE?.NOT_VERIFIED || 0) + (s.LEGAL_CHECK?.FAILED || 0)} tone="err" />
          </div>
          <section className="card">
            <div className="card-head"><h2>Recent activity{viewing ? ` · ${viewing.name || viewing.username}` : view === '_owner' ? ' · me' : ''}</h2><Link to={view ? `/history?by=${encodeURIComponent(view)}` : '/history'}>View all →</Link></div>
            {s.recent.length === 0 ? <p className="muted">No verifications yet. Start with a PAN check.</p> : (
              <ul className="activity">
                {s.recent.map((v) => (
                  <li key={v._id}>
                    <span className="type">{typeLabel(v)}</span>
                    <span className="who">{v.result?.name || v.reference || v.contact || '—'}</span>
                    {!isSub && !view && v.runBy && <span className="small muted" title="Sub user who ran it">by {v.runBy}</span>}
                    <StatusPill status={v.status} type={v.type} />
                    <span className="muted small">{fmtDate(v.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {!isSub && subs && (subs.length > 0 || wallet?.subUsersEnabled) && <SubUsersCard subs={subs} view={view} onView={showView} />}
        </>
      )}
    </>
  );
}
