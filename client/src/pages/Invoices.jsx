import { useEffect, useState } from 'react';
import { api, friendly } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { InvoiceTable, PartyFields } from '../components/invoices.jsx';

// Client: own invoices + billing details printed on them
export default function Invoices() {
  const [items, setItems] = useState(null);
  const [billing, setBilling] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    api('/invoices').then(setItems).catch((e) => (e.code === 'INVOICES_HIDDEN' ? setHidden(true) : setError(friendly(e))));
    api('/invoices/billing/me').then(setBilling).catch(() => setBilling({}));
  }, []);

  async function save(e) {
    e.preventDefault(); setBusy(true); setError(''); setMsg('');
    try { setBilling(await api('/invoices/billing/me', billing, 'PUT')); setMsg('Billing details saved. They will appear on your next invoices.'); }
    catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  if (hidden) {
    return (
      <section className="card">
        <h1>Invoices</h1>
        <p className="muted">Invoices are not available in your portal. Contact your administrator if you need a copy.</p>
      </section>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Invoices</h1>
          <p className="muted page-sub">An invoice is created automatically every time funds are added to your wallet.</p>
        </div>
      </div>
      <section className="card">
        <h2>Your invoices</h2>
        {!items && !error && <p className="muted">Loading…</p>}
        {items && <InvoiceTable items={items} />}
      </section>
      <section className="card" style={{ marginTop: 16 }}>
        <h2>Billing details</h2>
        <p className="muted small">Printed on your invoices as "Bill to". Add your GSTIN to claim input tax credit.</p>
        {billing && (
          <form onSubmit={save}>
            <PartyFields v={billing} set={setBilling} nameLabel="Billing name / company" />
            <div className="form-actions"><button disabled={busy}>{busy ? 'Saving…' : 'Save billing details'}</button></div>
          </form>
        )}
        {error && <Alert>{error}</Alert>}
        {msg && <Alert kind="ok">{msg}</Alert>}
      </section>
    </>
  );
}
