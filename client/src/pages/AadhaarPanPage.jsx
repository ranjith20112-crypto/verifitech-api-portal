import { useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, PriceTag } from '../components/ui.jsx';

// Shows the Aadhaar as "1234 5678 9012" while typing; only digits are sent.
const group = (d) => d.replace(/(\d{4})(?=\d)/g, '$1 ');

export default function AadhaarPanPage() {
  const [digits, setDigits] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.AADHAAR_PAN;
  const valid = /^[2-9][0-9]{11}$/.test(digits);

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading || low) return;
    setLoading(true); setError(''); setResult(null);
    try { setResult(await api('/aadhaar-pan/check', { aadhaar: digits })); setDigits(''); } // clear the number once checked
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>Aadhaar → PAN check</h1><PriceTag wallet={wallet} type="AADHAAR_PAN" testMode={testMode} /></div>
      <section className="card narrow">
        <p className="muted">Instantly checks whether an Aadhaar number is <strong>linked to a PAN</strong> and shows the masked PAN. No OTP or customer action needed.</p>
        <div className="callout small-callout">
          This confirms the Aadhaar exists and has a linked PAN. It does <strong>not</strong> prove the person entering it owns it. For full KYC use <strong>Aadhaar (DigiLocker)</strong>.
        </div>
        {testMode && <TestSamples items={[
          { label: 'PAN linked', tone: 'none', value: '4991 1866 5246', onPick: () => { setDigits('499118665246'); setResult(null); setError(''); } },
          { label: 'No PAN', tone: 'found', value: '2345 6790 0000', onPick: () => { setDigits('234567900000'); setResult(null); setError(''); } },
        ]} />}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          <label htmlFor="aad">Aadhaar number</label>
          <input id="aad" className="mono" inputMode="numeric" autoComplete="off" placeholder="1234 5678 9012" maxLength={14}
            value={group(digits)} onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').slice(0, 12))} />
          {digits.length === 12 && !valid && <div className="hint err">An Aadhaar number can't start with 0 or 1</div>}
          <div className="hint muted">The full number is used only for this check. It is never saved; only the last 4 digits are kept.</div>
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Checking…' : 'Check Aadhaar'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && (
          result.verified ? (
            <div className="aadhaar-card ok">
              <div className="ac-icon" aria-hidden>✔</div>
              <div className="ac-body">
                <div className="ac-title">Aadhaar is linked to a PAN</div>
                <div className="ac-meta">
                  <span>Aadhaar <span className="mono">{result.masked_aadhaar}</span></span>
                  {result.masked_pan && <span>PAN <span className="mono strong">{result.masked_pan}</span></span>}
                </div>
              </div>
            </div>
          ) : (
            <div className="aadhaar-card bad">
              <div className="ac-icon" aria-hidden>✘</div>
              <div className="ac-body">
                <div className="ac-title">No PAN found for this Aadhaar</div>
                <div className="ac-sub">Aadhaar <span className="mono">{result.masked_aadhaar}</span> is either not linked to any PAN or has no record.</div>
              </div>
            </div>
          )
        )}
        {result?.mode === 'test' && <TestNote what="This is not a real Aadhaar or PAN record." />}
      </section>
    </>
  );
}
