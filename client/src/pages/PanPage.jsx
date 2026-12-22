import { useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, PanResult, PriceTag } from '../components/ui.jsx';

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export default function PanPage() {
  const [pan, setPan] = useState('');
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const valid = PAN_RE.test(pan) && name.trim().length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(dob);
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.PAN;

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading) return;
    setLoading(true); setError(''); setResult(null);
    try { setResult(await api('/pan/verify', { pan, name: name.trim(), dob })); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>PAN Verification</h1><PriceTag wallet={wallet} type="PAN" testMode={testMode} /></div>
      <section className="card narrow">
        <p className="muted">Check a PAN against Income Tax records: whether it is valid, and whether the name and date of birth match.</p>
        {testMode && <TestSamples items={[
          { label: 'All match', tone: 'none', value: 'ABCDE1234F · Rohit Sharma', onPick: () => { setPan('ABCDE1234F'); setName('Rohit Sharma'); setDob('1990-01-15'); setResult(null); setError(''); } },
          { label: 'Name differs', tone: 'similar', value: 'ABCDE1234F · Amit Kumar', onPick: () => { setPan('ABCDE1234F'); setName('Amit Kumar'); setDob('1990-01-15'); setResult(null); setError(''); } },
          { label: 'Not found', tone: 'found', value: 'AAAAA0000A', onPick: () => { setPan('AAAAA0000A'); setName('Rohit Sharma'); setDob('1990-01-15'); setResult(null); setError(''); } },
        ]} />}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          <label htmlFor="pan">PAN number</label>
          <input id="pan" className="mono" value={pan} maxLength={10} placeholder="ABCDE1234F" autoComplete="off"
            onChange={(e) => setPan(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          {pan.length === 10 && !PAN_RE.test(pan) && <div className="hint err">Format must be 5 letters, 4 digits, 1 letter</div>}
          <label htmlFor="pan-name">Full name (as on the PAN card)</label>
          <input id="pan-name" value={name} maxLength={85} placeholder="ROHIT SHARMA" autoComplete="off" onChange={(e) => setName(e.target.value)} />
          <label htmlFor="pan-dob">Date of birth <span className="muted small">(date of incorporation for a company)</span></label>
          <input id="pan-dob" type="date" value={dob} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDob(e.target.value)} />
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Verifying…' : 'Verify PAN'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setPan(''); setName(''); setDob(''); setResult(null); setError(''); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <PanResult r={result} />}
        {result?.mode === 'test' && <TestNote what="This is not a real PAN record." />}
      </section>
    </>
  );
}
