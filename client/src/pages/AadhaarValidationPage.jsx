import { useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, PriceTag } from '../components/ui.jsx';

const AADHAAR_RE = /^[2-9]\d{11}$/;
const group = (v) => String(v || '').replace(/(\d{4})(?=\d)/g, '$1 ');
const GENDER = { M: 'Male', F: 'Female', T: 'Transgender' };

/** Green / red summary banner for an Aadhaar validation result (shared with History). */
export function AadhaarValBanner({ r }) {
  if (!r.found) {
    return (
      <div className="aadhaar-card bad">
        <div className="ac-icon" aria-hidden>✘</div>
        <div className="ac-body">
          <div className="ac-title">Aadhaar not found</div>
          <div className="ac-sub">{group(r.aadhaar_number)} does not exist in the UIDAI records.{r.refunded ? ' You were not charged.' : ''}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="aadhaar-card ok">
      <div className="ac-icon" aria-hidden>✔</div>
      <div className="ac-body">
        <div className="ac-title">Valid Aadhaar: {group(r.aadhaar_number)}</div>
        <div className="ac-sub">{[GENDER[r.gender] || r.gender, r.age_range && `age ${r.age_range}`, r.state, r.mobile_linked === true ? 'mobile linked' : r.mobile_linked === false ? 'no mobile linked' : null].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
  );
}

/** Full Aadhaar validation result (shared with History). */
export function AadhaarValDetails({ r }) {
  const [raw, setRaw] = useState(false);
  if (!r || !r.found) return null;
  const { billing: _b, request_id: _r, id: _i, ...json } = r;
  return (
    <div className="sanction-details">
      <h3>Aadhaar details</h3>
      <dl className="kv">
        <dt>Aadhaar number</dt><dd className="mono strong">{group(r.aadhaar_number) || '—'}</dd>
        <dt>Mobile linked</dt><dd>{r.mobile_linked == null ? '—' : r.mobile_linked ? <span className="pill verified">Yes</span> : <span className="pill failed">No</span>}</dd>
        {r.mobile_last_digits && <><dt>Mobile ends in</dt><dd className="mono">…{r.mobile_last_digits}</dd></>}
        <dt>Gender</dt><dd>{GENDER[r.gender] || r.gender || '—'}</dd>
        <dt>Age range</dt><dd>{r.age_range || '—'}</dd>
        <dt>State</dt><dd>{r.state || '—'}</dd>
        {r.less_info && <><dt>Note</dt><dd className="muted">UIDAI returned limited details for this Aadhaar.</dd></>}
      </dl>
      <button type="button" className="ghost sm" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} full response (JSON)</button>
      {raw && <pre className="raw-json"><code>{JSON.stringify(json, null, 2)}</code></pre>}
    </div>
  );
}

export default function AadhaarValidationPage() {
  const [aadhaar, setAadhaar] = useState('');
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.AADHAAR_VAL;
  const aadhaarOk = AADHAAR_RE.test(aadhaar);
  const valid = aadhaarOk && consent;

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading || low) return;
    setLoading(true); setError(''); setResult(null);
    try { setResult(await api('/aadhaar-validation/verify', { aadhaar_number: aadhaar })); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>Aadhaar validation</h1><PriceTag wallet={wallet} type="AADHAAR_VAL" testMode={testMode} /></div>
      <section className="card narrow">
        <p className="muted">Checks that an Aadhaar number exists in the UIDAI records and returns its gender, age range, state and whether a mobile number is linked. No OTP is sent to the customer. The full number is shown only in this result; History keeps it masked.</p>
        {testMode && <TestSamples items={[
          { label: 'Found', tone: 'none', value: '4991 1866 5246', onPick: () => { setAadhaar('499118665246'); setConsent(true); setResult(null); setError(''); } },
          { label: 'Not found', tone: 'found', value: '2345 6790 0000', onPick: () => { setAadhaar('234567900000'); setConsent(true); setResult(null); setError(''); } },
        ]} />}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          <label htmlFor="avn">Aadhaar number</label>
          <input id="avn" inputMode="numeric" autoComplete="off" maxLength={14} className="mono" placeholder="1234 5678 9012" value={group(aadhaar)} onChange={(e) => setAadhaar(e.target.value.replace(/\D/g, '').slice(0, 12))} />
          {aadhaar.length === 12 && !aadhaarOk && <div className="hint err">Enter a valid 12-digit Aadhaar number</div>}
          <label className="check small" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            I have the customer's consent to validate their Aadhaar.
          </label>
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Validating…' : 'Validate Aadhaar'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); setAadhaar(''); setConsent(false); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <AadhaarValBanner r={result} />}
        {result && <AadhaarValDetails r={result} />}
        {result?.mode === 'test' && <TestNote what="This is sample data, not a real Aadhaar check." />}
      </section>
    </>
  );
}
