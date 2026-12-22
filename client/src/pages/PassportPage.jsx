import { useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, PriceTag, DobInput, dobToIso } from '../components/ui.jsx';

const FILE_RE = /^[A-Z0-9]{8,20}$/;
const MATCH = {
  match: ['verified', 'Name matches'],
  partial: ['pending', 'Name partly matches'],
  mismatch: ['failed', 'Name does not match'],
};

/** Green / red summary banner for a passport application result (shared with History). */
export function PassportBanner({ r }) {
  if (!r.found) {
    return (
      <div className="aadhaar-card bad">
        <div className="ac-icon" aria-hidden>✘</div>
        <div className="ac-body">
          <div className="ac-title">Passport application not found</div>
          <div className="ac-sub">{r.message || 'Application not found, or the date of birth does not match.'}{r.refunded ? ' You were not charged.' : ''}</div>
        </div>
      </div>
    );
  }
  const m = MATCH[r.name_match];
  return (
    <div className={`aadhaar-card ${r.name_match === 'mismatch' ? 'bad' : 'ok'}`}>
      <div className="ac-icon" aria-hidden>{r.name_match === 'mismatch' ? '!' : '✔'}</div>
      <div className="ac-body">
        <div className="ac-title">Application found: {r.name}</div>
        <div className="ac-sub">{[r.file_number, r.application_type, r.application_received_date && `received ${r.application_received_date}`].filter(Boolean).join(' · ')}{m && r.name_match !== 'match' ? ` · ${m[1]}` : ''}</div>
      </div>
    </div>
  );
}

/** Full passport application result (shared with History). */
export function PassportDetails({ r }) {
  const [raw, setRaw] = useState(false);
  if (!r || !r.found) return null;
  const { billing: _b, request_id: _r, id: _i, ...json } = r;
  const m = MATCH[r.name_match];
  return (
    <div className="sanction-details">
      <h3>Application details</h3>
      <dl className="kv">
        <dt>File number</dt><dd className="mono strong">{r.file_number}</dd>
        <dt>Applicant name</dt><dd className="strong">{r.name}</dd>
        {r.name_entered && <><dt>Name entered</dt><dd>{r.name_entered}{m && <span className={`pill ${m[0]}`} style={{ marginLeft: 6 }}>{m[1]}</span>}</dd></>}
        <dt>Date of birth</dt><dd>{r.dob || '—'}</dd>
        <dt>Application type</dt><dd>{r.application_type || '—'}</dd>
        <dt>Received on</dt><dd>{r.application_received_date || '—'}</dd>
      </dl>
      <button type="button" className="ghost sm" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} full response (JSON)</button>
      {raw && <pre className="raw-json"><code>{JSON.stringify(json, null, 2)}</code></pre>}
    </div>
  );
}

const empty = { file_number: '', dob: '', name: '' };

export default function PassportPage() {
  const [f, setF] = useState(empty);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.PASSPORT;
  const fileOk = FILE_RE.test(f.file_number);
  const dob = dobToIso(f.dob);
  const dobOk = !!dob;
  const name = f.name.replace(/\s+/g, ' ').trim();
  const nameOk = !name || (name.length >= 2 && name.length <= 100);
  const valid = fileOk && dobOk && nameOk;

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading || low) return;
    setLoading(true); setError(''); setResult(null);
    try { setResult(await api('/passport/verify', { file_number: f.file_number, dob, ...(name && { name }) })); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>Passport verification</h1><PriceTag wallet={wallet} type="PASSPORT" testMode={testMode} /></div>
      <section className="card narrow">
        <p className="muted">Checks a passport application against the <strong>Passport Seva</strong> records using the <strong>file number</strong> from the application receipt (not the passport number printed in the passport) and the applicant's date of birth. Returns the applicant's name, application type and the date it was received.</p>
        {testMode && <TestSamples items={[
          { label: 'Found', tone: 'none', value: 'PA1000000000001 · 15-01-1990', onPick: () => { setF({ file_number: 'PA1000000000001', dob: '15-01-1990', name: 'Rohit Sharma' }); setResult(null); setError(''); } },
          { label: 'Found (Tatkal)', tone: 'none', value: 'PA1000000000002 · 20-06-1985', onPick: () => { setF({ file_number: 'PA1000000000002', dob: '20-06-1985', name: 'Priya Nair' }); setResult(null); setError(''); } },
          { label: 'Not found', tone: 'found', value: 'PA1000000000009 · 01-01-1990', onPick: () => { setF({ file_number: 'PA1000000000009', dob: '01-01-1990', name: '' }); setResult(null); setError(''); } },
        ]} />}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          <div className="grid2">
            <div>
              <label htmlFor="pf">Application file number</label>
              <input id="pf" autoComplete="off" maxLength={20} className="mono" placeholder="e.g. PA1000000000001" value={f.file_number} onChange={(e) => setF({ ...f, file_number: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') })} />
              {f.file_number && !fileOk && <div className="hint err">8 to 20 letters and digits, as on the application receipt</div>}
            </div>
            <div>
              <label htmlFor="pd">Date of birth</label>
              <DobInput id="pd" value={f.dob} onChange={(v) => setF({ ...f, dob: v })} />
            </div>
          </div>
          <label htmlFor="pn">Applicant's name <span className="muted">(optional)</span></label>
          <input id="pn" autoComplete="off" maxLength={100} placeholder="To compare with the Passport Seva records" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Verifying…' : 'Verify passport'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); setF(empty); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <PassportBanner r={result} />}
        {result && <PassportDetails r={result} />}
        {result?.mode === 'test' && <TestNote what="This is sample data, not a real passport check." />}
      </section>
    </>
  );
}
