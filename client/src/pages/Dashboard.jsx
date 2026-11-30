import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, friendly, fmtDate, inr } from '../api.js';
import { useTestMode } from '../testmode.jsx';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { typeLabel } from './History.jsx';
import { Alert, StatusPill } from '../components/ui.jsx';

function Stat({ label, value, tone }) {
  return <div className={`stat ${tone || ''}`}><div className="stat-value">{value ?? 0}</div><div className="stat-label">{label}</div></div>;
}

export default function Dashboard() {
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  useEffect(() => { api('/verifications/stats').then(setS).catch((e) => setError(friendly(e))); }, []);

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
      {!testMode && wallet?.empty && (
        <RechargePanel wallet={wallet} text={Object.values(wallet.blocked).every(Boolean) ? 'Your account balance is used up.' : 'Your account balance is too low for some checks.'} />
      )}
      {s && (
        <>
          <div className="stats">
            {wallet?.walletVisible && <Link to="/wallet" className="stat-link"><Stat label="Wallet balance" value={inr(wallet.balance)} tone={wallet.empty ? 'err' : 'ok'} /></Link>}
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
            <Stat label="Court case searches" value={sum(s.COURT_SEARCH)} />
            <Stat label="Legal checks" value={sum(s.LEGAL_CHECK)} />
            <Stat label="Possible sanctions matches" value={s.SANCTIONS?.NOT_VERIFIED} tone={s.SANCTIONS?.NOT_VERIFIED ? 'err' : ''} />
            <Stat label="Verified" value={(s.PAN.VERIFIED || 0) + (s.AADHAAR.VERIFIED || 0) + (s.AADHAAR_PAN?.VERIFIED || 0)} tone="ok" />
            <Stat label="Waiting on customer" value={s.AADHAAR.PENDING} tone="warn" />
            <Stat label="Failed / not found" value={(s.PAN.FAILED || 0) + (s.PAN.NOT_VERIFIED || 0) + (s.AADHAAR.FAILED || 0) + (s.AADHAAR_PAN?.FAILED || 0) + (s.AADHAAR_PAN?.NOT_VERIFIED || 0) + (s.SANCTIONS?.FAILED || 0) + (s.CIBIL?.FAILED || 0) + (s.CIBIL_PDF?.FAILED || 0) + (s.GST?.FAILED || 0) + (s.BANK?.FAILED || 0) + (s.DL?.FAILED || 0) + (s.VOTER?.FAILED || 0) + (s.PASSPORT?.FAILED || 0) + (s.AADHAAR_VAL?.FAILED || 0) + (s.COURT_SEARCH?.FAILED || 0) + (s.LEGAL_CHECK?.FAILED || 0)} tone="err" />
          </div>
          <section className="card">
            <div className="card-head"><h2>Recent activity</h2><Link to="/history">View all →</Link></div>
            {s.recent.length === 0 ? <p className="muted">No verifications yet. Start with a PAN check.</p> : (
              <ul className="activity">
                {s.recent.map((v) => (
                  <li key={v._id}>
                    <span className="type">{typeLabel(v)}</span>
                    <span className="who">{v.result?.name || v.reference || v.contact || '—'}</span>
                    <StatusPill status={v.status} type={v.type} />
                    <span className="muted small">{fmtDate(v.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}
