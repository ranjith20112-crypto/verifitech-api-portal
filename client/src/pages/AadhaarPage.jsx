import { useState } from 'react';
import { api, friendly, inr, notifyWallet } from '../api.js';
import { useAadhaarStatus, useWallet } from '../hooks.js';
import { useTestMode, TestNote } from '../testmode.jsx';
import { AadhaarOutcome, AadhaarNotVerified, Alert, CopyButton, Spinner } from '../components/ui.jsx';

export function StatusTracker({ txn, view }) {
  const { state, data, error, polling, restart } = useAadhaarStatus(txn, { view });
  return (
    <div className="tracker">
      {state === 'PENDING' && <p className="muted"><Spinner /> Waiting for the customer to finish on DigiLocker…</p>}
      {state === 'WAITING' && (
        <div className="row-between">
          <span className="muted">Still waiting for the customer.</span>
          <button className="secondary sm" onClick={restart} disabled={polling}>Check again</button>
        </div>
      )}
      {state === 'FAILED' && <AadhaarNotVerified reason={error} />}
      {state === 'VERIFIED' && <AadhaarOutcome r={data} />}
    </div>
  );
}

export default function AadhaarPage({ statusOnly = false }) {
  const view = statusOnly ? 'status' : 'full';
  const title = statusOnly ? 'Aadhaar Verify Status' : 'Aadhaar Verification';
  const empty = { uid: '', firstName: '', lastName: '', mobile: '', emailId: '' };
  const [form, setForm] = useState(empty);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState(null);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const mobileOk = !form.mobile || /^[6-9][0-9]{9}$/.test(form.mobile);
  const wallet = useWallet();
  const price = wallet?.prices.AADHAAR;
  const { testMode } = useTestMode();
  const low = !testMode && wallet && wallet.balance < price;
  const uidOk = !form.uid || (/^[\w.@-]{1,80}$/.test(form.uid) && !/^\d{12}$/.test(form.uid));
  const canSubmit = (form.mobile || form.emailId.trim()) && mobileOk && uidOk && !loading && !low;

  async function submit(e) {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true); setError('');
    const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    try {
      const data = await api('/aadhaar/init', { ...body, view, ...(testMode && { test: true }) });
      try { sessionStorage.setItem('kyc_txn', data.transaction_id); sessionStorage.setItem('kyc_view', view); } catch { /* ignore */ }
      setLink(data);
    } catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  if (link) {
    const share = link.short_url || link.kyc_url;
    return (
      <>
        <div className="page-head"><h1>{title}</h1></div>
        <section className="card narrow">
          <h2>Link created</h2>
          <div className="step-status">
            <div className="ss-row done">
              <span className="ss-dot" aria-hidden>✔</span>
              <div>
                <div className="ss-title">Step 1 · DigiLocker link issued <code>verified: {String(link.verified !== false)}</code></div>
                <div className="ss-sub">apisathi created the link. This is not the Aadhaar result yet.</div>
              </div>
            </div>
            <div className="ss-row next">
              <span className="ss-dot" aria-hidden>2</span>
              <div>
                <div className="ss-title">Step 2 · Candidate enters Aadhaar + OTP on DigiLocker and taps Allow</div>
                <div className="ss-sub">The Aadhaar result appears under <strong>Status</strong> below as soon as they finish.</div>
              </div>
            </div>
          </div>
          <p className="muted">Send this link to the customer, or open it on this device. They verify with their Aadhaar number and OTP on DigiLocker. Your app never sees either.</p>
          <div className="linkbox">
            <code>{share}</code>
            <CopyButton text={share} label="Copy link" />
          </div>
          <div className="form-actions">
            <a className="btn" href={link.kyc_url || share}>Open DigiLocker here</a>
            <button className="secondary" onClick={() => { setLink(null); setForm(empty); }}>Start another</button>
          </div>
          <p className="muted small">Transaction ID: <span className="mono">{link.transaction_id}</span>{link.short_url && <> · Short link: <span className="mono">{link.short_url}</span></>}</p>
          {link.mode === 'test' && <TestNote what="The link opens a simulated DigiLocker page." />}
          {link.billing && <p className="receipt">{inr(link.billing.charged)} charged · Wallet balance {inr(link.billing.balance)}</p>}
          <hr />
          <h3>Status · Aadhaar result</h3>
          <StatusTracker txn={link.transaction_id} view={view} />
        </section>
      </>
    );
  }

  return (
    <>
      <div className="page-head"><h1>{title}</h1></div>
      <section className="card narrow">
        {statusOnly
          ? <p className="muted">Checks whether the customer's Aadhaar card is <strong>verified or not</strong>. You only see the result, the masked Aadhaar number and whether the name matches; no address, date of birth or photo.</p>
          : <p className="muted">Gets the customer's verified Aadhaar details (name, date of birth, gender, address, photo) through DigiLocker.</p>}
        <p className="muted">Creates a DigiLocker consent link for the customer. Enter the customer's mobile number or email (at least one). Everything else is optional.</p>
        {testMode && <div className="cost-line test"><span><span className="test-chip">TEST</span> Free · simulated DigiLocker</span><span>Mobile ending <code>0000</code> = declined, <code>1111</code> = pending</span></div>}
        {!testMode && wallet && (
          <div className={`cost-line ${low ? 'low' : ''}`}>
            <span>Cost per verification: <strong>{inr(price)}</strong> <span className="muted">(charged when the link is created)</span></span>
            <span>Wallet: <strong>{inr(wallet.balance)}</strong></span>
          </div>
        )}
        {low && <Alert kind="warn">Your wallet balance is too low for an Aadhaar verification. Contact your administrator to top up.</Alert>}
        <form onSubmit={submit}>
          <label htmlFor="mob">Mobile number <span className="req">*</span></label>
          <input id="mob" inputMode="numeric" maxLength={10} placeholder="9876543210" value={form.mobile}
            onChange={(e) => setForm({ ...form, mobile: e.target.value.replace(/\D/g, '') })} />
          {!mobileOk && form.mobile.length === 10 && <div className="hint err">Must start with 6, 7, 8 or 9</div>}
          <div className="or"><span>or</span></div>
          <label htmlFor="em">Email <span className="req">*</span></label>
          <input id="em" type="email" placeholder="customer@example.com" value={form.emailId} onChange={set('emailId')} />

          <label htmlFor="uid">Reference ID <span className="muted small">(optional)</span></label>
          <input id="uid" maxLength={80} placeholder="e.g. LOAN-48213 (left empty = created automatically)" value={form.uid}
            onChange={(e) => setForm({ ...form, uid: e.target.value.replace(/\s/g, '') })} />
          {form.uid && !uidOk && <div className="hint err">{/^\d{12}$/.test(form.uid) ? 'Use your own reference, not an Aadhaar number.' : 'Letters, numbers, _ . @ - only (max 80).'}</div>}
          <div className="hint muted">Your own ID for this check (sent to apisathi as <code>uid</code>). Each Reference ID can be used only once.</div>

          <div className="grid2">
            <div><label htmlFor="fn">First name <span className="muted small">(optional)</span></label><input id="fn" value={form.firstName} maxLength={45} onChange={set('firstName')} /></div>
            <div><label htmlFor="ln">Last name <span className="muted small">(optional)</span></label><input id="ln" value={form.lastName} maxLength={45} onChange={set('lastName')} /></div>
          </div>
          <div className="hint muted">Add the name to see whether it matches the name on the Aadhaar.</div>
          <div className="form-actions">
            <button disabled={!canSubmit}>{loading ? 'Creating link…' : 'Create DigiLocker link'}</button>
          </div>
        </form>
        {error && <Alert>{error}</Alert>}
      </section>
    </>
  );
}
