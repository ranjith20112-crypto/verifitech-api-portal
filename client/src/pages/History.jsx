import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, friendly, fmtDate } from '../api.js';
import { Alert, Field, PanResult, StatusPill } from '../components/ui.jsx';
import { StatusTracker } from './AadhaarPage.jsx';
import { useAuth } from '../auth.jsx';
import { SanctionDetails } from './SanctionsPage.jsx';
import { CibilResult } from './CibilPage.jsx';
import { GstBanner, GstDetails } from './GstPage.jsx';
import { BankBanner, BankDetails } from './BankPage.jsx';
import { DlBanner, DlDetails } from './DlPage.jsx';
import { VoterBanner, VoterDetails } from './VoterPage.jsx';
import { AadhaarValBanner, AadhaarValDetails } from './AadhaarValidationPage.jsx';
import { PassportBanner, PassportDetails } from './PassportPage.jsx';
import { CourtSearchBanner, CourtCases, CourtCaseDetail } from './CourtSearchPage.jsx';
import { LegalBanner, LegalReport, useLegalPoll } from './LegalCheckPage.jsx';

/** Legal check in History: shows the report, and keeps a running check up to date. */
function LegalHistory({ v, poll, onDone }) {
  const initial = v.status === 'FAILED' ? { ...v.result, status: 'failed', error: v.error, refunded: true } : { ...v.result, id: poll ? v._id : undefined };
  const r = useLegalPoll(initial, onDone);
  return <><LegalBanner r={r} /><LegalReport r={r} pdfId={poll ? v._id : undefined} /></>;
}

export const typeLabel = (v) => (v.type === 'AADHAAR_PAN' ? 'AADHAAR → PAN' : v.type === 'AADHAAR' && v.view === 'status' ? 'AADHAAR STATUS' : v.type);
const refLabel = (t) => ({ PAN: 'PAN', SANCTIONS: 'Name screened', CIBIL: 'PAN', CIBIL_PDF: 'PAN', GST: 'GSTIN', BANK: 'Account · IFSC', DL: 'Licence number', VOTER: 'EPIC number', PASSPORT: 'File number', AADHAAR_VAL: 'Aadhaar', COURT_SEARCH: 'Name searched', COURT_CASE: 'CNR', LEGAL_CHECK: 'Subject' }[t] || 'Aadhaar');

function Detail({ id, onClose, onChanged }) {
  const { isSuper } = useAuth();
  const [v, setV] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/verifications/${id}`).then(setV).catch((e) => setError(friendly(e))); }, [id]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="card-head"><h2>Verification details</h2><button className="ghost" aria-label="Close" onClick={onClose}>✕</button></div>
        {error && <Alert>{error}</Alert>}
        {v && (
          <>
            <dl>
              <Field label="Type">{typeLabel(v)}</Field>
              <Field label="Status"><StatusPill status={v.status} type={v.type} /></Field>
              <Field label="Created">{fmtDate(v.createdAt)}</Field>
              {v.createdBy && <Field label="Run by">{v.runBy ? `${v.runBy} (sub user of ${v.createdBy})` : v.createdBy}</Field>}
              <Field label="Source">{v.source === 'api' ? 'Developer API' : 'Portal'}{v.bulkId ? ' · bulk upload' : ''}</Field>
              {isSuper && v.vendor && <Field label="Vendor (API)"><span className="vendor-chip">{v.vendor}</span></Field>}
              <Field label={refLabel(v.type)}>{v.reference}</Field>
              {v.contact && <Field label="Contact">{v.contact}</Field>}
              {v.uid && <Field label="Reference ID (uid)"><span className="mono">{v.uid}</span></Field>}
              {v.transactionId && <Field label="Transaction ID"><span className="mono">{v.transactionId}</span></Field>}
              {v.error?.code && <Field label="Error">{v.error.code}: {v.error.message}</Field>}
            </dl>
            {v.type === 'PAN' && v.result && <PanResult r={v.result} />}
            {v.type === 'AADHAAR_PAN' && v.result && <Field label="Linked PAN">{v.result.verified ? (v.result.masked_pan || 'Linked') : 'No PAN found'}</Field>}
            {v.type === 'SANCTIONS' && v.result && <SanctionDetails r={v.result} query={v.result.query} id={v._id} />}
            {(v.type === 'CIBIL' || v.type === 'CIBIL_PDF') && v.inputName && <Field label="Name entered">{v.inputName}</Field>}
            {(v.type === 'CIBIL' || v.type === 'CIBIL_PDF') && v.result && <CibilResult r={v.result} id={v._id} />}
            {v.type === 'GST' && v.result && <><GstBanner r={v.result} /><GstDetails r={v.result} /></>}
            {v.type === 'BANK' && v.result && <><BankBanner r={v.result} /><BankDetails r={v.result} /></>}
            {v.type === 'DL' && v.result && <><DlBanner r={v.result} /><DlDetails r={v.result} /></>}
            {v.type === 'VOTER' && v.result && <><VoterBanner r={v.result} /><VoterDetails r={v.result} /></>}
            {v.type === 'PASSPORT' && v.result && <><PassportBanner r={v.result} /><PassportDetails r={v.result} /></>}
            {v.type === 'AADHAAR_VAL' && v.result && <><AadhaarValBanner r={v.result} /><AadhaarValDetails r={v.result} /></>}
            {v.type === 'COURT_SEARCH' && v.result && <><CourtSearchBanner r={v.result} /><CourtCases r={v.result} /></>}
            {v.type === 'COURT_CASE' && v.result && <CourtCaseDetail r={v.result} />}
            {v.type === 'LEGAL_CHECK' && v.result && <LegalHistory v={v} poll={!isSuper} onDone={onChanged} />}
            {v.type === 'AADHAAR' && v.status === 'VERIFIED' && v.result && <StatusTracker txn={v.transactionId} view={v.view} />}
            {v.type === 'AADHAAR' && v.status === 'PENDING' && (
              <>
                <h3>Live status</h3>
                {v.kycUrl && <p className="muted small">Customer link: <a href={v.kycUrl} target="_blank" rel="noreferrer">{v.kycUrl}</a></p>}
                <StatusTracker txn={v.transactionId} view={v.view} key={v._id} />
                <button className="secondary sm" onClick={onChanged}>Refresh list</button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function History() {
  const { isSuper } = useAuth();
  const [params] = useSearchParams(); // admin links from Client accounts: /history?owner=…&type=…
  const [filters, setFilters] = useState({ type: params.get('type') || '', status: params.get('status') || '', q: '', owner: isSuper ? params.get('owner') || '' : '', by: isSuper ? '' : params.get('by') || '' });
  const [clients, setClients] = useState([]);
  useEffect(() => { if (isSuper) api('/users').then((u) => setClients(u.map((x) => ({ username: x.username, name: x.name })))).catch(() => {}); }, [isSuper]);
  const clientName = (u) => clients.find((c) => c.username === u)?.name;
  // Clicking another client's link while this page is open: apply the new filters
  useEffect(() => {
    setFilters((f) => ({ ...f, type: params.get('type') || '', status: params.get('status') || '', owner: isSuper ? params.get('owner') || '' : '', by: isSuper ? '' : params.get('by') || '' }));
    setPage(1);
  }, [params, isSuper]);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  const [reload, setReload] = useState(0);

  // Debounce search box
  useEffect(() => { const t = setTimeout(() => { setFilters((f) => ({ ...f, q })); setPage(1); }, 350); return () => clearTimeout(t); }, [q]);

  useEffect(() => {
    const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), page });
    api(`/verifications?${qs}`).then((r) => { setRes(r); setError(''); }).catch((e) => setError(friendly(e)));
  }, [filters, page, reload]);

  const setF = (k) => (e) => { setFilters({ ...filters, [k]: e.target.value }); setPage(1); };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{isSuper ? 'Verifications' : 'History'}</h1>
          {isSuper && <p className="muted page-sub">Every live check run by your clients, from the portal and the API. Click a row for the full result.</p>}
        </div>
      </div>
      <section className="card">
        <div className={`filters${isSuper ? ' filters-4' : ''}`}>
          {isSuper && (
            <select value={filters.owner} onChange={setF('owner')} aria-label="Client">
              <option value="">All clients</option>
              {clients.map((c) => <option key={c.username} value={c.username}>{c.name ? `${c.name} (${c.username})` : c.username}</option>)}
            </select>
          )}
          <input type="search" placeholder={isSuper ? 'Search name, PAN, contact, transaction, user…' : 'Search name, PAN, contact, transaction…'} value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={filters.type} onChange={setF('type')} aria-label="Type">
            <option value="">All types</option><option value="PAN">PAN</option><option value="AADHAAR">Aadhaar</option><option value="AADHAAR_PAN">Aadhaar → PAN</option><option value="SANCTIONS">Sanctions</option><option value="CIBIL">CIBIL</option><option value="CIBIL_PDF">CIBIL PDF</option><option value="GST">GST</option><option value="BANK">Bank account</option><option value="DL">Driving licence</option><option value="VOTER">Voter ID</option><option value="PASSPORT">Passport</option><option value="AADHAAR_VAL">Aadhaar validation</option><option value="COURT_SEARCH">Court case search</option><option value="COURT_CASE">Court case detail</option><option value="LEGAL_CHECK">Legal check</option>
          </select>
          <select value={filters.status} onChange={setF('status')} aria-label="Status">
            <option value="">All statuses</option><option value="VERIFIED">Verified</option><option value="PENDING">Pending</option>
            <option value="NOT_VERIFIED">Not verified</option><option value="FAILED">Failed</option>
          </select>
        </div>
        {filters.by && <p className="small" style={{ margin: '0 0 10px' }}>Showing checks run by <strong>{filters.by === '_owner' ? 'you (account owner)' : filters.by}</strong>. <button className="ghost sm" onClick={() => { setFilters({ ...filters, by: '' }); setPage(1); }}>Show everyone</button></p>}
        {error && <Alert>{error}</Alert>}
        {!res && !error && <p className="muted">Loading…</p>}
        {res && res.items.length === 0 && <p className="muted">No verifications match.</p>}
        {res && res.items.length > 0 && (
          <>
            <div className="table-wrap">
              <table>
                <thead><tr><th>When</th><th>Type</th><th>Reference</th><th>Name</th>{isSuper && <th>Client</th>}{isSuper && <th>Vendor</th>}<th>Status</th></tr></thead>
                <tbody>
                  {res.items.map((v) => (
                    <tr key={v._id} className="clickable" tabIndex={0} onClick={() => setOpenId(v._id)}
                      onKeyDown={(e) => e.key === 'Enter' && setOpenId(v._id)}>
                      <td>{fmtDate(v.createdAt)}</td>
                      <td>{typeLabel(v)}{v.source === 'api' && <span className="src-tag" title="Made through the developer API">API</span>}{v.runBy && <div className="small muted" title="Sub user who ran this check">by {v.runBy}</div>}</td>
                      <td className="mono">{v.reference || v.contact || '—'}</td>
                      <td>{v.result?.name || '—'}</td>
                      {isSuper && <td>{clientName(v.createdBy) || v.createdBy || '—'}{clientName(v.createdBy) && <div className="muted small">{v.createdBy}</div>}</td>}
                      {isSuper && <td>{v.vendor ? <span className="vendor-chip">{v.vendor}</span> : '—'}</td>}
                      <td><StatusPill status={v.status} type={v.type} />{v.error?.code && <div className="small muted">{v.error.code}</div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <span className="muted small">{res.total} total</span>
              <button className="secondary sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
              <span className="small">Page {res.page} of {res.pages}</span>
              <button className="secondary sm" disabled={page >= res.pages} onClick={() => setPage(page + 1)}>Next →</button>
            </div>
          </>
        )}
      </section>
      {openId && <Detail id={openId} onClose={() => { setOpenId(null); setReload((n) => n + 1); }} onChanged={() => setReload((n) => n + 1)} />}
    </>
  );
}
