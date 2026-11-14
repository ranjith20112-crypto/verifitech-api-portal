import { useState } from 'react';
import { api, friendly, inr, notifyWallet } from '../api.js';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote } from '../testmode.jsx';
import { Alert } from '../components/ui.jsx';

const SOURCES = { UN: 'UN Security Council', OFAC: 'US OFAC (SDN)', EU: 'EU Consolidated' };

const TYPE_TEXT = { individual: 'Person', entity: 'Company / organisation' };
const n = (v) => (v == null ? '—' : Number(v).toLocaleString('en-IN'));
/** List dates arrive in different formats (ISO, dd/mm/yyyy, or none). */
const when = (v) => {
  if (!v) return '—';
  const t = /^\d{4}-\d{2}-\d{2}T/.test(v) ? new Date(v) : null;
  return t && !Number.isNaN(t.getTime()) ? t.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : String(v);
};

/** One card per sanctions-list hit (shared with History). */
export function SanctionHits({ hits }) {
  if (!hits?.length) return null;
  return (
    <div className="hit-list">
      {hits.map((h, i) => (
        <div className="hit-card" key={`${h.source}-${h.reference}-${i}`}>
          <div className="hit-head">
            <span><span className="hit-src">{h.source}</span> <span className="muted small">{SOURCES[h.source] || ''}</span></span>
            <span className="hit-score" title="Name similarity, 0 to 100">Score {h.score}</span>
          </div>
          <div className="hit-name">{h.listed_name}</div>
          <dl className="kv hit-kv">
            {h.matched_name && h.matched_name !== h.listed_name && <><dt>Matched name</dt><dd>{h.matched_name}</dd></>}
            <dt>Reference</dt><dd className="mono">{h.reference || '—'}</dd>
            <dt>Type</dt><dd>{TYPE_TEXT[h.type] || h.type || '—'}</dd>
            <dt>Date of birth</dt>
            <dd>{(h.dob || []).join(', ') || '—'}
              {h.dob_match === true && <span className="pill failed" style={{ marginLeft: 6 }}>DOB matches</span>}
              {h.dob_match === false && <span className="pill pending" style={{ marginLeft: 6 }}>DOB differs</span>}</dd>
            <dt>Nationality</dt><dd>{(h.nationality || []).join(', ') || '—'}</dd>
            <dt>Programme</dt><dd>{h.programme || '—'}</dd>
            <dt>Listed on</dt><dd>{h.listed_on || '—'}</dd>
          </dl>
        </div>
      ))}
    </div>
  );
}

/** Full result: summary, lists checked, hits and the raw response (shared with History). */
export function SanctionDetails({ r, query }) {
  const [raw, setRaw] = useState(false);
  const match = r.result === 'possible_match';
  const lists = Object.entries(r.lists || {});
  const { billing: _b, request_id: _r, id: _i, query: _q, ...json } = r;
  return (
    <div className="sanction-details">
      <h3>Screening details</h3>
      <dl className="kv">
        <dt>Name screened</dt><dd className="strong">{r.name}</dd>
        <dt>Result</dt><dd>{match ? <span className="pill failed">Possible match</span> : <span className="pill verified">Clear</span>}</dd>
        <dt>Matches found</dt><dd>{r.hit_count ?? 0}</dd>
        <dt>Searched as</dt><dd>{TYPE_TEXT[query?.type] || 'Person and company'}</dd>
        <dt>Date of birth given</dt><dd>{query?.dob || '—'}</dd>
        <dt>Match strictness</dt><dd>{r.threshold ?? 85}{(r.threshold ?? 85) === 85 && <span className="muted"> (default)</span>}</dd>
        <dt>Lists as of</dt><dd>{when(r.lists_as_of)}</dd>
      </dl>

      {lists.length > 0 && (
        <>
          <h4>Lists checked</h4>
          <div className="table-wrap"><table>
            <thead><tr><th>List</th><th className="num">Entries</th><th>Last updated</th></tr></thead>
            <tbody>
              {lists.map(([k, l]) => (
                <tr key={k}><td><span className="strong">{k}</span> <span className="muted small">{SOURCES[k] || ''}</span></td><td className="num">{n(l.count)}</td><td className="small">{when(l.generated)}</td></tr>
              ))}
            </tbody>
          </table></div>
        </>
      )}

      {match && <><h4>Possible matches ({r.hit_count})</h4><SanctionHits hits={r.hits} /></>}

      <button type="button" className="ghost sm" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} full response (JSON)</button>
      {raw && <pre className="raw-json"><code>{JSON.stringify(json, null, 2)}</code></pre>}
    </div>
  );
}

export default function SanctionsPage() {
  const [f, setF] = useState({ name: '', type: '', dob: '', threshold: '' });
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [query, setQuery] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const price = wallet?.prices.SANCTIONS;
  const { testMode } = useTestMode();
  const low = !testMode && wallet && wallet.balance < price;
  const name = f.name.replace(/\s+/g, ' ').trim();
  const dobOk = !f.dob || /^\d{4}(-\d{2}-\d{2})?$/.test(f.dob.trim());
  const thrOk = f.threshold === '' || (Number(f.threshold) >= 50 && Number(f.threshold) <= 100);
  const valid = name.length >= 3 && name.length <= 200 && dobOk && thrOk;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading || low) return;
    setLoading(true); setError(''); setResult(null);
    const body = { name };
    if (f.type) body.type = f.type;
    if (f.dob.trim()) body.dob = f.dob.trim();
    if (f.threshold !== '') body.threshold = Number(f.threshold);
    try { setResult(await api('/sanctions/screen', body)); setQuery(body); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>Sanctions screening</h1></div>
      <section className="card narrow">
        <p className="muted">Checks a person or company name against the <strong>UN Security Council</strong>, <strong>US OFAC (SDN)</strong> and <strong>EU</strong> sanctions lists. Lists are refreshed every 6 hours. Handles spelling variants, initials, word order and aliases.</p>
        {testMode && <div className="cost-line test"><span><span className="test-chip">TEST</span> Free · sample data</span><span>Try <code>Hafiz Muhammad Saeed</code> (match) or any other name (clear)</span></div>}
        {!testMode && wallet && (
          <div className={`cost-line ${low ? 'low' : ''}`}>
            <span>Cost per screening: <strong>{inr(price)}</strong></span>
            <span>Wallet: <strong>{inr(wallet.balance)}</strong></span>
          </div>
        )}
        {low && <Alert kind="warn">Your wallet balance is too low for this check. Contact your administrator to top up.</Alert>}
        <form onSubmit={submit}>
          <label htmlFor="sn">Full name</label>
          <input id="sn" autoComplete="off" maxLength={200} placeholder="e.g. Rahul Kumar Sharma or Acme Trading LLC" value={f.name} onChange={set('name')} />
          <div className="grid3">
            <div>
              <label htmlFor="st">Type</label>
              <select id="st" value={f.type} onChange={set('type')}>
                <option value="">Person or company</option>
                <option value="individual">Person</option>
                <option value="entity">Company / organisation</option>
              </select>
            </div>
            <div>
              <label htmlFor="sd">Date or year of birth <span className="muted">(optional)</span></label>
              <input id="sd" placeholder="1975 or 1975-05-12" maxLength={10} value={f.dob} onChange={set('dob')} />
              {!dobOk && <div className="hint err">Use a year (1975) or a date (1975-05-12)</div>}
            </div>
            <div>
              <label htmlFor="sth">Match strictness <span className="muted">(50–100)</span></label>
              <input id="sth" inputMode="numeric" placeholder="85 (default)" maxLength={3} value={f.threshold} onChange={(e) => setF({ ...f, threshold: e.target.value.replace(/\D/g, '') })} />
              {!thrOk && <div className="hint err">Enter a number from 50 to 100</div>}
            </div>
          </div>
          <div className="hint muted">Adding a date of birth reduces false alarms: same-name entries with a different birth year are set aside. A lower strictness finds more possible matches.</div>
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Screening…' : 'Screen name'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); setF({ name: '', type: '', dob: '', threshold: '' }); }}>New check</button>}
          </div>
        </form>
        {error && <Alert>{error}</Alert>}
        {result && (
          result.result === 'clear' ? (
            <div className="aadhaar-card ok">
              <div className="ac-icon" aria-hidden>✔</div>
              <div className="ac-body">
                <div className="ac-title">Clear: no sanctions match</div>
                <div className="ac-sub">“{result.name}” was not found on the UN, OFAC or EU lists (strictness {result.threshold ?? 85}).</div>
              </div>
            </div>
          ) : (
            <>
              <div className="aadhaar-card bad">
                <div className="ac-icon" aria-hidden>!</div>
                <div className="ac-body">
                  <div className="ac-title">Possible match: {result.hit_count} {result.hit_count === 1 ? 'entry' : 'entries'} found</div>
                  <div className="ac-sub">“{result.name}” resembles a listed name. A hit is not proof on its own: review the details below before deciding.</div>
                </div>
              </div>
            </>
          )
        )}
        {result && <SanctionDetails r={result} query={query} />}
        {result?.mode === 'test' && <TestNote what="This is sample data, not a real sanctions check." />}
        {result?.billing && <p className="receipt">{inr(result.billing.charged)} charged · Wallet balance {inr(result.billing.balance)}</p>}
      </section>
    </>
  );
}
