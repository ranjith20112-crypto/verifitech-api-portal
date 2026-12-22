import { Fragment, useEffect, useRef, useState } from 'react';
import { api, friendly, notifyWallet, downloadFile, getToken } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, DobInput, PriceTag, dobToIso } from '../components/ui.jsx';

const BAND_TONE = { clear: 'ok', none: 'ok', low: 'ok', minimal: 'ok', moderate: 'warn', medium: 'warn', elevated: 'warn', high: 'err', severe: 'err', critical: 'err' };
const MATCH_TONE = { confirmed: 'failed', probable: 'pending', possible: '' };
export const isStrong = (m) => ['confirmed', 'probable'].includes(m.match_band);
// petitioner_complainant → Petitioner / complainant; unknown → —
const nice = (v) => (!v || /^unknown$/i.test(v) ? '—' : String(v).replace(/_/g, ' / ').replace(/^./, (c) => c.toUpperCase()));
const MATCH_LABEL = { confirmed: 'Exact match', probable: 'Partial match', possible: 'Similar name' };

/** One table of court cases from a legal check (matched, or similar-name only). */
const ON_LABEL = { name: 'Name', father_name: "Father's name", date_of_birth: 'Date of birth', address: 'Address' };
/** The party's details in the court record, each marked ✓ match, ≈ partial, ✗ no match against the subject. */
function PartyRecord({ m }) {
  const on = m.matched_on || {}; const p = m.party || {};
  const val = { name: p.name, father_name: p.father_name, date_of_birth: p.date_of_birth || (p.age != null ? `age ${p.age}` : ''), address: p.address };
  const keys = Object.keys(ON_LABEL).filter((k) => k in on || val[k]);
  if (!keys.length) return null;
  return (
    <div className="party-record">
      <span className="pr-h">In the court record:</span>
      {keys.map((k) => {
        const st = !(k in on) ? '' : on[k] === true ? 'yes' : on[k] === 'partial' ? 'part' : 'no';
        return (
          <span key={k} className={`pr-item ${st}`}>
            {st && <b aria-hidden>{st === 'yes' ? '✓' : st === 'part' ? '≈' : '✗'}</b>} {ON_LABEL[k]}: <strong>{val[k] || 'not in record'}</strong>
            {st && <span className="sr-only">{st === 'yes' ? ' (matches)' : st === 'part' ? ' (partly matches)' : ' (does not match)'}</span>}
          </span>
        );
      })}
    </div>
  );
}

function CaseTable({ title, list, note }) {
  return (
    <>
      <h3 className="cs-h">{title}</h3>
      {note && <p className="muted small" style={{ margin: '0 0 8px' }}>{note}</p>}
      <div className="table-wrap">
        <table className="compact">
          <thead><tr><th>Court case</th><th>Parties</th><th>Court</th><th>Role</th><th>Status</th><th>Match</th></tr></thead>
          <tbody>
            {list.map((m, i) => (
              <Fragment key={m.cnr || i}>
              <tr className={m.party || m.matched_on ? 'has-party' : ''}>
                <td className="nowrap"><div className="strong">{m.case_number || '—'}</div>
                  {m.cnr && <div className="small muted mono">CNR {m.cnr}</div>}
                  <div className="small muted">{[m.case_type, nice(m.nature) !== '—' && nice(m.nature)].filter(Boolean).join(' · ')}</div></td>
                <td><div className="strong">{m.title || '—'}</div>
                  <div className="small muted">{[m.filing_date && `Filed ${m.filing_date}`, m.decision_date && `decided ${m.decision_date}`, m.next_hearing_date && `next hearing ${m.next_hearing_date}`].filter(Boolean).join(' · ')}</div>
                  {(m.acts?.length > 0 || m.sections?.length > 0) && <div className="small muted">{[...(m.acts || []), m.sections?.length ? `s. ${m.sections.join(', ')}` : ''].filter(Boolean).join('; ')}</div>}</td>
                <td className="small">{[m.court?.name, m.court?.state].filter(Boolean).join(', ') || '—'}</td>
                <td className="small">{nice(m.role)}</td>
                <td className="small">{nice(m.status)}{m.convicted ? <div className="pill failed">Convicted</div> : null}</td>
                <td className="nowrap">{m.match_band && <span className={`pill ${MATCH_TONE[m.match_band] || ''}`}>{MATCH_LABEL[m.match_band] || m.match_band}</span>}{m.match_confidence != null && <div className="small muted">{m.match_confidence}%</div>}</td>
              </tr>
              {(m.party || m.matched_on) && <tr className="party-row"><td colSpan={6}><PartyRecord m={m} /></td></tr>}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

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
  const similar = (r.matches || []).filter((m) => !isStrong(m)).length;
  return (
    <div className={`aadhaar-card ${strong ? 'bad' : 'ok'}`}>
      <div className="ac-icon" aria-hidden>{strong ? '!' : '✔'}</div>
      <div className="ac-body">
        <div className="ac-title">{strong ? `${strong} court record${strong > 1 ? 's' : ''} matched ${r.subject}` : `No matching court records: ${r.subject}`}{!strong && similar > 0 && <span className="muted" style={{ fontWeight: 500 }}> · {similar} similar-name case{similar > 1 ? 's' : ''} shown for review</span>}</div>
        <div className="ac-sub">{[r.risk?.band && `Risk: ${r.risk.band}`, r.risk?.score != null && `score ${r.risk.score}/100`, r.summary?.records_screened != null && `${r.summary.records_screened} records screened`].filter(Boolean).join(' · ')}{r.risk?.headline ? ` · ${r.risk.headline}` : ''}</div>
      </div>
    </div>
  );
}

/** Full legal-check report (shared with History). */
/** "Download report (PDF)": a saved check by its id, or (Test mode) the sample rebuilt from what was submitted. */
function LegalPdfButton({ r, id, sampleBody }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const file = `legal-check_${String(r.subject || 'report').replace(/[^\w-]+/g, '_').slice(0, 40)}.pdf`;
  async function go() {
    setBusy(true); setError('');
    try {
      if (id) await downloadFile(`/legal-check/${id}/pdf`, file);
      else {
        const res = await fetch('/api/legal-check/sample-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` }, body: JSON.stringify(sampleBody) });
        if (!res.ok) { let m = `Download failed (${res.status})`; try { m = (await res.json()).error?.message || m; } catch { /* not JSON */ } throw new Error(m); }
        const url = URL.createObjectURL(await res.blob());
        const a = Object.assign(document.createElement('a'), { href: url, download: file });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
    } catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }
  return (
    <>
      <button type="button" className="sm" disabled={busy} onClick={go}>{busy ? 'Preparing PDF…' : 'Download report (PDF)'}</button>
      {error && <Alert>{error}</Alert>}
    </>
  );
}

export function LegalReport({ r, pdfId, sampleBody }) {
  const [raw, setRaw] = useState(false);
  if (!r || r.status !== 'completed') return null;
  const s = r.summary || {};
  const strongList = (r.matches || []).filter(isStrong);
  const similarList = (r.matches || []).filter((m) => !isStrong(m));
  return (
    <div className="sanction-details">
      <h3>Risk summary</h3>
      <dl className="kv">
        <dt>Subject</dt><dd className="strong">{r.subject}{r.father_name && <span className="muted"> · s/o or d/o {r.father_name}</span>}</dd>
        <dt>Risk</dt><dd>{r.risk?.band ? <span className={`pill ${BAND_TONE[r.risk.band] === 'ok' ? 'verified' : BAND_TONE[r.risk.band] === 'err' ? 'failed' : 'pending'}`}>{r.risk.band}</span> : '—'}{r.risk?.score != null && <span className="muted"> · {r.risk.score}/100</span>}</dd>
        {r.risk?.headline && <><dt>Headline</dt><dd>{r.risk.headline}</dd></>}
        {r.risk?.rationale?.length > 0 && <><dt>Why</dt><dd><ul className="cs-factors">{r.risk.rationale.map((t, i) => <li key={i}>{t}</li>)}</ul></dd></>}
        <dt>Matched cases</dt><dd>{strongList.length}{strongList.length ? ' (exact or partial match)' : ' · no case linked to this subject'}</dd>
        {similarList.length > 0 && <><dt>Similar-name cases</dt><dd>{similarList.length} <span className="muted">· not linked to this subject, for review</span></dd></>}
        <dt>Pending cases</dt><dd>{s.pending_matters ?? '—'}{s.next_hearing_date && <span className="muted"> · next hearing {s.next_hearing_date}</span>}</dd>
        <dt>Records screened</dt><dd>{s.records_screened ?? '—'}</dd>
      </dl>
      {strongList.length > 0 && <CaseTable title={`Matched cases (${strongList.length})`} list={strongList} />}
      {similarList.length > 0 && (
        <CaseTable title={`Similar-name cases (${similarList.length})`} list={similarList}
          note={strongList.length ? 'These cases have a similar name but could not be linked to the subject. Check them manually if needed.' : `No court case could be linked to ${r.subject}. These cases only have a similar name and are shown for your review: they are most likely other people.`} />
      )}
      <p className="muted small">Matched cases (exact or partial match) are very likely the same person or company. Similar-name cases share the name but could not be linked to the subject. Court records only: this does not cover sanctions, PEP or defaulter lists.</p>
      <div className="form-actions" style={{ marginTop: 8 }}>
        {(pdfId || sampleBody) && <LegalPdfButton r={r} id={pdfId} sampleBody={sampleBody} />}
        <button type="button" className="ghost sm" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} full response (JSON)</button>
      </div>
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

const empty = { subject_type: 'individual', name: '', father_name: '', dob: '', address: '', company_name: '', cin: '', gst: '', directors: '',
  aliases: '', gender: '', pan: '', company_type: '' };

export default function LegalCheckPage() {
  const [f, setF] = useState(empty);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [sentBody, setSentBody] = useState(null);
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const result = useLegalPoll(submitted, () => notifyWallet());
  const low = !testMode && !!wallet?.blocked?.LEGAL_CHECK;
  const person = f.subject_type === 'individual';
  const clean = (v) => v.replace(/\s+/g, ' ').trim();
  const dob = f.dob ? dobToIso(f.dob) : '';
  const valid = consent && (person
    ? clean(f.name).length >= 2 && clean(f.father_name).length >= 2 && !!dob && clean(f.address).length >= 3
    : clean(f.company_name).length >= 2 && (!f.pan || /^[A-Z]{5}\d{4}[A-Z]$/.test(f.pan)));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const busy = loading || ['queued', 'running'].includes(result?.status);

  // Test mode: fill the form with a sample subject and tick consent
  function pickSample(v) {
    setF({ ...empty, subject_type: f.subject_type, ...v }); setConsent(true);
    setSubmitted(null); setError('');
  }

  async function submit(e) {
    e.preventDefault();
    if (!valid || busy || low) return;
    setLoading(true); setError(''); setSubmitted(null);
    const address = clean(f.address);
    const body = person
      ? { subject_type: 'individual', name: clean(f.name), father_name: clean(f.father_name), ...(dob && { date_of_birth: dob }), ...(address && { addresses: [address] }),
          aliases: f.aliases.split(',').map(clean).filter(Boolean), ...(f.gender && { gender: f.gender }) }
      : { subject_type: 'company', company_name: clean(f.company_name), ...(f.cin.trim() && { cin: f.cin.trim() }), ...(f.gst.trim() && { gst: f.gst.trim() }), ...(f.pan && { pan: f.pan }), ...(clean(f.company_type) && { company_type: clean(f.company_type) }),
          directors: f.directors.split(',').map(clean).filter(Boolean), ...(address && { addresses: [address] }) };
    setSentBody(body);
    try { setSubmitted(await api('/legal-check', body)); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>Legal check</h1><PriceTag wallet={wallet} type="LEGAL_CHECK" testMode={testMode} /></div>
      <section className="card">
        <p className="muted">A litigation background check: screens Indian court records for a person or company, matches cases using name, father's name, address and date of birth, and gives a risk score with the matched cases. It takes about 1–2 minutes.</p>
        {testMode && <TestSamples items={person ? [
          { label: 'Exact match', tone: 'found', value: 'Rohit Sharma · Suresh Sharma · 15-01-1990 · Noida', onPick: () => pickSample({ name: 'Rohit Sharma', father_name: 'Suresh Sharma', dob: '15-01-1990', address: 'Sector 5, Noida, Uttar Pradesh' }) },
          { label: 'Partial match', tone: 'similar', value: 'Rohit Sharma · Suresh Sharma · other DOB/address', onPick: () => pickSample({ name: 'Rohit Sharma', father_name: 'Suresh Sharma', dob: '16-02-2000', address: 'Anna Nagar, Chennai, Tamil Nadu' }) },
          { label: 'Similar name', tone: 'similar', value: 'Rohit Sharma · other father/DOB/address', onPick: () => pickSample({ name: 'Rohit Sharma', father_name: 'Mahesh Gupta', dob: '20-06-1985', address: 'Andheri East, Mumbai, Maharashtra' }) },
          { label: 'Not found', tone: 'none', value: 'Amit Kumar', onPick: () => pickSample({ name: 'Amit Kumar', father_name: 'Ramesh Kumar', dob: '01-04-1992', address: 'MG Road, Bengaluru, Karnataka' }) },
        ] : [
          { label: 'Found', tone: 'found', value: 'ABC Traders Pvt Ltd', onPick: () => pickSample({ company_name: 'ABC Traders Pvt Ltd', address: 'Connaught Place, New Delhi' }) },
          { label: 'Not found', tone: 'none', value: 'XYZ Demo Private Limited', onPick: () => pickSample({ company_name: 'XYZ Demo Private Limited', address: 'MG Road, Bengaluru, Karnataka' }) },
        ]} />}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          <div className="segmented" role="radiogroup" aria-label="Subject type" style={{ marginBottom: 6 }}>
            <button type="button" role="radio" aria-checked={person} className={person ? 'on' : ''} onClick={() => setF({ ...f, subject_type: 'individual' })}>Individual</button>
            <button type="button" role="radio" aria-checked={!person} className={!person ? 'on' : ''} onClick={() => setF({ ...f, subject_type: 'company' })}>Company</button>
          </div>
          {person ? (
            <>
              <div className="grid2">
                <div><label htmlFor="lcn">Full name <span className="req" aria-hidden>*</span></label><input id="lcn" autoComplete="off" maxLength={100} placeholder="e.g. Amit Kumar" value={f.name} onChange={set('name')} /></div>
                <div><label htmlFor="lcf">Father's name <span className="req" aria-hidden>*</span></label><input id="lcf" autoComplete="off" maxLength={100} placeholder="e.g. Ramesh Kumar" value={f.father_name} onChange={set('father_name')} /></div>
              </div>
              <div className="grid2">
                <div><label htmlFor="lcd">Date of birth <span className="req" aria-hidden>*</span></label><DobInput id="lcd" value={f.dob} onChange={(v) => setF({ ...f, dob: v })} /></div>
                <div><label htmlFor="lca">Address <span className="req" aria-hidden>*</span></label><input id="lca" autoComplete="off" maxLength={300} placeholder="e.g. Sector 5, Noida, Uttar Pradesh" value={f.address} onChange={set('address')} /></div>
              </div>
            </>
          ) : (
            <>
              <label htmlFor="lcc">Company name <span className="req" aria-hidden>*</span></label>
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
          <button type="button" className="ghost sm" style={{ marginTop: 10 }} onClick={() => setMore(!more)} aria-expanded={more}>{more ? '− Hide' : '+ More details'} (optional: {person ? 'other names, gender' : 'PAN, company type'})</button>
          {more && (
            <div className="more-fields">
              {person ? (
                <div className="grid2">
                  <div><label htmlFor="lcal">Other names / aliases <span className="muted">(separate with commas)</span></label><input id="lcal" autoComplete="off" maxLength={300} placeholder="e.g. Amit R Kumar" value={f.aliases} onChange={set('aliases')} /></div>
                  <div><label htmlFor="lcgn">Gender</label>
                    <select id="lcgn" value={f.gender} onChange={set('gender')}><option value="">Not specified</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></div>
                </div>
              ) : (
                <div className="grid2">
                  <div><label htmlFor="lcpn">Company PAN</label><input id="lcpn" autoComplete="off" maxLength={10} className="mono" placeholder="AAACV1234C" value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') })} />
                    {f.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(f.pan) && <div className="hint err">10 characters: 5 letters, 4 digits, 1 letter</div>}</div>
                  <div><label htmlFor="lcct">Company type</label><input id="lcct" autoComplete="off" maxLength={60} placeholder="e.g. Private Limited, LLP, Partnership" value={f.company_type} onChange={set('company_type')} /></div>
                </div>
              )}
            </div>
          )}
          <p className="muted small" style={{ margin: '10px 0 0' }}><span className="req">*</span> Required</p>
          <label className="check small" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            I have a legitimate purpose and, where required, the subject's consent for this background check.
          </label>
          <div className="form-actions">
            <button disabled={!valid || busy || low}>{loading ? 'Submitting…' : busy ? 'Checking…' : 'Run legal check'}</button>
            {(result || error) && !busy && <button type="button" className="secondary" onClick={() => { setSubmitted(null); setError(''); setF(empty); setConsent(false); setMore(false); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <LegalBanner r={result} />}
        {result && <LegalReport r={result} pdfId={result.mode === 'test' ? undefined : result.id} sampleBody={result.mode === 'test' ? sentBody : undefined} />}
        {result?.mode === 'test' && <TestNote what="This is a sample report, not a real court records check." />}
      </section>
    </>
  );
}
