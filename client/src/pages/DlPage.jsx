import { useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, PriceTag, DobInput, dobToIso } from '../components/ui.jsx';

const DL_RE = /^[A-Z]{2}[0-9A-Z]{8,18}$/;
const range = (r) => (r ? `${r.from || '—'} to ${r.to || '—'}` : '—');

/** Green / red summary banner for a licence result (shared with History). */
export function DlBanner({ r }) {
  if (!r.found) {
    return (
      <div className="aadhaar-card bad">
        <div className="ac-icon" aria-hidden>✘</div>
        <div className="ac-body">
          <div className="ac-title">Licence not found</div>
          <div className="ac-sub">{r.message || 'Licence not found, or the date of birth does not match.'}{r.refunded ? ' You were not charged.' : ''}</div>
        </div>
      </div>
    );
  }
  return (
    <div className={`aadhaar-card ${r.active ? 'ok' : 'bad'}`}>
      <div className="ac-icon" aria-hidden>{r.active ? '✔' : '!'}</div>
      <div className="ac-body">
        <div className="ac-title">{r.active ? 'Active licence' : `Licence is ${String(r.status || 'not active').toLowerCase()}`}: {r.name}</div>
        <div className="ac-sub">{[r.dl_number, (r.vehicle_classes || []).map((c) => c.cov).join(', '), r.validity?.non_transport?.to && `valid till ${r.validity.non_transport.to}`].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
  );
}

/** Full licence result (shared with History; the photo is only in the live response, never stored). */
export function DlDetails({ r }) {
  const [raw, setRaw] = useState(false);
  if (!r || !r.found) return null;
  const { billing: _b, request_id: _r, id: _i, photo_base64: photo, ...json } = r;
  return (
    <div className="sanction-details">
      <h3>Licence details</h3>
      {photo && <img src={`data:image/jpeg;base64,${photo}`} alt="Licence holder" style={{ width: 96, borderRadius: 8, border: '1px solid var(--border, #ddd)', marginBottom: 8 }} />}
      <dl className="kv">
        <dt>Licence number</dt><dd className="mono strong">{r.dl_number}</dd>
        <dt>Status</dt><dd>{r.active ? <span className="pill verified">{r.status}</span> : <span className="pill failed">{r.status || 'Not active'}</span>}</dd>
        <dt>Name</dt><dd className="strong">{r.name || '—'}</dd>
        <dt>Father / husband</dt><dd>{r.father_or_husband_name || '—'}</dd>
        <dt>Date of birth</dt><dd>{r.dob || '—'}</dd>
        <dt>Issued on</dt><dd>{r.date_of_issue || '—'}</dd>
        <dt>Valid (non-transport)</dt><dd>{range(r.validity?.non_transport)}</dd>
        <dt>Valid (transport)</dt><dd>{range(r.validity?.transport)}</dd>
        {r.validity?.hazardous_valid_till && <><dt>Hazardous valid till</dt><dd>{r.validity.hazardous_valid_till}</dd></>}
        {r.validity?.hill_valid_till && <><dt>Hill valid till</dt><dd>{r.validity.hill_valid_till}</dd></>}
        <dt>Vehicle classes</dt><dd>{(r.vehicle_classes || []).map((c) => `${c.cov}${c.issue_date ? ` (from ${c.issue_date})` : ''}`).join(', ') || '—'}</dd>
        <dt>Last transaction</dt><dd>{[r.date_of_last_transaction, r.last_transacted_at].filter(Boolean).join(' · ') || '—'}</dd>
        {(r.addresses || []).map((a, i) => <span key={i} style={{ display: 'contents' }}><dt>Address{a.type ? ` (${a.type})` : ''}</dt><dd>{a.address}</dd></span>)}
        {(r.badge_details || []).map((b, i) => <span key={`b${i}`} style={{ display: 'contents' }}><dt>Badge {b.badge_no || ''}</dt><dd>{[b.badge_issue_date, (b.class_of_vehicle || []).join(', ')].filter(Boolean).join(' · ') || '—'}</dd></span>)}
      </dl>
      <button type="button" className="ghost sm" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} full response (JSON)</button>
      {raw && <pre className="raw-json"><code>{JSON.stringify(json, null, 2)}</code></pre>}
    </div>
  );
}

const empty = { dl_number: '', dob: '' };

export default function DlPage() {
  const [f, setF] = useState(empty);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.DL;
  const dlOk = DL_RE.test(f.dl_number);
  const dob = dobToIso(f.dob);
  const dobOk = !!dob;
  const valid = dlOk && dobOk;

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading || low) return;
    setLoading(true); setError(''); setResult(null);
    try { setResult(await api('/dl/verify', { dl_number: f.dl_number, dob })); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>Driving licence verification</h1><PriceTag wallet={wallet} type="DL" testMode={testMode} /></div>
      <section className="card narrow">
        <p className="muted">Checks a driving licence against the transport department (Sarathi) records: holder's name, status, validity, vehicle classes, issue date, address and photo. The date of birth must match the licence.</p>
        {testMode && <TestSamples items={[
          { label: 'Active', tone: 'none', value: 'KA0120190001234 · 15-01-1990', onPick: () => { setF({ dl_number: 'KA0120190001234', dob: '15-01-1990' }); setResult(null); setError(''); } },
          { label: 'Expired', tone: 'similar', value: 'MH0220100005678 · 20-06-1985', onPick: () => { setF({ dl_number: 'MH0220100005678', dob: '20-06-1985' }); setResult(null); setError(''); } },
          { label: 'Not found', tone: 'found', value: 'DL0420150009999 · 01-01-1990', onPick: () => { setF({ dl_number: 'DL0420150009999', dob: '01-01-1990' }); setResult(null); setError(''); } },
        ]} />}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          <div className="grid2">
            <div>
              <label htmlFor="dn">Driving licence number</label>
              <input id="dn" autoComplete="off" maxLength={20} className="mono" placeholder="e.g. KA0120190001234" value={f.dl_number} onChange={(e) => setF({ ...f, dl_number: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') })} />
              {f.dl_number && !dlOk && <div className="hint err">State code + numbers, e.g. KA0120190001234</div>}
            </div>
            <div>
              <label htmlFor="dd">Date of birth</label>
              <DobInput id="dd" value={f.dob} onChange={(v) => setF({ ...f, dob: v })} />
            </div>
          </div>
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Verifying…' : 'Verify licence'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); setF(empty); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <DlBanner r={result} />}
        {result && <DlDetails r={result} />}
        {result?.mode === 'test' && <TestNote what="This is sample data, not a real licence check." />}
      </section>
    </>
  );
}
