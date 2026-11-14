import { useSearchParams, Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useAadhaarStatus } from '../hooks.js';
import { TestNote } from '../testmode.jsx';
import { AadhaarOutcome, AadhaarNotVerified, Alert, Brand, ProductOf, Spinner } from '../components/ui.jsx';

// Public page: DigiLocker redirects the customer here with ?txnId=...&success=true (or error_code/errMsg)
export default function KycDone() {
  const { loggedIn } = useAuth();
  const [params] = useSearchParams();
  let saved = null;
  let savedView = null;
  try { saved = sessionStorage.getItem('kyc_txn'); savedView = sessionStorage.getItem('kyc_view'); } catch { /* ignore */ }
  const txn = params.get('txnId') || saved;
  const redirectError = params.get('error_code') ? (params.get('errMsg') || params.get('error_code')) : '';
  const { state, data, error, polling, restart } = useAadhaarStatus(redirectError ? null : txn, { fallbackId: saved, view: savedView || undefined });

  let body;
  if (!txn) body = <Alert>We couldn't find a verification to check.</Alert>;
  else if (redirectError) body = <AadhaarNotVerified reason={redirectError} />;
  else if (state === 'PENDING') body = <p className="muted"><Spinner /> Confirming your verification with DigiLocker…</p>;
  else if (state === 'WAITING') body = (
    <>
      <Alert kind="warn">We haven't received your result yet. If you completed DigiLocker, check again in a moment.</Alert>
      <button onClick={restart} disabled={polling}>Check again</button>
    </>
  );
  else if (state === 'FAILED') body = <AadhaarNotVerified reason={error} />;
  else if (state === 'VERIFIED') body = loggedIn && data
    ? <AadhaarOutcome r={data} />
    : <div className="result ok"><div className="badge">✔ Verification complete</div><p>Thank you. Your Aadhaar has been verified. You can close this page.</p></div>;

  return (
    <div className="center-page">
      <section className="card narrow">
        <Brand size="lg" />
        <h1>{(data?.view || savedView) === 'status' ? 'Aadhaar verification status' : 'Aadhaar verification'}</h1>
        {body}
        {/^999\d{15}$/.test(txn || '') && <TestNote what="This was a simulated DigiLocker check." />}
        {loggedIn && <p><Link to="/history">← Back to dashboard</Link></p>}
        <ProductOf />
      </section>
    </div>
  );
}
