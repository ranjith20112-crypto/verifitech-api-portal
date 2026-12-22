import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, downloadFile, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote, TestSamples } from '../testmode.jsx';
import { Alert, PriceTag } from '../components/ui.jsx';

const SOURCES = { UN: 'UN Security Council', OFAC: 'US OFAC (SDN)', EU: 'EU Consolidated', HMT: 'UK HM Treasury', C6: 'Global sanctions & risk data', PEP: 'Politically exposed persons' };

const TYPE_TEXT = { individual: 'Person', entity: 'Company / organisation' };
const n = (v) => (v == null ? '—' : Number(v).toLocaleString('en-IN'));
/** List dates arrive in different formats (ISO, dd/mm/yyyy, or none). */
const when = (v) => {
  if (!v) return '—';
  const t = /^\d{4}-\d{2}-\d{2}T/.test(v) ? new Date(v) : null;
  return t && !Number.isNaN(t.getTime()) ? t.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : String(v);
};

// ---- Deep details: shows every field the list provider returned, whatever its shape ----
const IMAGE_KEY = /image|photo|picture|pic$|^pic|avatar|thumbnail/i;
const isImage = (k, v) => typeof v === 'string' && (v.startsWith('data:image/') || (IMAGE_KEY.test(k) && /^https?:\/\//i.test(v)));
const label = (k) => String(k).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase());
/** Every picture anywhere in the data (photo, imageUrl, pictures: [...]). */
function findImages(v, k = '', out = [], depth = 0) {
  if (depth > 6 || v == null || out.length >= 6) return out;
  if (isImage(k, v)) out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => findImages(x, k, out, depth + 1));
  else if (typeof v === 'object') Object.entries(v).forEach(([kk, x]) => findImages(x, kk, out, depth + 1));
  return out;
}
const fmt = (v) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));

function DeepValue({ v, depth }) {
  if (Array.isArray(v)) {
    if (v.every((x) => x == null || typeof x !== 'object')) return <>{v.filter((x) => x != null && x !== '').map(fmt).join(', ') || '—'}</>;
    return (
      <div className="deep-list">
        {v.map((x, i) => <div className="deep-item" key={i}>{x && typeof x === 'object' ? <DeepView obj={x} depth={depth + 1} /> : fmt(x)}</div>)}
      </div>
    );
  }
  if (v && typeof v === 'object') return <DeepView obj={v} depth={depth + 1} />;
  return <>{v == null || v === '' ? '—' : fmt(v)}</>;
}

/** Key/value view of any object; nested objects and lists of objects become nested blocks. Pictures are shown separately. */
export function DeepView({ obj, depth = 0 }) {
  if (!obj || typeof obj !== 'object') return null;
  const rows = Object.entries(obj).filter(([k, v]) => !isImage(k, v) && !(Array.isArray(v) && v.length && v.every((x) => isImage(k, x))));
  if (!rows.length) return null;
  return (
    <dl className={`kv hit-kv deep-kv${depth ? ' nested' : ''}`}>
      {rows.map(([k, v]) => (
        <div className="deep-row" key={k}><dt>{label(k)}</dt><dd><DeepValue v={v} depth={depth} /></dd></div>
      ))}
    </dl>
  );
}

function Photos({ images, name }) {
  if (!images.length) return null;
  return <div className="hit-photos">{images.map((src, i) => <a key={i} href={src} target="_blank" rel="noreferrer"><img src={src} alt={`Photo of ${name || 'listed person'}`} loading="lazy" /></a>)}</div>;
}

// ---- Full profile: same tabs as the screening provider's own portal ----
const PROFILE_TABS = [['profile', 'Profile details'], ['associations', 'Associations'], ['sanctions', 'Sanctions'], ['other', 'Other datasets'], ['evidence', 'Evidence']];
const SUMMARY_ORDER = ['entity_number', 'titles', 'type', 'gender', 'date_of_birth', 'date_of_death', 'place_of_birth', 'nationality', 'list', 'category', 'source', 'pep_tier', 'listed_on', 'last_updated', 'email', 'keywords', 'remarks'];
const colLabel = (k) => label(k).replace(/\s?Iso$/i, '');
const isUrl = (v) => typeof v === 'string' && /^https?:\/\/\S+$/i.test(v);
const PAGE = 10;

const cellText = (v) => (v && typeof v === 'object'
  ? (Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : x)).join(', ') : Object.entries(v).map(([k, x]) => `${label(k)}: ${x}`).join('; '))
  : v == null || v === '' ? '' : fmt(v));
const LONG = 220;

/** Long text cut to a few lines, with Show more / Show less. */
function LongText({ text }) {
  const [more, setMore] = useState(false);
  if (text.length <= LONG) return <>{text}</>;
  return <>{more ? text : `${text.slice(0, LONG).replace(/\s+\S*$/, '')}…`} <button type="button" className="link-btn" onClick={() => setMore(!more)}>{more ? 'Show less' : 'Show more'}</button></>;
}

function Cell({ v }) {
  if (isUrl(v)) return <a href={v} target="_blank" rel="noreferrer noopener" title={v}>Open ↗</a>;
  const t = cellText(v);
  return t ? <LongText text={t} /> : <>—</>;
}
const isLong = (v) => !isUrl(v) && cellText(v).length > 60;

/** One section as a table, 10 rows a page (some lists have thousands of entries). */
function SectionTable({ s }) {
  const [page, setPage] = useState(0);
  const cols = [...new Set(s.rows.flatMap((r) => Object.keys(r)))];
  const pages = Math.ceil(s.rows.length / PAGE);
  const rows = s.rows.slice(page * PAGE, page * PAGE + PAGE);
  return (
    <div className="profile-section">
      <div className="profile-section-head">
        <h5>{s.title} <span className="muted">({s.total})</span></h5>
        {s.total > s.rows.length && <span className="muted small">Showing the first {s.rows.length}</span>}
      </div>
      {cols.length > 5 ? (
        // Many columns (sanctions, evidence…): one card per record, so nothing gets squeezed into a thin column
        <div className="record-list">
          {rows.map((r, n) => (
            <div className="record-card" key={n}>
              <div className="record-no">{page * PAGE + n + 1}</div>
              <dl className="record-grid">
                {cols.filter((c) => r[c] != null && r[c] !== '').map((c) => (
                  <div key={c} className={isLong(r[c]) ? 'wide' : ''}><dt>{colLabel(c)}</dt><dd><Cell v={r[c]} /></dd></div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="compact profile-table">
            <thead><tr><th>No.</th>{cols.map((c) => <th key={c}>{colLabel(c)}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, n) => <tr key={n}><td className="muted">{page * PAGE + n + 1}</td>{cols.map((c) => <td key={c}><Cell v={r[c]} /></td>)}</tr>)}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="pager">
          <button type="button" className="ghost sm" disabled={page === 0} onClick={() => setPage(0)} aria-label="First page">«</button>
          <button type="button" className="ghost sm" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page">‹</button>
          <span className="small">Page {page + 1} of {pages}</span>
          <button type="button" className="ghost sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label="Next page">›</button>
          <button type="button" className="ghost sm" disabled={page >= pages - 1} onClick={() => setPage(pages - 1)} aria-label="Last page">»</button>
        </div>
      )}
    </div>
  );
}

export function ProfileView({ profile, hit }) {
  const [tab, setTab] = useState('profile');
  const secs = profile.sections || [];
  const count = (t) => secs.filter((x) => x.tab === t).reduce((a, x) => a + (x.total || 0), 0);
  const inTab = secs.filter((x) => x.tab === tab);
  const [sub, setSub] = useState(0);
  const sm = profile.summary || {};
  const summary = SUMMARY_ORDER.filter((k) => sm[k] != null && sm[k] !== '').map((k) => [k, sm[k]]);
  // Some records carry the photo only on the match itself, not in the profile
  const photo = profile.photo || findImages(hit.details)[0] || null;
  return (
    <div className="profile-view">
      <div className="profile-head">
        <div className="profile-photo">
          {photo ? <a href={photo} target="_blank" rel="noreferrer"><img src={photo} alt={`Photo of ${sm.name || hit.listed_name}`} /></a> : <div className="photo-empty" aria-label="No photo">No photo</div>}
        </div>
        <div className="profile-main">
          <div className="profile-name">{sm.name || hit.listed_name}</div>
          <dl className="profile-facts">
            {summary.map(([k, v]) => <div key={k} className={String(v).length > 60 ? 'wide' : ''}><dt>{label(k)}</dt><dd><LongText text={fmt(v)} /></dd></div>)}
          </dl>
        </div>
        <div className="profile-score">
          <div className="score-big">{hit.score ?? '—'}</div>
          <div className="muted small">Hit score</div>
          <div className="hit-src" style={{ marginTop: 8 }}>{hit.source}</div>
          {hit.programme && <div className="small" style={{ marginTop: 4 }}>{hit.programme}</div>}
        </div>
      </div>

      <div className="profile-tabs" role="tablist">
        {PROFILE_TABS.map(([k, t]) => (
          <button type="button" role="tab" aria-selected={tab === k} key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setSub(0); }}>
            {t} <span className="tab-count">{count(k)}</span>
          </button>
        ))}
      </div>

      {!inTab.length && <p className="muted small profile-empty">No records in this section.</p>}
      {tab === 'associations' && inTab.length > 0 ? (
        <>
          <div className="profile-chips">
            {inTab.map((x, n) => <button type="button" key={x.key} className={`chip${sub === n ? ' on' : ''}`} onClick={() => setSub(n)}>{x.title} ({x.total})</button>)}
          </div>
          {inTab[sub] && <SectionTable key={inTab[sub].key} s={inTab[sub]} />}
        </>
      ) : inTab.map((x) => <SectionTable key={x.key} s={x} />)}
    </div>
  );
}

function HitCard({ h, i, checkId }) {
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState(h.profile?.version >= 3 ? h.profile : null);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [err, setErr] = useState('');
  const images = [...new Set([...findImages(h.details), ...(profile?.photo ? [profile.photo] : [])])];
  const canProfile = !!profile || (checkId && h.profile_id);
  const toggleProfile = async () => {
    if (open) return setOpen(false);
    setOpen(true);
    if (profile || !checkId) return;
    setBusy(true); setErr('');
    try { setProfile((await api(`/sanctions/${checkId}/hits/${i}/profile`)).profile); }
    catch (e) { setErr(friendly(e)); setOpen(false); }
    finally { setBusy(false); }
  };
  const pdf = async () => {
    setPdfBusy(true); setErr('');
    try { await downloadFile(`/sanctions/${checkId}/pdf?hit=${i}`, `sanctions-match-${i + 1}.pdf`); }
    catch (e) { setErr(e.message); }
    finally { setPdfBusy(false); }
  };
  return (
    <div className="hit-card">
      <div className="hit-head">
        <span><span className="hit-src">{h.source}</span> <span className="muted small">{h.list_name || SOURCES[h.source] || ''}</span></span>
        <span className="hit-score" title="Name similarity, 0 to 100">Score {h.score ?? '—'}</span>
      </div>
      <div className="hit-top">
        <Photos images={images} name={h.listed_name} />
        <div className="hit-top-main">
          <div className="hit-name">{h.listed_name || h.matched_name || '—'}</div>
          {h.note && <div className="small muted">{h.note}</div>}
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
      </div>

      <div className="hit-actions">
        {canProfile && <button type="button" className={open ? 'secondary sm' : 'sm'} disabled={busy} onClick={toggleProfile}>{busy ? 'Loading profile…' : open ? 'Hide full profile' : 'View full profile'}</button>}
        {checkId && <button type="button" className="secondary sm" disabled={pdfBusy} onClick={pdf}>{pdfBusy ? 'Preparing PDF…' : 'Download profile (PDF)'}</button>}
        {h.details && <button type="button" className="ghost sm" onClick={() => setShowAll(!showAll)}>{showAll ? 'Hide' : 'Show'} raw details</button>}
      </div>
      {err && <Alert>{err}</Alert>}
      {open && profile && <ProfileView profile={profile} hit={h} />}
      {showAll && h.details && <div className="deep-block"><h5>Raw details</h5><DeepView obj={h.details} /></div>}
    </div>
  );
}

/** One card per sanctions-list hit (shared with History). checkId enables the full-profile lookup. */
export function SanctionHits({ hits, checkId }) {
  if (!hits?.length) return null;
  return (
    <div className="hit-list">
      {hits.map((h, i) => <HitCard key={`${h.source}-${h.reference}-${i}`} h={h} i={i} checkId={checkId} />)}
    </div>
  );
}

/** Full result: summary, lists checked, hits and the raw response (shared with History). */
export function SanctionDetails({ r, query, id }) {
  const [raw, setRaw] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfErr, setPdfErr] = useState('');
  const checkId = id || r.id;
  const pdf = async () => {
    setPdfBusy(true); setPdfErr('');
    try { await downloadFile(`/sanctions/${checkId}/pdf`, `sanctions-${String(r.name || 'report').replace(/[^\w-]+/g, '_').slice(0, 40)}.pdf`); }
    catch (e) { setPdfErr(e.message); }
    finally { setPdfBusy(false); }
  };
  const match = r.result === 'possible_match';
  const lists = Object.entries(r.lists || {});
  const { billing: _b, request_id: _r, id: _i, query: _q, ...json } = r;
  return (
    <div className="sanction-details">
      <div className="bulk-head">
        <h3>Screening details</h3>
        {checkId && <button type="button" className="secondary sm" disabled={pdfBusy} onClick={pdf}>{pdfBusy ? 'Preparing PDF…' : 'Download PDF report'}</button>}
      </div>
      {pdfErr && <Alert>{pdfErr}</Alert>}
      <dl className="kv">
        <dt>Name screened</dt><dd className="strong">{r.name}</dd>
        <dt>Result</dt><dd>{match ? <span className="pill failed">Possible match</span> : <span className="pill verified">Clear</span>}</dd>
        <dt>Matches found</dt><dd>{r.hit_count ?? 0}</dd>
        <dt>Searched as</dt><dd>{TYPE_TEXT[query?.type] || 'Person and company'}</dd>
        <dt>Match type</dt><dd>{r.match_type === 'exact' ? 'Exact match' : 'Comprehensive'}</dd>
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

      {match && <><h4>Possible matches ({r.hit_count})</h4><SanctionHits hits={r.hits} checkId={checkId} /></>}

      <button type="button" className="ghost sm" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} full response (JSON)</button>
      {raw && <pre className="raw-json"><code>{JSON.stringify(json, null, 2)}</code></pre>}
    </div>
  );
}

/** Name / Bulk / ID screening switcher, shown at the top of each screening page. */
export function ScreeningTabs() {
  const tabs = [['/sanctions', 'Name screening'], ['/sanctions/bulk', 'Bulk name screening'], ['/sanctions/id', 'ID screening']];
  const here = useLocation().pathname.replace(/\/+$/, '') || '/';
  return (
    <div className="screening-tabs" role="tablist">
      {tabs.map(([to, t]) => <Link key={to} to={to} role="tab" aria-selected={here === to} className={here === to ? 'on' : ''}>{t}</Link>)}
    </div>
  );
}

const EMPTY = { name: '', type: '', dob: '', threshold: '', match_type: 'comprehensive', id_number: '', nationality: '' };

/** Name screening, or ID screening (variant="id": ID number + nationality as well). */
export default function SanctionsPage({ variant = 'name' }) {
  const isId = variant === 'id';
  const [f, setF] = useState(EMPTY);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [query, setQuery] = useState(null);
  const [error, setError] = useState('');
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.SANCTIONS;
  const name = f.name.replace(/\s+/g, ' ').trim();
  const dobOk = !f.dob || /^\d{4}(-\d{2}-\d{2})?$/.test(f.dob.trim());
  const thrOk = f.threshold === '' || (Number(f.threshold) >= 75 && Number(f.threshold) <= 100);
  const idNo = f.id_number.replace(/\s+/g, '').toUpperCase();
  const idOk = isId ? /^[A-Z0-9/-]{3,50}$/.test(idNo) : true;
  const nats = f.nationality.split(/[\s,;]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);
  const natOk = nats.length <= 5 && nats.every((c) => /^[A-Z]{2}$/.test(c));
  const valid = name.length >= 3 && name.length <= 200 && dobOk && thrOk && idOk && natOk;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (!valid || loading || low) return;
    setLoading(true); setError(''); setResult(null);
    const body = { name };
    if (f.type) body.type = f.type;
    if (f.dob.trim()) body.dob = f.dob.trim();
    if (f.threshold !== '') body.threshold = Number(f.threshold);
    if (f.match_type === 'exact') body.match_type = 'exact';
    if (isId) body.id_number = idNo;
    if (nats.length) body.nationality = nats;
    try { setResult(await api('/sanctions/screen', body)); setQuery(body); }
    catch (err) { setError(friendly(err)); }
    finally { setLoading(false); notifyWallet(); }
  }

  return (
    <>
      <div className="page-head"><h1>{isId ? 'ID screening' : 'Name screening'}</h1><PriceTag wallet={wallet} type="SANCTIONS" testMode={testMode} /></div>
      <section className={`card${result?.result === 'possible_match' ? '' : ' narrow'}`}>
        <p className="muted">Checks a person or company name against the <strong>UN Security Council</strong>, <strong>US OFAC (SDN)</strong>, <strong>UK HM Treasury</strong> and global sanctions lists (including the <strong>EU</strong>). Handles spelling variants, initials, word order and aliases.</p>
        <ScreeningTabs />
        {isId && <p className="muted">ID screening also sends the person's or company's <strong>identity document number</strong> (passport, national ID, company registration…) and nationality, so the lists can be matched on the ID as well as the name.</p>}
        {testMode && !isId && <TestSamples items={[
          { label: 'Match', tone: 'found', value: 'Hafiz Muhammad Saeed', onPick: () => { setF({ ...EMPTY, name: 'Hafiz Muhammad Saeed' }); setResult(null); setError(''); } },
          { label: 'Spelling variant', tone: 'similar', value: 'Hafeez Mohammed Sayed', onPick: () => { setF({ ...EMPTY, name: 'Hafeez Mohammed Sayed', threshold: '75' }); setResult(null); setError(''); } },
          { label: 'Clear', tone: 'none', value: 'Amit Kumar', onPick: () => { setF({ ...EMPTY, name: 'Amit Kumar' }); setResult(null); setError(''); } },
        ]} />}
        {testMode && isId && <TestSamples items={[
          { label: 'ID match', tone: 'found', value: 'SAMPLE-0001', onPick: () => { setF({ ...EMPTY, name: 'Test Person', id_number: 'SAMPLE-0001' }); setResult(null); setError(''); } },
          { label: 'Clear', tone: 'none', value: 'P1234567 · Amit Kumar', onPick: () => { setF({ ...EMPTY, name: 'Amit Kumar', id_number: 'P1234567' }); setResult(null); setError(''); } },
        ]} />}
        {low && <RechargePanel wallet={wallet} />}
        <form onSubmit={submit}>
          {isId && (
            <div className="grid2">
              <div>
                <label htmlFor="sid">ID number</label>
                <input id="sid" autoComplete="off" maxLength={60} placeholder="Passport / national ID / registration no." value={f.id_number} onChange={set('id_number')} />
                {f.id_number && !idOk && <div className="hint err">3 to 50 letters, digits, "-" or "/"</div>}
              </div>
              <div>
                <label htmlFor="snat">Nationality <span className="muted">(country code, optional)</span></label>
                <input id="snat" autoComplete="off" maxLength={20} placeholder="e.g. IN, or IN, AE" value={f.nationality} onChange={set('nationality')} />
                {!natOk && <div className="hint err">2-letter country codes, e.g. IN or IN, AE (at most 5)</div>}
              </div>
            </div>
          )}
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
              <label htmlFor="sth">Match strictness <span className="muted">(75–100)</span></label>
              <input id="sth" inputMode="numeric" placeholder="85 (default)" maxLength={3} value={f.threshold} onChange={(e) => setF({ ...f, threshold: e.target.value.replace(/\D/g, '') })} />
              {!thrOk && <div className="hint err">Enter a number from 75 to 100</div>}
            </div>
          </div>
          <label>Match type</label>
          <div className="segmented" role="radiogroup" aria-label="Match type">
            <button type="button" role="radio" aria-checked={f.match_type === 'comprehensive'} className={f.match_type === 'comprehensive' ? 'on' : ''} onClick={() => setF({ ...f, match_type: 'comprehensive' })}>Comprehensive</button>
            <button type="button" role="radio" aria-checked={f.match_type === 'exact'} className={f.match_type === 'exact' ? 'on' : ''} onClick={() => setF({ ...f, match_type: 'exact' })}>Exact match</button>
          </div>
          <div className="hint muted">{f.match_type === 'exact' ? 'Exact: only entries with exactly this name (fewer results, may miss spelling variants).' : 'Comprehensive: also finds spelling variants, initials, word order and aliases (recommended).'}</div>
          <div className="hint muted">Adding a date of birth reduces false alarms: same-name entries with a different birth year are set aside. A lower strictness finds more possible matches.</div>
          <div className="form-actions">
            <button disabled={!valid || loading || low}>{loading ? 'Screening…' : 'Screen name'}</button>
            {(result || error) && <button type="button" className="secondary" onClick={() => { setResult(null); setError(''); setF(EMPTY); }}>New check</button>}
          </div>
        </form>
        {error && !low && <Alert>{error}</Alert>}
        {result && (
          result.result === 'clear' ? (
            <div className="aadhaar-card ok">
              <div className="ac-icon" aria-hidden>✔</div>
              <div className="ac-body">
                <div className="ac-title">Clear: no sanctions match</div>
                <div className="ac-sub">“{result.name}” was not found on the sanctions lists (strictness {result.threshold ?? 85}).</div>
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
      </section>
    </>
  );
}
