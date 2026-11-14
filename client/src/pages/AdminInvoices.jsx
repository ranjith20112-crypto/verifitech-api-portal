import { useEffect, useState } from 'react';
import { api, friendly } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { InvoiceTable, PartyFields } from '../components/invoices.jsx';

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
          <label className="check"><input type="checkbox" checked={s.gstInclusive !== false} onChange={(e) => setS({ ...s, gstInclusive: e.target.checked })} /> Recharge amount already includes GST (₹500 = ₹423.73 + ₹76.27 GST)</label>
          <p className="muted small">Please confirm the GST rate, SAC code and treatment with your accountant.</p>
          <div className="form-actions"><button disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button></div>
        </form>
      )}
      {error && <Alert>{error}</Alert>}
      {msg && <Alert kind="ok">{msg}</Alert>}
    </section>
  );
}

// Whether clients can see the Invoices page in their portal. Hidden by default.
function ClientVisibility() {
  const [visible, setVisible] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api('/invoices/visibility').then((r) => setVisible(r.visible)).catch((e) => setError(friendly(e))); }, []);

  async function toggle(on) {
    setBusy(true); setError('');
    try { setVisible((await api('/invoices/visibility', { visible: on }, 'PUT')).visible); }
    catch (e) { setError(friendly(e)); }
    finally { setBusy(false); }
  }

  return (
    <section className="card" style={{ marginBottom: 16 }}>
      <div className="pay-method">
        <div>
          <div className="strong">Show invoices to clients</div>
          <div className="muted small">
            {visible
              ? 'Clients see an Invoices page in their menu and can download their own invoices.'
              : 'Hidden: clients don\'t see the Invoices page. Invoices are still created for every top-up, and you can download them here.'}
          </div>
        </div>
        <label className={`test-toggle pay-toggle${visible ? ' on' : ''}`}>
          <input type="checkbox" checked={!!visible} disabled={visible === null || busy} onChange={(e) => toggle(e.target.checked)} />
          <span className="switch" aria-hidden="true" />
          {visible ? 'Visible' : 'Hidden'}
        </label>
      </div>
      {error && <Alert>{error}</Alert>}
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

  const load = () => api(`/invoices${owner ? `?owner=${encodeURIComponent(owner)}` : ''}`).then(setItems).catch((e) => setError(friendly(e)));
  useEffect(() => { load(); }, [owner]);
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
          <h1>Invoices</h1>
          <p className="muted page-sub">Created automatically whenever you add funds to a client's wallet.</p>
        </div>
        <button className="secondary" onClick={backfill} disabled={busy}>{busy ? 'Working…' : 'Create for past top-ups'}</button>
      </div>
      <ClientVisibility />
      <SellerSettings />
      <section className="card">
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
