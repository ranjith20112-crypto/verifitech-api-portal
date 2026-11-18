import { useState } from 'react';
import { api, downloadFile, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote } from '../testmode.jsx';
import { Alert, Field, PriceTag } from '../components/ui.jsx';

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const NAME_RE = /^[A-Za-z][A-Za-z .'-]{1,99}$/;

/** Score band, as commonly read for CIBIL (300–900). */
export function scoreBand(s) {
  if (s == null) return { label: 'No score', tone: 'muted' };
  if (s >= 750) return { label: 'Excellent', tone: 'ok' };
  if (s >= 700) return { label: 'Good', tone: 'ok' };
  if (s >= 650) return { label: 'Fair', tone: 'warn' };
  return { label: 'Poor', tone: 'err' };
}

const rupees = (n) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN')}`);
const pctOr = (n) => (n == null ? '—' : `${n}%`);
const fmtDob = (d) => { const t = new Date(`${d}T00:00:00`); return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };
const dpdLabel = (d) => (d == null ? '—' : d === 0 ? 'On time' : `${d} days late`);

/** Score card, credit summary, accounts and report link (shared with History). */
export function CibilResult({ r, id }) {
  const [error, setError] = useState('');
  const band = scoreBand(r.credit_score);
  const pct = r.credit_score == null ? 0 : Math.round(((r.credit_score - 300) / 600) * 100);
  const s = r.summary || {};
  const accounts = r.accounts || [];
  const expired = r.report_expires && new Date(r.report_expires) < new Date();
  return (
    <div className="cibil-result">
      <div className={`cibil-score ${band.tone}`}>
        <div>
          <div className="cs-label">CIBIL score</div>
          <div className="cs-value">{r.credit_score ?? '—'}</div>
          <div className="cs-band">{r.credit_score == null ? (r.no_score_reason || 'No credit history found') : band.label}</div>
        </div>
        <div className="cs-meter" aria-hidden><span style={{ width: `${pct}%` }} /></div>
        <div className="cs-scale muted small"><span>300</span><span>900</span></div>
      </div>

      {r.summary && (
        <div className="cs-summary">
          <div><span>On-time payments</span><strong>{pctOr(s.on_time_payments_pct)}</strong></div>
          <div><span>Card utilisation</span><strong>{pctOr(s.credit_card_utilization_pct)}</strong></div>
          <div><span>Credit mix</span><strong>{s.credit_mix ?? '—'}</strong></div>
          <div><span>Enquiries</span><strong>{s.enquiries ?? '—'}</strong></div>
          <div><span>Oldest account</span><strong>{s.oldest_account ?? '—'}</strong></div>
        </div>
      )}

      {r.addresses ? (
        <>
          <h3 className="cs-h">Personal details (as reported to CIBIL)</h3>
          <dl>
            <Field label="Name">{r.name}</Field>
            {r.dob && <Field label="Date of birth">{fmtDob(r.dob)}{r.age != null && <span className="muted"> · {r.age} yrs</span>}</Field>}
            {r.gender && <Field label="Gender">{r.gender}</Field>}
            {r.ids?.map((i, k) => <Field key={`id${k}`} label={i.type || 'ID'}><span className="mono">{i.number}</span></Field>)}
            {r.phones?.length > 0 && <Field label={r.phones.length > 1 ? 'Phones' : 'Phone'}>{r.phones.map((p) => p.number).join(', ')}</Field>}
            {r.emails?.length > 0 && <Field label="Email">{r.emails.join(', ')}</Field>}
            {r.employer && <Field label="Employer">{[r.employer.name, r.employer.occupation].filter(Boolean).join(' · ')}</Field>}
          </dl>
          {r.addresses.length > 0 && (
            <ul className="cs-addr">
              {r.addresses.map((a, k) => (
                <li key={k}>
                  <div>{[a.address, a.city, a.state, a.pincode].filter(Boolean).join(', ')}</div>
                  {a.reported && <div className="muted small">Reported {fmtDob(a.reported)}</div>}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <dl>
          {r.name && <Field label="Name (bureau)">{r.name}</Field>}
          <Field label="PAN">{r.pan}</Field>
          <Field label="Mobile">{r.mobile}</Field>
          {r.gender && <Field label="Gender">{r.gender}</Field>}
        </dl>
      )}

      {accounts.length > 0 && (
        <>
          <h3 className="cs-h">Credit accounts ({accounts.length})</h3>
          <div className="table-wrap">
            <table className="compact">
              <thead><tr><th>Lender</th><th>Type</th><th>Opened</th><th className="num">Limit</th><th className="num">Balance</th><th className="num">Overdue</th><th>Payments</th></tr></thead>
              <tbody>
                {accounts.map((a, i) => (
                  <tr key={i}>
                    <td>{a.lender || '—'}</td><td>{a.type || '—'}</td><td>{a.opened || '—'}</td>
                    <td className="num">{rupees(a.limit)}</td><td className="num">{rupees(a.balance)}</td>
                    <td className="num">{rupees(a.overdue)}</td><td>{dpdLabel(a.worst_dpd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {r.score_factors?.length > 0 && (
        <>
          <h3 className="cs-h">What affects this score</h3>
          <ul className="cs-factors">{r.score_factors.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </>
      )}

      <div className="form-actions">
        {r.report_url && !expired && <a className="btn" href={r.report_url} target="_blank" rel="noopener noreferrer">Open full CIBIL report ↗</a>}
        {id && r.has_pdf && <button type="button" onClick={() => downloadFile(`/verifications/${id}/pdf?download=1`, `CIBIL-${r.pan}.pdf`).catch((e) => setError(e.message))}>Download report PDF</button>}
      </div>
      {id && r.has_pdf === false && r.credit_score != null && !r.summary && <p className="muted small">The bureau didn't return a PDF for this report.</p>}
      {r.report_url && !expired && r.report_expires && <p className="muted small">Report link valid until {new Date(r.report_expires).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}. Don't share it — it opens the full credit report.</p>}
      {expired && <p className="muted small">The full-report link has expired.</p>}
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

export default function CibilPage() {
  const empty = { fullname: '', pan: '', mobile: '', gender: '' };
  const [kind, setKind] = useState('report'); // 'report' = score + summary, 'pdf' = PDF report
  const isPdf = kind === 'pdf';
  const type = isPdf ? 'CIBIL_PDF' : 'CIBIL';
  const [f, setF] = useState(empty);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.[type];
  const name = f.fullname.replace(/\s+/g, ' ').trim();
  const valid = NAME_RE.test(name) && PAN_RE.test(f.pan) && /^[6-9]\d{9}$/.test(f.mobile) && !!f.gender && consent;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading || low) return;
    setLoading(true); setError(''); setResult(null);
    try {
      setResult(await api(isPdf ? '/cibil/pdf' : '/cibil/report', { ...f, fullname: name }));
    }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>CIBIL credit report</h1><PriceTag wallet={wallet} type={type} testMode={testMode} /></div>
      <section className="card narrow">
        <div className="segmented" role="radiogroup" aria-label="Report type" style={{ marginBottom: 12 }}>
          {[['report', 'Score & summary'], ['pdf', 'PDF report']].map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => { if (!loading) { setKind(k); setResult(null); setError(''); } }}>{l}</button>
          ))}
        </div>
        <p className="muted">{isPdf
          ? <>Fetches the customer's <strong>CIBIL score</strong> and the official <strong>credit report as a PDF</strong>. The PDF is saved, so you can download it again later from History.</>
          : <>Fetches the customer's <strong>CIBIL score</strong>, credit summary, accounts and a link to the <strong>full credit report</strong> from TransUnion CIBIL.</>} Enter the details exactly as on the customer's PAN card.</p>
        {testMode && <div className="cost-line test"><span><span className="test-chip">TEST</span> Free · sample data</span><span>Any valid details return a sample score. PAN <code>AAAAA0000A</code> = no credit history</span></div>}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          <label htmlFor="cf">Full name (as on PAN)</label>
          <input id="cf" autoComplete="off" maxLength={100} placeholder="e.g. Rahul Kumar Sharma" value={f.fullname} onChange={set('fullname')} />
          {f.fullname && !NAME_RE.test(name) && <div className="hint err">Letters, spaces and . ' - only</div>}
          <div className="grid2">
            <div>
              <label htmlFor="cpn">PAN</label>
              <input id="cpn" autoComplete="off" maxLength={10} placeholder="ABCDE1234F" className="mono" value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />
              {f.pan.length === 10 && !PAN_RE.test(f.pan) && <div className="hint err">5 letters, 4 digits, 1 letter</div>}
            </div>
            <div>
              <label htmlFor="cm">Mobile (linked to the customer's loans)</label>
              <input id="cm" inputMode="numeric" maxLength={10} placeholder="9876543210" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value.replace(/\D/g, '') })} />
              {f.mobile.length === 10 && !/^[6-9]/.test(f.mobile) && <div className="hint err">Enter a valid Indian mobile</div>}
            </div>
          </div>
          <label htmlFor="cg">Gender</label>
          <select id="cg" value={f.gender} onChange={set('gender')}>
            <option value="">Select</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
            <option value="other">Other</option>
          </select>
          <label className="check small" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            I have the customer's consent to fetch their credit report.
          </label>
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Fetching report… (up to a minute)' : 'Get credit report'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); setF(empty); setConsent(false); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <CibilResult r={result} id={result.mode === 'test' ? null : result.id} />}
        {result?.mode === 'test' && <TestNote what="This is a sample score, not a real credit report. No report link or PDF in test mode." />}
      </section>
    </>
  );
}
