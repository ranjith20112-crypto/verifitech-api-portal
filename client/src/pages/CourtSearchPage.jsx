import { useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote } from '../testmode.jsx';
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
export function CourtCases({ r }) {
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
      <p className="muted small">Click a case to see the parties, advocates, judges and acts.</p>
    </div>
  );
}

const empty = { name: '', party: 'any', match: 'all', level: '' };

export default function CourtSearchPage() {
  const [f, setF] = useState(empty);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.COURT_SEARCH;
  const name = f.name.replace(/\s+/g, ' ').trim();
  const valid = name.length >= 2 && name.length <= 100;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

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
      <div className="page-head"><h1>Court case search</h1><PriceTag wallet={wallet} type="COURT_SEARCH" testMode={testMode} /></div>
      <section className="card">
        <p className="muted">Searches Indian court records (Supreme Court, High Courts, district courts and tribunals) for cases where a person or company is a party. Each search, and each further page of results, is one check.</p>
        {testMode && <div className="cost-line test"><span><span className="test-chip">TEST</span> Free · sample data</span><span>Try <code>Rohit Sharma</code> (2 cases) or any other name (no cases)</span></div>}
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
        {result && <CourtCases r={result} />}
        {result && (result.has_next_page || page > 1) && (
          <div className="form-actions">
            <button type="button" className="secondary" disabled={loading || page <= 1} onClick={() => run(page - 1)}>← Previous page</button>
            <span className="muted small">Page {page}{result.total_pages ? ` of ${result.total_pages}` : ''}</span>
            <button type="button" className="secondary" disabled={loading || !result.has_next_page} onClick={() => run(page + 1)}>Next page →</button>
          </div>
        )}
        {result?.mode === 'test' && <TestNote what="These are sample cases, not real court records." />}
      </section>
    </>
  );
}
