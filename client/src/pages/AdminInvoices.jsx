import { useEffect, useState } from 'react';
import { api, friendly, inr } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { InvoiceTable, PartyFields } from '../components/invoices.jsx';
import { StatementList, PeriodPicker, UsageView, periodRange } from '../components/statements.jsx';

// Invoice email option is switched OFF for now (code kept). Set to true to show the ✉ Email button again.
const EMAIL_ENABLED = false;

function SellerSettings({ onSaved }) {
  const [s, setS] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { api('/invoices/settings/seller').then((d) => { setS({ ...d, name: d.companyName }); if (!d.companyName) setOpen(true); }).catch((e) => setError(friendly(e))); }, []);

  async function save(e) {
    e.preventDefault(); setBusy(true); setError(''); setMsg('');
    try {
      await api('/invoices/settings/seller', { ...s, companyName: s.name, gstRatePercent: Number(s.gstRatePercent) }, 'PUT');
      setMsg('Invoice settings saved. They apply to invoices created from now on.'); onSaved?.();
    } catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }
  if (!s) return null;
  return (
    <section className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h2 style={{ margin: 0 }}>Invoice settings {!s.companyName && <span className="pill pending" style={{ marginLeft: 8 }}>Not set</span>}</h2>
        <button className="secondary sm" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Edit'}</button>
      </div>
      {!open && <p className="muted small">{s.companyName ? `${s.companyName}${s.gstin ? ` · GSTIN ${s.gstin}` : ''} · GST ${s.gstRatePercent}% ${s.gstInclusive ? 'included in' : 'added to'} recharge amount` : 'Add your company details so they appear on invoices.'}</p>}
      {open && (
        <form onSubmit={save}>
          <p className="muted small">Your company details printed as "From" on every invoice.</p>
          <PartyFields v={s} set={setS} nameLabel="Company name" />
          <div className="grid3">
            <div><label>Invoice prefix</label><input value={s.prefix || ''} maxLength={10} placeholder="INV" onChange={(e) => setS({ ...s, prefix: e.target.value })} /></div>
            <div><label>GST rate (%)</label><input inputMode="decimal" value={s.gstRatePercent ?? 18} onChange={(e) => setS({ ...s, gstRatePercent: e.target.value.replace(/[^0-9.]/g, '') })} /></div>
            <div><label>SAC code</label><input value={s.sac || ''} maxLength={8} placeholder="998319" onChange={(e) => setS({ ...s, sac: e.target.value.replace(/\D/g, '') })} /></div>
          </div>
          <label className="check"><input type="checkbox" checked={s.gstInclusive === true} onChange={(e) => setS({ ...s, gstInclusive: e.target.checked })} /> Recharge amount already includes GST (₹500 = ₹423.73 + ₹76.27 GST). Leave off to add GST on top (₹500 + ₹90 GST = ₹590).</label>
          <p className="muted small">Please confirm the GST rate, SAC code and treatment with your accountant.</p>
          <div className="form-actions"><button disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button></div>
        </form>
      )}
      {error && <Alert>{error}</Alert>}
      {msg && <Alert kind="ok">{msg}</Alert>}
    </section>
  );
}

// Super admin: create a usage statement (number of checks per service + every check) for a client
function Statements({ clients }) {
  const [items, setItems] = useState(null);
  const [filter, setFilter] = useState('');
  const [f, setF] = useState(() => { const [from, to] = periodRange('month'); return { owner: '', from, to, note: '' }; });
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => api(`/statements${filter ? `?owner=${encodeURIComponent(filter)}` : ''}`).then(setItems).catch((e) => setError(friendly(e)));
  useEffect(() => { load(); }, [filter]);

  async function create(e) {
    e.preventDefault(); setBusy(true); setError(''); setMsg('');
    try {
      const st = await api('/statements', f);
      setMsg(`Statement ${st.number} created for ${st.clientName}: ${st.total.toLocaleString('en-IN')} check${st.total === 1 ? '' : 's'}. The client can see it under Usage statements.`);
      load();
    } catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }
  async function remove(st) {
    if (!window.confirm(`Delete statement ${st.number} for ${st.clientName}?\n\nThe client will no longer see it. Their checks are not affected.`)) return;
    try { await api(`/statements/${st._id}`, undefined, 'DELETE'); load(); } catch (err) { setError(friendly(err)); }
  }

  return (
    <section className="card" style={{ marginBottom: 16 }}>
      <h2>Usage statements</h2>
      <p className="muted small">Shows the client how many checks they ran for each service (for example PAN verification 15, Aadhaar → PAN 2), with the list of every check. Counts only, no amounts. Failed checks (refunded) are not counted.</p>
      <form onSubmit={create}>
        <div className="grid2">
          <div><label htmlFor="st-client">Client *</label>
            <select id="st-client" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} required>
              <option value="">Choose a client</option>
              {clients.map((c) => <option key={c.username} value={c.username}>{c.name ? `${c.name} (${c.username})` : c.username}</option>)}
            </select>
          </div>
        </div>
        <label>Period *</label>
        <PeriodPicker value={f} onChange={setF} idPrefix="st" />
        <label htmlFor="st-note">Note <span className="muted small">(optional, shown on the statement)</span></label>
        <input id="st-note" maxLength={300} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <div className="form-actions">
          <button disabled={busy || !f.owner}>{busy ? 'Creating…' : 'Create statement'}</button>
          <button type="button" className="secondary" disabled={!f.owner} onClick={() => setPreview(!preview)}>{preview ? 'Hide live usage' : 'View live usage'}</button>
        </div>
      </form>
      {preview && f.owner && (
        <div className="card inset" style={{ marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>Live usage · {clients.find((c) => c.username === f.owner)?.name || f.owner}</h3>
          <p className="muted small">What the client sees under My usage. Nothing is saved: use Create statement to share a numbered statement.</p>
          <UsageView owner={f.owner} key={f.owner} />
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      {msg && <Alert kind="ok">{msg}</Alert>}
      <div className="card-head" style={{ marginTop: 20 }}>
        <h3 style={{ margin: 0 }}>Created statements</h3>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by client" style={{ maxWidth: 260 }}>
          <option value="">All clients</option>
          {clients.map((c) => <option key={c.username} value={c.username}>{c.name ? `${c.name} (${c.username})` : c.username}</option>)}
        </select>
      </div>
      {!items ? <p className="muted">Loading…</p> : <StatementList items={items} showClient onDelete={remove} />}
    </section>
  );
}

// Super admin: all invoices, settings, and creating invoices for past top-ups
export default function AdminInvoices() {
  const [items, setItems] = useState(null);
  const [clients, setClients] = useState([]);
  const [owner, setOwner] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [mail, setMail] = useState(null);

  const [period, setPeriod] = useState({ from: '', to: '' }); // empty = all time
  const [summary, setSummary] = useState(null);
  const load = () => {
    if (period.from && period.to && period.from > period.to) return;
    const q = new URLSearchParams({ ...(owner ? { owner } : {}), ...(period.from ? { from: period.from } : {}), ...(period.to ? { to: period.to } : {}) }).toString();
    setError('');
    api(`/invoices/summary${q ? `?${q}` : ''}`).then(setSummary).catch(() => setSummary(null));
    return api(`/invoices${q ? `?${q}` : ''}`).then(setItems).catch((e) => setError(friendly(e)));
  };
  useEffect(() => { load(); }, [owner, period.from, period.to]);
  useEffect(() => { if (EMAIL_ENABLED) api('/invoices/settings/mail').then(setMail).catch(() => {}); }, []);
  useEffect(() => { api('/users').then((u) => setClients(u.map((x) => ({ username: x.username, name: x.name })))).catch(() => {}); }, []);

  async function backfill() {
    setBusy(true); setError(''); setMsg('');
    try { const r = await api('/invoices/backfill', {}); setMsg(r.created ? `${r.created} invoice(s) created for earlier top-ups.` : 'All top-ups already have invoices.'); load(); }
    catch (e) { setError(friendly(e)); }
    finally { setBusy(false); }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Statements &amp; invoices</h1>
          <p className="muted page-sub">Usage statements are shared with the client. Top-up invoices are for your records only: clients don't see them.</p>
        </div>
      </div>
      <Statements clients={clients} />
      <SellerSettings />
      <section className="card">
        <div className="card-head">
          <h2 style={{ margin: 0 }}>Top-up invoices <span className="muted small" style={{ fontWeight: 400 }}>· admin only</span></h2>
          <button className="secondary sm" onClick={backfill} disabled={busy}>{busy ? 'Working…' : 'Create for past top-ups'}</button>
        </div>
        <p className="muted small">Created automatically whenever you add funds to a client's wallet.</p>
        <div className="quick-amts" style={{ marginBottom: -4 }}>
          <button type="button" className={`sm ${period.from ? 'secondary' : ''}`} aria-pressed={!period.from} onClick={() => setPeriod({ from: '', to: '' })}>All time</button>
        </div>
        <PeriodPicker value={period} onChange={setPeriod} idPrefix="inv" hideDates={!period.from} />
        {summary && (
          <div className="inv-summary">
            <div className="inv-stat accent"><span>Total recharged</span><strong>{inr(summary.recharged)}</strong><small>{summary.invoices} top-up{summary.invoices === 1 ? '' : 's'} · Taxable {inr(summary.taxable)} · GST {inr(summary.gst)}</small></div>
            <div className="inv-stat"><span>Total checks</span><strong>{summary.totalChecks.toLocaleString('en-IN')}</strong><small>Used {inr(summary.used)} · failed (refunded) not counted</small></div>
            {summary.checks.map((c) => (
              <div className="inv-stat" key={c.type}><span>{c.name}</span><strong>{c.total.toLocaleString('en-IN')} <span className="inv-amt">{inr(c.amount)}</span></strong>
                <small>{c.total ? [c.verified && `${c.verified} ok`, c.notVerified && `${c.notVerified} not ok`, c.pending && `${c.pending} pending`].filter(Boolean).join(' · ') : 'No checks'}</small></div>
            ))}
          </div>
        )}
        <div className="filters" style={{ gridTemplateColumns: '1fr' }}>
          <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Client">
            <option value="">All clients</option>
            {clients.map((c) => <option key={c.username} value={c.username}>{c.name ? `${c.name} (${c.username})` : c.username}</option>)}
          </select>
        </div>
        {error && <Alert>{error}</Alert>}
        {msg && <Alert kind="ok">{msg}</Alert>}
        {!items && !error && <p className="muted">Loading…</p>}
        {/* Email option hidden for now (EMAIL_ENABLED = false). Kept for later:
        {mail && !mail.configured && (
          <p className="muted small">✉ Email opens Gmail, Outlook or your email app with the invoice details filled in. To send automatically with the PDF attached, add <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code> and <code>MAIL_FROM</code> to the server settings.</p>
        )}
        {mail?.configured && <p className="muted small">Invoices are emailed from <strong>{mail.from}</strong>. ✓ on the Email button means it was already sent.</p>}
        */}
        {items && <InvoiceTable items={items} showClient canEmail={EMAIL_ENABLED} mailReady={!!mail?.configured} onChanged={load} />}
      </section>
    </>
  );
}
