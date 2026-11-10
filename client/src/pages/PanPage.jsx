import { useState } from 'react';
import { api, friendly, inr, notifyWallet } from '../api.js';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote } from '../testmode.jsx';
import { Alert, PanResult } from '../components/ui.jsx';

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export default function PanPage() {
  const [pan, setPan] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const valid = PAN_RE.test(pan);
  const wallet = useWallet();
  const price = wallet?.prices.PAN;
  const { testMode } = useTestMode();
  const low = !testMode && wallet && wallet.balance < price;

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading) return;
    setLoading(true); setError(''); setResult(null);
    try { setResult(await api('/pan/verify', testMode ? { pan, test: true } : { pan })); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>PAN Verification</h1></div>
      <section className="card narrow">
        <p className="muted">Check a PAN against Income Tax records.</p>
        {testMode && <div className="cost-line test"><span><span className="test-chip">TEST</span> Free · sample data</span><span>Try <code>ABCDE1234F</code>, <code>AAACV1234C</code> (company), <code>CQRPK7788L</code> (no Aadhaar) or <code>AAAAA0000A</code> (not found)</span></div>}
        {!testMode && wallet && (
          <div className={`cost-line ${low ? 'low' : ''}`}>
            <span>Cost per check: <strong>{inr(price)}</strong></span>
            <span>Wallet: <strong>{inr(wallet.balance)}</strong></span>
          </div>
        )}
        {low && <Alert kind="warn">Your wallet balance is too low for a PAN check. Contact your administrator to top up.</Alert>}
        <form onSubmit={submit}>
          <label htmlFor="pan">PAN number</label>
          <input id="pan" className="mono" value={pan} maxLength={10} placeholder="ABCDE1234F" autoComplete="off"
            onChange={(e) => setPan(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          {pan.length === 10 && !valid && <div className="hint err">Format must be 5 letters, 4 digits, 1 letter</div>}
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Verifying…' : 'Verify PAN'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setPan(''); setResult(null); setError(''); }}>New check</button>}
          </div>
        </form>
        {error && <Alert>{error}</Alert>}
        {result && <PanResult r={result} />}
        {result?.mode === 'test' && <TestNote what="This is not a real PAN record." />}
        {result?.billing && <p className="receipt">{inr(result.billing.charged)} charged · Wallet balance {inr(result.billing.balance)}</p>}
      </section>
    </>
  );
}
