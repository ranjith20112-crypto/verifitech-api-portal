import { useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, PriceTag } from '../components/ui.jsx';

const LEVELS = { SC: 'Supreme Court', HC: 'High Court', DC: 'District court', TRIBUNAL: 'Tribunal' };
const statusTone = (s) => (/pend/i.test(s || '') ? 'pending' : /dispos|decid|closed/i.test(s || '') ? 'verified' : '');

/** Summary banner for a court case search (shared with History). */
export function CourtSearchBanner({ r }) {
  const n = r.total_cases || 0;
  return (
    <div className={`aadhaar-card ${n ? 'bad' : 'ok'}`}>
      <div className="ac-icon" aria-hidden>{n ? '!' : '✔'}</div>
      <div className="ac-body">
        <div className="ac-title">{n ? `${n.toLocaleString('en-IN')}${r.total_is_estimate ? '+' : ''} court case${n > 1 ? 's' : ''} found for "${r.name}"` : `No court cases found for "${r.name}"`}</div>
        <div className="ac-sub">{[r.party !== 'any' && `as ${r.party}`, r.match !== 'all' && `${r.match} match`, r.court_levels?.length && r.court_levels.map((l) => LEVELS[l] || l).join(', ')].filter(Boolean).join(' · ') || 'Any party · all courts'}{n ? ' · check each case: a name match is not proof it is the same person' : ''}</div>
      </div>
    </div>
  );
}

/** Case list (shared with History). */
export function CourtCases({ r, onDetail, detailBusy }) {
  const [open, setOpen] = useState(null);
  if (!r?.cases?.length) return null;
  return (
    <div className="sanction-details">
      <h3>Cases{r.total_pages > 1 ? ` (page ${r.page} of ${r.total_pages})` : ''}</h3>
      <div className="table-wrap">
        <table className="compact">
          <thead><tr><th>Case</th><th>Court</th><th>Status</th><th>Filed</th><th>Next hearing</th></tr></thead>
          <tbody>
            {r.cases.map((c, i) => (
              <tr key={c.cnr || i} onClick={() => setOpen(open === i ? null : i)} style={{ cursor: 'pointer' }}>
                <td>
                  <div className="strong">{c.title || '—'}</div>
                  <div className="small muted mono">{[c.case_number, c.cnr].filter(Boolean).join(' · ')}</div>
                  {open === i && (
                    <div className="small" style={{ marginTop: 6 }}>
                      {c.petitioners.length > 0 && <div><span className="muted">Petitioners:</span> {c.petitioners.join(', ')}</div>}
                      {c.respondents.length > 0 && <div><span className="muted">Respondents:</span> {c.respondents.join(', ')}</div>}
                      {c.petitioner_advocates.length > 0 && <div><span className="muted">Advocates:</span> {c.petitioner_advocates.join(', ')}</div>}
                      {c.judges.length > 0 && <div><span className="muted">Judges:</span> {c.judges.join(', ')}</div>}
                      {c.acts_and_sections.length > 0 && <div><span className="muted">Acts / sections:</span> {c.acts_and_sections.join('; ')}</div>}
                      {c.decision_date && <div><span className="muted">Decided:</span> {c.decision_date}</div>}
                      {onDetail && c.cnr && (
                        <button type="button" className="secondary sm" style={{ marginTop: 8 }} disabled={detailBusy}
                          onClick={(e) => { e.stopPropagation(); onDetail(c.cnr); }}>View full case: hearings, orders &amp; FIR →</button>
                      )}
                    </div>
                  )}
                </td>
                <td className="small">{[c.case_type, LEVELS[c.court_level] || c.court_level, c.court_code].filter(Boolean).join(' · ') || '—'}</td>
                <td>{c.case_status ? <span className={`pill ${statusTone(c.case_status)}`}>{c.case_status}</span> : '—'}</td>
                <td className="small nowrap">{c.filing_date || '—'}</td>
                <td className="small nowrap">{c.next_hearing_date || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Click a case to see the parties, advocates, judges and acts{onDetail ? ', and to open its full record' : ''}.</p>
    </div>
  );
}

const list = (a, sep = ', ') => (a?.length ? a.join(sep) : null);

/** Full record of one case (shared with History). */
export function CourtCaseDetail({ r }) {
  if (!r) return null;
  const orders = [...(r.judgments || []).map((o) => ({ ...o, kind: o.type || 'Judgment' })), ...(r.interim_orders || []).map((o) => ({ ...o, kind: 'Interim order' }))]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return (
    <>
      <div className="aadhaar-card ok">
        <div className="ac-icon" aria-hidden>⚖</div>
        <div className="ac-body">
          <div className="ac-title">{r.title || r.cnr}</div>
          <div className="ac-sub">{[r.case_number, r.cnr, r.court_name].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      <div className="sanction-details">
        <h3>Case details</h3>
        <dl className="kv">
          <dt>CNR</dt><dd className="mono strong">{r.cnr}</dd>
          <dt>Status</dt><dd>{r.case_status ? <span className={`pill ${statusTone(r.case_status)}`}>{r.case_status}</span> : '—'}{r.disposal_type && <span className="muted"> · {r.disposal_type}</span>}</dd>
          <dt>Case type / number</dt><dd>{list([r.case_type, r.case_number].filter(Boolean), ' · ') || '—'}</dd>
          {r.filing_number && <><dt>Filing number</dt><dd>{r.filing_number}</dd></>}
          <dt>Court</dt><dd>{list([r.court_name, r.court_number && `Court no. ${r.court_number}`].filter(Boolean), ' · ') || '—'}</dd>
          <dt>District / state</dt><dd>{list([r.district, r.state].filter(Boolean)) || '—'}</dd>
          <dt>Filed</dt><dd>{r.filing_date || '—'}{r.registration_date && <span className="muted"> · registered {r.registration_date}</span>}</dd>
          <dt>First hearing</dt><dd>{r.first_hearing_date || '—'}</dd>
          <dt>Last hearing</dt><dd>{r.last_hearing_date || '—'}</dd>
          <dt>Next hearing</dt><dd className="strong">{r.next_hearing_date || '—'}{r.purpose && <span className="muted"> · {r.purpose}</span>}</dd>
          {r.decision_date && <><dt>Decided</dt><dd>{r.decision_date}</dd></>}
          {r.case_duration_days != null && <><dt>Duration</dt><dd>{r.case_duration_days.toLocaleString('en-IN')} days</dd></>}
        </dl>
      </div>
      <div className="sanction-details">
        <h3>Parties</h3>
        <dl className="kv">
          <dt>Petitioners</dt><dd>{list(r.petitioners) || '—'}</dd>
          <dt>Petitioner advocates</dt><dd>{list(r.petitioner_advocates) || '—'}</dd>
          <dt>Respondents</dt><dd>{list(r.respondents) || '—'}</dd>
          <dt>Respondent advocates</dt><dd>{list(r.respondent_advocates) || '—'}</dd>
          <dt>Judges</dt><dd>{list(r.judges) || '—'}</dd>
          <dt>Acts / sections</dt><dd>{r.acts_and_sections || list(r.provisions?.map((x) => [x.act, x.section].filter(Boolean).join(' ')), '; ') || '—'}</dd>
          {r.fir && <><dt>FIR</dt><dd>{[r.fir.fir_number && `FIR ${r.fir.fir_number}`, r.fir.year, r.fir.police_station].filter(Boolean).join(' · ')}</dd></>}
          {r.tagged_matters?.length > 0 && <><dt>Tagged matters</dt><dd>{r.tagged_matters.map((t) => [t.type, t.case_number].filter(Boolean).join(' ')).join('; ')}</dd></>}
        </dl>
      </div>
      {r.hearings?.length > 0 && (
        <div className="sanction-details">
          <h3>Hearing history ({r.hearings.length})</h3>
          <div className="table-wrap">
            <table className="compact">
              <thead><tr><th>Date</th><th>Purpose</th><th>Judge</th></tr></thead>
              <tbody>{r.hearings.map((h, i) => <tr key={i}><td className="small nowrap">{h.date || '—'}</td><td className="small">{h.purpose || '—'}</td><td className="small">{h.judge || '—'}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
      {orders.length > 0 && (
        <div className="sanction-details">
          <h3>Orders &amp; judgments ({orders.length})</h3>
          <div className="table-wrap">
            <table className="compact">
              <thead><tr><th>Date</th><th>Type</th><th>Details</th></tr></thead>
              <tbody>{orders.map((o, i) => <tr key={i}><td className="small nowrap">{o.date || '—'}</td><td className="small">{o.kind}</td><td className="small">{o.description || <span className="muted mono">{o.file || '—'}</span>}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

const empty = { name: '', party: 'any', match: 'all', level: '' };

export default function CourtSearchPage() {
  const [f, setF] = useState(empty);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('search');
  const [cnr, setCnr] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.COURT_SEARCH;
  const name = f.name.replace(/\s+/g, ' ').trim();
  const valid = name.length >= 2 && name.length <= 100;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const lowDetail = !testMode && !!wallet?.blocked?.COURT_CASE;
  const cnrClean = cnr.replace(/[\s-]/g, '').toUpperCase();
  const cnrValid = /^[A-Z]{4}[A-Z0-9]{2}\d{10}$/.test(cnrClean);
  const casePrice = wallet?.prices?.COURT_CASE;

  async function openCase(c) {
    if (detailBusy || lowDetail) return;
    setTab('case'); setCnr(c); setDetail(null); setDetailError(''); setDetailBusy(true);
    try { setDetail(await api(`/court-search/case/${encodeURIComponent(c)}`)); }
    catch (err) { setDetailError(friendly(err)); }
    finally { setDetailBusy(false); notifyWallet(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  }

  async function run(p) {
    if (!valid || loading || low) return;
    setLoading(true); setError('');
    try {
      setResult(await api('/court-search/search', { name, party: f.party, match: f.match, ...(f.level && { court_levels: [f.level] }), page: p, page_size: 20 }));
      setPage(p);
    } catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>Court case search</h1><PriceTag wallet={wallet} type={tab === 'case' ? 'COURT_CASE' : 'COURT_SEARCH'} testMode={testMode} /></div>
      <section className="card">
        <div className="segmented" role="tablist" style={{ margin: '0 0 12px' }}>
          <button type="button" role="tab" aria-selected={tab === 'search'} className={tab === 'search' ? 'on' : ''} onClick={() => setTab('search')}>Search by name</button>
          <button type="button" role="tab" aria-selected={tab === 'case'} className={tab === 'case' ? 'on' : ''} onClick={() => setTab('case')}>Case detail (CNR)</button>
        </div>
        {tab === 'case' ? <>
          <p className="muted">Fetches the full record of one case by its 16-character CNR number: parties, advocates, judges, acts, FIR, hearing history, and orders and judgments. Each case fetched is one check{!testMode && casePrice != null ? ` (₹${casePrice})` : ''}.</p>
          {testMode && <TestSamples items={[
            { label: 'Found', tone: 'found', value: 'DLHC010012342024', onPick: () => { setCnr('DLHC010012342024'); setDetail(null); setDetailError(''); } },
            { label: 'Found', tone: 'found', value: 'UPGB020045672019', onPick: () => { setCnr('UPGB020045672019'); setDetail(null); setDetailError(''); } },
            { label: 'Not found', tone: 'none', value: 'MHMU010099992023', onPick: () => { setCnr('MHMU010099992023'); setDetail(null); setDetailError(''); } },
          ]} />}
          {lowDetail && <RechargePanel wallet={wallet} />}
          <form onSubmit={(e) => { e.preventDefault(); if (cnrValid) openCase(cnrClean); }}>
            <label htmlFor="ccnr">CNR number</label>
            <input id="ccnr" className="mono" autoComplete="off" maxLength={20} placeholder="e.g. DLHC010012342024" value={cnr} onChange={(e) => setCnr(e.target.value.toUpperCase())} />
            {cnr && !cnrValid && <div className="hint err">16 characters: 4 letters, 2 letters or digits, then 10 digits</div>}
            <div className="form-actions">
              <button disabled={!cnrValid || detailBusy || lowDetail}>{detailBusy ? 'Fetching case…' : 'Get case details'}</button>
              {(detail || detailError) && <button type="button" className="secondary" onClick={() => { setDetail(null); setDetailError(''); setCnr(''); }}>New lookup</button>}
              {result && <button type="button" className="secondary" onClick={() => setTab('search')}>← Back to search results</button>}
            </div>
          </form>
          {detailError && !lowDetail && <Alert>{detailError}</Alert>}
          {detail && <CourtCaseDetail r={detail} />}
          {detail?.mode === 'test' && <TestNote what="This is a sample case, not a real court record." />}
        </> : <>
        <p className="muted">Searches Indian court records (Supreme Court, High Courts, district courts and tribunals) for cases where a person or company is a party. Each search, and each further page of results, is one check.</p>
        {testMode && <TestSamples items={[
          { label: 'Found', tone: 'found', value: 'Rohit Sharma', onPick: () => { setF({ ...empty, name: 'Rohit Sharma' }); setResult(null); setError(''); } },
          { label: 'Found (company)', tone: 'found', value: 'ABC Traders Pvt Ltd', onPick: () => { setF({ ...empty, name: 'ABC Traders Pvt Ltd' }); setResult(null); setError(''); } },
          { label: 'Not found', tone: 'none', value: 'Amit Kumar', onPick: () => { setF({ ...empty, name: 'Amit Kumar' }); setResult(null); setError(''); } },
        ]} />}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={(e) => { e.preventDefault(); setResult(null); run(1); }}>
          <label htmlFor="csn">Party name</label>
          <input id="csn" autoComplete="off" maxLength={100} placeholder="e.g. Rohit Sharma or Acme Private Limited" value={f.name} onChange={set('name')} />
          <div className="grid3">
            <div>
              <label htmlFor="csp">Party side</label>
              <select id="csp" value={f.party} onChange={set('party')}>
                <option value="any">Either side</option><option value="petitioner">Petitioner</option><option value="respondent">Respondent</option>
              </select>
            </div>
            <div>
              <label htmlFor="csm">Name match</label>
              <select id="csm" value={f.match} onChange={set('match')}>
                <option value="all">All words</option><option value="phrase">Exact phrase</option><option value="fuzzy">Fuzzy (spelling variations)</option>
              </select>
            </div>
            <div>
              <label htmlFor="csl">Court</label>
              <select id="csl" value={f.level} onChange={set('level')}>
                <option value="">All courts</option>{Object.entries(LEVELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Searching…' : 'Search court cases'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); setF(empty); setPage(1); }}>New search</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && <CourtSearchBanner r={result} />}
        {result && <CourtCases r={result} onDetail={openCase} detailBusy={detailBusy || lowDetail} />}
        {result && (result.has_next_page || page > 1) && (
          <div className="form-actions">
            <button type="button" className="secondary" disabled={loading || page <= 1} onClick={() => run(page - 1)}>← Previous page</button>
            <span className="muted small">Page {page}{result.total_pages ? ` of ${result.total_pages}` : ''}</span>
            <button type="button" className="secondary" disabled={loading || !result.has_next_page} onClick={() => run(page + 1)}>Next page →</button>
          </div>
        )}
        {result?.mode === 'test' && <TestNote what="These are sample cases, not real court records." />}
        </>}
      </section>
    </>
  );
}
