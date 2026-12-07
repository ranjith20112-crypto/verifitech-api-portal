import { useEffect, useRef, useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { RechargePanel } from '../components/recharge.jsx';
import { useWallet } from '../hooks.js';
import { useTestMode, TestNote } from '../testmode.jsx';
import { Alert, PriceTag } from '../components/ui.jsx';
import { parseCsv, downloadCsv } from './BankBulk.jsx';
import { ScreeningTabs, SanctionDetails } from './SanctionsPage.jsx';

const inr = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const STATUS = { CLEAR: ['verified', 'Clear'], MATCH: ['failed', 'Possible match'], FAILED: ['pending', 'Failed'], PENDING: ['pending', 'Screening…'] };
const TYPE_IN = { individual: 'individual', person: 'individual', p: 'individual', i: 'individual', entity: 'entity', company: 'entity', organisation: 'entity', organization: 'entity', c: 'entity', e: 'entity' };

const norm = (h) => h.toLowerCase().replace(/[^a-z]/g, '');
const HEADS = {
  name: ['name', 'fullname', 'customername', 'entityname'],
  type: ['type', 'customertype', 'persontype'],
  dob: ['dob', 'dateofbirth', 'birthdate', 'yearofbirth'],
  id_number: ['idnumber', 'id', 'idno', 'identificationnumber', 'passport', 'passportnumber', 'nationalid'],
  nationality: ['nationality', 'country', 'countrycode'],
};
const DOB_RE = /^\d{4}(-\d{2}-\d{2})?$/;

/** CSV text → { rows, problems }. Header row optional (without one: name, type, dob, id_number, nationality). */
function readRows(text) {
  const grid = parseCsv(text);
  if (!grid.length) return { rows: [], problems: ['The file is empty'] };
  const head = grid[0].map(norm);
  const hasHead = head.some((h) => HEADS.name.includes(h));
  const col = Object.fromEntries(Object.entries(HEADS).map(([k, names], i) => [k, hasHead ? head.findIndex((h) => names.includes(h)) : i]));
  if (hasHead && col.name < 0) return { rows: [], problems: ['The header row needs a "name" column'] };
  const seen = new Map();
  const rows = (hasHead ? grid.slice(1) : grid).map((r, i) => {
    const get = (k) => (col[k] >= 0 ? String(r[col[k]] ?? '').trim() : '');
    const name = get('name').replace(/\s+/g, ' ');
    const typeRaw = get('type').toLowerCase();
    const type = typeRaw ? TYPE_IN[typeRaw] : '';
    const dob = get('dob');
    const id_number = get('id_number').replace(/\s+/g, '').toUpperCase();
    const nationality = get('nationality').split(/[\s,;|]+/).map((c) => c.toUpperCase()).filter(Boolean);
    const err = name.length < 3 || name.length > 200 ? 'Name must be 3 to 200 characters'
      : typeRaw && !type ? 'Type must be "person" or "company" (or leave it empty)'
      : dob && !DOB_RE.test(dob) ? 'Date of birth must be a year (1975) or a date (1975-05-12)'
      : id_number && !/^[A-Z0-9/-]{3,50}$/.test(id_number) ? 'ID number must be 3 to 50 letters, digits, "-" or "/"'
      : nationality.some((c) => !/^[A-Z]{2}$/.test(c)) || nationality.length > 5 ? 'Nationality must be 2-letter country codes, e.g. IN'
      : null;
    const key = `${name.toLowerCase()}|${type}|${dob}|${id_number}`;
    if (!err && seen.has(key)) return { line: i + 1, name, err: `Duplicate of row ${seen.get(key)}`, dup: true };
    if (!err) seen.set(key, i + 1);
    return { line: i + 1, name, type, dob, id_number, nationality, err };
  });
  return { rows, problems: [] };
}

const TEMPLATE = [['name', 'type', 'dob', 'id_number', 'nationality']];
const TEST_SAMPLE = [
  ['name', 'type', 'dob', 'id_number', 'nationality'],
  ['Hafiz Muhammad Saeed', 'person', '1950', '', 'PK'],   // match
  ['Hafeez Mohammed Sayed', 'person', '', '', ''],        // spelling variant: match
  ['Some Other Person', 'person', '', 'SAMPLE-0001', ''], // ID match
  ['Saeed Trading Company LLC', 'company', '', '', ''],   // company match
  ['Zorvik Talmenko', 'person', '', '', 'IN'],            // clear
];

function RowDetails({ row, onClose }) {
  const [v, setV] = useState(row.result ? { result: row.result } : null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (row.result || !row.verification_id) return;
    api(`/verifications/${row.verification_id}`).then(setV).catch((e) => setError(friendly(e)));
  }, [row.verification_id]);
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="card-head"><h2>Row {row.row}: {row.name}</h2><button className="ghost" aria-label="Close" onClick={onClose}>✕</button></div>
        {error && <Alert>{error}</Alert>}
        {!v && !error && <p className="muted">Loading…</p>}
        {v?.result && <SanctionDetails r={v.result} query={v.result.query || row} id={row.verification_id} />}
      </div>
    </div>
  );
}

function Results({ job }) {
  const [open, setOpen] = useState(null);
  const exportCsv = () => downloadCsv(`sanctions-results-${job.id.slice(-6)}.csv`, [
    ['row', 'name', 'type', 'dob', 'id_number', 'nationality', 'result', 'matches', 'top_score', 'top_match', 'error'],
    ...job.rows.map((r) => [r.row, r.name, r.type, r.dob, r.id_number, (r.nationality || []).join(' '), STATUS[r.status]?.[1], r.hit_count, r.top_score, r.top_name, r.error?.message]),
  ]);
  const done = job.total - job.pending;
  return (
    <div className="sanction-details">
      <div className="bulk-head">
        <h3>{job.file_name || 'Bulk upload'} {job.mode === 'test' && <span className="test-chip">TEST</span>}</h3>
        <button type="button" className="secondary sm" onClick={exportCsv}>Download results (CSV)</button>
      </div>
      <p className="small">
        <strong>{job.total}</strong> names · <span className="pill failed">{job.matches} possible match{job.matches === 1 ? '' : 'es'}</span> <span className="pill verified">{job.clear} clear</span>
        {job.failed > 0 && <> <span className="pill pending">{job.failed} failed</span></>}
        {' '}· {job.match_type === 'exact' ? 'Exact match' : 'Comprehensive'}{job.threshold ? ` · strictness ${job.threshold}` : ''}
      </p>
      {job.pending > 0 && (
        <>
          <div className="progress" aria-label={`${done} of ${job.total} screened`}><div style={{ width: `${Math.round((done / job.total) * 100)}%` }} /></div>
          <p className="small muted">Screening {done} of {job.total}… This page updates by itself; you can also leave and come back later.</p>
        </>
      )}
      {job.stopped_reason && <Alert>{job.stopped_reason}</Alert>}
      <div className="table-wrap">
        <table className="compact">
          <thead><tr><th>#</th><th>Name</th><th>DOB / ID</th><th>Result</th><th>Top match</th><th /></tr></thead>
          <tbody>
            {job.rows.map((r) => (
              <tr key={r.row}>
                <td>{r.row}</td>
                <td>{r.name}{r.type && <div className="small muted">{r.type === 'entity' ? 'Company' : 'Person'}{r.nationality ? ` · ${r.nationality.join(', ')}` : ''}</div>}</td>
                <td className="small">{[r.dob, r.id_number && `ID ${r.id_number}`].filter(Boolean).join(' · ') || '—'}</td>
                <td><span className={`pill ${STATUS[r.status]?.[0]}`}>{STATUS[r.status]?.[1]}</span>{r.error && <div className="small muted">{r.error.message}</div>}</td>
                <td className="small">{r.top_name ? <>{r.top_name} <span className="muted">· score {r.top_score ?? '—'}</span>{r.hit_count > 1 && <div className="muted">+{r.hit_count - 1} more</div>}</> : '—'}</td>
                <td>{(r.result || r.verification_id) && <button type="button" className="ghost sm" onClick={() => setOpen(r)}>View</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {job.mode === 'test' && <p className="small muted">Sample data: no list was screened and nothing was charged.</p>}
      {job.mode === 'live' && <p className="small muted">Each screened name is charged like a single screening (clear or possible match). Failed rows are refunded automatically; rows marked “Not screened” were never charged.</p>}
      {open && <RowDetails row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export default function SanctionsBulk() {
  const wallet = useWallet();
  const { testMode } = useTestMode();
  const low = !testMode && !!wallet?.blocked?.SANCTIONS;
  const price = wallet?.prices?.SANCTIONS;
  const [file, setFile] = useState(null);
  const [opts, setOpts] = useState({ match_type: 'comprehensive', threshold: '' });
  const [job, setJob] = useState(null);
  const [uploads, setUploads] = useState([]);
  const [maxRows, setMaxRows] = useState(100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rowErrors, setRowErrors] = useState([]);
  const input = useRef(null);

  const loadList = () => api('/sanctions/bulk').then((d) => { setUploads(d.uploads || []); if (d.max_rows) setMaxRows(d.max_rows); }).catch(() => {});
  useEffect(() => { loadList(); }, []);

  // While names are being screened, refresh every 3 seconds
  useEffect(() => {
    if (!job || job.status !== 'PROCESSING') return undefined;
    const t = setInterval(async () => {
      try {
        const j = await api(`/sanctions/bulk/${job.id}`);
        setJob(j);
        if (j.status !== 'PROCESSING') { notifyWallet(); loadList(); }
      } catch { /* try again next tick */ }
    }, 3000);
    return () => clearInterval(t);
  }, [job?.id, job?.status]);

  function pick(e) {
    const f = e.target.files?.[0];
    setError(''); setRowErrors([]); setJob(null);
    if (!f) return setFile(null);
    if (!/\.csv$/i.test(f.name)) { setFile(null); setError('Upload a .csv file. In Excel: File → Save As → CSV (Comma delimited).'); return; }
    const reader = new FileReader();
    reader.onload = () => setFile({ name: f.name, ...readRows(String(reader.result || '')) });
    reader.readAsText(f);
  }

  const bad = file?.rows.filter((r) => r.err) || [];
  const tooMany = (file?.rows.length || 0) > maxRows;
  const thrOk = opts.threshold === '' || (Number(opts.threshold) >= 75 && Number(opts.threshold) <= 100);
  const ready = file && file.rows.length > 0 && !bad.length && !tooMany && !file.problems.length && thrOk;
  const n = file?.rows.length || 0;

  async function submit() {
    if (!ready || loading || low) return;
    setLoading(true); setError(''); setRowErrors([]);
    try {
      const j = await api('/sanctions/bulk', {
        file_name: file.name,
        ...(opts.match_type === 'exact' && { match_type: 'exact' }),
        ...(opts.threshold !== '' && { threshold: Number(opts.threshold) }),
        rows: file.rows.map(({ name, type, dob, id_number, nationality }) => ({ name, ...(type && { type }), ...(dob && { dob }), ...(id_number && { id_number }), ...(nationality?.length && { nationality }) })),
      });
      setJob(j); setFile(null);
      if (input.current) input.current.value = '';
      loadList();
    } catch (err) {
      setError(friendly(err));
      if (Array.isArray(err?.rows)) setRowErrors(err.rows);
    } finally { setLoading(false); }
  }

  async function open(id) {
    setError('');
    try { setJob(await api(`/sanctions/bulk/${id}`)); } catch (err) { setError(friendly(err)); }
  }

  return (
    <>
      <div className="page-head"><h1>Bulk name screening</h1><PriceTag wallet={wallet} type="SANCTIONS" testMode={testMode} /></div>
      <section className="card">
        <ScreeningTabs />
        <p className="muted">
          Upload a CSV file with up to <strong>{maxRows}</strong> names. Columns: <code>name</code> (required), and optional <code>type</code> (person / company), <code>dob</code> (1975 or 1975-05-12), <code>id_number</code> and <code>nationality</code> (country code, e.g. IN).
          {testMode ? ' In Test mode every row is answered from the sample data and nothing is charged.' : ` Each name is charged like a single screening${price != null ? ` (${inr(price)} per name)` : ''}; failed rows are refunded automatically.`}
        </p>
        {low && <RechargePanel wallet={wallet} />}
        <div className="form-actions" style={{ marginTop: 0 }}>
          <button type="button" className="secondary sm" onClick={() => downloadCsv('sanctions-bulk-template.csv', TEMPLATE)}>Download CSV template</button>
          {testMode && <button type="button" className="secondary sm" onClick={() => downloadCsv('sanctions-bulk-test-sample.csv', TEST_SAMPLE)}>Download test sample (5 rows)</button>}
        </div>

        <div className="grid2">
          <div>
            <label>Match type</label>
            <div className="segmented" role="radiogroup" aria-label="Match type">
              <button type="button" role="radio" aria-checked={opts.match_type === 'comprehensive'} className={opts.match_type === 'comprehensive' ? 'on' : ''} onClick={() => setOpts({ ...opts, match_type: 'comprehensive' })}>Comprehensive</button>
              <button type="button" role="radio" aria-checked={opts.match_type === 'exact'} className={opts.match_type === 'exact' ? 'on' : ''} onClick={() => setOpts({ ...opts, match_type: 'exact' })}>Exact match</button>
            </div>
          </div>
          <div>
            <label htmlFor="bth">Match strictness <span className="muted">(75–100)</span></label>
            <input id="bth" inputMode="numeric" placeholder="85 (default)" maxLength={3} value={opts.threshold} onChange={(e) => setOpts({ ...opts, threshold: e.target.value.replace(/\D/g, '') })} />
            {!thrOk && <div className="hint err">Enter a number from 75 to 100</div>}
          </div>
        </div>

        <label htmlFor="sbulk-file">CSV file</label>
        <input id="sbulk-file" ref={input} type="file" accept=".csv,text/csv" onChange={pick} />

        {file?.problems.map((p) => <Alert key={p}>{p}</Alert>)}
        {file && !file.problems.length && (
          <div className="cost-line">
            <span><strong>{n}</strong> name(s) in {file.name}</span>
            <span>{bad.length ? <span className="err-text">{bad.length} row(s) need fixing</span> : tooMany ? <span className="err-text">More than {maxRows} rows: split the file</span> : 'Ready to screen'}</span>
          </div>
        )}
        {ready && !testMode && price != null && (
          <div className="cost-line bulk-total"><span>Up to</span><span><strong>{n} name{n === 1 ? '' : 's'} × {inr(price)} = {inr(price * n)}</strong></span></div>
        )}
        {ready && testMode && <div className="cost-line test"><span><span className="test-chip">TEST</span> {n} name{n === 1 ? '' : 's'} · Free in test mode</span></div>}
        {bad.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="compact">
              <thead><tr><th>Row</th><th>Name</th><th>Problem</th></tr></thead>
              <tbody>{bad.slice(0, 50).map((r) => <tr key={r.line}><td>{r.line}</td><td>{r.name || '—'}</td><td>{r.err}</td></tr>)}</tbody>
            </table>
          </div>
        )}
        <div className="form-actions">
          <button type="button" disabled={!ready || loading || low} onClick={submit}>{loading ? 'Uploading…' : `Screen ${n || ''} name${n === 1 ? '' : 's'}`}</button>
        </div>
        {error && <Alert>{error}</Alert>}
        {rowErrors.length > 0 && <ul className="small">{rowErrors.map((r) => <li key={r.row}>Row {r.row}: {r.message}</li>)}</ul>}

        {job && <Results job={job} />}
        {job?.mode === 'test' && <TestNote what="This is sample data, not a real sanctions check." />}

        {uploads.length > 0 && (
          <div className="sanction-details">
            <h3>Recent uploads</h3>
            <div className="table-wrap">
              <table className="compact">
                <thead><tr><th>File</th><th>Date</th><th>Names</th><th>Result</th><th /></tr></thead>
                <tbody>
                  {uploads.map((u) => (
                    <tr key={u.id}>
                      <td>{u.file_name || '—'} {u.mode === 'test' && <span className="test-chip">TEST</span>}</td>
                      <td className="small">{new Date(u.created_at).toLocaleString()}</td>
                      <td>{u.total}</td>
                      <td className="small">{u.pending > 0 ? <span className="pill pending">{u.pending} screening…</span> : <>{u.matches} match · {u.clear} clear{u.failed ? ` · ${u.failed} failed` : ''}</>}</td>
                      <td><button type="button" className="ghost sm" onClick={() => open(u.id)}>View</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
