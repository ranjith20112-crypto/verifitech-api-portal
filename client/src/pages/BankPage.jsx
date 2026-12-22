import { useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, CopyButton, PriceTag } from '../components/ui.jsx';
import BankBulk from './BankBulk.jsx';

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_RE = /^[0-9A-Z]{6,20}$/;
const MATCH = {
  match: ['verified', 'Name matches'],
  partial: ['pending', 'Name partly matches'],
  mismatch: ['failed', 'Name does not match'],
};

/** Green / red summary banner for a bank account result (shared with History). */
export function BankBanner({ r }) {
  if (!r.valid) {
    return (
      <div className="aadhaar-card bad">
        <div className="ac-icon" aria-hidden>✘</div>
        <div className="ac-body">
          <div className="ac-title">Invalid bank account</div>
          <div className="ac-sub"><span className="acct-no">{r.account_number}</span> · {r.ifsc}{r.reason ? ` · ${r.reason}` : ''}{r.refunded ? ' · You were not charged.' : ''}</div>
        </div>
      </div>
    );
  }
  const m = MATCH[r.name_match];
  return (
    <div className="aadhaar-card ok">
      <div className="ac-icon" aria-hidden>✔</div>
      <div className="ac-body">
        <div className="ac-title">Valid account: {r.name_at_bank || 'name not returned'}</div>
        <div className="ac-sub"><span className="acct-no">{r.account_number}</span> · {r.ifsc}{[r.bank_name, r.branch].filter(Boolean).map((x) => ` · ${x}`).join('')}{m && r.name_match !== 'match' ? ` · ${m[1]}` : ''}</div>
      </div>
    </div>
  );
}

/** Full bank account result (shared with History). */
export function BankDetails({ r }) {
  const [raw, setRaw] = useState(false);
  if (!r || !r.valid) return null;
  const { billing: _b, request_id: _r, id: _i, name: _n, ...json } = r;
  const m = MATCH[r.name_match];
  return (
    <div className="sanction-details">
      <h3>Account details</h3>
      <dl className="kv">
        <dt>Account holder (at bank)</dt><dd className="strong">{r.name_at_bank || '—'}</dd>
        {r.name_entered && <><dt>Name entered</dt><dd>{r.name_entered}{m && <span className={`pill ${m[0]}`} style={{ marginLeft: 6 }}>{m[1]}</span>}</dd></>}
        <dt>Account number</dt><dd className="mono acct-no">{r.account_number}</dd>
        <dt>IFSC</dt><dd className="mono">{r.ifsc}</dd>
        <dt>Status</dt><dd><span className="pill verified">{r.account_status || 'VALID'}</span></dd>
        <dt>Bank</dt><dd>{r.bank_name || '—'}</dd>
        <dt>Branch</dt><dd>{r.branch || '—'}</dd>
        <dt>City</dt><dd>{r.city || '—'}</dd>
        <dt>MICR</dt><dd className="mono">{r.micr || '—'}</dd>
        <dt>Bank reference</dt><dd className="mono">{r.reference_id || '—'}</dd>
      </dl>
      <button type="button" className="ghost sm" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} full response (JSON)</button>
      {raw && <pre className="raw-json"><code>{JSON.stringify(json, null, 2)}</code></pre>}
    </div>
  );
}

const empty = { account_number: '', ifsc: '', name: '' };


export default function BankPage() {
  const [f, setF] = useState(empty);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('single');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.BANK;
  const accOk = ACCOUNT_RE.test(f.account_number);
  const ifscOk = IFSC_RE.test(f.ifsc);
  const name = f.name.replace(/\s+/g, ' ').trim();
  const nameOk = !name || (name.length >= 2 && name.length <= 100);
  const valid = accOk && ifscOk && nameOk;
  const clean = (v) => v.toUpperCase().replace(/[^0-9A-Z]/g, '');

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading || low) return;
    setLoading(true); setError(''); setResult(null);
    try { setResult(await api('/bank/verify', { account_number: f.account_number, ifsc: f.ifsc, ...(name && { name }) })); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>Bank account verification</h1><PriceTag wallet={wallet} type={tab === 'bulk' ? 'BANK_BULK' : 'BANK'} testMode={testMode} /></div>
      <section className="card narrow">
        <p className="muted">Confirms a bank account is real and returns the <strong>account holder's name as registered with the bank</strong>, plus the bank and branch. Works with all IMPS-enabled banks in India. <strong>₹1 is sent to the account</strong> to check it (penny drop).</p>
        {testMode && tab === 'single' && <TestSamples items={[
          { label: 'Valid', tone: 'none', value: '026291800001191 · YESB0000262', onPick: () => { setF({ account_number: '026291800001191', ifsc: 'YESB0000262', name: '' }); setResult(null); setError(''); } },
          { label: 'Valid', tone: 'none', value: '50100012345678 · HDFC0001234', onPick: () => { setF({ account_number: '50100012345678', ifsc: 'HDFC0001234', name: '' }); setResult(null); setError(''); } },
          { label: 'Wrong IFSC', tone: 'similar', value: '50100012345678 · HDFC0009999', onPick: () => { setF({ account_number: '50100012345678', ifsc: 'HDFC0009999', name: '' }); setResult(null); setError(''); } },
          { label: 'Invalid account', tone: 'found', value: '12345678901 · SBIN0001234', onPick: () => { setF({ account_number: '12345678901', ifsc: 'SBIN0001234', name: '' }); setResult(null); setError(''); } },
        ]} />}
        {low && tab === 'single' && <RechargePanel wallet={wallet} />}
        {tab === 'bulk' && !testMode && !!wallet?.blocked?.BANK_BULK && <RechargePanel wallet={wallet} />}
        <div className="segmented" role="tablist" style={{ margin: '14px 0 6px' }}>
          <button type="button" role="tab" aria-selected={tab === 'single'} className={tab === 'single' ? 'on' : ''} onClick={() => setTab('single')}>Single check</button>
          <button type="button" role="tab" aria-selected={tab === 'bulk'} className={tab === 'bulk' ? 'on' : ''} onClick={() => setTab('bulk')}>Bulk upload (CSV)</button>
        </div>
        {tab === 'bulk' ? <BankBulk testMode={testMode} low={!testMode && !!wallet?.blocked?.BANK_BULK} price={wallet?.prices?.BANK_BULK} /> : <>
        <form onSubmit={submit}>
          <div className="grid2">
            <div>
              <label htmlFor="ba">Account number</label>
              <input id="ba" autoComplete="off" inputMode="numeric" maxLength={20} className="mono" placeholder="e.g. 50100012345678" value={f.account_number} onChange={(e) => setF({ ...f, account_number: clean(e.target.value) })} />
              {f.account_number && !accOk && <div className="hint err">6 to 20 digits</div>}
            </div>
            <div>
              <label htmlFor="bi">IFSC</label>
              <input id="bi" autoComplete="off" maxLength={11} className="mono" placeholder="e.g. HDFC0001234" value={f.ifsc} onChange={(e) => setF({ ...f, ifsc: clean(e.target.value) })} />
              {f.ifsc && !ifscOk && <div className="hint err">11 characters: 4 letters, 0, then 6 letters or digits</div>}
            </div>
          </div>
          <label htmlFor="bn">Account holder name <span className="muted">(optional)</span></label>
          <input id="bn" autoComplete="off" maxLength={100} placeholder="To compare with the bank's records" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Verifying… (up to 30 seconds)' : 'Verify account'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); setF(empty); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <BankBanner r={result} />}
        {result && <BankDetails r={result} />}
        {result?.mode === 'test' && <TestNote what="This is sample data: no money was sent and no bank was contacted." />}
        </>}
      </section>
    </>
  );
}
