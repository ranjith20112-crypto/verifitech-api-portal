import { useEffect, useRef, useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote } from '../testmode.jsx';
import { Alert, DobInput, PriceTag, dobToIso } from '../components/ui.jsx';

const BAND_TONE = { low: 'ok', minimal: 'ok', moderate: 'warn', medium: 'warn', elevated: 'warn', high: 'err', severe: 'err', critical: 'err' };
const MATCH_TONE = { confirmed: 'failed', probable: 'pending', possible: '' };

/** Summary banner for a legal check: in progress, clear, matches found or failed (shared with History). */
export function LegalBanner({ r }) {
  if (r.status === 'failed') {
    return (
      <div className="aadhaar-card bad">
        <div className="ac-icon" aria-hidden>✘</div>
        <div className="ac-body">
          <div className="ac-title">Legal check could not be completed</div>
          <div className="ac-sub">{r.error?.message || 'Please try again.'}{r.refunded !== false ? ' You were not charged.' : ''}</div>
        </div>
      </div>
    );
  }
  if (r.status !== 'completed') {
    const p = r.progress;
    return (
      <div className="aadhaar-card">
        <div className="ac-icon" aria-hidden>⏳</div>
        <div className="ac-body">
          <div className="ac-title">Checking court records for {r.subject}…</div>
          <div className="ac-sub">{r.status === 'running' ? 'Searching' : 'Queued'}{r.stage ? ` · ${String(r.stage).replace(/_/g, ' ')}` : ''}{p?.total ? ` · ${p.completed}/${p.total} steps` : ''} · usually 1–2 minutes. You can leave this page: the report will also be in History.</div>
        </div>
      </div>
    );
  }
  const strong = r.summary?.strong_matches || 0;
  return (
    <div className={`aadhaar-card ${strong ? 'bad' : 'ok'}`}>
      <div className="ac-icon" aria-hidden>{strong ? '!' : '✔'}</div>
      <div className="ac-body">
        <div className="ac-title">{strong ? `${strong} court record${strong > 1 ? 's' : ''} matched ${r.subject}` : `No matching court records: ${r.subject}`}</div>
        <div className="ac-sub">{[r.risk?.band && `Risk: ${r.risk.band}`, r.risk?.score != null && `score ${r.risk.score}/100`, r.summary?.records_screened != null && `${r.summary.records_screened} records screened`].filter(Boolean).join(' · ')}{r.risk?.headline ? ` · ${r.risk.headline}` : ''}</div>
      </div>
    </div>
  );
}

/** Full legal-check report (shared with History). */
export function LegalReport({ r }) {
  const [raw, setRaw] = useState(false);
  if (!r || r.status !== 'completed') return null;
  const s = r.summary || {};
  return (
    <div className="sanction-details">
      <h3>Risk summary</h3>
      <dl className="kv">
        <dt>Subject</dt><dd className="strong">{r.subject}{r.father_name && <span className="muted"> · s/o or d/o {r.father_name}</span>}</dd>
        <dt>Risk</dt><dd>{r.risk?.band ? <span className={`pill ${BAND_TONE[r.risk.band] === 'ok' ? 'verified' : BAND_TONE[r.risk.band] === 'err' ? 'failed' : 'pending'}`}>{r.risk.band}</span> : '—'}{r.risk?.score != null && <span className="muted"> · {r.risk.score}/100</span>}</dd>
        {r.risk?.headline && <><dt>Headline</dt><dd>{r.risk.headline}</dd></>}
        {r.risk?.rationale?.length > 0 && <><dt>Why</dt><dd><ul className="cs-factors">{r.risk.rationale.map((t, i) => <li key={i}>{t}</li>)}</ul></dd></>}
        <dt>Matches</dt><dd>{s.total_matches ?? 0} total · {s.strong_matches ?? 0} confirmed or probable</dd>
        <dt>Pending cases</dt><dd>{s.pending_matters ?? '—'}{s.next_hearing_date && <span className="muted"> · next hearing {s.next_hearing_date}</span>}</dd>
        <dt>Records screened</dt><dd>{s.records_screened ?? '—'}</dd>
      </dl>
      {r.matches?.length > 0 && (
        <>
          <h3 className="cs-h">Matched cases ({r.matches.length})</h3>
          <div className="table-wrap">
            <table className="compact">
              <thead><tr><th>Case</th><th>Court</th><th>Role</th><th>Status</th><th>Match</th></tr></thead>
              <tbody>
                {r.matches.map((m, i) => (
                  <tr key={m.cnr || i}>
                    <td><div className="strong">{m.title || m.case_number || '—'}</div>
                      <div className="small muted">{[m.case_number, m.nature, m.filing_date && `filed ${m.filing_date}`, m.next_hearing_date && `next ${m.next_hearing_date}`].filter(Boolean).join(' · ')}</div>
                      {(m.acts.length > 0 || m.sections.length > 0) && <div className="small muted">{[...m.acts, m.sections.length ? `s. ${m.sections.join(', ')}` : ''].filter(Boolean).join('; ')}</div>}</td>
                    <td className="small">{[m.court?.name, m.court?.state].filter(Boolean).join(', ') || '—'}</td>
                    <td className="small">{m.role || '—'}</td>
                    <td className="small">{m.status || '—'}{m.convicted ? <div className="pill failed">Convicted</div> : null}</td>
                    <td className="nowrap">{m.match_band && <span className={`pill ${MATCH_TONE[m.match_band] || ''}`}>{m.match_band}</span>}{m.match_confidence != null && <div className="small muted">{m.match_confidence}%</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="muted small">Confirmed and probable matches are very likely the same person or company; possible matches share the name but need a manual check. Court records only: this does not cover sanctions, PEP or defaulter lists.</p>
      <button type="button" className="ghost sm" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} full response (JSON)</button>
      {raw && <pre className="raw-json"><code>{JSON.stringify(r, null, 2)}</code></pre>}
    </div>
  );
}

/** Polls a pending legal check every 5 s until it finishes (used here and in History). */
export function useLegalPoll(initial, onDone) {
  const [r, setR] = useState(initial);
  const timer = useRef(null);
  useEffect(() => { setR(initial); }, [initial]);
  useEffect(() => {
    if (!r?.id || r.mode === 'test' || !['queued', 'running'].includes(r.status)) return undefined;
    let tries = 0;
    const tick = async () => {
      tries += 1;
      try {
        const next = await api(`/legal-check/${r.id}`);
        setR(next);
        if (!['queued', 'running'].includes(next.status)) { onDone?.(next); return; }
      } catch { /* network blip: keep polling */ }
      if (tries < 120) timer.current = setTimeout(tick, 5000); // up to 10 minutes on this page
    };
    timer.current = setTimeout(tick, 5000);
    return () => clearTimeout(timer.current);
  }, [r?.id, r?.status === 'queued' || r?.status === 'running']); // eslint-disable-line react-hooks/exhaustive-deps
  return r;
}

const empty = { subject_type: 'individual', name: '', father_name: '', dob: '', address: '', company_name: '', cin: '', gst: '', directors: '' };

export default function LegalCheckPage() {
  const [f, setF] = useState(empty);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const result = useLegalPoll(submitted, () => notifyWallet());
  const low = !testMode && !!wallet?.blocked?.LEGAL_CHECK;
  const person = f.subject_type === 'individual';
  const clean = (v) => v.replace(/\s+/g, ' ').trim();
  const dob = f.dob ? dobToIso(f.dob) : '';
  const valid = consent && (person
    ? clean(f.name).length >= 2 && clean(f.father_name).length >= 2 && (!f.dob || !!dob)
    : clean(f.company_name).length >= 2);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const busy = loading || ['queued', 'running'].includes(result?.status);

  async function submit(e) {
    e.preventDefault();
    if (!valid || busy || low) return;
    setLoading(true); setError(''); setSubmitted(null);
    const address = clean(f.address);
    const body = person
      ? { subject_type: 'individual', name: clean(f.name), father_name: clean(f.father_name), ...(dob && { date_of_birth: dob }), ...(address && { addresses: [address] }) }
      : { subject_type: 'company', company_name: clean(f.company_name), ...(f.cin.trim() && { cin: f.cin.trim() }), ...(f.gst.trim() && { gst: f.gst.trim() }), directors: f.directors.split(',').map(clean).filter(Boolean), ...(address && { addresses: [address] }) };
    try { setSubmitted(await api('/legal-check', body)); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>Legal check</h1><PriceTag wallet={wallet} type="LEGAL_CHECK" testMode={testMode} /></div>
      <section className="card">
        <p className="muted">A litigation background check: screens Indian court records for a person or company, matches cases using name, father's name, address and date of birth, and gives a risk score with the matched cases. It takes about 1–2 minutes.</p>
        {testMode && <div className="cost-line test"><span><span className="test-chip">TEST</span> Free · sample data</span><span>Try <code>Rohit Sharma</code> (2 matched cases) or any other name (clear)</span></div>}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          <div className="segmented" role="radiogroup" aria-label="Subject type" style={{ marginBottom: 6 }}>
            <button type="button" role="radio" aria-checked={person} className={person ? 'on' : ''} onClick={() => setF({ ...f, subject_type: 'individual' })}>Individual</button>
            <button type="button" role="radio" aria-checked={!person} className={!person ? 'on' : ''} onClick={() => setF({ ...f, subject_type: 'company' })}>Company</button>
          </div>
          {person ? (
            <>
              <div className="grid2">
                <div><label htmlFor="lcn">Full name</label><input id="lcn" autoComplete="off" maxLength={100} placeholder="e.g. Amit Kumar" value={f.name} onChange={set('name')} /></div>
                <div><label htmlFor="lcf">Father's name</label><input id="lcf" autoComplete="off" maxLength={100} placeholder="e.g. Ramesh Kumar" value={f.father_name} onChange={set('father_name')} /></div>
              </div>
              <div className="grid2">
                <div><label htmlFor="lcd">Date of birth <span className="muted">(optional)</span></label><DobInput id="lcd" value={f.dob} onChange={(v) => setF({ ...f, dob: v })} /></div>
                <div><label htmlFor="lca">Address <span className="muted">(optional, improves matching)</span></label><input id="lca" autoComplete="off" maxLength={300} placeholder="e.g. Sector 5, Noida, Uttar Pradesh" value={f.address} onChange={set('address')} /></div>
              </div>
            </>
          ) : (
            <>
              <label htmlFor="lcc">Company name</label>
              <input id="lcc" autoComplete="off" maxLength={150} placeholder="e.g. ABC DEMO Private Limited" value={f.company_name} onChange={set('company_name')} />
              <div className="grid2">
                <div><label htmlFor="lcci">CIN <span className="muted">(optional)</span></label><input id="lcci" autoComplete="off" maxLength={21} className="mono" placeholder="U12345KA2020PTC123456" value={f.cin} onChange={(e) => setF({ ...f, cin: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') })} /></div>
                <div><label htmlFor="lcg">GSTIN <span className="muted">(optional)</span></label><input id="lcg" autoComplete="off" maxLength={15} className="mono" placeholder="29ABCDE1234F1Z5" value={f.gst} onChange={(e) => setF({ ...f, gst: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') })} /></div>
              </div>
              <label htmlFor="lcdi">Directors <span className="muted">(optional, separate with commas)</span></label>
              <input id="lcdi" autoComplete="off" maxLength={500} placeholder="e.g. Rohit Sharma, Priya Nair" value={f.directors} onChange={set('directors')} />
              <label htmlFor="lcra">Registered address <span className="muted">(optional)</span></label>
              <input id="lcra" autoComplete="off" maxLength={300} placeholder="e.g. MG Road, Bengaluru, Karnataka" value={f.address} onChange={set('address')} />
            </>
          )}
          <label className="check small" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            I have a legitimate purpose and, where required, the subject's consent for this background check.
          </label>
          <div className="form-actions">
            <button disabled={!valid || busy || low}>{loading ? 'Submitting…' : busy ? 'Checking…' : 'Run legal check'}</button>
            {(result || error) && !busy && <button type="button" className="secondary" onClick={() => { setSubmitted(null); setError(''); setF(empty); setConsent(false); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <LegalBanner r={result} />}
        {result && <LegalReport r={result} />}
        {result?.mode === 'test' && <TestNote what="This is a sample report, not a real court records check." />}
      </section>
    </>
  );
}
