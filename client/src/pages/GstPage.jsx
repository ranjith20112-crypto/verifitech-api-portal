import { useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, PriceTag } from '../components/ui.jsx';

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const MATCH = {
  match: ['verified', 'Name matches'],
  partial: ['pending', 'Name partly matches'],
  mismatch: ['failed', 'Name does not match'],
};

/** Full GST result: registration, names, jurisdiction and addresses (shared with History). */
export function GstDetails({ r }) {
  const [raw, setRaw] = useState(false);
  if (!r) return null;
  if (r.found === false) return null;
  const { billing: _b, request_id: _r, id: _i, name: _n, ...json } = r;
  const m = MATCH[r.name_match];
  const extra = (r.additional_addresses || []).map((a) => (typeof a === 'string' ? a : a?.address || Object.values(a || {}).filter((v) => typeof v === 'string' && v).join(', '))).filter(Boolean);
  return (
    <div className="sanction-details">
      <h3>GST registration details</h3>
      <dl className="kv">
        <dt>GSTIN</dt><dd className="mono strong">{r.gstin}</dd>
        <dt>Status</dt><dd>{r.active ? <span className="pill verified">{r.gst_status || 'Active'}</span> : <span className="pill failed">{r.gst_status || 'Not active'}</span>}</dd>
        <dt>Legal name</dt><dd className="strong">{r.legal_name || '—'}</dd>
        <dt>Trade name</dt><dd>{r.trade_name || '—'}</dd>
        <dt>Name entered</dt><dd>{r.business_name_entered || '—'}{m && <span className={`pill ${m[0]}`} style={{ marginLeft: 6 }}>{m[1]}</span>}</dd>
        <dt>PAN</dt><dd className="mono">{r.pan || '—'}</dd>
        <dt>Taxpayer type</dt><dd>{r.taxpayer_type || '—'}</dd>
        <dt>Constitution</dt><dd>{r.constitution_of_business || '—'}</dd>
        <dt>Registered on</dt><dd>{r.date_of_registration || '—'}</dd>
        {r.cancellation_date && <><dt>Cancelled on</dt><dd>{r.cancellation_date}</dd></>}
        <dt>Last updated</dt><dd>{r.last_update_date || '—'}</dd>
        <dt>Business activities</dt><dd>{(r.nature_of_business_activities || []).join(', ') || '—'}</dd>
        <dt>State</dt><dd>{r.state || '—'}</dd>
        <dt>State jurisdiction</dt><dd>{r.state_jurisdiction || '—'}</dd>
        <dt>Centre jurisdiction</dt><dd>{r.center_jurisdiction || '—'}</dd>
        <dt>Principal place of business</dt><dd>{r.principal_address || '—'}</dd>
        {extra.length > 0 && <><dt>Additional places</dt><dd>{extra.map((a, i) => <div key={i}>{a}</div>)}</dd></>}
      </dl>
      <button type="button" className="ghost sm" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} full response (JSON)</button>
      {raw && <pre className="raw-json"><code>{JSON.stringify(json, null, 2)}</code></pre>}
    </div>
  );
}

/** Green / red summary banner for a GST result. */
export function GstBanner({ r }) {
  if (r.found === false) {
    return (
      <div className="aadhaar-card bad">
        <div className="ac-icon" aria-hidden>✘</div>
        <div className="ac-body">
          <div className="ac-title">GSTIN not found</div>
          <div className="ac-sub">{r.gstin} is not in the government GST records.{r.refunded ? ' You were not charged.' : ''}</div>
        </div>
      </div>
    );
  }
  return (
    <div className={`aadhaar-card ${r.active ? 'ok' : 'bad'}`}>
      <div className="ac-icon" aria-hidden>{r.active ? '✔' : '!'}</div>
      <div className="ac-body">
        <div className="ac-title">{r.active ? 'Active GSTIN' : `GSTIN is ${String(r.gst_status || 'not active').toLowerCase()}`}: {r.legal_name || r.trade_name || r.gstin}</div>
        <div className="ac-sub">
          {r.gstin}{r.state ? ` · ${r.state}` : ''}{r.taxpayer_type ? ` · ${r.taxpayer_type}` : ''}
          {r.name_match === 'mismatch' && ' · The name you entered does not match the registered name.'}
        </div>
      </div>
    </div>
  );
}

const empty = { gstin: '', business_name: '' };

export default function GstPage() {
  const [f, setF] = useState(empty);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.GST;
  const gstin = f.gstin.replace(/\s+/g, '').toUpperCase();
  const name = f.business_name.replace(/\s+/g, ' ').trim();
  const gstOk = GSTIN_RE.test(gstin);
  const valid = gstOk && name.length >= 2 && name.length <= 100;

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading || low) return;
    setLoading(true); setError(''); setResult(null);
    try { setResult(await api('/gst/verify', { gstin, business_name: name })); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>GST verification</h1><PriceTag wallet={wallet} type="GST" testMode={testMode} /></div>
      <section className="card narrow">
        <p className="muted">Checks a GSTIN against the government GST records: registration status, legal and trade name, taxpayer type, registration date, jurisdiction and principal place of business. The name you enter is compared with the registered name.</p>
        {testMode && <TestSamples items={[
          { label: 'Active', tone: 'none', value: '29AAACV1234C1Z5', onPick: () => { setF({ gstin: '29AAACV1234C1Z5', business_name: 'ABC DEMO Private Limited' }); setResult(null); setError(''); } },
          { label: 'Cancelled', tone: 'similar', value: '27AAAFT4321H1ZM', onPick: () => { setF({ gstin: '27AAAFT4321H1ZM', business_name: 'Sharma & Sons' }); setResult(null); setError(''); } },
          { label: 'Not found', tone: 'found', value: '29ABCDE1234F1Z5', onPick: () => { setF({ gstin: '29ABCDE1234F1Z5', business_name: 'Unknown Business' }); setResult(null); setError(''); } },
        ]} />}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          <div className="grid2">
            <div>
              <label htmlFor="gn">GSTIN</label>
              <input id="gn" autoComplete="off" maxLength={15} className="mono" placeholder="e.g. 29ABCDE1234F1Z5" value={f.gstin}
                onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') })} />
              {f.gstin && !gstOk && <div className="hint err">15 characters: state code, PAN, entity number, Z, check character</div>}
            </div>
            <div>
              <label htmlFor="gb">Business name</label>
              <input id="gb" autoComplete="off" maxLength={100} placeholder="e.g. Acme Private Limited" value={f.business_name} onChange={(e) => setF({ ...f, business_name: e.target.value })} />
            </div>
          </div>
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Verifying…' : 'Verify GSTIN'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); setF(empty); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <GstBanner r={result} />}
        {result && <GstDetails r={result} />}
        {result?.mode === 'test' && <TestNote what="This is sample data, not a real GST check." />}
      </section>
    </>
  );
}
