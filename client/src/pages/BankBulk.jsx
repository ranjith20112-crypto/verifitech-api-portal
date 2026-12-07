import { useEffect, useRef, useState } from 'react';
import { api, friendly, notifyWallet } from '../api.js';
import { Alert } from '../components/ui.jsx';

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_RE = /^[0-9A-Z]{6,20}$/;
const STATUS = { VERIFIED: ['verified', 'Valid'], NOT_VERIFIED: ['failed', 'Invalid'], FAILED: ['failed', 'Failed'], PENDING: ['pending', 'Checking…'] };
const MATCH = { match: 'Matches', partial: 'Partly matches', mismatch: 'Does not match' };
const inr = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Small CSV parser: commas, quoted fields ("a, b"), "" inside quotes, CRLF. */
export function parseCsv(textIn) {
  const out = [];
  let row = [], cell = '', q = false;
  const t = textIn.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) out.push(row);
  return out;
}

const norm = (h) => h.toLowerCase().replace(/[^a-z]/g, '');
const ACC_HEAD = ['accountnumber', 'account', 'accountno', 'acno', 'bankaccount', 'bankaccountnumber'];
const IFSC_HEAD = ['ifsc', 'ifsccode'];
const NAME_HEAD = ['name', 'accountholdername', 'holdername', 'accountholder', 'beneficiaryname'];

/** CSV text → { rows, problems }. Header row is optional (without one: account, IFSC, name). */
function readRows(textIn) {
  const grid = parseCsv(textIn);
  if (!grid.length) return { rows: [], problems: ['The file is empty'] };
  const head = grid[0].map(norm);
  const hasHead = head.some((h) => ACC_HEAD.includes(h) || IFSC_HEAD.includes(h));
  const col = (names, fallback) => { const i = head.findIndex((h) => names.includes(h)); return hasHead ? i : fallback; };
  const a = col(ACC_HEAD, 0), f = col(IFSC_HEAD, 1), n = col(NAME_HEAD, 2);
  if (hasHead && (a < 0 || f < 0)) return { rows: [], problems: ['The header row needs an "account_number" column and an "ifsc" column'] };
  const firstRow = new Map(); // account|ifsc → first row number
  const rows = (hasHead ? grid.slice(1) : grid).map((r, i) => {
    const account_number = String(r[a] ?? '').replace(/[\s-]/g, '').toUpperCase();
    const ifsc = String(r[f] ?? '').replace(/\s+/g, '').toUpperCase();
    const name = n >= 0 ? String(r[n] ?? '').replace(/\s+/g, ' ').trim() : '';
    const err = !ACCOUNT_RE.test(account_number) ? 'Account number must be 6 to 20 digits'
      : !IFSC_RE.test(ifsc) ? 'IFSC must be 11 characters, e.g. HDFC0001234'
      : name && name.length < 2 ? 'Name is too short' : null;
    const key = `${account_number}|${ifsc}`;
    if (!err && firstRow.has(key)) return { line: i + 1, account_number, ifsc, name, err: `Duplicate of row ${firstRow.get(key)} (same account and IFSC)`, dup: true };
    if (!err) firstRow.set(key, i + 1);
    return { line: i + 1, account_number, ifsc, name, err };
  });
  return { rows, problems: [] };
}

export function downloadCsv(filename, lines) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob(['﻿' + lines.map((l) => l.map(esc).join(',')).join('\r\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const el = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(el); el.click(); el.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Live: an empty template to fill in. Test: sample rows that show every kind of result.
const TEMPLATE = [['account_number', 'ifsc', 'name']];
const TEST_SAMPLE = [
  ['account_number', 'ifsc', 'name'],
  ['026291800001191', 'YESB0000262', 'Rohit Sharma'], // valid, name matches
  ['50100012345678', 'HDFC0001234', 'Priya Nair'],    // valid, name does not match
  ['50100012345678', 'SBIN0001234', ''],              // wrong IFSC: invalid
  ['123456780000', 'HDFC0001234', ''],                // unknown account: invalid
];  // every account + IFSC appears once: duplicates are refused

function Results({ job }) {
  const exportCsv = () => downloadCsv(`bank-results-${job.id.slice(-6)}.csv`, [
    ['row', 'account_number', 'ifsc', 'name_entered', 'result', 'name_at_bank', 'name_match', 'bank_name', 'branch', 'city', 'reason'],
    ...job.rows.map((r) => [r.row, r.account_number, r.ifsc, r.name_entered, STATUS[r.status]?.[1], r.name_at_bank, MATCH[r.name_match] || '', r.bank_name, r.branch, r.city, r.reason]),
  ]);
  return (
    <div className="sanction-details">
      <div className="bulk-head">
        <h3>{job.file_name || 'Bulk upload'} {job.mode === 'test' && <span className="test-chip">TEST</span>}</h3>
        <button type="button" className="secondary sm" onClick={exportCsv}>Download results (CSV)</button>
      </div>
      <p className="small">
        <strong>{job.total}</strong> rows · <span className="pill verified">{job.valid} valid</span> <span className="pill failed">{job.invalid} invalid</span>
        {job.failed > 0 && <> <span className="pill failed">{job.failed} failed</span></>}
        {job.pending > 0 && <> <span className="pill pending">{job.pending} checking…</span></>}
      </p>
      {job.mode === 'live' && job.price_per_account != null && (
        <div className="cost-line">
          <span>Charged: <strong>{job.total} × {inr(job.price_per_account)} = {inr(job.amount_charged)}</strong></span>
          {job.amount_refunded > 0 && <span>Refunded for failed rows: {inr(job.amount_refunded)} · Net {inr(job.amount_charged - job.amount_refunded)}</span>}
        </div>
      )}
      {job.pending > 0 && <p className="small muted">The bank is checking these accounts. This page updates by itself; you can also leave and come back later.</p>}
      {job.error && <Alert>{job.error.message}{' '}You were not charged.</Alert>}
      <div className="table-wrap">
        <table className="compact">
          <thead><tr><th>#</th><th>Account</th><th>IFSC</th><th>Result</th><th>Name at bank</th><th>Bank / branch</th></tr></thead>
          <tbody>
            {job.rows.map((r) => (
              <tr key={r.row}>
                <td>{r.row}</td>
                <td className="mono acct-no">{r.account_number}</td>
                <td className="mono">{r.ifsc}</td>
                <td><span className={`pill ${STATUS[r.status]?.[0]}`}>{STATUS[r.status]?.[1]}</span></td>
                <td>
                  {r.name_at_bank || '—'}
                  {r.name_entered && r.name_match && <div className="small muted">{r.name_entered}: {MATCH[r.name_match]}</div>}
                  {r.reason && r.status !== 'VERIFIED' && <div className="small muted">{r.reason}</div>}
                </td>
                <td className="small">{[r.bank_name, r.branch].filter(Boolean).join(' · ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {job.mode === 'test' && <p className="small muted">Sample data: no money was sent and no bank was contacted. Nothing was charged.</p>}
      {job.mode === 'live' && <p className="small muted">Valid and invalid accounts are charged. Only failed checks (a server or bank error) are refunded automatically.</p>}
    </div>
  );
}

export default function BankBulk({ testMode, low, price }) {
  const [file, setFile] = useState(null);       // { name, rows, problems }
  const [job, setJob] = useState(null);
  const [uploads, setUploads] = useState([]);
  const [maxRows, setMaxRows] = useState(100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rowErrors, setRowErrors] = useState([]);
  const input = useRef(null);

  const loadList = () => api('/bank/bulk').then((d) => { setUploads(d.uploads || []); if (d.max_rows) setMaxRows(d.max_rows); }).catch(() => {});
  useEffect(() => { loadList(); }, []);

  // While the bank is still checking, refresh every 5 seconds
  useEffect(() => {
    if (!job || job.status !== 'PROCESSING') return undefined;
    const t = setInterval(async () => {
      try {
        const j = await api(`/bank/bulk/${job.id}`);
        setJob(j);
        if (j.status !== 'PROCESSING') { notifyWallet(); loadList(); }
      } catch { /* try again next tick */ }
    }, 5000);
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
  const ready = file && file.rows.length > 0 && !bad.length && !tooMany && !file.problems.length;

  async function submit() {
    if (!ready || loading || low) return;
    setLoading(true); setError(''); setRowErrors([]);
    try {
      const j = await api('/bank/bulk', { file_name: file.name, rows: file.rows.map(({ account_number, ifsc, name }) => ({ account_number, ifsc, ...(name && { name }) })) });
      setJob(j); setFile(null);
      if (input.current) input.current.value = '';
      loadList();
    } catch (err) {
      setError(friendly(err));
      if (Array.isArray(err?.rows)) setRowErrors(err.rows);
    } finally { setLoading(false); notifyWallet(); }
  }

  async function open(id) {
    setError('');
    try { setJob(await api(`/bank/bulk/${id}`)); } catch (err) { setError(friendly(err)); }
  }

  return (
    <>
      <p className="muted">
        Upload a CSV file with up to <strong>{maxRows}</strong> accounts: columns <code>account_number</code>, <code>ifsc</code> and an optional <code>name</code>. Each account may appear <strong>only once</strong> per file.
        {testMode ? ' In Test mode every row is answered from the sample data and nothing is charged.' : ` The total is worked out from the number of rows: ${price != null ? `${inr(price)} per account` : 'the bulk price per account'} × rows, deducted once when you upload. Valid and invalid accounts are charged; only rows that fail (a server or bank error) are refunded.`}
      </p>
      <div className="form-actions" style={{ marginTop: 0 }}>
        <button type="button" className="secondary sm" onClick={() => downloadCsv('bank-bulk-template.csv', TEMPLATE)}>Download CSV template</button>
        {testMode && <button type="button" className="secondary sm" onClick={() => downloadCsv('bank-bulk-test-sample.csv', TEST_SAMPLE)}>Download test sample (4 rows)</button>}
      </div>
      <label htmlFor="bulk-file">CSV file</label>
      <input id="bulk-file" ref={input} type="file" accept=".csv,text/csv" onChange={pick} />
      <p className="small muted">Tip: if Excel removes the leading zeros from account numbers, format the column as Text before saving.</p>

      {file?.problems.map((p) => <Alert key={p}>{p}</Alert>)}
      {file && !file.problems.length && (
        <div className="cost-line">
          <span><strong>{file.rows.length}</strong> row(s) in {file.name}</span>
          <span>{bad.length ? <span className="err-text">{bad.length} row(s) need fixing{bad.some((r) => r.dup) ? ` (${bad.filter((r) => r.dup).length} duplicate${bad.filter((r) => r.dup).length === 1 ? '' : 's'})` : ''}</span> : tooMany ? <span className="err-text">More than {maxRows} rows: split the file</span> : 'Ready to verify'}</span>
        </div>
      )}
      {ready && !testMode && price != null && (
        <div className="cost-line bulk-total">
          <span>Amount to be deducted</span>
          <span><strong>{file.rows.length} account{file.rows.length === 1 ? '' : 's'} × {inr(price)} = {inr(price * file.rows.length)}</strong></span>
        </div>
      )}
      {ready && testMode && <div className="cost-line test"><span><span className="test-chip">TEST</span> {file.rows.length} account{file.rows.length === 1 ? '' : 's'} · Free in test mode</span></div>}
      {bad.length > 0 && (
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="compact">
            <thead><tr><th>Row</th><th>Account</th><th>IFSC</th><th>Problem</th></tr></thead>
            <tbody>{bad.slice(0, 50).map((r) => <tr key={r.line}><td>{r.line}</td><td className="mono">{r.account_number || '—'}</td><td className="mono">{r.ifsc || '—'}</td><td>{r.err}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      <div className="form-actions">
        <button type="button" disabled={!ready || loading || low} onClick={submit}>{loading ? 'Uploading…' : `Verify ${file?.rows.length || ''} account${file?.rows.length === 1 ? '' : 's'}${ready && !testMode && price != null ? ` (${inr(price * file.rows.length)})` : ''}`}</button>
      </div>
      {error && <Alert>{error}</Alert>}
      {rowErrors.length > 0 && <ul className="small">{rowErrors.map((r) => <li key={r.row}>Row {r.row}: {r.message}</li>)}</ul>}

      {job && <Results job={job} />}

      {uploads.length > 0 && (
        <div className="sanction-details">
          <h3>Recent uploads</h3>
          <div className="table-wrap">
            <table className="compact">
              <thead><tr><th>File</th><th>Date</th><th>Rows</th><th>Result</th><th /></tr></thead>
              <tbody>
                {uploads.map((u) => (
                  <tr key={u.id}>
                    <td>{u.file_name || '—'} {u.mode === 'test' && <span className="test-chip">TEST</span>}</td>
                    <td className="small">{new Date(u.created_at).toLocaleString()}</td>
                    <td>{u.total}</td>
                    <td className="small">
                      {u.status === 'FAILED' ? <span className="pill failed">Failed</span>
                        : u.pending > 0 ? <span className="pill pending">{u.pending} checking…</span>
                        : <>{u.valid} valid · {u.invalid + u.failed} invalid</>}
                    </td>
                    <td><button type="button" className="ghost sm" onClick={() => open(u.id)}>View</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
