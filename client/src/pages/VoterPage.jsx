import { useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, PriceTag } from '../components/ui.jsx';

const EPIC_RE = /^[A-Z0-9/]{6,20}$/;
const MATCH = {
  match: ['verified', 'Name matches'],
  partial: ['pending', 'Name partly matches'],
  mismatch: ['failed', 'Name does not match'],
};
const withNo = (name, no) => (name ? `${name}${no && !String(name).includes(no) ? ` (${no})` : ''}` : '—');

/** Green / red summary banner for a Voter ID result (shared with History). */
export function VoterBanner({ r }) {
  if (!r.found) {
    return (
      <div className="aadhaar-card bad">
        <div className="ac-icon" aria-hidden>✘</div>
        <div className="ac-body">
          <div className="ac-title">Voter ID not found</div>
          <div className="ac-sub">{r.epic_number} is not on the electoral roll.{r.refunded ? ' You were not charged.' : ''}</div>
        </div>
      </div>
    );
  }
  const m = MATCH[r.name_match];
  return (
    <div className={`aadhaar-card ${r.name_match === 'mismatch' ? 'bad' : 'ok'}`}>
      <div className="ac-icon" aria-hidden>{r.name_match === 'mismatch' ? '!' : '✔'}</div>
      <div className="ac-body">
        <div className="ac-title">Voter ID found: {r.name}</div>
        <div className="ac-sub">{[r.epic_number, r.gender, r.age && `age ${r.age}`, r.state].filter(Boolean).join(' · ')}{m && r.name_match !== 'match' ? ` · ${m[1]}` : ''}</div>
      </div>
    </div>
  );
}

/** Full Voter ID result (shared with History). */
export function VoterDetails({ r }) {
  const [raw, setRaw] = useState(false);
  if (!r || !r.found) return null;
  const { billing: _b, request_id: _r, id: _i, ...json } = r;
  const m = MATCH[r.name_match];
  return (
    <div className="sanction-details">
      <h3>Voter details</h3>
      <dl className="kv">
        <dt>EPIC number</dt><dd className="mono strong">{r.epic_number}</dd>
        <dt>Name</dt><dd className="strong">{r.name}{r.name_in_regional_lang && <span className="muted"> · {r.name_in_regional_lang}</span>}</dd>
        {r.name_entered && <><dt>Name entered</dt><dd>{r.name_entered}{m && <span className={`pill ${m[0]}`} style={{ marginLeft: 6 }}>{m[1]}</span>}</dd></>}
        <dt>{r.relation_type || 'Relative'}</dt><dd>{r.relation_name || '—'}{r.relation_name_in_regional_lang && <span className="muted"> · {r.relation_name_in_regional_lang}</span>}</dd>
        <dt>Gender</dt><dd>{r.gender || '—'}</dd>
        <dt>Age</dt><dd>{r.age || '—'}</dd>
        {r.dob && <><dt>Date of birth</dt><dd>{r.dob}</dd></>}
        <dt>Address</dt><dd>{r.address || '—'}</dd>
        <dt>District / state</dt><dd>{[r.district, r.state, r.pincode].filter(Boolean).join(', ') || '—'}</dd>
        <dt>Assembly constituency</dt><dd>{withNo(r.assembly_constituency, r.assembly_constituency_number)}</dd>
        <dt>Parliamentary constituency</dt><dd>{withNo(r.parliamentary_constituency, r.parliamentary_constituency_number)}</dd>
        <dt>Part</dt><dd>{[r.part_number, r.part_name].filter(Boolean).join(' · ') || '—'}</dd>
        <dt>Serial number</dt><dd>{r.serial_number || '—'}</dd>
        <dt>Polling station</dt><dd>{r.polling_station || '—'}</dd>
      </dl>
      <button type="button" className="ghost sm" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} full response (JSON)</button>
      {raw && <pre className="raw-json"><code>{JSON.stringify(json, null, 2)}</code></pre>}
    </div>
  );
}

const empty = { epic_number: '', name: '' };

export default function VoterPage() {
  const [f, setF] = useState(empty);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.VOTER;
  const epicOk = EPIC_RE.test(f.epic_number) && /[A-Z]/.test(f.epic_number) && /[0-9]/.test(f.epic_number);
  const name = f.name.replace(/\s+/g, ' ').trim();
  const nameOk = !name || (name.length >= 2 && name.length <= 100);
  const valid = epicOk && nameOk;

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading || low) return;
    setLoading(true); setError(''); setResult(null);
    try { setResult(await api('/voter/verify', { epic_number: f.epic_number, ...(name && { name }) })); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>Voter ID verification</h1><PriceTag wallet={wallet} type="VOTER" testMode={testMode} /></div>
      <section className="card narrow">
        <p className="muted">Checks a Voter ID (EPIC) number against the Election Commission's electoral roll: voter's name (also in the regional language), father's or husband's name, gender, age, address, constituency and polling station.</p>
        {testMode && <TestSamples items={[
          { label: 'Found', tone: 'none', value: 'ABC1234567 · Rohit Sharma', onPick: () => { setF({ epic_number: 'ABC1234567', name: 'Rohit Sharma' }); setResult(null); setError(''); } },
          { label: 'Name differs', tone: 'similar', value: 'ABC1234567 · Amit Kumar', onPick: () => { setF({ epic_number: 'ABC1234567', name: 'Amit Kumar' }); setResult(null); setError(''); } },
          { label: 'Not found', tone: 'found', value: 'XYZ9876543', onPick: () => { setF({ epic_number: 'XYZ9876543', name: '' }); setResult(null); setError(''); } },
        ]} />}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          <div className="grid2">
            <div>
              <label htmlFor="ve">Voter ID (EPIC) number</label>
              <input id="ve" autoComplete="off" maxLength={20} className="mono" placeholder="e.g. ABC1234567" value={f.epic_number} onChange={(e) => setF({ ...f, epic_number: e.target.value.toUpperCase().replace(/[^0-9A-Z/]/g, '') })} />
              {f.epic_number && !epicOk && <div className="hint err">Usually 3 letters and 7 digits, e.g. ABC1234567</div>}
            </div>
            <div>
              <label htmlFor="vn">Voter's name <span className="muted">(optional)</span></label>
              <input id="vn" autoComplete="off" maxLength={100} placeholder="To compare with the electoral roll" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </div>
          </div>
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Verifying…' : 'Verify Voter ID'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); setF(empty); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <VoterBanner r={result} />}
        {result && <VoterDetails r={result} />}
        {result?.mode === 'test' && <TestNote what="This is sample data, not a real Voter ID check." />}
      </section>
    </>
  );
}
